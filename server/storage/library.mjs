// Every file of OpenLab in one place, wherever it comes from: made by an answer, kept in the Library, joined by the
// user. One look, one search, one history of versions; changing a file always makes a new version, never replaces one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { change, convert, entryOf, modelOf, targets } from '../files/change.mjs';
import { columnName } from '../files/formulas.mjs';
import { extOf, look, preview, SILENT } from '../files/preview.mjs';
import { tr } from '../i18n.mjs';
import { extractDocumentText, MAX_DOC_BYTES } from '../rag/extract.mjs';

const fail = (message, status) => Object.assign(new Error(message), { status });
const MAX_INDEXED = 300_000;
const MAX_JOURNAL = 200;
const MAX_UNPACKED = 300 * 1024 * 1024;
const FAMILIES = {
  table: /^(xls[xmb]?|ods|csv|tsv)$/,
  pdf: /^pdf$/,
  document: /^(docx?|odt|rtf|md|markdown|txt|epub)$/,
  slides: /^(pptx?|odp|key)$/,
  image: /^(png|jpe?g|webp|gif|bmp|avif|ico|svg|heic|heif)$/,
  media: /^(mp3|wav|ogg|m4a|flac|opus|mp4|webm|mov|m4v|mkv|avi)$/,
  archive: /^(zip|tar|tgz|gz|7z|rar)$/,
};
export const familyOf = (name) => {
  const ext = extOf(name);
  return Object.keys(FAMILIES).find((f) => FAMILIES[f].test(ext)) || (ext && !SILENT.test(ext) ? 'code' : 'other');
};
const plain = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

export class Library {
  /**
   * @param {{db:object, kept:object, made:object, originals:object, onChange?:(ids:string[]) => void, reindex?:(f:object, text:string) => Promise<void>}} p
   *   `reindex`: the document of a project follows its file.
   */
  constructor({ db, kept, made, originals, sandbox = null, onChange = () => {}, reindex = async () => {} }) {
    Object.assign(this, { db, sql: db.db, kept, made, originals, sandbox, onChange, reindex });
  }

  /** @returns {{id:string, name:string, size:number, file:string, from:'kept'|'made'|'joined', row:object}} */
  find(id) {
    const key = String(id);
    const file = path.join(this.originals.dir, key);
    if (this.kept.has(key)) {
      const row = this.kept.get(key);
      return { id: key, name: row.name, size: row.size, file, from: 'kept', row };
    }
    if (this.made.has(key)) {
      const row = this.made.get(key);
      return { id: key, name: path.posix.basename(row.name), size: row.size, file, from: 'made', row };
    }
    const joined = this.originals.has(key) && this._joined(`"id":"${key}"`).find((a) => a.id === key);
    if (!joined) throw fail(tr('Fichier introuvable.', 'File not found.'), 404);
    return { id: key, name: joined.name, size: joined.size, file, from: 'joined', row: joined };
  }

  /** The mark of a joined file, worked out once: its bytes never change. */
  async _sum(id) {
    this.sums ??= new Map();
    if (!this.sums.has(id)) this.sums.set(id, await hashOf(path.join(this.originals.dir, id)));
    return this.sums.get(id);
  }

  /** The files the user joined to a message, when they were kept. */
  _joined(having = '"stored":true') {
    return this.sql
      .prepare(
        'SELECT id, conversation_id, attachments_json, created_at FROM messages WHERE instr(attachments_json, ?) > 0 ORDER BY created_at DESC LIMIT 2000'
      )
      .all(having)
      .flatMap((m) =>
        JSON.parse(m.attachments_json)
          .filter((a) => this.originals.has(a.id))
          .map((a) => ({
            id: a.id,
            name: a.name,
            size: a.size,
            created_at: m.created_at,
            message_id: m.id,
            owner: `chat:${m.conversation_id}`,
            version: 1,
            author: '',
            model: '',
            by_user: 1,
          }))
      );
  }

