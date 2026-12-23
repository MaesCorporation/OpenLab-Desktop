// The sessions of the Code mode. Each one keeps its folder, the files its agent wants to change, and the commands the
// user ran. A file is only written when the user accepts it, only if it is still the one that was read, and what was
// written can be taken back.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveInside } from '../security/paths.mjs';
import { diffLines } from '../skills/diff.mjs';
import { redactText } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';
import { buildFileTree } from './workspace.mjs';

const MAX_FILE = 1_000_000;
const READ = 40_000;
const LISTED = 400;
const KEPT_RUNS = 60;
const KEPT_OUTPUT = 20_000;

const fail = (status, message) => Object.assign(new Error(message), { status });
const lf = (text) => text.replace(/\r\n/g, '\n');
const posix = (p) => p.split(path.sep).join('/');

/** Line by line. What both share at the start and at the end is left out first: a long file is compared too. */
export function fileDiff(before, after) {
  const a = lf(before).split('\n');
  const b = lf(after).split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const from = Math.max(0, head - 2);
  const keep = Math.max(0, tail - 2);
  let lines = diffLines(a.slice(from, a.length - keep).join('\n'), b.slice(from, b.length - keep).join('\n'));
  if (!lines) return { lines: null, added: b.length - head - tail, removed: a.length - head - tail };
  if (!before) lines = lines.filter((l) => l.t === '+');
  if (from && lines[0]?.t !== '…') lines.unshift({ t: '…', text: '' });
  if (keep && lines.at(-1)?.t !== '…') lines.push({ t: '…', text: '' });
  return { lines, added: lines.filter((l) => l.t === '+').length, removed: lines.filter((l) => l.t === '-').length };
}

/** The text of an open file: looked at and read through the same handle, so that it is one and the same file. */
function textOf(fd, name) {
  const stat = fs.fstatSync(fd);
  if (!stat.isFile()) throw fail(400, tr(`« ${name} » n’est pas un fichier.`, `“${name}” is not a file.`));
  if (stat.size > MAX_FILE) throw fail(413, tr(`« ${name} » est trop gros pour être modifié ici.`, `“${name}” is too big to be changed here.`));
  const text = fs.readFileSync(fd, 'utf-8');
  if (text.includes('\0')) throw fail(415, tr(`« ${name} » n’est pas un fichier de texte.`, `“${name}” is not a text file.`));
  return text;
}
/** @returns {number|null} null when there is no such file, or when a new one is already there */
function open(file, name, how) {
  try {
    return fs.openSync(file, how);
  } catch (err) {
    if (['ENOENT', 'EEXIST'].includes(err.code)) return null;
    if (['EISDIR', 'EPERM', 'EACCES'].includes(err.code)) throw fail(400, tr(`« ${name} » ne peut pas être ouvert.`, `“${name}” cannot be opened.`));
    throw err;
  }
}
function readText(file, name) {
  const fd = open(file, name, 'r');
  if (fd === null) return null;
  try {
    return textOf(fd, name);
  } finally {
    fs.closeSync(fd);
  }
}
/**
 * Writes over a text only if it is still the one that was read, through one handle: nothing can slip in between.
 * `was` null: the file must not exist yet.
 * @returns {boolean} false, and nothing written, when it is no longer so
 */
function swap(file, name, was, text) {
  const fd = open(file, name, was === null ? 'wx' : 'r+');
  if (fd === null) return false;
  try {
    if (was !== null) {
      if (textOf(fd, name) !== was) return false;
      fs.ftruncateSync(fd, 0);
    }
    fs.writeSync(fd, text, 0, 'utf-8');
    return true;
  } finally {
    fs.closeSync(fd);
  }
}

