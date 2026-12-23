// The user's folder of Markdown files: who they are, what is remembered, their goals, the notes.
// These files are the reference. The database holds an index of them, which can be built again.
//
// Each file is merged line by line from three versions: what OpenLab last saw, the file now, and the
// index now. Whatever the user changed by hand wins and is never overwritten.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createBackup } from '../storage/backups.mjs';
import { isPathInside, resolveInside } from '../security/paths.mjs';
import { HIDDEN, redactText } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';
import { diffLines } from '../skills/diff.mjs';
import { goalEntry, goalLine, memoryEntry, memoryLine, parseEntries, patchEntries, visible } from './markdown.mjs';

const MAX_BYTES = 256 * 1024;
const SETTING = 'workspace';
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const iso = () => new Date().toISOString();
export const hashOf = (text) => crypto.createHash('sha256').update(text).digest('hex');
/** Local date, as the user reads it. */
export const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const TEMPLATES = {
  'USER.md': () =>
    tr(
      '# Profil\n\n<!-- Ce que tous vos agents doivent savoir de vous : votre métier, vos habitudes, vos préférences.\nÉcrivez librement sous cette ligne. Pas de mot de passe ni de clé. -->\n',
      '# Profile\n\n<!-- What all your agents should know about you: your work, habits, preferences.\nWrite freely below this line. No password, no key. -->\n'
    ),
  'MEMORY.md': () =>
    tr(
      '# Mémoire\n\n<!-- Une ligne par souvenir. Ajoutez, corrigez ou supprimez : OpenLab relit ce fichier. -->\n',
      '# Memory\n\n<!-- One line for each memory. Add, correct or delete: OpenLab reads this file again. -->\n'
    ),
  'GOALS.md': () =>
    tr(
      '# Objectifs\n\n<!-- Un point de liste par objectif, sa description en retrait dessous. Cochez la case quand il est atteint. -->\n',
      '# Goals\n\n<!-- One list item for each goal, its description indented below. Tick the box when it is reached. -->\n'
    ),
  'HEARTBEAT.md': () =>
    tr(
      '# Vérifications périodiques\n\n<!-- Ce que les agents doivent surveiller d’eux-mêmes, en plus de vos objectifs et de vos tâches. -->\n',
      '# Periodic checks\n\n<!-- What the agents should watch by themselves, besides your goals and tasks. -->\n'
    ),
};

/** Text of a file as a model reads it: no comment, no heading alone, no secret. */
export const readable = (text, secrets = []) => {
  const body = visible(text)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return body.split('\n').every((l) => !l.trim() || l.startsWith('#')) ? '' : redactText(body, secrets);
};