  /** Where a file comes from, in words and as something to open. */
  _origin(f) {
    const [kind, ...rest] = f.from === 'kept' ? [f.row.origin, f.row.origin_id] : f.row.owner.split(':');
    const id = rest.join(':');
    const out = {
      kind: f.from === 'joined' ? 'joined' : kind,
      id,
      title: '',
      project_id: f.row.project_id || '',
      agent_id: '',
      agent: '',
      message_id: f.row.message_id || '',
    };
    if (kind === 'chat') {
      const c = this.sql.prepare('SELECT title, project_id, agent_id, hidden FROM conversations WHERE id = ?').get(id);
      if (!c) return f.from === 'kept' ? { ...out, id: '' } : null; // a temporary chat, or a deleted one
      Object.assign(out, { title: c.title, project_id: out.project_id || c.project_id || '', agent_id: c.agent_id || '', hidden: Boolean(c.hidden) });
    } else if (kind === 'study') {
      const s = this.sql.prepare('SELECT title, project_id FROM research WHERE id = ?').get(id);
      if (!s) return f.from === 'kept' ? { ...out, id: '' } : null;
      Object.assign(out, { title: s.title, project_id: out.project_id || s.project_id || '' });
    } else if (kind === 'run') {
      const r = this.sql.prepare('SELECT title, conversation_id, project_id FROM agent_runs WHERE id = ?').get(id);
      if (r) {
        const c = this.sql.prepare('SELECT agent_id FROM conversations WHERE id = ?').get(r.conversation_id);
        Object.assign(out, {
          title: r.title,
          project_id: out.project_id || r.project_id || '',
          agent_id: c?.agent_id || '',
          conversation_id: r.conversation_id,
        });
      }
    }
    if (out.agent_id) out.agent = this.sql.prepare('SELECT name FROM agents WHERE id = ?').get(out.agent_id)?.name || '';
    if (out.project_id) out.project = this.sql.prepare('SELECT name FROM projects WHERE id = ?').get(out.project_id)?.name || '';
    return out;
  }

  _shown(f) {
    const origin = this._origin(f);
    if (!origin) return null;
    const { created_at, version = 1, author = '', model = '', by_user = 0 } = f.row;
    return {
      id: f.id,
      name: f.name,
      size: f.size,
      family: familyOf(f.name),
      from: f.from,
      version,
      author,
      model,
      by_user: Boolean(by_user),
      created_at,
      origin,
    };
  }

