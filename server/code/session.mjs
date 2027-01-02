// What changed in a folder since the conversation started, whatever changed it: a tool, a command, or the user. Kept in
// a small Git store of its own, outside of the folder: the Git of the project is never touched.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { cleanEnv } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';
import { resolveInside } from '../security/paths.mjs';
import { shortDiff } from './diff.mjs';
import { decodeText } from './textfile.mjs';
import { SKIPPED } from './tools.mjs';

const run = promisify(execFile);
/** A very big folder is not copied: its own Git says what changed, when it has one. */
const START_MS = 20_000;

export class Sessions {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'sessions');
    /** Readings under way: two at once would fight for the same store. */
    this.reading = new Map();
  }
  _store(id) {
    return path.join(this.dir, crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 24));
  }

  async _git(id, root, args, { timeout = 30_000, ...more } = {}) {
    const env = cleanEnv(process.env, { GIT_DIR: this._store(id), GIT_WORK_TREE: root, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
    // No program of the folder is run by a filter or a hook that its files would ask for.
    const { stdout } = await run('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', '-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', ...args], { cwd: root, env, timeout, maxBuffer: 50_000_000, windowsHide: true, ...more });
    return stdout;
  }

  /** The state of the folder when it starts. Once for a conversation and its folder. */
  async start(id, root) {
    const store = this._store(id);
    const mark = path.join(store, 'openlab.json');
    try {
      if (JSON.parse(fs.readFileSync(mark, 'utf-8')).root === root) return true;
    } catch {
      // Not started yet.
    }
    fs.rmSync(store, { recursive: true, force: true });
    try {
      fs.mkdirSync(store, { recursive: true });
      if (!fs.existsSync(root)) {
        fs.writeFileSync(mark, JSON.stringify({ root, tree: '' }));
        return true;
      }
      await this._git(id, root, ['init', '-q']);
      const tree = await this._tree(id, root, START_MS);
      fs.writeFileSync(mark, JSON.stringify({ root, tree }));
      return true;
    } catch {
      // No Git on this computer, or too big: the panel says so.
      fs.rmSync(store, { recursive: true, force: true });
      return false;
    }
  }

  async _tree(id, root, timeout) {
    const store = this._store(id);
    if (!fs.existsSync(path.join(store, 'HEAD'))) await this._git(id, root, ['init', '-q']);
    fs.mkdirSync(path.join(store, 'info'), { recursive: true });
    fs.writeFileSync(path.join(store, 'info', 'exclude'), `${[...SKIPPED].join('\n')}\n*.sqlite\n*.sqlite-*\n`);
    await this._git(id, root, ['add', '-A', '--', '.'], { timeout });
    return (await this._git(id, root, ['write-tree'])).trim();
  }

  _mark(id) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this._store(id), 'openlab.json'), 'utf-8'));
    } catch {
      return null;
    }
  }

  /**
   * @returns {Promise<{known:boolean, files:{path:string, status:'created'|'changed'|'deleted', added:number, removed:number, binary:boolean}[]}>}
   */
  changes(id) {
    const now = this.reading.get(id) || this._changes(id).finally(() => this.reading.delete(id));
    this.reading.set(id, now);
    return now;
  }

  async _changes(id) {
    const mark = this._mark(id);
    if (!mark || !fs.existsSync(mark.root)) return { known: Boolean(mark), files: [] };
    const now = await this._tree(id, mark.root, START_MS);
    const from = mark.tree || EMPTY;
    if (from === now) return { known: true, files: [] };
    const status = new Map((await this._git(id, mark.root, ['diff', '--no-renames', '--name-status', '-z', from, now])).split('\0').reduce((l, x, i, a) => (i % 2 === 0 && a[i + 1] ? [...l, [a[i + 1], x[0]]] : l), []));
    const files = (await this._git(id, mark.root, ['diff', '--no-renames', '--numstat', '-z', from, now]))
      .split('\0')
      .filter(Boolean)
      .map((l) => {
        const [added, removed, ...name] = l.split('\t');
        const file = name.join('\t');
        return { path: file, status: { A: 'created', D: 'deleted' }[status.get(file)] || 'changed', added: Number(added) || 0, removed: Number(removed) || 0, binary: added === '-' };
      });
    return { known: true, files };
  }

  async _before(id, mark, file) {
    if (!mark.tree) return null;
    return this._git(id, mark.root, ['show', `${mark.tree}:${file}`], { encoding: 'buffer' }).catch(() => null);
  }

  async diff(id, file) {
    const mark = this._mark(id);
    if (!mark) throw Object.assign(new Error(tr('Rien n’est gardé pour cette discussion.', 'Nothing is kept for this conversation.')), { status: 404 });
    const target = resolveInside(mark.root, file);
    const before = await this._before(id, mark, file);
    const after = fs.existsSync(target) ? fs.readFileSync(target) : null;
    if ([before, after].some((b) => b?.subarray(0, 8000).includes(0) || (b?.length || 0) > 2_000_000)) return { binary: true };
    return { status: before === null ? 'created' : after === null ? 'deleted' : 'changed', file, ...shortDiff(before ? decodeText(before) : '', after ? decodeText(after) : '', { around: 3, maxLines: 3000 }) };
  }

  /** As it was when the conversation started: one file. */
  async restore(id, file) {
    const mark = this._mark(id);
    if (!mark) throw Object.assign(new Error(tr('Rien n’est gardé pour cette discussion.', 'Nothing is kept for this conversation.')), { status: 404 });
    const target = resolveInside(mark.root, file);
    const before = await this._before(id, mark, file);
    if (before === null) fs.rmSync(target, { force: true });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, before);
    }
  }

  forget(id) {
    fs.rmSync(this._store(id), { recursive: true, force: true });
  }
}
/** The tree of nothing, the same in every Git. */
const EMPTY = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