export class Workspace {
  /**
   * @param {object} deps
   * @param {() => string[]} deps.secrets
   * @param {() => void} [deps.onChange]  files or index changed
   * @param {(n:object) => void} [deps.onNotice] something the user should know
   */
  constructor({ db, secrets = () => [], onChange = () => {}, onNotice = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, secrets, onChange, onNotice });
    this.problems = new Map(); // file -> what is wrong
    this.syncing = false;
    /** Agents whose memory has its own file. Filled by the agents registry. */
    this.agentIds = () => [];
  }

  // --- Where it is ---

  config() {
    return { enabled: false, path: '', ...(this.store.getSetting(SETTING, {}) || {}) };
  }
  get root() {
    return this.config().path;
  }
  /** In use, and there: a folder on a drive that is unplugged is neither created again nor emptied from the index. */
  ready() {
    const c = this.config();
    return c.enabled && Boolean(c.path) && fs.existsSync(c.path);
  }

  /** First start: the files are written from the database, which was copied before. */
  init() {
    const c = this.store.getSetting(SETTING, null);
    if (!c) return this.enable();
    if (c.enabled && this.ready()) this.sync({ force: true });
    return null;
  }

  enable() {
    const c = this.config();
    const dir = c.path || path.join(this.store.dataDir, 'OpenLabWorkspace');
    const count = this.sql
      .prepare("SELECT (SELECT COUNT(*) FROM goals) + (SELECT COUNT(*) FROM memories WHERE status = 'active' AND deleted_at IS NULL) AS n")
      .get().n;
    const backup = count ? path.basename(createBackup(this.sql, this.store.dataDir, 'pre-markdown')) : '';
    fs.mkdirSync(dir, { recursive: true });
    this.store.setSetting(SETTING, { ...c, enabled: true, path: dir, since: iso(), backup });
    for (const [name, template] of Object.entries(TEMPLATES)) if (!fs.existsSync(path.join(dir, name))) this._write(name, template());
    this.sync({ force: true });
    if (count)
      this.onNotice({
        id: 'workspace',
        level: 'info',
        message: `Vos objectifs et vos souvenirs sont maintenant aussi dans des fichiers Markdown que vous pouvez lire et modifier (Mémoire › Fichiers). Une copie de la base a été faite avant : ${backup}.`,
        en: `Your goals and memories are now also in Markdown files you can read and edit (Memory › Files). The database was copied first: ${backup}.`,
      });
    return this.status();
  }

  /** Back to the database alone. It is up to date, and the files stay where they are. */
  disable() {
    this.sync();
    this.store.setSetting(SETTING, { ...this.config(), enabled: false });
    this.onChange();
    return this.status();
  }

  /**
   * Another place for the folder: everything is copied, checked, then removed from the old place.
   * A folder that already holds a workspace is used as it is, and merged with the index.
   */
  move(target) {
    const to = path.resolve(String(target || '').trim());
    if (!target || !path.isAbsolute(String(target).trim())) throw httpError(400, tr('Dossier invalide.', 'Invalid folder.'));
    const from = this.root;
    if (from && path.resolve(from) === to) return this.status();
    if (from && (isPathInside(from, to) || isPathInside(to, from)))
      throw httpError(
        400,
        tr('Choisissez un dossier qui ne contient pas l’actuel et n’est pas dedans.', 'Choose a folder that neither holds the current one nor is inside it.')
      );
    const already = fs.existsSync(to) && ['MEMORY.md', 'USER.md', 'GOALS.md'].some((f) => fs.existsSync(path.join(to, f)));
    if (!already && fs.existsSync(to) && fs.readdirSync(to).length)
      throw httpError(
        409,
        tr(
          'Ce dossier n’est pas vide. Choisissez un dossier vide, ou un ancien dossier OpenLab.',
          'This folder is not empty. Choose an empty one, or an earlier OpenLab folder.'
        )
      );
    if (already) {
      // The same folder moved by hand: what is missing in it was deleted by the user. Another folder: nothing is deleted.
      const text = fs.existsSync(path.join(to, 'MEMORY.md')) ? fs.readFileSync(path.join(to, 'MEMORY.md'), 'utf-8') : '';
      const known = parseEntries(this._known('MEMORY.md')?.content || '', 'mem').entries.filter((e) => e.id);
      const here = new Set(parseEntries(text, 'mem').entries.map((e) => e.id));
      if (!known.length || known.filter((e) => here.has(e.id)).length * 2 < known.length) this.sql.prepare('DELETE FROM workspace_files').run();
    } else if (this.ready()) {
      this.sync();
      const files = this._list();
      for (const f of files) {
        const dest = path.join(to, f);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(from, f), dest);
        if (hashOf(fs.readFileSync(dest, 'utf-8')) !== hashOf(fs.readFileSync(path.join(from, f), 'utf-8')))
          throw httpError(500, tr(`Copie incomplète : ${f}. Rien n’a été déplacé.`, `Incomplete copy: ${f}. Nothing was moved.`));
      }
      this.store.setSetting(SETTING, { ...this.config(), path: to });
      for (const f of files) fs.rmSync(path.join(from, f), { force: true });
      for (const d of [...new Set(files.map((f) => path.dirname(f)))].sort((a, b) => b.length - a.length)) this._removeIfEmpty(path.join(from, d), from);
      this._removeIfEmpty(from, from);
    } else fs.mkdirSync(to, { recursive: true });
    this.store.setSetting(SETTING, { ...this.config(), enabled: true, path: to });
    this.sync({ force: true });
    this.onChange();
    return this.status();
  }

  _removeIfEmpty(dir, top) {
    for (let d = dir; isPathInside(top, d); d = path.dirname(d)) {
      try {
        fs.rmdirSync(d);
      } catch {
        return; // something of the user is in it
      }
      if (d === top) return;
    }
  }

  // --- Files ---

  /** Full path of a Markdown file of the folder. Refuses everything else, links leading outside included. */
  _path(rel) {
    const clean = String(rel || '').replace(/\\/g, '/');
    if (
      !/^[^/]/.test(clean) ||
      !clean.endsWith('.md') ||
      clean.split('/').length > 4 ||
      clean.split('/').some((s) => !s || s.startsWith('.') || /[<>:"|?*\0]/.test(s))
    )
      throw httpError(400, tr('Nom de fichier refusé.', 'File name refused.'));
    return resolveInside(this.root, clean);
  }

  _list() {
    const out = [];
    const visit = (dir, depth) => {
      for (const e of fs.readdirSync(path.join(this.root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.name.startsWith('.') || e.isSymbolicLink() || out.length >= 2000) continue;
        if (e.isDirectory() && depth < 3) visit(rel, depth + 1);
        else if (e.isFile() && e.name.endsWith('.md')) out.push(rel);
      }
    };
    if (this.root && fs.existsSync(this.root)) visit('', 0);
    return out.sort();
  }

  /** @returns {string|null} null: the file does not exist */
  readText(rel) {
    let fd;
    try {
      const p = this._path(rel);
      // Opened once: what is measured is what is read, even if someone puts another file there meanwhile.
      fd = fs.openSync(p, 'r');
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return null;
      if (st.size > MAX_BYTES) {
        this.problems.set(rel, tr('Fichier trop grand (256 Ko au maximum) : il n’est pas lu.', 'File too large (256 KB at most): it is not read.'));
        return null;
      }
      return fs.readFileSync(fd, 'utf-8').replace(/^\uFEFF/, '');
    } catch (err) {
      if (err.status) throw err;
      return null;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  /** @returns {string|null} when it was last changed, by anyone */
  changedAt(rel) {
    try {
      return fs.statSync(this._path(rel)).mtime.toISOString();
    } catch {
      return null;
    }
  }

  /** The whole file or nothing: written aside, then put in place. */
  _write(rel, text, author = 'app') {
    const p = this._path(rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = path.join(path.dirname(p), `.openlab-${crypto.randomBytes(4).toString('hex')}.tmp`);
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    for (let i = 0; ; i++) {
      try {
        fs.renameSync(tmp, p);
        break;
      } catch (err) {
        // An editor or an antivirus can hold the file for a moment on Windows.
        if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
          fs.rmSync(tmp, { force: true });
          throw err;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
      }
    }
    this._learn(rel, text, author);
  }

  _known(rel) {
    return this.sql.prepare('SELECT * FROM workspace_files WHERE path = ?').get(rel) || null;
  }

  /** What OpenLab has seen of a file: the base of the next merge, and the search index. */
  _learn(rel, text, author = 'file') {
    let st = { mtimeMs: 0, size: 0 };
    try {
      st = fs.statSync(this._path(rel));
    } catch {
      // removed meanwhile
    }
    const safe = redactText(text, this.secrets());
    this._remember(rel, safe, author);
    this.sql
      .prepare('INSERT OR REPLACE INTO workspace_files (path, hash, mtime, size, content, seen_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(rel, hashOf(text), Math.round(st.mtimeMs), st.size, safe, iso());
    this.sql.prepare('DELETE FROM workspace_fts WHERE path = ?').run(rel);
    this.sql.prepare('INSERT INTO workspace_fts (path, content) VALUES (?, ?)').run(rel, visible(safe));
  }

  /** The folder of a file of the workspace, or the workspace itself. */
  folderOf(rel = '') {
    if (!rel) return this.root;
    const dir = path.dirname(this._path(String(rel)));
    return fs.existsSync(dir) ? dir : this.root;
  }

  /** Earlier versions of a file, to compare and to go back. The notes of the day only grow: they are left out. */
  _remember(rel, content, author) {
    if (rel.startsWith('memory/')) return;
    const last = this.sql.prepare('SELECT * FROM workspace_history WHERE path = ? ORDER BY n DESC LIMIT 1').get(rel);
    const add = (n, at, who, words) => this.sql.prepare('INSERT INTO workspace_history (path, n, at, author, content) VALUES (?, ?, ?, ?, ?)').run(rel, n, at, who, words);
    // A file older than its history: how it was is its first version.
    const known = last ? null : this._known(rel);
    if (known && known.content !== content) add(1, known.seen_at, 'file', known.content);
    if (last?.content === content) return;
    // What the user saved, then put in order by OpenLab a moment later: one version, theirs.
    if (last?.author === 'you' && author === 'app' && Date.now() - Date.parse(last.at) < 3000)
      return void this.sql.prepare('UPDATE workspace_history SET content = ? WHERE path = ? AND n = ?').run(content, rel, last.n);
    const n = (last?.n || (known && known.content !== content ? 1 : 0)) + 1;
    add(n, iso(), author, content);
    this.sql.prepare('DELETE FROM workspace_history WHERE path = ? AND n <= ?').run(rel, n - 40);
  }

  /** @returns {{versions:{n:number, at:string, author:string}[]}} newest first; the first one is the file as it is */
  history(rel) {
    this._path(rel);
    return { versions: this.sql.prepare('SELECT n, at, author FROM workspace_history WHERE path = ? ORDER BY n DESC').all(rel) };
  }

  /** An earlier version, and what changed since. */
  version(rel, n) {
    const row = this.sql.prepare('SELECT * FROM workspace_history WHERE path = ? AND n = ?').get(String(rel), Number(n));
    if (!row) throw httpError(404, tr('Version introuvable.', 'Version not found.'));
    return { n: row.n, at: row.at, author: row.author, content: row.content, lines: diffLines(row.content, redactText(this.readText(rel) ?? '', this.secrets())) };
  }

  /** Forgotten means gone from the earlier versions too: by its mark, and by its words. */
  scrub(id, words) {
    const mark = `mem:${String(id).slice(0, 8)}`;
    const said = String(words || '').trim();
    for (const r of this.sql.prepare("SELECT path, n, content FROM workspace_history WHERE path LIKE '%MEMORY.md'").all()) {
      const kept = r.content
        .split('\n')
        .filter((l) => !l.includes(mark) && (!said || visible(l).replace(/^\s*[-*+]\s+/, '').trim() !== said))
        .join('\n');
      if (kept !== r.content) this.sql.prepare('UPDATE workspace_history SET content = ? WHERE path = ? AND n = ?').run(kept, r.path, r.n);
    }
  }

  _forgetFile(rel) {
    this.sql.prepare('DELETE FROM workspace_files WHERE path = ?').run(rel);
    this.sql.prepare('DELETE FROM workspace_fts WHERE path = ?').run(rel);
  }

  _unchanged(rel) {
    const k = this._known(rel);
    if (!k) return false;
    try {
      const st = fs.statSync(this._path(rel));
      return Math.round(st.mtimeMs) === k.mtime && st.size === k.size;
    } catch {
      return false;
    }
  }

  // --- Merge ---

  _scopes() {
    const projects = this.sql
      .prepare("SELECT DISTINCT project_id AS id FROM memories WHERE project_id != '' AND status = 'active' AND deleted_at IS NULL")
      .all();
    return [
      { file: 'GOALS.md', kind: 'goal' },
      { file: 'MEMORY.md', kind: 'mem', agent: '', project: '' },
      ...this.agentIds().map((id) => ({ file: `agents/${id}/MEMORY.md`, kind: 'mem', agent: id, project: '' })),
      ...[
        ...new Set([
          ...projects.map((p) => p.id),
          ...this._list()
            .map((f) => /^projects\/([^/]+)\/MEMORY\.md$/.exec(f)?.[1])
            .filter(Boolean),
        ]),
      ].map((id) => ({ file: `projects/${id}/MEMORY.md`, kind: 'mem', agent: '', project: id })),
    ];
  }

  /**
   * Brings files and index together. Called before and after each change, and every few seconds.
   * @returns {boolean} something changed
   */
  sync({ force = false } = {}) {
    if (this.syncing || !this.ready()) return false;
    this.syncing = true;
    let changed = false;
    try {
      for (const scope of this._scopes()) {
        try {
          changed = this._merge(scope, force) || changed;
        } catch (err) {
          // The index keeps what could not be written: the next pass tries again.
          this.problems.set(scope.file, err.message);
        }
      }
      const structured = new Set(this._scopes().map((s) => s.file));
      const files = this._list();
      for (const f of files) {
        if (structured.has(f) || (!force && this._unchanged(f))) continue;
        const text = this.readText(f);
        if (text === null || this._known(f)?.hash === hashOf(text)) continue;
        this.problems.delete(f);
        if (redactText(text, this.secrets()) !== text) this._secretIn(f);
        this._learn(f, text);
        changed = true;
      }
      for (const { path: f } of this.sql.prepare('SELECT path FROM workspace_files').all())
        if (!files.includes(f) && !structured.has(f)) {
          this._forgetFile(f);
          this.problems.delete(f);
          changed = true;
        }
    } finally {
      this.syncing = false;
    }
    if (changed) this.onChange();
    return changed;
  }

  _secretIn(file) {
    this.problems.set(
      file,
      tr(
        'Une ligne ressemble à un mot de passe ou à une clé : elle n’est ni gardée ni envoyée aux modèles. Retirez-la du fichier.',
        'A line looks like a password or a key: it is neither kept nor sent to the models. Remove it from the file.'
      )
    );
  }

  _rows(scope) {
    return scope.kind === 'goal'
      ? this.sql.prepare('SELECT * FROM goals ORDER BY created_at, rowid').all()
      : this.sql
          .prepare("SELECT * FROM memories WHERE status = 'active' AND deleted_at IS NULL AND agent_id = ? AND project_id = ? ORDER BY created_at, rowid")
          .all(scope.agent, scope.project);
  }

  _merge(scope, force) {
    const { file, kind } = scope;
    const rows = this._rows(scope);
    const lineOf = kind === 'goal' ? goalLine : memoryLine;
    const read = kind === 'goal' ? goalEntry : memoryEntry;
    const same =
      kind === 'goal'
        ? (a, b) =>
            ['title', 'description', 'status', 'priority'].every((k) => (a[k] || '') === (b[k] || '')) &&
            (a.agent_id || '') === (b.agent_id || '') &&
            (a.project_id || '') === (b.project_id || '')
        : (a, b) => a.content === b.content && Boolean(a.sensitive) === Boolean(b.sensitive) && (a.kind || 'fact') === (b.kind || 'fact');

    const known = this._known(file);
    let text = this.readText(file);
    if (text === null && this.problems.get(file) && fs.existsSync(this._path(file))) return false; // too large
    // Gone or emptied: an accident, or a synchronisation going on. Nothing is forgotten because of it.
    const lost = text === null || (!text.trim() && rows.length > 0);
    if (lost) {
      if (!rows.length && scope.file.includes('/')) return false;
      text = TEMPLATES[file]?.() ?? TEMPLATES['MEMORY.md']();
    }
    const now = parseEntries(text, kind);
    const base = new Map((lost ? [] : parseEntries(known?.content || '', kind).entries).filter((e) => e.id).map((e) => [e.id, read(e)]));
    const short = (id) => id.slice(0, 8);
    const left = new Map(rows.map((r) => [short(r.id), r]));
    const changes = new Map();
    const secrets = this.secrets();
    let indexChanged = false;
    let hasSecret = false;

    const inSync = (r) => base.has(short(r.id)) && same(read(parseEntries(lineOf(r), kind).entries[0]), base.get(short(r.id)));
    if (!lost && !force && known?.hash === hashOf(text) && rows.length === base.size && rows.every(inSync)) {
      if (!this._unchanged(file)) this._learn(file, text);
      return false;
    }

    this.store.tx(() => {
      now.entries.forEach((raw, i) => {
        const e = read(raw);
        const body = kind === 'goal' ? `${e.title}\n${e.description}` : e.content;
        if (redactText(body, secrets) !== body) {
          hasSecret = true;
          if (e.id) left.delete(e.id);
          return; // left in the user's file, kept out of everything else
        }
        let row = e.id ? left.get(e.id) : null;
        // The hidden comment was lost, or the line was copied: the same words are the same memory.
        if (!row && !e.id) row = [...left.values()].find((r) => (kind === 'goal' ? r.title === e.title : r.content === e.content));
        if (row) {
          left.delete(short(row.id));
          const before = base.get(short(row.id));
          const ours = read(parseEntries(lineOf(row), kind).entries[0]);
          const typed = !before || !same(e, before); // changed in the file
          if (!same(e, ours)) {
            if (typed && before && !same(ours, before)) this._keepBoth(scope, row);
            if (typed) {
              this._update(scope, row, e);
              indexChanged = true;
              row = this._rows(scope).find((r) => r.id === row.id) || row;
            }
          }
        } else if (e.id && base.has(e.id)) {
          changes.set(i, null); // forgotten in OpenLab since the file was read
          return;
        } else {
          row = this._insert(scope, e);
          indexChanged = true;
        }
        const line = lineOf(row);
        if (now.lines.slice(raw.from, raw.to).join('\n') !== line && !(raw.id && same(e, read(parseEntries(line, kind).entries[0])))) changes.set(i, line);
      });
      for (const [id, row] of left) {
        if (!lost && base.has(id)) {
          this._remove(scope, row); // its line was deleted by the user
          left.delete(id);
          indexChanged = true;
        }
      }
    });
    if (hasSecret) this._secretIn(file);
    else this.problems.delete(file);
    const added = [...left.values()].map(lineOf);
    if (changes.size || added.length || lost) {
      // Someone may have saved the file while it was being merged: start again from their version.
      const again = this.readText(file);
      if (!lost && again !== text) return this._merge(scope, true);
      this._write(file, patchEntries(now, changes, added));
      return true;
    }
    if (known?.hash !== hashOf(text) || !this._unchanged(file)) this._learn(file, text);
    return indexChanged;
  }

  /** Changed on both sides since the last look: the file is followed, and the other version is offered back. */
  _keepBoth(scope, row) {
    if (scope.kind === 'goal')
      return this.problems.set(
        scope.file,
        tr(
          `« ${row.title} » a changé des deux côtés : la version du fichier est gardée.`,
          `“${row.title}” changed on both sides: the version of the file is kept.`
        )
      );
    this.sql
      .prepare(
        `INSERT INTO memories (id, created_at, updated_at, kind, content, status, sensitive, confidence, source_type, agent_id, project_id, supersedes_id) VALUES (?, ?, ?, ?, ?, 'proposed', ?, 1, 'conflict', ?, ?, ?)`
      )
      .run(crypto.randomUUID(), iso(), iso(), row.kind, row.content, row.sensitive, scope.agent, scope.project, row.id);
  }

  _insert(scope, e) {
    const id = crypto.randomUUID();
    if (scope.kind === 'goal')
      this.sql
        .prepare(
          'INSERT INTO goals (id, created_at, updated_at, title, description, status, priority, project_id, agent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, iso(), iso(), e.title, e.description, e.status, e.priority, e.project_id, e.agent_id);
    else
      this.sql
        .prepare(
          "INSERT INTO memories (id, created_at, updated_at, kind, content, status, sensitive, confidence, source_type, valid_from, agent_id, project_id) VALUES (?, ?, ?, ?, ?, 'active', ?, 1, 'file', ?, ?, ?)"
        )
        .run(id, iso(), iso(), this.kindOf(e.kind), e.content, e.sensitive || this.isSensitive(e.content) ? 1 : 0, iso(), scope.agent, scope.project);
    return this.sql.prepare(`SELECT * FROM ${scope.kind === 'goal' ? 'goals' : 'memories'} WHERE id = ?`).get(id);
  }

  _update(scope, row, e) {
    if (scope.kind === 'goal')
      this.sql
        .prepare(
          'UPDATE goals SET title = ?, description = ?, status = ?, priority = ?, project_id = ?, agent_id = ?, completed_at = ?, updated_at = ? WHERE id = ?'
        )
        .run(
          e.title,
          e.description,
          e.status,
          e.priority,
          e.project_id,
          e.agent_id,
          e.status === 'completed' ? row.completed_at || iso() : null,
          iso(),
          row.id
        );
    else
      this.sql
        .prepare('UPDATE memories SET content = ?, kind = ?, sensitive = ?, updated_at = ? WHERE id = ?')
        .run(e.content, this.kindOf(e.kind || row.kind), e.sensitive || this.isSensitive(e.content) ? 1 : 0, iso(), row.id);
  }

  _remove(scope, row) {
    if (scope.kind === 'goal') {
      this.sql.prepare('UPDATE tracked_items SET goal_id = NULL WHERE goal_id = ?').run(row.id);
      this.sql.prepare("UPDATE tool_grants SET revoked_at = ? WHERE scope_type = 'goal' AND scope_id = ?").run(iso(), row.id);
      this.sql.prepare('DELETE FROM goals WHERE id = ?').run(row.id);
    } else this.sql.prepare("UPDATE memories SET content = '', source_id = '', deleted_at = ?, updated_at = ? WHERE id = ?").run(iso(), iso(), row.id);
  }

  // Set by the memory store, which knows the kinds and the sensitive subjects.
  kindOf = (k) => k || 'fact';
  isSensitive = () => false;

  // --- For the screens ---

  status() {
    const c = this.config();
    const there = Boolean(c.path) && fs.existsSync(c.path);
    const files = c.enabled && there ? this._list() : [];
    return {
      enabled: c.enabled,
      path: c.path,
      missing: c.enabled && !there,
      since: c.since || null,
      backup: c.backup || '',
      files: files.map((f) => {
        const st = fs.statSync(path.join(c.path, f));
        return { path: f, size: st.size, updatedAt: st.mtime.toISOString(), problem: this.problems.get(f) || '' };
      }),
    };
  }

  open(rel) {
    if (!this.ready()) throw httpError(409, tr('Le dossier de mémoire est introuvable.', 'The memory folder cannot be found.'));
    this.sync();
    const content = this.readText(rel);
    if (content === null) throw httpError(404, tr('Fichier introuvable.', 'File not found.'));
    return { path: rel, content, hash: hashOf(content), problem: this.problems.get(rel) || '', updatedAt: this.changedAt(rel) };
  }

  /**
   * Saves a file edited in OpenLab.
   * @param {string} baseHash version the user started from: if the file changed since, nothing is written
   */
  save(rel, content, baseHash) {
    if (!this.ready()) throw httpError(409, tr('Le dossier de mémoire est introuvable.', 'The memory folder cannot be found.'));
    const text = String(content ?? '').replace(/\r\n/g, '\n');
    if (Buffer.byteLength(text) > MAX_BYTES) throw httpError(413, tr('Fichier trop grand (256 Ko au maximum).', 'File too large (256 KB at most).'));
    this.assertNoSecret(text);
    const current = this.readText(rel);
    if (current !== null && hashOf(current) !== baseHash)
      throw httpError(
        409,
        tr(
          'Ce fichier a changé entre-temps. Comparez les deux versions avant d’enregistrer.',
          'This file changed meanwhile. Compare both versions before saving.'
        ),
        { data: { conflict: true, current, hash: hashOf(current) } }
      );
    const known = this._known(rel);
    this._write(rel, text, 'you');
    // The merge needs what was known before this edit, to see what the user removed.
    if (known) this.sql.prepare('UPDATE workspace_files SET content = ?, hash = ?, mtime = 0 WHERE path = ?').run(known.content, known.hash, rel);
    this.sync();
    this.onChange();
    return this.open(rel);
  }

  assertNoSecret(text) {
    if (redactText(text, this.secrets()) !== text || text.includes(HIDDEN))
      throw httpError(
        400,
        tr(
          'Ce texte contient ce qui ressemble à un mot de passe ou à une clé. Les fichiers Markdown ne sont pas chiffrés : il n’est pas enregistré.',
          'This text holds what looks like a password or a key. Markdown files are not encrypted: it is not saved.'
        )
      );
  }

  /** Writes a file only if it does not exist yet. */
  ensure(rel, text) {
    if (!this.ready() || this.readText(rel) !== null) return;
    this._write(rel, text);
  }

  /** What a file says to a model. */
  say(rel, max = 4000) {
    if (!this.ready()) return '';
    const text = this.readText(rel);
    return text ? readable(text, this.secrets()).slice(0, max) : '';
  }

  /** One more line in the notes of the day. */
  note(text, who = '') {
    if (!this.ready()) throw httpError(409, tr('Le dossier de mémoire est introuvable.', 'The memory folder cannot be found.'));
    const body = visible(String(text || ''))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1000);
    if (!body) throw httpError(400, tr('Texte requis.', 'Text required.'));
    this.assertNoSecret(body);
    const now = new Date();
    const rel = `memory/${dayOf(now)}.md`;
    const before = this.readText(rel) ?? `# ${dayOf(now)}\n\n`;
    const at = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    this._write(rel, `${before.replace(/\n*$/, before.trim().includes('\n') ? '\n' : '\n\n')}- ${at}${who ? ` · ${who}` : ''} · ${body}\n`);
    this.onChange();
    return { path: rel };
  }

  /** End of the notes of today and yesterday. */
  recentNotes(max = 1500) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return [dayOf(yesterday), dayOf()]
      .map((d) => this.say(`memory/${d}.md`, MAX_BYTES))
      .filter(Boolean)
      .join('\n\n')
      .slice(-max);
  }

  search(query, limit = 10) {
    const words = String(query || '').match(/[\p{L}\p{N}_]+/gu) || [];
    if (!words.length || !this.config().enabled) return [];
    try {
      return this.sql
        .prepare(
          "SELECT path, snippet(workspace_fts, 1, char(1), char(2), '…', 14) AS snippet FROM workspace_fts WHERE workspace_fts MATCH ? ORDER BY bm25(workspace_fts) LIMIT ?"
        )
        .all(words.map((w) => `"${w}"*`).join(' '), limit);
    } catch {
      return [];
    }
  }

  /** Builds the search index again from the files. */
  rebuild() {
    if (!this.ready()) return this.status();
    this.sync({ force: true });
    this.sql.prepare('DELETE FROM workspace_fts').run();
    for (const f of this._list()) {
      const text = this.readText(f);
      if (text !== null) this._learn(f, text);
    }
    this.onChange();
    return this.status();
  }

  // --- Export and import ---

  async export() {
    const { default: JSZip } = await import('jszip');
    if (!this.ready()) throw httpError(409, tr('Le dossier de mémoire est introuvable.', 'The memory folder cannot be found.'));
    this.sync();
    const zip = new JSZip();
    for (const f of this._list()) zip.file(f, this.readText(f) ?? '');
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }

  /**
   * Adds the files of an archive. Nothing here is replaced: lists are completed, and a file that
   * differs is put next to the one in use.
   * @returns {Promise<{added:string[], merged:string[], aside:string[], refused:string[]}>}
   */
  async import(buffer) {
    const { default: JSZip } = await import('jszip');
    if (!this.ready()) throw httpError(409, tr('Le dossier de mémoire est introuvable.', 'The memory folder cannot be found.'));
    let zip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw httpError(400, tr('Archive illisible.', 'Unreadable archive.'));
    }
    const out = { added: [], merged: [], aside: [], refused: [] };
    const files = Object.values(zip.files).filter((f) => !f.dir);
    if (files.length > 2000) throw httpError(413, tr('Trop de fichiers dans cette archive.', 'Too many files in this archive.'));
    for (const f of files) {
      let text;
      try {
        this._path(f.name);
        // Read as a stream with a limit: a small archive can hold a huge file.
        text = await new Promise((resolve, reject) => {
          const parts = [];
          let size = 0;
          const s = f.nodeStream();
          s.on('data', (c) => {
            size += c.length;
            if (size > MAX_BYTES) {
              s.pause();
              reject(new Error('size'));
            } else parts.push(c);
          });
          s.on('end', () => resolve(Buffer.concat(parts).toString('utf-8').replace(/\r\n/g, '\n')));
          s.on('error', reject);
        });
        this.assertNoSecret(text);
      } catch {
        out.refused.push(f.name);
        continue;
      }
      const here = this.readText(f.name);
      if (here === null) {
        // Not "seen" yet: the next merge reads its lines as new ones.
        this._write(f.name, text, 'file');
        this._forgetFile(f.name);
        out.added.push(f.name);
      } else if (here === text) continue;
      else if (/(^|\/)(MEMORY|GOALS)\.md$/.test(f.name)) {
        const kind = f.name.endsWith('GOALS.md') ? 'goal' : 'mem';
        const mine = parseEntries(here, kind);
        const have = new Set(mine.entries.map((e) => e.text));
        const theirs = parseEntries(text, kind);
        // Without their comments: they get new ones here.
        const lines = theirs.entries
          .filter((e) => !have.has(e.text))
          .map((e) =>
            theirs.lines
              .slice(e.from, e.to)
              .map((l) => (l.includes('<!--') ? visible(l).trimEnd() : l))
              .map((l, i) => (i || /^([-*+]|\d{1,3}[.)])\s/.test(l) ? l : `- ${l.trim()}`))
              .join('\n')
          );
        if (!lines.length) continue;
        const known = this._known(f.name);
        this._write(f.name, patchEntries(mine, new Map(), lines));
        if (known) this.sql.prepare('UPDATE workspace_files SET content = ?, hash = ?, mtime = 0 WHERE path = ?').run(known.content, known.hash, f.name);
        out.merged.push(f.name);
      } else {
        const aside = f.name.replace(/\.md$/, `.import-${dayOf()}.md`);
        this._write(aside, text);
        out.aside.push(aside);
      }
    }
    this.sync({ force: true });
    this.onChange();
    return out;
  }
}
