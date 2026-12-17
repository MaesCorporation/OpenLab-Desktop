// Brings in the official export of ChatGPT or Claude. The file is read here and nowhere else: it is never
// sent, and it is erased once the import is done, given up, or forgotten.
//
// Nothing is written before the user saw what the file holds and chose. Each thing that comes in is written
// down with its origin, so that a newer export only adds what is new, and an import can be undone as a whole.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cleanAttachments, MAX_ATTACHMENTS } from '../ai/attachments.mjs';
import { detectKind, extractDocumentText } from '../rag/extract.mjs';
import { tr } from '../i18n.mjs';
import { CONVERSATIONS, MEMORIES, PROJECTS, fileId, readConversation, readMemories, readProject, sourceOf } from './formats.mjs';
import { objectsOf, ZipFile } from './zip.mjs';

const MAX_FILE = 8 * 1024 ** 3;
const MAX_JSON = 4 * 1024 ** 3;
const MAX_PICTURE = 8 * 1024 * 1024;
const MAX_DOCUMENT = 20 * 1024 * 1024;
const PREVIEW_MS = 60 * 60_000;
const PICTURES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const NAMES = { chatgpt: 'ChatGPT', claude: 'Claude' };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const iso = () => new Date().toISOString();
const breathe = () => new Promise((r) => setImmediate(r));
/** The same message of the same chat always gets the same name here: that is how a newer export is compared. */
const messageId = (conv, m) => `imp-${crypto.createHash('sha256').update(`${conv}\n${m}`).digest('hex').slice(0, 32)}`;
const isPicture = (b) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.toString('latin1', 0, 4) === 'GIF8' ? 'image/gif' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '');

