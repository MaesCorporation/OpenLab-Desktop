// The files an answer made: copied when it ends, so that the message keeps them whatever happens to the box. A file
// made again under the same name is a new version, joined to the new message; the old one stays with the old message.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { figuresOf } from '../files/total.mjs';
import { hollow } from '../files/write.mjs';
import { tr } from '../i18n.mjs';

const MAX_FILES = 100;
const MAX_BYTES = 100 * 1024 * 1024;
const PICTURES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };
const shown = ({ id, name, size, version, thin }) => ({ id, name, size, version, ...(thin ? { thin } : {}) });
/** What a program writes on its way: never the document somebody asked for, unless the answer names it. */
const WORK = /\.(txt|json|jsonl|log|py|js|mjs|cjs|ts|css|html?|sh|ps1|tmp|bak)$/i;
const WORDS = /\.(txt|md|csv|tsv|json|html?)$/i;

export class MadeFiles {
  /** @param {{db:object, originals:object, sandbox:object}} p */
  constructor({ db, originals, sandbox }) {
    Object.assign(this, { sql: db.db, originals, sandbox });
    this.waiting = new Map(); // owner → files given by a server, until the answer ends
  }

  has(id) {
    return Boolean(this.sql.prepare('SELECT 1 FROM made_files WHERE id = ?').get(id));
  }
  get(id) {
    const f = this.sql.prepare('SELECT * FROM made_files WHERE id = ?').get(String(id));
    if (!f || !this.originals.has(f.id)) throw Object.assign(new Error(tr('Fichier introuvable.', 'File not found.')), { status: 404 });
    return f;
  }
  path(id) {
    return path.join(this.originals.dir, this.get(id).id);
  }
  /** The last version of each file of this place. */
  last(owner) {
    return this.sql
      .prepare(
        'SELECT * FROM made_files m WHERE owner = ? AND version = (SELECT MAX(version) FROM made_files WHERE owner = m.owner AND name = m.name) ORDER BY created_at'
      )
      .all(owner)
      .filter((f) => this.originals.has(f.id));
  }

  /** Those no program made: a program of the same place finds them with the files the user joined. */
  written(owner) {
    const now = (this.waiting.get(owner) || []).flatMap((f) => {
      try {
        return [{ name: f.name, data: f.data || fs.readFileSync(f.file) }];
      } catch {
        return []; // deleted since
      }
    });
    const names = new Set(now.map((f) => f.name));
    const before = this.last(owner).filter((f) => !f.run_id && !names.has(f.name));
    return [...now, ...before.map((f) => ({ name: f.name, data: fs.readFileSync(path.join(this.originals.dir, f.id)) }))].map(({ name, data }) => ({
      name,
      data,
    }));
  }

  /** Everything this answer made up to now, in its order. */
  async sofar(owner, since) {
    const out = [];
    for (const f of this._made(owner, since))
      try {
        out.push({ name: f.name, data: f.data || (await fs.promises.readFile(f.file)) });
      } catch {
        // deleted since
      }
    return out;
  }

  /** What the tables of an answer hold, to know its figures again in its words. */
  async figures(files) {
    const out = [];
    for (const f of files.filter((x) => /\.(csv|tsv|xlsx)$/i.test(x.name) && x.size < 2_000_000).slice(0, 10))
      try {
        out.push({ name: f.name, data: await fs.promises.readFile(this.path(f.id)) });
      } catch {
        // deleted since
      }
    return figuresOf(out);
  }

  /** Everything the programs and the other tools made since then, in the order it was made: of one name, the last is the good one. */
  _made(owner, since, by = '') {
    const out = (this.waiting.get(owner) || []).filter((f) => !by || f.author === by);
    for (const run of this.sql
      .prepare('SELECT id, box_id, files_json, author, model, started_at FROM sandbox_runs WHERE owner = ? AND started_at >= ? ORDER BY started_at')
      .all(owner, since))
      if (!by || run.author === by)
        for (const f of JSON.parse(run.files_json || '[]'))
          try {
            out.push({ name: f.name, file: this.sandbox.file(run.box_id, f.name), runId: run.id, author: run.author, model: run.model, at: run.started_at });
          } catch {
            // deleted by a later program, or too large: its card says it
          }
    return out.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
  }

