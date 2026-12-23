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
// - "Stay unlocked on this computer" (chosen by the user) keeps the vault key
//   sealed by the system, see keeper.mjs. Sensitive actions still ask who is
//   there: the password, or the check of the system, less than 5 minutes ago.
//
// Limit (by design of option A): conversations themselves stay readable on disk.

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { SessionKeeper } from './keeper.mjs';
import { SecretBox, VAULT_PREFIX } from './secretbox.mjs';
import { safeEqual } from './auth.mjs';

import { tr } from '../i18n.mjs';
const scrypt = promisify(crypto.scrypt);
// ~64 MiB, ~0.1–0.3 s per derivation: slow for offline guessing, fine for a login.
const KDF = { N: 2 ** 16, r: 8, p: 1, keylen: 32, maxmem: 160 * 1024 * 1024 };

export const MIN_PASSWORD_LENGTH = 8;
/** How long an answer to "is it you?" is enough for the next sensitive actions. */
const FRESH_MS = 5 * 60_000;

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
  /** @param {{ verifyUser?: ((op: 'check'|'ask') => Promise<boolean>)|null }} opts  the check of the system: fingerprint, face, PIN */
  constructor(db, { now = () => Date.now(), verifyUser = null } = {}) {
    this.db = db;
    this.now = now;
    this.verifyUser = verifyUser;
    this.keeper = new SessionKeeper(db, { now });
    this.systemCheck = false;
    if (this.isEnabled()) this._lookForCheck();
    this.sessions = new Map(); // token -> { lastSeen, kind, deviceId, confirmedAt }
    this.failures = 0;
    this.blockedUntil = 0;
  }

  /** Does this computer have a fingerprint, a face or a PIN to offer? Looked at once. */
  _lookForCheck() {
    if (!this.verifyUser || !this.keeper.available || this._looked) return;
    this._looked = true;
    Promise.resolve(this.verifyUser('check')).then(
      (ok) => (this.systemCheck = Boolean(ok)),
      () => {}
    );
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
      stayOpen: Boolean(row?.stay_open),
      lockOnSleep: Boolean(row?.on_sleep),
      systemUnlock: Boolean(row?.system_unlock) && this.systemCheck,
      /** What this computer can do: keep the session, check who is there. */
      canStay: this.keeper.available,
      canCheck: this.systemCheck && this.keeper.available,
      canResume: Boolean(row) && Boolean(this._kept(row)),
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

  /** What happened to the lock, never with what. */
  log(event, by = '') {
    this.db.db.prepare('INSERT INTO account_log (at, event, by_what) VALUES (?, ?, ?)').run(new Date(this.now()).toISOString(), event, by);
    this.db.db.prepare('DELETE FROM account_log WHERE id <= (SELECT MAX(id) FROM account_log) - 300').run();
  }

  journal(limit = 50) {
    return this.db.db.prepare('SELECT at, event, by_what AS by FROM account_log ORDER BY id DESC LIMIT ?').all(limit);
  }

  _openSession(kind = 'app', deviceId = null, confirmed = false) {
    const token = crypto.randomBytes(32).toString('base64url');
    this.sessions.set(token, { lastSeen: this.now(), kind, deviceId, confirmedAt: confirmed ? this.now() : 0 });
    return token;
  }

  _session(token) {
    if (!token || typeof token !== 'string') return null;
    for (const [t, s] of this.sessions) if (safeEqual(t, token)) return s;
    return null;
  }

  // --- Staying unlocked on this computer ---

  /** The kept session, when it can be opened again without asking anything. */
  _kept(row) {
    if (!row.stay_open) return null;
    const e = this.keeper.load(row.password_salt);
    if (!e?.open) return null;
    const ttl = this.autoLockMs();
    const idle = this.now() - e.at;
    // A clock set back would make the delay endless.
    return ttl && (idle > ttl || idle < -60_000) ? null : e;
  }

  /** At the start of OpenLab: the vault is open for the scheduled work, the window asks for its session. */
  wake() {
    const row = this._row();
    if (!row) return false;
    const kept = this._kept(row);
    if (kept) this._setVault(kept.key);
    else if (this.keeper.load(row.password_salt)) this._closed('idle');
    return Boolean(kept);
  }

  resume() {
    const row = this._row();
    const kept = row && this._kept(row);
    if (!kept) throw httpError(401, tr('Mot de passe demandé.', 'Password required.'));
    this._setVault(kept.key);
    this.log('unlocked', 'kept');
    return { sessionToken: this._openSession('app') };
  }

  _ask() {
    return this.verifyUser('ask', tr('OpenLab : confirmez que c’est vous.', 'OpenLab: confirm that it is you.'));
  }

  /** The check of the system instead of the password, only where the user turned it on. */
  async systemUnlock() {
    const row = this._row();
    const kept = row?.system_unlock && this.systemCheck ? this.keeper.load(row.password_salt) : null;
    if (!kept) throw httpError(409, tr('Mot de passe demandé.', 'Password required.'));
    if (!(await this._ask())) {
      this.log('refused', 'system');
      throw httpError(401, tr('Non reconnu. Utilisez votre mot de passe.', 'Not recognised. Use your password.'));
    }
    this._setVault(kept.key);
    this._keep(true);
    this.log('unlocked', 'system');
    return { sessionToken: this._openSession('app', null, true) };
  }

  /** Writes or erases the sealed copy, as the settings say. */
  _keep(open) {
    const row = this._row();
    const stays = open && Boolean(row?.stay_open);
    if (row && this._vaultKey && (stays || row.system_unlock)) this.keeper.save(this._vaultKey, row.password_salt, stays);
    else this.keeper.forget();
  }

  /** After a lock: nothing opens by itself any more. */
  _closed(why) {
    const row = this._row();
    const e = row?.system_unlock ? this.keeper.load(row.password_salt) : null;
    if (e) this.keeper.save(e.key, row.password_salt, false);
    else this.keeper.forget();
    if (row) this.log('locked', why);
  }

  /** The computer goes to sleep, is locked, or its session ends. */
  systemLocked() {
    return this._row()?.on_sleep ? this.lockAll('system') : [];
  }

  /** Sensitive action: someone proved who they are a moment ago. */
  isFresh(token) {
    if (!this.isEnabled()) return true;
    const s = this._session(token);
    return Boolean(s?.confirmedAt) && this.now() - s.confirmedAt < FRESH_MS;
  }

  async confirm(token, { password = '', system = false }) {
    const s = this._session(token);
    if (!s) throw httpError(423, tr('OpenLab est verrouillé.', 'OpenLab is locked.'));
    if (system) {
      if (!this._row()?.system_unlock || !this.systemCheck || !(await this._ask()))
        throw httpError(401, tr('Non reconnu. Utilisez votre mot de passe.', 'Not recognised. Use your password.'));
    } else await this._verifyPassword(password);
    s.confirmedAt = this.now();
    this.log('confirmed', system ? 'system' : 'password');
    return { ok: true };
  }

  isSessionValid(token, { touch = true } = {}) {
    if (!this.isEnabled()) return true;
    if (!token || typeof token !== 'string') return false;
    const entry = this._session(token);
    if (!entry) return false;
    const ttl = this.autoLockMs();
    if (ttl && this.now() - entry.lastSeen > ttl) {
      this.sessions.delete(token);
      this._closed('idle');
      return false;
    }
    if (touch) {
      entry.lastSeen = this.now();
      if (entry.kind === 'app' && this._row().stay_open) this.keeper.touch(this._row().password_salt);
    }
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
    if (removed.length && !this.sessions.size) this._closed('idle');
    return removed;
  }

  /** Lock every session (UI). The vault stays open in memory for background tasks. */
  lockAll(why = 'user') {
    const tokens = [...this.sessions.keys()];
    this.sessions.clear();
    this._closed(why);
    return tokens;
  }

  _setVault(vaultKey) {
    this._vaultKey = vaultKey;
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
    this.log('created');
    this._lookForCheck();
    return { recoveryCode, sessionToken: this._openSession('app', null, true) };
  }

  _matchesIdentifier(row, identifier) {
    const id = String(identifier || '').trim().toLowerCase();
    return id && (id === row.username.toLowerCase() || (row.email && id === row.email.toLowerCase()));
  }

  /** @param {{stay?: boolean, autoLockMinutes?: number}} body  said on the lock screen; left out, nothing changes */
  async login({ identifier, password, stay, autoLockMinutes }, { kind = 'app', deviceId = null } = {}) {
    const row = this._row();
    if (!row) throw httpError(400, tr('Aucun compte configuré.', 'No account set up.'));
    this._throttle();
    const kek = await deriveKey(password || '', row.password_salt);
    const vaultKey = this._matchesIdentifier(row, identifier) ? unwrap(kek, this.db.secretBox.decrypt(row.vault_by_password)) : null;
    if (!vaultKey) {
      this._fail();
      this.log('refused', 'password');
      throw httpError(401, tr('Identifiant ou mot de passe incorrect.', 'Wrong username or password.'));
    }
    this.failures = 0;
    this.blockedUntil = 0;
    this._setVault(vaultKey);
    this.db.migrateProviderKeysToVault(); // keys saved before the account existed
    if (kind === 'app') {
      if (typeof stay === 'boolean') this._set({ stay_open: stay && this.keeper.available });
      if (stay && this.keeper.available && autoLockMinutes !== undefined) this.setAutoLock(autoLockMinutes);
      this._keep(true);
    }
    this.log('unlocked', kind === 'app' ? 'password' : 'device');
    return { sessionToken: this._openSession(kind, deviceId, true) };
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
    this._keep(true);
    this.log('unlocked', 'recovery');
    return { sessionToken: this._openSession('app', null, true), recoveryCode: fresh };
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
    this._setVault(vaultKey);
    this._keep(true);
    this.log('password');
    return { ok: true };
  }

  async regenerateRecoveryCode({ password }) {
    const vaultKey = await this._verifyPassword(password);
    const recoveryCode = await this._rewrap(vaultKey, { password, newRecovery: true });
    this._setVault(vaultKey);
    this._keep(true);
    this.log('recovery');
    return { recoveryCode };
  }

  _set(patch) {
    for (const [k, v] of Object.entries(patch)) this.db.db.prepare(`UPDATE local_account SET ${k} = ? WHERE id = 1`).run(v ? 1 : 0);
  }

  /** The settings of the lock. What this computer cannot do is refused, not ignored. */
  setLock({ autoLockMinutes, stayOpen, lockOnSleep, systemUnlock }) {
    if (!this.isEnabled()) throw httpError(400, tr('Aucun compte configuré.', 'No account set up.'));
    if (stayOpen && !this.keeper.available)
      throw httpError(
        409,
        tr('Le coffre de ce système n’est pas disponible : le mot de passe reste demandé à chaque démarrage.', 'The vault of this system is not available: the password is still asked at each start.')
      );
    if (systemUnlock && !(this.systemCheck && this.keeper.available))
      throw httpError(409, tr('Cet ordinateur ne propose ni empreinte, ni visage, ni code PIN à OpenLab.', 'This computer offers OpenLab no fingerprint, face or PIN.'));
    if (autoLockMinutes !== undefined) this.setAutoLock(autoLockMinutes);
    if (stayOpen !== undefined) this._set({ stay_open: stayOpen });
    if (lockOnSleep !== undefined) this._set({ on_sleep: lockOnSleep });
    if (systemUnlock !== undefined) this._set({ system_unlock: systemUnlock });
    this._keep(true);
    this.log('settings');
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
    this._vaultKey = null;
    this.keeper.forget();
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
    this._vaultKey = null;
    this.keeper.forget();
    this.sessions.clear();
    this.failures = 0;
    this.blockedUntil = 0;
    return { ok: true };
  }
}