  /**
   * The last version of every file, the newest first.
   * @param {{q?:string, family?:string, origin?:string, project?:string, agent?:string, study?:string, author?:string, after?:string, before?:string, limit?:number}} p
   */
  async list({ q = '', family = '', origin = '', project = '', agent = '', study = '', author = '', after = '', before = '', limit = 500 } = {}) {
    const kept = this.sql
      .prepare('SELECT * FROM kept_files k WHERE NOT EXISTS (SELECT 1 FROM kept_files n WHERE n.previous_id = k.id) ORDER BY created_at DESC')
      .all();
    const copies = new Set(kept.map((k) => `${k.sha256} ${k.origin_id}`));
    const made = this.sql
      .prepare(
        `SELECT * FROM made_files m WHERE draft = 0 AND NOT EXISTS (SELECT 1 FROM made_files n WHERE n.previous_id = m.id)
         AND version = (SELECT MAX(version) FROM made_files WHERE owner = m.owner AND name = m.name) ORDER BY created_at DESC LIMIT 5000`
      )
      .all()
      // Kept in the Library as it is: the copy stands for both.
      .filter((m) => !copies.has(`${m.sha256} ${m.owner.slice(m.owner.indexOf(':') + 1)}`));
    const changed = new Set(
      this.sql
        .prepare("SELECT previous_id AS id FROM made_files WHERE previous_id != ''")
        .all()
        .map((r) => r.id)
    );
    // The same for a joined file. Its bytes are only read when a copy of that size came from the same chat.
    const sizes = new Set(kept.map((k) => `${k.size} ${k.origin_id}`));
    const joined = [];
    for (const a of this._joined()) {
      const chat = a.owner.slice(a.owner.indexOf(':') + 1);
      if (changed.has(a.id) || (sizes.has(`${a.size} ${chat}`) && copies.has(`${await this._sum(a.id)} ${chat}`))) continue;
      joined.push(a);
    }
    const all = [
      ...kept.map((row) => ({ id: row.id, name: row.name, size: row.size, from: 'kept', row })),
      ...made.map((row) => ({ id: row.id, name: path.posix.basename(row.name), size: row.size, from: 'made', row })),
      ...joined.map((row) => ({ id: row.id, name: row.name, size: row.size, from: 'joined', row })),
    ];
    const seen = new Set();
    let out = all
      .filter((f) => !seen.has(f.id) && seen.add(f.id) && this.originals.has(f.id))
      .map((f) => this._shown(f))
      .filter(Boolean)
      .filter(
        (f) =>
          (!family || f.family === family) &&
          (!origin || f.origin.kind === origin) &&
          (!project || f.origin.project_id === project) &&
          (!agent || f.origin.agent_id === agent) &&
          (!study || (f.origin.kind === 'study' && f.origin.id === study)) &&
          (!author || f.author === author) &&
          (!after || f.created_at >= after) &&
          (!before || f.created_at <= before)
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const words = plain(q).split(/\s+/).filter(Boolean).slice(0, 12);
    if (words.length) {
      const hits = [];
      for (const f of out) {
        const said = plain([f.name, f.origin.title, f.origin.agent, f.origin.project, f.author, f.model].join(' '));
        const missing = words.filter((w) => !said.includes(w));
        if (!missing.length) hits.push(f);
        else {
          const text = await this.text(f.id);
          const flat = plain(text);
          if (missing.every((w) => flat.includes(w))) hits.push({ ...f, snippet: around(text, flat, missing[0]) });
        }
        if (hits.length >= limit) break;
      }
      out = hits;
    }
    return out.slice(0, limit);
  }

  /** The words of a file, read once and written down for the next searches. */
  async text(id) {
    const known = this.sql.prepare('SELECT text FROM file_texts WHERE id = ?').get(id);
    if (known) return known.text;
    const { file, name, size } = this.find(id);
    let text = '';
    if (!SILENT.test(extOf(name)) && size <= MAX_DOC_BYTES)
      text = await fs.promises
        .readFile(file)
        .then((data) => extractDocumentText({ filename: name, data }))
        .then(
          (r) => r.text.slice(0, MAX_INDEXED),
          () => '' // a scanned page, a damaged file: found by its name
        );
    this.sql.prepare('INSERT OR REPLACE INTO file_texts (id, text) VALUES (?, ?)').run(id, text);
    return text;
  }

  /**
   * What differs between two versions of a table, cell by cell; null when it is something else, or when lines were moved.
   * @returns {Promise<{where:string, before:string, after:string}[]|null>}
   */
  async cells(id, from) {
    const [b, a] = await Promise.all([this.find(id), this.find(from)].map((f) => preview(f.file, f.name)));
    if (!a.sheets || !b.sheets || a.sheets.length !== b.sheets.length) return null;
    const out = [];
    let all = 0;
    for (const [at, s] of b.sheets.entries()) {
      const old = a.sheets[at];
      const said = (sheet, r, c) => String(sheet.shown?.[`${r},${c}`] ?? sheet.rows[r]?.[c] ?? '');
      for (let r = 0; r < Math.max(s.rows.length, old.rows.length); r++)
        for (let c = 0; c < Math.max(s.rows[r]?.length || 0, old.rows[r]?.length || 0); c++) {
          all++;
          const [before, after] = [said(old, r, c), said(s, r, c)];
          if (before !== after) out.push({ where: `${b.sheets.length > 1 ? `${s.name} ` : ''}${columnName(c)}${r + 1}`, before, after });
        }
    }
    return out.length > 200 || (out.length > 20 && out.length > all / 3) ? null : out;
  }

  async preview(id, entry = '') {
    const { file, name } = this.find(id);
    if (!entry) this.note(id, 'opened');
    return preview(file, name, { entry });
  }
  async entry(id, name) {
    return entryOf(await fs.promises.readFile(this.find(id).file), name);
  }
  async model(id) {
    const { file, name } = this.find(id);
    return modelOf(await fs.promises.readFile(file), name);
  }

  /** Every version of a file, the oldest first, whatever its name became. */
  versions(id) {
    const first = this.find(id);
    const table = first.from === 'kept' ? 'kept_files' : 'made_files';
    const rows = new Map();
    const next = [first.id];
    while (next.length && rows.size < 500) {
      const at = next.pop();
      if (rows.has(at)) continue;
      const row =
        this.sql.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(at) || (first.from !== 'kept' && this._joined(`"id":"${at}"`).find((a) => a.id === at));
      if (!row) continue;
      rows.set(at, row);
      if (row.previous_id) next.push(row.previous_id);
      for (const r of this.sql.prepare(`SELECT id FROM ${table} WHERE previous_id = ?`).all(at)) next.push(r.id);
    }
    return [...rows.values()]
      .filter((r) => this.originals.has(r.id))
      .sort((a, b) => (a.version || 1) - (b.version || 1) || a.created_at.localeCompare(b.created_at))
      .map((r) => ({
        id: r.id,
        name: path.posix.basename(r.name),
        size: r.size,
        version: r.version || 1,
        author: r.author || '',
        model: r.model || '',
        by_user: Boolean(r.by_user),
        created_at: r.created_at,
      }));
  }

  about(id) {
    const f = this.find(id);
    const { row } = f;
    return {
      ...(this._shown(f) || {
        id: f.id,
        name: f.name,
        size: f.size,
        family: familyOf(f.name),
        from: f.from,
        version: row.version || 1,
        author: row.author || '',
        model: row.model || '',
        by_user: Boolean(row.by_user),
        created_at: row.created_at,
        origin: null,
      }),
      versions: this.versions(id),
      targets: targets(f.name),
      journal: this.sql.prepare('SELECT at, action, who FROM file_journal WHERE file_id = ? ORDER BY rowid DESC LIMIT 50').all(f.id),
    };
  }

  /** What the changes would give, without writing anything. */
  async attempt(id, ops) {
    const { file, name } = this.find(id);
    const out = await change(await fs.promises.readFile(file), name, ops);
    return { name: out.name, preview: await look(out.data, out.name), model: await modelOf(out.data, out.name) };
  }

  /**
   * The changes of the user, saved as a new version: the message, the study or the project shows it from now on.
   * @returns {Promise<object>} the file as the list shows it
   */
  async edit(id, ops) {
    const f = this.find(id);
    const out = await change(await fs.promises.readFile(f.file), f.row.name, ops);
    return this._version(f, out);
  }
  /** An old version becomes the last one again, as a new version. */
  async restore(id) {
    const f = this.find(id);
    return this._version(f, { data: await fs.promises.readFile(f.file), name: f.row.name });
  }

  async _version(f, { data, name }) {
    const versions = this.versions(f.id);
    const last = versions.at(-1);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    if (sha256 === (await hashOf(path.join(this.originals.dir, last.id))) && path.posix.basename(name) === last.name) return this._shown(this.find(last.id));
    const id = crypto.randomUUID();
    await fs.promises.writeFile(path.join(this.originals.dir, id), data, { flag: 'wx' });
    const at = new Date().toISOString();
    if (f.from === 'kept') {
      const k = f.row;
      this.sql
        .prepare(
          'INSERT INTO kept_files (id, name, size, sha256, project_id, origin, origin_id, model, created_at, version, previous_id, author, by_user) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
        )
        .run(id, name, data.length, sha256, k.project_id, k.origin, k.origin_id, k.model, at, last.version + 1, last.id, k.author || '');
    } else {
      const m = f.row;
      this.sql
        .prepare(
          "INSERT INTO made_files (id, owner, message_id, name, size, sha256, version, previous_id, author, model, run_id, created_at, by_user) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1)"
        )
        .run(id, m.owner, m.message_id || '', name, data.length, sha256, last.version + 1, last.id, m.author || '', m.model || '', at);
    }
    const entry = { id, name, size: data.length, version: last.version + 1, edited: true };
    if (f.from !== 'kept') this._toBox(f, name, data);
    if (f.from === 'joined') this._join(f.row.message_id, entry);
    else for (const old of new Set([f.id, last.id])) this._swap(old, () => entry);
    this.note(id, 'changed');
    const saved = this.find(id);
    if (f.from === 'kept' && f.row.project_id) await this.reindex({ ...saved, old: f.row.name, projectId: f.row.project_id }, await this.text(id));
    this.onChange([f.id, id]);
    return this._shown(saved);
  }

  /** The programs of the same chat or study work on the changed version. */
  _toBox(f, name, data) {
    try {
      this.sandbox?.put(f.row.owner, f.from === 'joined' || !f.row.run_id ? `entrees/${path.posix.basename(name)}` : name, data);
    } catch (err) {
      console.warn('[Fichiers]', name, err.message);
    }
  }

  /**
   * An archive opened in the folder of the sandbox of its chat or its study, and nowhere else.
   * @returns {Promise<{folder:string, files:number, left:string[]}>} `left`: names that lead outside, or too large
   */
  async unpack(id) {
    const f = this.find(id);
    const owner = f.from === 'kept' ? `${f.row.origin}:${f.row.origin_id}` : f.row.owner;
    if (!this.sandbox?.available() || !/^(chat|study|run):./.test(owner))
      throw fail(tr('Pas de bac à sable pour ce fichier.', 'No sandbox for this file.'), 409);
    const { kind, files } = await this.preview(id);
    if (kind !== 'list' || extOf(f.name) !== 'zip') throw fail(tr('Cette archive ne s’ouvre pas ici.', 'This archive cannot be opened here.'), 415);
    const folder = `entrees/${f.name.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]/g, '_')}`;
    const data = await fs.promises.readFile(f.file);
    const left = [];
    let room = MAX_UNPACKED;
    let n = 0;
    for (const e of files) {
      // Its announced size can lie: what comes out is measured too.
      const bytes = e.size <= room ? await entryOf(data, e.name).catch(() => null) : null;
      if (bytes && bytes.length <= room && this.sandbox.put(owner, `${folder}/${e.name}`, bytes, { make: true })) {
        room -= bytes.length;
        n++;
      } else left.push(e.name);
    }
    this.note(id, 'unpacked');
    return { folder, files: n, left };
  }

  /** The changed copy of a joined file goes under the message that brought it. */
  _join(messageId, entry) {
    const m = this.sql.prepare('SELECT meta_json FROM messages WHERE id = ?').get(messageId);
    if (!m) return;
    const meta = JSON.parse(m.meta_json || '{}') || {};
    const files = (meta.files || []).filter((f) => f.name !== entry.name);
    this.sql.prepare('UPDATE messages SET meta_json = ? WHERE id = ?').run(JSON.stringify({ ...meta, files: [...files, entry] }), messageId);
  }
  /** What a message or a study says of a file, put right everywhere it is written. `to` gives null: it is gone. */
  _swap(id, to) {
    const walk = (v) => {
      if (Array.isArray(v)) return v.flatMap((x) => (x?.id === id && x.name ? (to(x) ? [to(x)] : []) : [walk(x)]));
      return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
    };
    for (const [table, column] of [
      ['messages', 'meta_json'],
      ['research_events', 'data_json'],
      ['research', 'report_json'],
    ])
      for (const r of this.sql.prepare(`SELECT rowid AS n, ${column} AS json FROM ${table} WHERE instr(${column}, ?) > 0`).all(id))
        this.sql.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`).run(JSON.stringify(walk(JSON.parse(r.json))), r.n);
  }

  /** @returns {Promise<{data:Buffer, name:string}>} */
  async export(id, to, { sheet = 0 } = {}) {
    const { file, name } = this.find(id);
    const out = await convert(await fs.promises.readFile(file), name, to, {
      sheet,
      readText: async (data, filename) => (await extractDocumentText({ filename, data })).text,
    });
    this.note(id, 'exported', to);
    return out;
  }

  /** Gone with all its versions; the message or the study that showed it no longer does. */
  remove(id) {
    const ids = this.versions(id).map((v) => v.id);
    const { from, row } = this.find(id);
    if (from === 'kept') this.sql.prepare(`DELETE FROM kept_files WHERE id IN (${ids.map(() => '?').join()})`).run(...ids);
    else {
      this.sql.prepare(`DELETE FROM made_files WHERE id IN (${ids.map(() => '?').join()})`).run(...ids);
      for (const x of ids) this._swap(x, () => null);
    }
    this.sql.prepare(`DELETE FROM file_texts WHERE id IN (${ids.map(() => '?').join()})`).run(...ids);
    this.originals.remove(ids, () => false);
    this.note(id, 'deleted');
    this.onChange(ids);
    return { from, projectId: row.project_id || '', name: row.name };
  }

  /** Who did what with a file: never what it holds. */
  note(id, action, who = '') {
    const last = this.sql.prepare('SELECT rowid AS n, at, action, who FROM file_journal WHERE file_id = ? ORDER BY rowid DESC LIMIT 1').get(id);
    const at = new Date().toISOString();
    // Opened again within the hour: the same visit.
    if (last?.action === action && last.who === who && Date.now() - Date.parse(last.at) < 3600_000) return;
    this.sql.prepare('INSERT INTO file_journal (file_id, at, action, who) VALUES (?, ?, ?, ?)').run(id, at, action, who);
    this.sql
      .prepare('DELETE FROM file_journal WHERE file_id = ? AND rowid NOT IN (SELECT rowid FROM file_journal WHERE file_id = ? ORDER BY rowid DESC LIMIT ?)')
      .run(id, id, MAX_JOURNAL);
  }

  /** What the user changed in a chat since the last answer, for the model to know it. */
  async changedSince(conversationId, since) {
    const rows = this.sql
      .prepare(
        'SELECT * FROM made_files m WHERE owner = ? AND by_user = 1 AND created_at > ? AND NOT EXISTS (SELECT 1 FROM made_files n WHERE n.previous_id = m.id) ORDER BY created_at'
      )
      .all(`chat:${conversationId}`, since)
      .filter((r) => this.originals.has(r.id));
    return Promise.all(rows.map(async (r) => ({ id: r.id, name: r.name, version: r.version, text: await this.text(r.id) })));
  }

  /** What no longer has a file behind it. */
  sweep() {
    for (const table of ['file_texts', 'file_journal']) {
      const key = table === 'file_texts' ? 'id' : 'file_id';
      for (const { id } of this.sql.prepare(`SELECT DISTINCT ${key} AS id FROM ${table}`).all())
        if (!this.originals.has(id)) this.sql.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(id);
    }
  }
}

async function hashOf(file) {
  const hash = crypto.createHash('sha256');
  for await (const part of fs.createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}
/** A few words around the first one found. */
function around(text, flat, word) {
  // Accents removed, a text can be shorter: the place is looked for in the text itself, near.
  const at = flat.length === text.length ? flat.indexOf(word) : Math.floor((flat.indexOf(word) / flat.length) * text.length);
  const from = Math.max(0, at - 50);
  return `${from ? '…' : ''}${text
    .slice(from, from + 160)
    .replace(/[\s|]+/g, ' ')
    .trim()}…`;
}
