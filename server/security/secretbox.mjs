// Encryption at rest for provider API keys (AES-256-GCM).
//
// The 32-byte data key comes from Electron's main process, where it is itself
// protected by `safeStorage` (DPAPI on Windows, Keychain on macOS,
// libsecret/kwallet on Linux). When OpenLab runs without Electron (dev
// server), a key file in the data directory is used and the protection level
// is reported as "file".

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** enc:v1 = OS-protected key; enc:v2 = password vault (local account). */
export const OS_PREFIX = 'enc:v1:';
export const VAULT_PREFIX = 'enc:v2:';

export class SecretBox {
  /** @param {Buffer|null} key  @param {'os'|'weak'|'file'|'vault'} protection  @param {string} [prefix] */
  constructor(key, protection, prefix = OS_PREFIX) {
    this.key = key;
    this.protection = protection;
    this.prefix = prefix;
  }

  static fromHex(hex, protection) {
    const key = Buffer.from(hex, 'hex');
    if (key.length !== 32) throw new Error('Clé de chiffrement invalide');
    return new SecretBox(key, protection);
  }

  /** Dev/standalone fallback: key stored next to the database (0600). */
  static fromKeyFile(dataDir) {
    const file = path.join(dataDir, 'local.key');
    let hex;
    try {
      hex = fs.readFileSync(file, 'utf-8').trim();
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      hex = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(file, hex, { mode: 0o600, flag: 'wx' });
    }
    return SecretBox.fromHex(hex, 'file');
  }

  isEncrypted(value) {
    return typeof value === 'string' && value.startsWith(this.prefix);
  }

  encrypt(plain) {
    if (!plain) return '';
    if (this.isEncrypted(plain)) return plain;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([cipher.update(String(plain), 'utf-8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return this.prefix + Buffer.concat([iv, tag, enc]).toString('base64');
  }

  /** Returns '' when the value cannot be decrypted (key changed) instead of throwing. */
  decrypt(value) {
    if (!value) return '';
    if (!this.isEncrypted(value)) return value;
    try {
      const raw = Buffer.from(value.slice(this.prefix.length), 'base64');
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const data = raw.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf-8');
    } catch {
      return '';
    }
  }
}

/** `sk-or-v1-abcdef…` → `sk-o…cdef`. Never returns more than 8 characters of the secret. */
export function maskSecret(value) {
  if (!value) return '';
  const v = String(value);
  if (v.length <= 8) return '••••';
  return `${v.slice(0, 4)}…${v.slice(-4)}`;
}