export class CodeSessions {
  /**
   * @param {object} p
   * @param {import('../db.mjs').AppDatabase} p.db
   * @param {(message: object) => void} p.broadcast
   * @param {() => string[]} [p.secrets] values never written in the kept output of a command
   */
  constructor({ db, broadcast, secrets = () => [] }) {
    this.db = db;
    this.broadcast = broadcast;
    this.secrets = secrets;
    /** Changes of the conversations that are not kept: they live as long as the application. */
    this.loose = new Map();
  }

  /** Its own folder, or the one that is open. */
  folder(conversationId) {
    const row = conversationId && this.db.db.prepare('SELECT folder FROM conversations WHERE id = ?').get(conversationId);
    return row?.folder || this.db.getSetting('codeWorkspace', {})?.activeFolder || '';
  }
  _kept(conversationId) {
    return Boolean(conversationId && this.db.db.prepare('SELECT 1 FROM conversations WHERE id = ?').get(conversationId));
  }
  _open(conversationId) {
    const folder = this.folder(conversationId);
    if (!folder) throw fail(400, tr('Aucun dossier n’est ouvert dans le mode Code.', 'No folder is open in Code mode.'));
    if (!fs.existsSync(folder))
      throw fail(404, tr(`Le dossier de cette session n’existe plus : ${folder}`, `The folder of this session no longer exists: ${folder}`));
    return folder;
  }
  _told(conversationId) {
    this.broadcast({ type: 'code_session', id: conversationId || '' });
  }

  // --- What the agent can do -------------------------------------------------------------------------------------
  execute(name, args, { conversationId = '' } = {}) {
    const folder = this._open(conversationId);
    if (name === 'code_list_files') return this._list(folder, args);
    if (name === 'code_read_file') return this._read(folder, conversationId, args);
    if (name === 'code_propose_edit') return this._propose(folder, conversationId, args);
    throw new Error(tr(`Outil inconnu : ${name}`, `Unknown tool: ${name}`));
  }