// --- The Git of the project itself, for its user ---------------------------------------------------------------------

const git = async (root, args, more = {}) => {
  try {
    return (await run('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, env: cleanEnv(), timeout: 60_000, maxBuffer: 20_000_000, windowsHide: true, ...more })).stdout.trim();
  } catch (err) {
    throw Object.assign(new Error(String(err.stderr || err.message).trim().slice(0, 600)), { status: 400 });
  }
};

/** @returns {Promise<{repo:boolean, branch:string, changed:number, ahead:number, remote:string}>} */
export async function gitState(root) {
  const none = { repo: false, branch: '', changed: 0, ahead: 0, remote: '' };
  if (!root || !fs.existsSync(root)) return none;
  const top = await git(root, ['rev-parse', '--show-toplevel']).catch(() => '');
  if (!top) return none;
  const [branch, status, ahead, remote] = await Promise.all([
    git(root, ['branch', '--show-current']).catch(() => ''),
    git(root, ['status', '--porcelain']).catch(() => ''),
    git(root, ['rev-list', '--count', '@{upstream}..HEAD']).catch(() => '0'),
    git(root, ['remote', 'get-url', 'origin']).catch(() => ''),
  ]);
  return { repo: true, branch, changed: status ? status.split('\n').length : 0, ahead: Number(ahead) || 0, remote: remote.replace(/\/\/[^@/]*@/, '//') };
}

const BRANCH = /^(?!-)(?!.*(?:\.\.|\/\/|@\{|\\|\s|[~^:?*[]))[\w./-]{1,120}(?<![./])$/;

/** What the user does by hand from the panel. @param {{action:'init'|'branch'|'commit', name?:string, message?:string}} p */
export async function gitDo(root, { action, name = '', message = '' }) {
  if (action === 'init') await git(root, ['init', '-q', '-b', 'main']);
  else if (action === 'branch') {
    if (!BRANCH.test(name)) throw Object.assign(new Error(tr('Ce nom de branche n’est pas valable.', 'This branch name is not valid.')), { status: 400 });
    await git(root, ['switch', '-c', name]);
  } else if (action === 'commit') {
    if (!message.trim()) throw Object.assign(new Error(tr('Écrivez ce qui a changé.', 'Write what changed.')), { status: 400 });
    await git(root, ['add', '-A']);
    await git(root, ['commit', '-q', '-m', message.trim()]);
  } else throw Object.assign(new Error('Action inconnue.'), { status: 400 });
  return gitState(root);
}