export class Imports {
  constructor({ db, rag, memory, onChange = () => {}, onProgress = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, rag, memory, onChange, onProgress });
    this.dir = path.join(db.dataDir, 'imports');
    this.previews = new Map();
    this.busy = false;
    // Left by a program that stopped in the middle.
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  discard(token) {
    const p = this.previews.get(String(token));
    this.previews.delete(String(token));
    if (p) fs.rmSync(p.file, { force: true });
  }
  close() {
    for (const t of this.previews.keys()) this.discard(t);
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  // --- Reading -------------------------------------------------------------------------------------

  /** Writes the body of the request apart, then reads what it holds. */
  async receive(req, filename) {
    for (const [t, p] of this.previews) if (p.expires < Date.now()) this.discard(t);
    fs.mkdirSync(this.dir, { recursive: true });
    const token = crypto.randomBytes(16).toString('hex');
    const file = path.join(this.dir, `${token}.part`);
    let size = 0;
    try {
      await pipeline(
        req,
        new Transform({
          transform: (chunk, _enc, done) => {
            size += chunk.length;
            done(size > MAX_FILE ? fail(tr('Fichier trop lourd (8 Go au maximum).', 'File too large (8 GB at most).'), 413) : null, chunk);
          },
        }),
        fs.createWriteStream(file, { flags: 'wx' })
      );
      if (!size) throw fail(tr('Fichier vide.', 'Empty file.'));
      const shown = await this._preview(file);
      this.previews.set(token, { file, filename: String(filename || '').slice(0, 200), source: shown.source, expires: Date.now() + PREVIEW_MS });
      return { token, filename: String(filename || '').slice(0, 200), size, ...shown };
    } catch (err) {
      fs.rmSync(file, { force: true });
      throw err;
    }
  }

  /** The archive, or a conversations.json alone. @returns {{zip:ZipFile|null, conversations:object[], assets:Map<string, object>}} */
  _open(file) {
    const head = Buffer.alloc(4);
    const fd = fs.openSync(file, 'r');
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    if (head.readUInt32LE(0) !== 0x04034b50) return { zip: null, conversations: [{ name: 'conversations.json', stream: () => fs.createReadStream(file) }], assets: new Map() };
    let zip;
    try {
      zip = ZipFile.open(file);
    } catch (err) {
      if (!err.damaged) throw err;
      throw fail(tr('Cette archive est abîmée ou incomplète. Téléchargez-la de nouveau, puis réessayez.', 'This archive is damaged or incomplete. Download it again, then try once more.'), 422);
    }
    const assets = new Map();
    for (const e of zip.entries) {
      const id = fileId(e.name.split('/').at(-1));
      if (id && !assets.has(id)) assets.set(id, e);
    }
    const conversations = zip.entries
      .filter((e) => CONVERSATIONS.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
      .map((e) => ({ name: e.name, stream: () => zip.stream(e, MAX_JSON) }));
    return { zip, conversations, assets };
  }

  /** Every conversation that can be read; what cannot is told to `onDamaged`. */
  async *_conversations(opened, onDamaged = () => {}) {
    for (const part of opened.conversations) {
      let source;
      try {
        source = part.stream();
      } catch (err) {
        if (!err.damaged) throw err;
        onDamaged(part.name, true);
        continue;
      }
      for await (const { value, damaged, cut } of objectsOf(source)) {
        if (damaged) onDamaged(part.name, cut);
        else yield value;
      }
    }
  }

  async _json(zip, pattern) {
    const e = zip?.entries.find((x) => pattern.test(x.name));
    if (!e) return null;
    return JSON.parse((await zip.bytes(e, 400 * 1024 * 1024)).toString('utf-8'));
  }

  _local(kind, externalId) {
    return this.sql.prepare('SELECT i.local_id FROM import_items i JOIN imports m ON m.id = i.import_id WHERE i.kind = ? AND i.external_id = ?').get(kind, externalId)?.local_id || '';
  }

  /** Is it here already, and what would a new import add to it? */
  _state(c) {
    const id = `import-${c.id}`;
    const here = this.sql.prepare('SELECT 1 FROM conversations WHERE id = ?').get(id);
    if (!here) return { state: this._local('conversation', `${c.source}:${c.id}`) ? 'erased' : 'new', added: c.messages.length };
    // Brought in by an older OpenLab, which did not write down the messages: it cannot be completed safely.
    if (!this._local('conversation', `${c.source}:${c.id}`)) return { state: 'same', added: 0 };
    const known = this.sql.prepare('SELECT 1 FROM messages WHERE id = ?');
    const added = c.messages.filter((m) => !known.get(messageId(id, m.id))).length;
    return { state: added ? 'updated' : 'same', added };
  }

  async _preview(file) {
    const opened = this._open(file);
    const skipped = [];
    const skip = (what, why) => skipped.push({ what: String(what).slice(0, 160), why });
    try {
      let source = '';
      let mixed = 0;
      let unread = 0;
      let empty = 0;
      let tools = 0;
      let present = 0;
      let absent = 0;
      const conversations = [];
      const groups = new Map();
      const seen = new Set();
      for await (const raw of this._conversations(opened, (name, cut) => (cut ? skip(name, tr('fichier abîmé ou coupé : ce qui vient après n’a pas pu être lu', 'damaged or cut file: what follows could not be read')) : unread++))) {
        const from = sourceOf(raw);
        if (from && !source) source = from;
        if (from && from !== source) {
          mixed++;
          continue;
        }
        const c = from && readConversation(raw);
        if (!c) {
          empty++;
          continue;
        }
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        tools += c.tools;
        let files = 0;
        for (const m of c.messages)
          for (const f of m.files) {
            files++;
            if (f.text || (f.ref && opened.assets.has(f.ref))) present++;
            else absent++;
          }
        if (c.group) groups.set(c.group, (groups.get(c.group) || 0) + 1);
        conversations.push({ id: c.id, title: c.title, created_at: c.created, updated_at: c.updated, messages: c.messages.length, files, branches: c.branches.length, group: c.group, ...this._state(c) });
        if (conversations.length % 200 === 0) await breathe();
      }
      if (!source)
        throw fail(
          unread || skipped.length
            ? tr('Le fichier des discussions est abîmé : rien n’a pu être lu. Téléchargez de nouveau votre export.', 'The file of the chats is damaged: nothing could be read. Download your export again.')
            : tr('Aucune discussion trouvée. Choisissez le .zip reçu de ChatGPT ou de Claude, ou le fichier conversations.json qu’il contient.', 'No chat found. Choose the .zip you got from ChatGPT or Claude, or the conversations.json file inside it.'),
          422
        );
      if (unread) skip(tr(`${unread} discussion(s)`, `${unread} chat(s)`), tr('illisibles', 'cannot be read'));
      if (empty) skip(tr(`${empty} discussion(s)`, `${empty} chat(s)`), tr('sans message à afficher', 'without a message to show'));
      if (mixed) skip(tr(`${mixed} discussion(s)`, `${mixed} chat(s)`), tr('d’un autre service dans le même fichier', 'from another service in the same file'));
      if (tools) skip(tr(`${tools} étape(s) d’outils`, `${tools} tool step(s)`), tr('recherches, calculs et réflexions du service d’origine, non repris', 'searches, computations and reasoning of the original service, not taken'));
      if (absent) skip(tr(`${absent} pièce(s) jointe(s)`, `${absent} attached file(s)`), tr('absentes de l’export : seul leur nom est gardé', 'not in the export: only their name is kept'));

      const part = async (pattern, name) => {
        try {
          return await this._json(opened.zip, pattern);
        } catch {
          skip(name, damagedText());
          return null;
        }
      };
      const damagedText = () => tr('illisible', 'cannot be read');
      const projects = [];
      const named = await part(PROJECTS, 'projects.json');
      for (const raw of Array.isArray(named) ? named : Object.values(named || {})) {
        const p = readProject(raw);
        if (!p) continue;
        const local = this._local('project', `${source}:${p.id}`);
        projects.push({ key: p.id, name: p.name, named: true, description: p.description.slice(0, 300), instructions: p.instructions, documents: p.documents.map((d) => ({ name: d.name, chars: d.content.length })), conversations: groups.get(p.id) || 0, here: this.store.hasProject(local) });
      }
      // Chats of a project whose name is not in the export: the user gives it one.
      let n = 0;
      for (const [key, count] of groups)
        if (!projects.some((p) => p.key === key)) {
          const local = this._local('project', `${source}:${key}`);
          projects.push({ key, name: tr(`Projet ${NAMES[source]} ${++n}`, `${NAMES[source]} project ${++n}`), named: false, description: '', instructions: '', documents: [], conversations: count, here: this.store.hasProject(local) });
        }
      const memories = readMemories(await part(MEMORIES, 'memories.json'));
      conversations.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return { source, conversations, projects, memories, files: { present, absent }, skipped };
    } finally {
      opened.zip?.close();
    }
  }

  // --- Writing -------------------------------------------------------------------------------------

  /** Files joined to a message, as the chat stores them. */
  async _attachments(files, opened, left) {
    const out = [];
    for (const f of files.slice(0, MAX_ATTACHMENTS)) {
      const a = { id: crypto.randomUUID(), name: f.name, type: f.type, size: f.size };
      const e = f.ref && opened.assets.get(f.ref);
      try {
        if (f.text) a.textContent = f.text;
        else if (e) {
          // The name given by the archive is better than an identifier.
          const own = e.name.split('/').at(-1);
          if (a.name === f.ref) a.name = own.slice(f.ref.length).replace(/^-/, '') || own;
          const ext = own.split('.').at(-1).toLowerCase();
          if (PICTURES[ext] || f.type.startsWith('image/')) {
            if (e.size <= MAX_PICTURE && e.size <= left.bytes) {
              const bytes = await opened.zip.bytes(e, MAX_PICTURE);
              const type = isPicture(bytes);
              if (type) {
                a.type = type;
                a.size = bytes.length;
                a.dataUrl = `data:${type};base64,${bytes.toString('base64')}`;
                left.bytes -= bytes.length;
              }
            }
          } else if (detectKind(own, f.type) !== 'unknown' && e.size <= MAX_DOCUMENT) {
            const bytes = await opened.zip.bytes(e, MAX_DOCUMENT);
            a.size = bytes.length;
            a.textContent = (await extractDocumentText({ filename: own, mimeType: f.type, dataBase64: bytes.toString('base64') })).text;
          }
        }
        out.push(...cleanAttachments([a]));
      } catch {
        // Damaged, or not what its name says: the message stays, with the name of the file.
        out.push({ id: a.id, name: String(f.name).slice(0, 200), type: '', size: 0 });
      }
    }
    return out;
  }

  /**
   * @param {{token:string, conversations:string[], projects:{key:string, name:string}[], groups:Record<string,string>, memories:number[], branches:boolean, files:boolean}} p
   *   `projects`: those wanted; `groups`: conversation id → key of the project it goes to
   */
  async run({ token, conversations = [], projects = [], groups = {}, memories = [], branches = false, files = true }) {
    const p = this.previews.get(String(token || ''));
    if (!p || p.expires < Date.now()) throw fail(tr('Cet aperçu a expiré : choisissez de nouveau le fichier.', 'This preview has expired: choose the file again.'), 410);
    if (this.busy) throw fail(tr('Un import est déjà en cours.', 'An import is already running.'), 409);
    this.busy = true;
    const { source } = p;
    const id = crypto.randomUUID();
    const counts = { conversations: 0, updated: 0, messages: 0, projects: 0, documents: 0, files: 0, memories: 0 };
    const opened = this._open(p.file);
    const { sql, store } = this;
    const note = sql.prepare('INSERT OR REPLACE INTO import_items (import_id, kind, external_id, local_id) VALUES (?, ?, ?, ?)');
    const chosen = new Set(conversations.map(String));
    const wanted = new Map((Array.isArray(projects) ? projects : []).map((x) => [String(x?.key || ''), String(x?.name || '').trim().slice(0, 160)]));
    const homes = new Map(Object.entries(groups && typeof groups === 'object' ? groups : {}));
    sql.prepare('INSERT INTO imports (id, source, filename, at) VALUES (?, ?, ?, ?)').run(id, source, p.filename, iso());
    try {
      // The projects first: the chats go in them.
      const locals = new Map();
      const named = wanted.size ? await this._json(opened.zip, PROJECTS).catch(() => null) : null;
      const known = new Map((Array.isArray(named) ? named : Object.values(named || {})).map(readProject).filter(Boolean).map((x) => [x.id, x]));
      for (const [key, name] of wanted) {
        const from = known.get(key);
        let local = this._local('project', `${source}:${key}`);
        if (!store.hasProject(local)) {
          local = store.saveProject({ name: name || from?.name || NAMES[source], description: from?.description || '', system_prompt: from?.instructions || '' }).id;
          note.run(id, 'project', `${source}:${key}`, local);
          counts.projects++;
        }
        locals.set(key, local);
        for (const d of from?.documents || []) {
          const external = `${source}:${key}:${d.id}`;
          const before = this._local('document', external);
          if (before && sql.prepare('SELECT 1 FROM project_documents WHERE id = ?').get(before)) continue;
          const doc = await this.rag.ingestDocument({ projectId: local, filename: d.name, content: d.content });
          note.run(id, 'document', external, doc.id);
          counts.documents++;
        }
      }

      const left = { bytes: 1024 ** 3 }; // pictures live in the database: 1 GB at most for one import
      const filled = new Map();
      let done = 0;
      const write = async (c, localId, title, messages, external) => {
        const projectId = locals.get(homes.get(c.id) ?? c.group) || null;
        const before = sql.prepare('SELECT project_id FROM conversations WHERE id = ?').get(localId);
        if (before && !this._local('conversation', external)) return;
        const has = sql.prepare('SELECT 1 FROM messages WHERE id = ?');
        const fresh = messages.map((m) => ({ ...m, local: messageId(localId, m.id) })).filter((m) => !has.get(m.local));
        if (!fresh.length) return;
        for (const m of fresh) m.attachments = files ? await this._attachments(m.files, opened, left) : m.files.map((f) => ({ id: crypto.randomUUID(), name: f.name.slice(0, 200), type: '', size: 0 }));
        store.tx(() => {
          if (!before) {
            store.createConversation({ id: localId, title, icon_type: projectId ? 'project' : 'chat' });
            note.run(id, 'conversation', external, localId);
            counts.conversations++;
          } else counts.updated++;
          const last = sql.prepare('SELECT updated_at FROM conversations WHERE id = ?').get(localId).updated_at;
          for (const m of fresh) {
            store._insertMessage(m.local, { conversation_id: localId, role: m.role, content: m.content, model: m.model, attachments: m.attachments }, m.at);
            // In a chat that was there already, this is what undoing takes away.
            if (before) note.run(id, 'message', `${external}:${m.id}`, m.local);
            counts.messages++;
            counts.files += m.attachments.filter((a) => a.dataUrl || a.textContent).length;
          }
          const ends = messages.at(-1).at;
          sql.prepare('UPDATE conversations SET created_at = MIN(created_at, ?), updated_at = ? WHERE id = ?').run(messages[0].at, before && last > ends ? last : ends, localId);
          if (projectId && !before) {
            sql.prepare('UPDATE conversations SET project_id = ? WHERE id = ?').run(projectId, localId);
            filled.set(projectId, (filled.get(projectId) || 0) + 1);
          }
        });
      };
      const seen = new Set();
      for await (const raw of this._conversations(opened)) {
        if (sourceOf(raw) !== source) continue;
        const c = readConversation(raw);
        if (!c || !chosen.has(c.id) || seen.has(c.id)) continue;
        seen.add(c.id);
        await write(c, `import-${c.id}`, c.title, c.messages, `${source}:${c.id}`);
        if (branches)
          for (const [i, b] of c.branches.entries()) await write(c, `import-${c.id}-${b.id}`.slice(0, 200), tr(`${c.title} (autre version ${i + 1})`, `${c.title} (other version ${i + 1})`), b.messages, `${source}:${c.id}:${b.id}`);
        if (++done % 25 === 0) {
          this.onProgress({ done, total: chosen.size });
          await breathe();
        }
      }
      for (const [projectId, n] of filled) store.logProject(projectId, 'conversations_imported', NAMES[source], id, String(n));

      const said = memories.length ? readMemories(await this._json(opened.zip, MEMORIES).catch(() => null)) : [];
      for (const i of new Set(memories)) {
        if (!said[i]) continue;
        try {
          // A proposal: it waits in Memory until the user says yes, and no model reads it before.
          const m = this.memory.remember({ content: said[i], source_type: 'import', source_id: id, confidence: 0.7 }, { proposed: true });
          if (m.source_id !== id) continue; // it was known already
          note.run(id, 'memory', `${source}:${i}`, m.id);
          counts.memories++;
        } catch {
          // it looked like a secret, or held nothing
        }
      }
    } catch (err) {
      opened.zip?.close();
      this._remove(id);
      sql.prepare('DELETE FROM imports WHERE id = ?').run(id);
      throw err;
    } finally {
      this.busy = false;
    }
    opened.zip?.close();
    this.discard(token);
    // Nothing new: nothing to remember, and nothing to undo.
    if (Object.values(counts).some(Boolean)) sql.prepare('UPDATE imports SET counts_json = ? WHERE id = ?').run(JSON.stringify(counts), id);
    else sql.prepare('DELETE FROM imports WHERE id = ?').run(id);
    this.onChange();
    return { id, counts };
  }

  list() {
    return this.sql
      .prepare('SELECT * FROM imports ORDER BY at DESC LIMIT 50')
      .all()
      .map(({ counts_json, ...i }) => ({ ...i, counts: JSON.parse(counts_json || '{}') }));
  }

  /** Where a chat comes from, or null. */
  originOf(conversationId) {
    return this.sql.prepare("SELECT m.source, m.at FROM import_items i JOIN imports m ON m.id = i.import_id WHERE i.kind = 'conversation' AND i.local_id = ?").get(conversationId) || null;
  }

  _remove(id) {
    const { sql, store } = this;
    const items = (kind) => sql.prepare('SELECT local_id FROM import_items WHERE import_id = ? AND kind = ?').all(id, kind).map((x) => x.local_id);
    store.tx(() => {
      for (const c of items('conversation')) store.deleteConversation(c);
      for (const m of items('message')) {
        sql.prepare('DELETE FROM messages_fts WHERE message_id = ?').run(m);
        sql.prepare('DELETE FROM messages WHERE id = ?').run(m);
      }
      for (const d of items('document')) this.rag.deleteDocument(d);
      for (const p of items('project')) store.deleteProject(p);
      sql.prepare('DELETE FROM import_items WHERE import_id = ?').run(id);
      // What a later import had added to the chats that just went.
      sql.prepare("DELETE FROM import_items WHERE kind = 'message' AND local_id NOT IN (SELECT id FROM messages)").run();
    });
  }

  /** Takes away everything an import brought. What the user made of it elsewhere (artifacts) stays. */
  undo(id) {
    const row = this.sql.prepare("SELECT id FROM imports WHERE id = ? AND undone_at = ''").get(String(id));
    if (!row) throw fail(tr('Import introuvable.', 'Import not found.'), 404);
    if (this.busy) throw fail(tr('Un import est en cours.', 'An import is running.'), 409);
    for (const { local_id } of this.sql.prepare("SELECT local_id FROM import_items WHERE import_id = ? AND kind = 'memory'").all(row.id)) this.memory.forget(local_id);
    this._remove(row.id);
    this.sql.prepare('UPDATE imports SET undone_at = ? WHERE id = ?').run(iso(), row.id);
    this.onChange();
  }
}

/** Routes under /api/imports, for the computer only. */
export function createImportRoutes(imports) {
  return async ({ method, path: [, id, token], req, body }) => {
    if (method === 'GET' && !id) return { imports: imports.list() };
    if (method === 'POST' && id === 'read') {
      let name = '';
      try {
        name = decodeURIComponent(String(req.headers['x-filename'] || ''));
      } catch {
        // only shown
      }
      return imports.receive(req, name);
    }
    if (method === 'POST' && !id) return imports.run(await body());
    if (method === 'DELETE' && id === 'read' && token) return imports.discard(token), { ok: true };
    if (method === 'DELETE' && id) return imports.undo(id), { imports: imports.list() };
    return null;
  };
}
