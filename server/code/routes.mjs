// What the panel of a session of code asks: its folder, what changed, the page to show, its tests, its Git.
import fs from 'node:fs';
import path from 'node:path';
import { runCommand } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';
import { resolveInside } from '../security/paths.mjs';
import { testCommandOf } from './brief.mjs';
import { cleanFolder, refusedFolder } from './folders.mjs';
import { pageOf, titleOf } from './preview.mjs';
import { gitDo, gitState } from './session.mjs';
import { testsIn } from './testresult.mjs';
import { walk } from './tools.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status });

/**
 * @param {{db:object, code:object, sessions:object, previews:object, github:object, asks:Map<string, (v:object|null)=>void>, dataDir:string, onPreview?:(url:string)=>void}} deps `onPreview`: before the window is given an address to show
 * @returns {(p:{method:string, path:string[], query:URLSearchParams, body:()=>Promise<object>, app:boolean}) => Promise<object|null>} null: not one of these
 */
export function createCodeRoutes({ db, code, sessions, previews, github, asks, dataDir, onPreview = null }) {
  const folderOf = (id) => {
    const folder = db.getConversation(id)?.settings?.folder;
    if (!folder) throw fail(404, tr('Aucun dossier n’est ouvert pour cette discussion.', 'No folder is open for this conversation.'));
    return folder;
  };
  return async ({ method, path: [what, id = '', action = ''], query, body, app = false }) => {
    if (what === 'github') {
      if (method === 'GET' && !id) return github.account();
      // The key and the folders of this computer: from its own window only.
      if (!app) throw fail(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
      if (method === 'GET' && id === 'repos') return github.repos();
      if (method !== 'POST') return null;
      if (id === 'connect') return github.connect((await body()).token);
      if (id === 'disconnect') return github.disconnect();
      if (id === 'clone') return github.clone((await body()).repo);
      return null;
    }
    if (what === 'folder' && id === 'check' && method === 'POST') {
      const { path: p } = await body();
      const why = refusedFolder(p, { dataDir }) || (fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ? '' : tr('Ce dossier n’existe pas.', 'This folder does not exist.'));
      return { ok: !why, why, name: path.basename(String(p || '')) };
    }
    // The answer to the question a conversation is waiting for.
    if (what === 'folder' && id === 'answer' && method === 'POST') {
      const { id: ask, access, path: p } = await body();
      const resolve = asks.get(ask);
      if (!resolve) throw fail(404, tr('Cette question n’attend plus de réponse.', 'This question is not waiting for an answer any more.'));
      resolve(['read', 'write'].includes(access) ? cleanFolder({ path: p, access }, { dataDir }) : null);
      return { ok: true };
    }
    if (what === 'made' && !id && method === 'GET') return { made: await madeIn({ db, sessions }) };
    if (what !== 'session' || !id) return null;
    const folder = folderOf(id);
    const there = fs.existsSync(folder.path);
    const pageUrl = async () => {
      const url = code.running(id).findLast((j) => j.url)?.url || (there ? await previews.open(folder.path) : '');
      if (url) onPreview?.(url);
      return url;
    };
    // The application alone, for the Library.
    if (action === 'page' && method === 'GET') return { url: await pageUrl() };
    if (!action && method === 'GET') {
      const url = await pageUrl();
      return { folder: { path: folder.path, name: path.basename(folder.path), access: folder.access, there }, url, git: await gitState(folder.path), testCommand: there ? testCommandOf(folder.path) : '', running: code.running(id).map(({ command, url: at }) => ({ command, url: at })), ...(await sessions.changes(id)) };
    }
    if (action === 'diff' && method === 'GET') return { diff: await sessions.diff(id, query.get('path') || '') };
    if (action === 'files' && method === 'GET') return { files: there ? [...take(walk(folder.path), 3000)] : [] };
    if (action === 'file' && method === 'GET') return { text: code.read({ path: query.get('path'), limit: 2000 }, pathIn(folder.path, query.get('path')), query.get('path')) };
    if (action === 'github' && method === 'GET') return { github: { ...github.account(), ...(there && github.account().connected ? await github.state(folder.path) : {}) } };
    if (method !== 'POST') return null;
    if (action === 'stop') return { stopped: code.stop(id) };
    if (folder.access !== 'write') throw fail(403, tr('Ce dossier est ouvert en lecture seule.', 'This folder is open for reading only.'));
    if (action === 'restore') {
      await sessions.restore(id, (await body()).path);
      return { ok: true, ...(await sessions.changes(id)) };
    }
    if (action === 'git') return { git: await gitDo(folder.path, await body()) };
    if (action === 'github') {
      if (!app) throw fail(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
      const p = await body();
      const does = { push: () => github.push(folder.path, { sure: p.sure === true }), update: () => github.update(folder.path), pr: () => github.openPr(folder.path, p), merge: () => github.merge(folder.path, p) };
      if (!Object.hasOwn(does, p.action || '')) return null;
      return { github: { ...github.account(), ...(await does[p.action]()) }, git: await gitState(folder.path) };
    }
    if (action === 'tests') {
      const command = testCommandOf(folder.path);
      if (!command) throw fail(404, tr('Aucune commande de tests dans ce dossier.', 'No test command in this folder.'));
      const r = await runCommand({ command, cwd: folder.path, timeoutMs: 86_400_000 });
      return { command, code: r.code, ms: r.ms, output: r.output.slice(-40_000), tests: testsIn(r.output) };
    }
    return null;
  };
}

/** How many folders the Library looks at, the last used first. */
const MADE = 60;
/**
 * What the conversations made in folders of this computer, for the Library: the files stay where they are. One line for
 * each folder, under the last conversation that worked in it.
 */
async function madeIn({ db, sessions }) {
  const last = new Map();
  for (const c of db.listConversations(1000).sort((a, b) => b.updated_at.localeCompare(a.updated_at))) if (c.folder && !last.has(c.folder) && last.size < MADE && fs.existsSync(c.folder)) last.set(c.folder, c);
  const made = [];
  for (const [folder, c] of last) {
    // A folder that cannot be read now never hides the others.
    const files = (await sessions.changes(c.id).catch(() => null))?.files.filter((f) => f.status !== 'deleted').length;
    if (files) made.push({ conversation_id: c.id, title: titleOf(folder) || path.basename(folder), name: path.basename(folder), path: folder, page: Boolean(pageAt(folder)), files, updated_at: c.updated_at });
  }
  return made;
}

const pageAt = (folder) => {
  try {
    return pageOf(folder);
  } catch {
    return '';
  }
};

function* take(it, n) {
  for (const x of it) {
    if (n-- <= 0) return;
    yield x;
  }
}
const pathIn = (root, p) => resolveInside(root, String(p || ''));
