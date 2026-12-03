// Optional local account that locks OpenLab (option A).
//
// - No password is stored. A random 32-byte "vault key" encrypts the provider
//   API keys (enc:v2). The vault key is wrapped twice with AES-256-GCM: once
//   under scrypt(password), once under scrypt(recovery code). Both wrapped
//   copies are themselves encrypted with the OS-protected key (enc:v1), so a
//   disk copy without the user's OS session AND password reveals nothing.
// - Logging in unwraps the vault key (the GCM tag authenticates the
//   password) and opens a session. The vault key then stays in memory until
//   the app quits, so scheduled tasks keep working while the UI is locked.
// - Without a valid session every API call answers 423 (desktop window and
//   paired devices alike). Sessions expire after inactivity.
// - Failed logins are throttled with an exponential delay.
//
// Limit (by design of option A): conversations themselves stay readable on disk.

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { SecretBox, VAULT_PREFIX } from './secretbox.mjs';
import { safeEqual } from './auth.mjs';

import { tr } from '../i18n.mjs';
const scrypt = promisify(crypto.scrypt);
// ~64 MiB, ~0.1–0.3 s per derivation: slow for offline guessing, fine for a login.
const KDF = { N: 2 ** 16, r: 8, p: 1, keylen: 32, maxmem: 160 * 1024 * 1024 };

export const MIN_PASSWORD_LENGTH = 8;

function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

async function deriveKey(secret, saltB64) {
  return scrypt(String(secret).normalize('NFKC'), Buffer.from(saltB64, 'base64'), KDF.keylen, {
    N: KDF.N,
    r: KDF.r,
    p: KDF.p,
    maxmem: KDF.maxmem,
  });
}