  _list(folder, { query = '' }) {
    const files = [];
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.type === 'dir') walk(n.children);
        else files.push(n.path);
      }
    };
    walk(buildFileTree(folder, 0, 8));
    const words = String(query || '')
      .trim()
      .toLowerCase();
    if (!words)
      return { files: files.slice(0, LISTED).map((f) => posix(path.relative(folder, f))), ...(files.length > LISTED && { more: files.length - LISTED }) };
    const found = [];
    for (const f of files) {
      if (found.length >= 60) break;
      const name = posix(path.relative(folder, f));
      if (name.toLowerCase().includes(words)) found.push({ file: name });
      let text = '';
      try {
        text = readText(f, name) || '';
      } catch {
        continue; // too big, or not text
      }
      text
        .split('\n')
        .some(
          (line, i) => line.toLowerCase().includes(words) && found.push({ file: name, line: i + 1, text: line.trim().slice(0, 200) }) && found.length >= 60
        );
    }
    return { found };
  }

  _read(folder, conversationId, { relativePath, from = 1 }) {
    const file = resolveInside(folder, relativePath);
    const waiting = this._waiting(conversationId, posix(path.relative(folder, file)));
    const text = waiting ? waiting.new_text : readText(file, relativePath);
    if (text === null) throw fail(404, tr(`Fichier introuvable : ${relativePath}`, `File not found: ${relativePath}`));
    const start = Math.max(1, Math.round(Number(from) || 1));
    const rest = lf(text)
      .split('\n')
      .slice(start - 1)
      .join('\n');
    const cut = rest.slice(0, READ);
    const next = start + cut.split('\n').length - 1;
    return [
      waiting && tr('[Ta modification proposée, que l’utilisateur n’a pas encore acceptée.]', '[The change you proposed, not accepted by the user yet.]'),
      cut,
      cut.length < rest.length &&
        tr(
          `[Coupé ici. Suite avec from: ${next}. Pour modifier ce fichier, utilise find et replace, pas newContent.]`,
          `[Cut here. Go on with from: ${next}. To change this file, use find and replace, not newContent.]`
        ),
    ]
      .filter(Boolean)
      .join('\n');
  }

  _propose(folder, conversationId, { relativePath, newContent, find, replace, summary }) {
    const file = resolveInside(folder, relativePath);
    const name = posix(path.relative(folder, file));
    const disk = readText(file, name);
    const waiting = this._waiting(conversationId, name);
    const base = waiting ? waiting.new_text : disk;
    let text;
    if (typeof find === 'string' && find) {
      if (base === null) throw fail(404, tr(`Fichier introuvable : ${name}`, `File not found: ${name}`));
      const parts = lf(base).split(lf(find));
      if (parts.length !== 2)
        throw fail(
          400,
          parts.length === 1
            ? tr(
                'Le passage « find » n’est pas dans le fichier. Relis-le et recopie le passage exact.',
                'The “find” passage is not in the file. Read it again and copy the exact passage.'
              )
            : tr(
                'Le passage « find » est présent plusieurs fois. Donne-en un plus long, unique.',
                'The “find” passage is there several times. Give a longer one, found only once.'
              )
        );
      text = parts.join(lf(String(replace ?? '')));
    } else if (typeof newContent === 'string') text = lf(newContent);
    else throw fail(400, tr('Donne newContent, ou find et replace.', 'Give newContent, or find and replace.'));
    if (text.length > MAX_FILE) throw fail(413, tr('Ce contenu est trop long.', 'This content is too long.'));
    // The file keeps its own line endings and its mark.
    if (disk?.includes('\r\n')) text = text.replace(/\n/g, '\r\n');
    if (disk?.startsWith('\uFEFF') && !text.startsWith('\uFEFF')) text = `\uFEFF${text}`;
    if (text === (disk ?? '') && disk !== null)
      return { status: 'unchanged', message: tr('Le fichier contient déjà ce texte.', 'The file already holds this text.') };
    if (waiting) this._set(waiting, 'replaced');
    const c = this._add({
      conversationId,
      folder,
      path: name,
      summary: String(summary || '').slice(0, 300),
      author: 'agent',
      existed: disk !== null,
      old: disk ?? '',
      text,
      status: 'pending',
    });
    this._told(conversationId);
    return {
      status: 'pending_approval',
      diffId: c.id,
      file: name,
      added: c.added,
      removed: c.removed,
      message: tr(
        `Modification de ${name} proposée. Elle n’est PAS écrite : l’utilisateur l’applique ou la refuse sur la carte affichée. Ne dis pas qu’elle est faite.`,
        `Change to ${name} proposed. It is NOT written: the user applies or refuses it on the card shown. Do not say it is done.`
      ),
    };
  }

  // --- Changes ---------------------------------------------------------------------------------------------------
  _add({ conversationId, folder, path: name, summary, author, existed, old, text, status }) {
    const d = fileDiff(old, text);
    const now = new Date().toISOString();
    const row = {
      id: `change_${crypto.randomUUID()}`,
      conversation_id: conversationId || '',
      folder,
      path: name,
      summary,
      author,
      existed: existed ? 1 : 0,
      old_text: old,
      new_text: text,
      lines_json: JSON.stringify(d.lines),
      added: d.added,
      removed: d.removed,
      status,
      created_at: now,
      resolved_at: status === 'pending' ? '' : now,
    };
    if (this._kept(conversationId)) {
      const keys = Object.keys(row);
      this.db.db.prepare(`INSERT INTO code_changes (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
    } else this.loose.set(row.id, row);
    return row;
  }
  _get(id) {
    const row = this.loose.get(id) || this.db.db.prepare('SELECT * FROM code_changes WHERE id = ?').get(id);
    if (!row) throw fail(404, tr('Cette modification n’existe plus.', 'This change no longer exists.'));
    return row;
  }
  _rows(conversationId) {
    return this._kept(conversationId)
      ? this.db.db.prepare('SELECT * FROM code_changes WHERE conversation_id = ? ORDER BY created_at, rowid').all(conversationId)
      : [...this.loose.values()].filter((c) => c.conversation_id === (conversationId || ''));
  }
  _waiting(conversationId, name) {
    return this._rows(conversationId).find((c) => c.path === name && c.status === 'pending');
  }
  _set(row, status) {
    const at = new Date().toISOString();
    if (this.loose.has(row.id)) Object.assign(row, { status, resolved_at: at });
    else this.db.db.prepare('UPDATE code_changes SET status = ?, resolved_at = ? WHERE id = ?').run(status, at, row.id);
    return this.view({ ...row, status, resolved_at: at });
  }
  /** Where it goes, looked at again: the folder may have changed since. */
  _target(row) {
    if (!fs.existsSync(row.folder))
      throw fail(404, tr(`Le dossier de cette session n’existe plus : ${row.folder}`, `The folder of this session no longer exists: ${row.folder}`));
    return resolveInside(row.folder, row.path);
  }

  approve(id) {
    const row = this._get(id);
    if (row.status !== 'pending') throw fail(409, tr('Cette modification est déjà réglée.', 'This change is already settled.'));
    const file = this._target(row);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!swap(file, row.path, row.existed ? row.old_text : null, row.new_text))
      throw fail(
        409,
        tr(
          `« ${row.path} » a changé depuis cette proposition. Rien n’a été écrit : demandez à l’agent de relire le fichier.`,
          `“${row.path}” has changed since this proposal. Nothing was written: ask the agent to read the file again.`
        )
      );
    const done = this._set(row, 'approved');
    this._told(row.conversation_id);
    return done;
  }

  reject(id) {
    const row = this._get(id);
    if (row.status !== 'pending') throw fail(409, tr('Cette modification est déjà réglée.', 'This change is already settled.'));
    const done = this._set(row, 'rejected');
    this._told(row.conversation_id);
    return done;
  }

  /** The file as it was before. Never over something written since. */
  undo(id) {
    const row = this._get(id);
    if (row.status !== 'approved') throw fail(409, tr('Seule une modification appliquée peut être annulée.', 'Only an applied change can be undone.'));
    const file = this._target(row);
    // A file it had made is emptied through the same check, then removed.
    if (!swap(file, row.path, row.new_text, row.existed ? row.old_text : ''))
      throw fail(
        409,
        tr(
          `« ${row.path} » a encore changé depuis. Annulez d’abord la modification la plus récente. Rien n’a été touché.`,
          `“${row.path}” has changed again since. Undo the latest change first. Nothing was touched.`
        )
      );
    if (!row.existed) fs.unlinkSync(file);
    const done = this._set(row, 'undone');
    this._told(row.conversation_id);
    return done;
  }

  /** Written by the user in the editor. `was`: what they started from. */
  save({ conversationId, file: given, content, was }) {
    const folder = this._open(conversationId);
    if (typeof content !== 'string' || content.length > MAX_FILE) throw fail(400, tr('Contenu invalide.', 'Invalid content.'));
    const file = resolveInside(folder, given);
    const name = posix(path.relative(folder, file));
    const disk = readText(file, name);
    if (disk === null) throw fail(404, tr(`Fichier introuvable : ${name}`, `File not found: ${name}`));
    const text = disk.includes('\r\n') ? lf(content).replace(/\n/g, '\r\n') : lf(content);
    const mine = lf(disk) === lf(String(was ?? ''));
    if (mine && text === disk) return null;
    if (!mine || !swap(file, name, disk, text))
      throw fail(
        409,
        tr(
          'Ce fichier a changé pendant que vous l’écriviez. Rouvrez-le avant d’enregistrer.',
          'This file changed while you were writing. Open it again before saving.'
        )
      );
    const c = this._add({ conversationId, folder, path: name, summary: '', author: 'you', existed: true, old: disk, text, status: 'approved' });
    this._told(conversationId);
    return this.view(c);
  }

  view(row) {
    return {
      id: row.id,
      path: row.path,
      summary: row.summary,
      author: row.author,
      created: !row.existed,
      lines: JSON.parse(row.lines_json || 'null'),
      added: row.added,
      removed: row.removed,
      status: row.status,
      at: row.created_at,
      resolvedAt: row.resolved_at,
    };
  }

  // --- Commands --------------------------------------------------------------------------------------------------
  /** Kept with the session, without the secrets OpenLab knows. */
  ran(conversationId, { kind, author = 'you', command, code, output, ms }) {
    if (!this._kept(conversationId)) return;
    const known = this.secrets();
    // eslint-disable-next-line no-control-regex
    const clean = output.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').slice(-KEPT_OUTPUT);
    this.db.db
      .prepare('INSERT INTO code_runs (id, conversation_id, kind, author, command, exit_code, output, ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        `run_${crypto.randomUUID()}`,
        conversationId,
        kind,
        author,
        redactText(command, known),
        code,
        redactText(clean, known),
        Math.round(ms),
        new Date().toISOString()
      );
    this.db.db
      .prepare('DELETE FROM code_runs WHERE conversation_id = ? AND id NOT IN (SELECT id FROM code_runs WHERE conversation_id = ? ORDER BY at DESC LIMIT ?)')
      .run(conversationId, conversationId, KEPT_RUNS);
    this._told(conversationId);
  }
  runs(conversationId) {
    return this.db.db
      .prepare('SELECT id, kind, author, command, exit_code AS code, output, ms, at FROM code_runs WHERE conversation_id = ? ORDER BY at')
      .all(conversationId);
  }

  // --- The session -----------------------------------------------------------------------------------------------
  session(conversationId) {
    const folder = this.folder(conversationId);
    return {
      folder,
      exists: Boolean(folder && fs.existsSync(folder)),
      changes: this._rows(conversationId).map((r) => this.view(r)),
      runs: this.runs(conversationId),
    };
  }

  /** What the agent is told each time: a session taken up again starts from where it was. */
  brief(conversationId) {
    const folder = this.folder(conversationId);
    const state = {
      pending: tr('proposée, en attente de l’utilisateur', 'proposed, waiting for the user'),
      approved: tr('appliquée', 'applied'),
      rejected: tr('refusée par l’utilisateur', 'refused by the user'),
      undone: tr('annulée par l’utilisateur, le fichier est revenu comme avant', 'undone by the user, the file is as it was before'),
    };
    const last = new Map();
    for (const c of this._rows(conversationId)) if (state[c.status]) last.set(c.path, c);
    const run = this.runs(conversationId).at(-1);
    return [
      tr(`[Mode Code] Dossier de travail : ${folder || 'aucun'}.`, `[Code mode] Working folder: ${folder || 'none'}.`),
      tr(
        'Cherche avec code_list_files, lis avec code_read_file, puis propose avec code_propose_edit : un appel par fichier, « find » et « replace » pour un petit changement. Si plusieurs fichiers changent, donne d’abord ton plan en quelques lignes. Rien n’est écrit sans l’accord de l’utilisateur. Ne dis jamais qu’un test est passé sans l’avoir vu.',
        'Search with code_list_files, read with code_read_file, then propose with code_propose_edit: one call per file, “find” and “replace” for a small change. When several files change, give your plan first in a few lines. Nothing is written without the user’s consent. Never say a test passed without having seen it.'
      ),
      last.size &&
        `${tr('Fichiers de cette session :', 'Files of this session:')}\n${[...last.values()]
          .slice(-40)
          .map((c) => `- ${c.path} : ${state[c.status]}`)
          .join('\n')}`,
      run && tr(`Dernière commande lancée : ${run.command} (code de sortie ${run.code})`, `Last command run: ${run.command} (exit code ${run.code})`),
    ]
      .filter(Boolean)
      .join('\n');
  }
}
