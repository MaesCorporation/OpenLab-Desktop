// Files the user chose to keep: what a program made in its box, copied next to the database, with where it comes from.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../i18n.mjs';

export class KeptFiles {
  constructor({ db, originals, onChange = () => {} }) {
    Object.assign(this, { sql: db.db, originals, onChange });
  }

  list() {
    return this.sql.prepare('SELECT * FROM kept_files ORDER BY created_at DESC').all();
  }
  has(id) {
    return Boolean(this.sql.prepare('SELECT 1 FROM kept_files WHERE id = ?').get(id));
  }
  get(id) {
    const f = this.sql.prepare('SELECT * FROM kept_files WHERE id = ?').get(String(id));
    if (!f || !this.originals.has(f.id)) throw Object.assign(new Error(tr('Fichier introuvable.', 'File not found.')), { status: 404 });
    return f;
  }

  /** A copy: the box can be emptied afterwards. The same content kept twice from the same place is one file. */
  async keep(file, { name, origin, originId = '', projectId = '', model = '' }) {
    const id = crypto.randomUUID();
    const hash = crypto.createHash('sha256');
    for await (const part of fs.createReadStream(file)) hash.update(part);
    const sha256 = hash.digest('hex');
    const same = this.sql
      .prepare('SELECT * FROM kept_files WHERE sha256 = ? AND name = ? AND origin_id = ? AND project_id = ?')
      .get(sha256, name, originId, projectId);
    if (same && this.originals.has(same.id)) return same;
    fs.mkdirSync(this.originals.dir, { recursive: true });
    const to = path.join(this.originals.dir, id);
    await fs.promises.copyFile(file, to, fs.constants.COPYFILE_EXCL);
    this.sql
      .prepare('INSERT INTO kept_files (id, name, size, sha256, project_id, origin, origin_id, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, fs.statSync(to).size, sha256, projectId, origin, originId, model, new Date().toISOString());
    this.onChange();
    return this.get(id);
  }

  remove(id) {
    const f = this.get(id);
    this.sql.prepare('DELETE FROM kept_files WHERE id = ?').run(f.id);
    this.originals.remove([f.id], () => false);
    this.onChange();
  }
}