function wrap(kek, vaultKey) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kek, iv);
  const enc = Buffer.concat([c.update(vaultKey), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

/** @returns {Buffer|null} null when the KEK is wrong (bad password) */
function unwrap(kek, wrappedB64) {
  try {
    const raw = Buffer.from(wrappedB64, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', kek, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
  } catch {
    return null;
  }
}

/** 5 groups of 5 chars from an unambiguous alphabet (~117 bits). */
export function generateRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 25; i++) {
    out += alphabet[crypto.randomInt(alphabet.length)];
    if (i % 5 === 4 && i < 24) out += '-';
  }
  return out;
}

const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function checkPasswordStrength(password, username = '') {
  const p = String(password || '');
  if (p.length < MIN_PASSWORD_LENGTH) return `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  if (username && p.toLowerCase() === String(username).toLowerCase()) return 'Le mot de passe ne doit pas être votre identifiant.';
  if (/^(.)\1+$/.test(p) || /^(?:0123456789|123456789|12345678|password|motdepasse|azertyui|qwertyui)/i.test(p)) {
    return 'Mot de passe trop simple.';
  }
  return null;
}

export class AccountManager {
  /**
   * @param {import('../db.mjs').LocalDB} db
   * @param {{ now?: () => number }} [opts]
   */
  constructor(db, { now = () => Date.now() } = {}) {
    this.db = db;
    this.now = now;
    this.sessions = new Map(); // token -> { lastSeen, kind, deviceId }
    this.failures = 0;
    this.blockedUntil = 0;
  }

  _row() {
    return this.db.db.prepare('SELECT * FROM local_account WHERE id = 1').get() || null;
  }

  isEnabled() {
    return Boolean(this._row());
  }

  setupDecided() {
    return this.isEnabled() || Boolean(this.db.getSetting('accountSetup', {})?.decided);
  }

  autoLockMs() {
    const row = this._row();
    const minutes = row ? Number(row.auto_lock_minutes) : 0;
    return minutes > 0 ? minutes * 60_000 : 0;
  }

  /** Public status (never includes secrets). */
  status(sessionToken) {
    const row = this._row();
    return {
      enabled: Boolean(row),
      setupDecided: this.setupDecided(),
      username: row?.username || '',
      email: row?.email || '',
      autoLockMinutes: row ? Number(row.auto_lock_minutes) : 15,
      unlocked: row ? this.isSessionValid(sessionToken, { touch: false }) : true,
      vaultOpen: Boolean(this.db.vaultBox),
    };
  }

  markSetupDecided() {
    this.db.setSetting('accountSetup', { decided: true });
  }

  _throttle() {
    const now = this.now();
    if (now < this.blockedUntil) {
      const retryAfter = Math.ceil((this.blockedUntil - now) / 1000);
      throw httpError(429, tr(`Trop de tentatives. Réessayez dans ${retryAfter} s.`, `Too many attempts. Try again in ${retryAfter} s.`), { retryAfter });
    }
  }

  _fail() {
    this.failures++;
    if (this.failures >= 5) {
      const delay = Math.min(30_000 * 2 ** (this.failures - 5), 15 * 60_000);
      this.blockedUntil = this.now() + delay;
    }
  }

  _openSession(kind = 'app', deviceId = null) {
    const token = crypto.randomBytes(32).toString('base64url');
    this.sessions.set(token, { lastSeen: this.now(), kind, deviceId });
    return token;
  }

  isSessionValid(token, { touch = true } = {}) {
    if (!this.isEnabled()) return true;
    if (!token || typeof token !== 'string') return false;
    let entry = null;
    for (const [t, s] of this.sessions) {
      if (safeEqual(t, token)) {
        entry = s;
        break;
      }
    }
    if (!entry) return false;
    const ttl = this.autoLockMs();
    if (ttl && this.now() - entry.lastSeen > ttl) {
      this.sessions.delete(token);
      return false;
    }
    if (touch) entry.lastSeen = this.now();
    return true;
  }

  /** Drop expired sessions; returns the tokens removed (to close their sockets). */
  sweep() {
    const ttl = this.autoLockMs();
    const removed = [];
    if (!ttl) return removed;
    for (const [t, s] of this.sessions) {
      if (this.now() - s.lastSeen > ttl) {
        this.sessions.delete(t);
        removed.push(t);
      }
    }
    return removed;
  }

  /** Lock every session (UI). The vault stays open in memory for background tasks. */
  lockAll() {
    const tokens = [...this.sessions.keys()];
    this.sessions.clear();
    return tokens;
  }

  _setVault(vaultKey) {
    this.db.setVaultBox(new SecretBox(vaultKey, 'vault', VAULT_PREFIX));
  }

  async setup({ username, email = '', password }) {
    if (this.isEnabled()) throw httpError(409, tr('Un compte existe déjà.', 'An account already exists.'));
    const user = String(username || '').trim();
    if (!user || user.length > 80) throw httpError(400, tr('Identifiant requis (80 caractères max).', 'Username required (80 characters max).'));
    const mail = String(email || '').trim();
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw httpError(400, tr('Adresse e-mail invalide.', 'Invalid email address.'));
    const weak = checkPasswordStrength(password, user);
    if (weak) throw httpError(400, weak);

    const vaultKey = crypto.randomBytes(32);
    const recoveryCode = generateRecoveryCode();
    const pwSalt = crypto.randomBytes(16).toString('base64');
    const rcSalt = crypto.randomBytes(16).toString('base64');
    const [pwKek, rcKek] = await Promise.all([deriveKey(password, pwSalt), deriveKey(normalizeCode(recoveryCode), rcSalt)]);
    const os = this.db.secretBox;
    const now = new Date(this.now()).toISOString();

    this.db.tx(() => {
      this.db.db
        .prepare(
          `INSERT INTO local_account (id, username, email, kdf_json, password_salt, recovery_salt, vault_by_password, vault_by_recovery, auto_lock_minutes, created_at, updated_at)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, 15, ?, ?)`
        )
        .run(user, mail, JSON.stringify({ N: KDF.N, r: KDF.r, p: KDF.p }), pwSalt, rcSalt, os.encrypt(wrap(pwKek, vaultKey)), os.encrypt(wrap(rcKek, vaultKey)), now, now);
      this._setVault(vaultKey);
      this.db.migrateProviderKeysToVault();
      this.db.setSetting('accountSetup', { decided: true });
    });
    this.sessions.clear();
    return { recoveryCode, sessionToken: this._openSession('app') };
  }

  _matchesIdentifier(row, identifier) {
    const id = String(identifier || '').trim().toLowerCase();
    return id && (id === row.username.toLowerCase() || (row.email && id === row.email.toLowerCase()));
  }

  async login({ identifier, password }, { kind = 'app', deviceId = null } = {}) {
    const row = this._row();
    if (!row) throw httpError(400, tr('Aucun compte configuré.', 'No account set up.'));
    this._throttle();
    const kek = await deriveKey(password || '', row.password_salt);
    const vaultKey = this._matchesIdentifier(row, identifier) ? unwrap(kek, this.db.secretBox.decrypt(row.vault_by_password)) : null;
    if (!vaultKey) {
      this._fail();
      throw httpError(401, tr('Identifiant ou mot de passe incorrect.', 'Wrong username or password.'));
    }
    this.failures = 0;
    this.blockedUntil = 0;
    this._setVault(vaultKey);
    this.db.migrateProviderKeysToVault(); // keys saved before the account existed
    return { sessionToken: this._openSession(kind, deviceId) };
  }

  /** New password from the recovery code. A new recovery code is issued (single use). */
  async recover({ identifier, recoveryCode, newPassword }) {
    const row = this._row();
    if (!row) throw httpError(400, tr('Aucun compte configuré.', 'No account set up.'));
    this._throttle();
    const rcKek = await deriveKey(normalizeCode(recoveryCode), row.recovery_salt);
    const vaultKey = this._matchesIdentifier(row, identifier) ? unwrap(rcKek, this.db.secretBox.decrypt(row.vault_by_recovery)) : null;
    if (!vaultKey) {
      this._fail();
      throw httpError(401, tr('Identifiant ou code de secours incorrect.', 'Wrong username or recovery code.'));
    }
    const weak = checkPasswordStrength(newPassword, row.username);
    if (weak) throw httpError(400, weak);
    this.failures = 0;
    this.blockedUntil = 0;
    const fresh = await this._rewrap(vaultKey, { password: newPassword, newRecovery: true });
    this._setVault(vaultKey);
    this.sessions.clear();
    return { sessionToken: this._openSession('app'), recoveryCode: fresh };
  }

  async _verifyPassword(password) {
    const row = this._row();
    if (!row) throw httpError(400, tr('Aucun compte configuré.', 'No account set up.'));
    this._throttle();
    const vaultKey = unwrap(await deriveKey(password || '', row.password_salt), this.db.secretBox.decrypt(row.vault_by_password));
    if (!vaultKey) {
      this._fail();
      throw httpError(401, tr('Mot de passe incorrect.', 'Wrong password.'));
    }
    return vaultKey;
  }

  async _rewrap(vaultKey, { password, newRecovery }) {
    const os = this.db.secretBox;
    const pwSalt = crypto.randomBytes(16).toString('base64');
    const pwKek = await deriveKey(password, pwSalt);
    let recoveryCode = null;
    let rcSalt = null;
    let rcWrapped = null;
    if (newRecovery) {
      recoveryCode = generateRecoveryCode();
      rcSalt = crypto.randomBytes(16).toString('base64');
      rcWrapped = os.encrypt(wrap(await deriveKey(normalizeCode(recoveryCode), rcSalt), vaultKey));
    }
    const now = new Date(this.now()).toISOString();
    this.db.tx(() => {
      this.db.db
        .prepare('UPDATE local_account SET password_salt = ?, vault_by_password = ?, updated_at = ? WHERE id = 1')
        .run(pwSalt, os.encrypt(wrap(pwKek, vaultKey)), now);
      if (newRecovery) {
        this.db.db.prepare('UPDATE local_account SET recovery_salt = ?, vault_by_recovery = ? WHERE id = 1').run(rcSalt, rcWrapped);
      }
    });
    return recoveryCode;
  }

  async changePassword({ currentPassword, newPassword }) {
    const vaultKey = await this._verifyPassword(currentPassword);
    const weak = checkPasswordStrength(newPassword, this._row().username);
    if (weak) throw httpError(400, weak);
    await this._rewrap(vaultKey, { password: newPassword, newRecovery: false });
    return { ok: true };
  }

  async regenerateRecoveryCode({ password }) {
    const vaultKey = await this._verifyPassword(password);
    const recoveryCode = await this._rewrap(vaultKey, { password, newRecovery: true });
    return { recoveryCode };
  }

  setAutoLock(minutes) {
    const m = Math.max(0, Math.min(24 * 60, Math.floor(Number(minutes) || 0)));
    this.db.db.prepare('UPDATE local_account SET auto_lock_minutes = ? WHERE id = 1').run(m);
    return m;
  }

  /** Remove the lock: keys go back under the OS-protected key. Needs the password. */
  async disable({ password }) {
    const vaultKey = await this._verifyPassword(password);
    this._setVault(vaultKey);
    this.db.tx(() => {
      this.db.migrateProviderKeysToOs();
      this.db.db.prepare('DELETE FROM local_account WHERE id = 1').run();
    });
    this.db.setVaultBox(null);
    this.sessions.clear();
    return { ok: true };
  }

  /**
   * Password AND recovery code forgotten: delete the account and the API keys
   * it protected (they cannot be decrypted anymore). Conversations are kept.
   */
  resetForgotten() {
    this.db.tx(() => {
      this.db.deleteVaultProviderKeys();
      this.db.db.prepare('DELETE FROM local_account WHERE id = 1').run();
    });
    this.db.setVaultBox(null);
    this.sessions.clear();
    this.failures = 0;
    this.blockedUntil = 0;
    return { ok: true };
  }
}