  /** What a tool outside the box of the program gave: a file on the disk, or its bytes. */
  note(owner, file) {
    const list = this.waiting.get(owner) || [];
    if (list.length < MAX_FILES) list.push({ ...file, at: new Date().toISOString() });
    this.waiting.set(owner, list);
  }
  /** The pictures and documents in the answer of an MCP tool. */
  noteResult(owner, result, by) {
    const out = [];
    (Array.isArray(result?.content) ? result.content : []).forEach((c, i) => {
      const r = c?.type === 'resource' ? c.resource : c;
      const data = c?.type === 'image' ? c.data : r?.blob;
      if (typeof data !== 'string' || data.length > MAX_BYTES * 1.4) return;
      const given = path.basename(String(r?.uri || '').split(/[?#]/)[0]);
      const ext = PICTURES[r?.mimeType];
      const name = /\.\w{1,5}$/.test(given) ? decodeURIComponent(given) : ext ? `image-${i + 1}.${ext}` : '';
      if (name) out.push({ name, data: Buffer.from(data, 'base64') });
    });
    out.forEach((f) => this.note(owner, { ...f, author: by }));
    return out;
  }

  /**
   * At the end of an answer: every file its programs made or changed since `since`, as it is now.
   * @param {{owner:string, since:string, messageId?:string, author?:string, model?:string, text?:string}} p
   *   `by`: only the files of this one, when several work in the same box.
   *   `text`: the answer; a file made before that it names again is joined again, as it was.
   */
  async collect({ owner, since, messageId = '', by = '', author = '', model = '', text = '' }) {
    const found = new Map(this._made(owner, since, by).map((f) => [f.name, f]));
    const waiting = this.waiting.get(owner) || [];
    this.waiting.set(owner, by ? waiting.filter((f) => f.author !== by) : []);
    const before = new Map(this.last(owner).map((f) => [f.name, f]));
    const out = [];
    for (const [name, f] of [...found].slice(0, MAX_FILES)) {
      try {
        // Words in place of a content, written by a program: this is not the file that was asked for.
        if (WORDS.test(name) && hollow((f.data || (await fs.promises.readFile(f.file))).subarray(0, 8000).toString('utf8'))) continue;
        const made = await this._copy(name, f, { owner, messageId, author: f.author || author, model: f.model || model, before: before.get(name) });
        out.push(f.thin ? { ...made, thin: true } : made);
      } catch (err) {
        console.warn('[Fichiers]', name, err.message);
      }
    }
    for (const [name, f] of before) if (!found.has(name) && out.length < MAX_FILES && text.includes(path.posix.basename(name))) out.push(f);
    // The answer names some of them: another try of the same kind, or a piece of its work, is a draft, shown apart. A
    // picture or a document that it forgot to name is not: it stays in sight.
    const ext = (f) => path.extname(f.name).toLowerCase();
    const named = out.filter((f) => text.includes(path.posix.basename(f.name)));
    const kinds = new Set(named.map(ext));
    const draft = (f) => named.length > 0 && !named.includes(f) && (kinds.has(ext(f)) || WORK.test(f.name) || !ext(f));
    for (const f of out) if (Boolean(f.draft) !== draft(f)) this.sql.prepare('UPDATE made_files SET draft = ? WHERE id = ?').run(Number(draft(f)), f.id);
    return [...named, ...out.filter((f) => !named.includes(f) && !draft(f)), ...out.filter(draft)].map((f) => ({ ...shown(f), ...(draft(f) ? { draft: true } : {}) }));
  }

  async _copy(name, f, { owner, messageId, author, model, before }) {
    const data = f.data || (await fs.promises.readFile(f.file));
    if (data.length > MAX_BYTES) throw new Error('too large');
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    // Written again, exactly the same: it is the same version.
    if (before?.sha256 === sha256) return before;
    const id = crypto.randomUUID();
    fs.mkdirSync(this.originals.dir, { recursive: true });
    await fs.promises.writeFile(path.join(this.originals.dir, id), data, { flag: 'wx' });
    this.sql
      .prepare(
        'INSERT INTO made_files (id, owner, message_id, name, size, sha256, version, previous_id, author, model, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        id,
        owner,
        messageId,
        name,
        data.length,
        sha256,
        (before?.version || 0) + 1,
        before?.id || '',
        author,
        model,
        f.runId || '',
        new Date().toISOString()
      );
    return this.sql.prepare('SELECT * FROM made_files WHERE id = ?').get(id);
  }

  /** A deleted chat or study takes its files with it; what the user kept is a copy of its own. */
  sweep() {
    this.sql.exec(`DELETE FROM made_files WHERE
      (owner LIKE 'chat:%' AND NOT EXISTS (SELECT 1 FROM messages WHERE id = made_files.message_id) AND NOT EXISTS (SELECT 1 FROM messages WHERE instr(meta_json, made_files.id) > 0))
      OR (owner LIKE 'study:%' AND NOT EXISTS (SELECT 1 FROM research WHERE id = substr(made_files.owner, 7)))`);
  }
}
