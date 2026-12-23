// "Stay unlocked on this computer": the vault key, sealed by the key that the system protects (DPAPI, Keychain, libsecret).
//
// - Never the password, and nothing readable: without the user's session on this computer, the file is noise.
// - A file of its own, outside the database: a backup or an export never carries it, and locking deletes it.
// - Tied to the password: a new password makes it useless.
// - Without a real protection of the system it is refused: the password is asked at each start.

import fs from 'node:fs';
import path from 'node:path';

const TOUCH_MS = 30_000;

export class SessionKeeper {
  constructor(db, { now = () => Date.now() } = {}) {
    this.box = db.secretBox;
    this.file = path.join(db.dataDir || '.', 'session.keep');
    this.available = db.secretBox?.protection === 'os' && Boolean(db.dataDir);
    this.now = now;
    this.last = 0;
  }

  /** @param {boolean} open  false: only the check of the system can open it */
  save(vaultKey, stamp, open) {
    if (!this.available) return false;
    this._write({ key: vaultKey.toString('base64'), stamp, open, at: this.now() });
    return true;
  }

  _write(entry) {
    const next = `${this.file}.new`;
    fs.writeFileSync(next, this.box.encrypt(JSON.stringify(entry)), { mode: 0o600 });
    fs.renameSync(next, this.file);
    this.last = entry.at;
  }

  /** @returns {{key: Buffer, open: boolean, at: number}|null} */
  load(stamp) {
    if (!this.available) return null;
    try {
      const sealed = fs.readFileSync(this.file, 'utf-8');
      if (!this.box.isEncrypted(sealed)) return null;
      const e = JSON.parse(this.box.decrypt(sealed));
      const key = Buffer.from(e.key, 'base64');
      return e.stamp === stamp && key.length === 32 ? { key, open: e.open === true, at: Number(e.at) || 0 } : null;
    } catch {
      return null;
    }
  }

  /** The user is here: the delay starts again from now. */
  touch(stamp) {
    if (this.now() - this.last < TOUCH_MS) return;
    const e = this.load(stamp);
    if (e?.open) this._write({ key: e.key.toString('base64'), stamp, open: true, at: this.now() });
    this.last = this.now();
  }

  forget() {
    for (const f of [this.file, `${this.file}.new`]) fs.rmSync(f, { force: true });
  }
}
