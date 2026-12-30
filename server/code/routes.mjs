// What the panel of a session of code asks: its folder, what changed, the page to show, its tests, its Git.
import fs from 'node:fs';
import path from 'node:path';
import { runCommand } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';
import { resolveInside } from '../security/paths.mjs';
import { testCommandOf } from './brief.mjs';
import { cleanFolder, refusedFolder } from './folders.mjs';
import { gitDo, gitState } from './session.mjs';
import { testsIn } from './testresult.mjs';
import { walk } from './tools.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status });

/**
 * @param {{db:object, code:object, sessions:object, previews:object, asks:Map<string, (v:object|null)=>void>, dataDir:string}} deps
 * @returns {(p:{method:string, path:string[], query:URLSearchParams, body:()=>Promise<object>}) => Promise<object|null>} null: not one of these
 */
export function createCodeRoutes({ db, code, sessions, previews, asks, dataDir }) {
  const folderOf = (id) => {
    const folder = db.getConversation(id)?.settings?.folder;
    if (!folder) throw fail(404, tr('Aucun dossier n’est ouvert pour cette discussion.', 'No folder is open for this conversation.'));
    return folder;
  };
  return async ({ method, path: [what, id = '', action = ''], query, body }) => {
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
    if (what !== 'session' || !id) return null;
    const folder = folderOf(id);
    const there = fs.existsSync(folder.path);
    if (!action && method === 'GET') {
      const url = code.running(id).findLast((j) => j.url)?.url || (there ? await previews.open(folder.path) : '');
      return { folder: { path: folder.path, name: path.basename(folder.path), access: folder.access, there }, url, git: await gitState(folder.path), testCommand: there ? testCommandOf(folder.path) : '', running: code.running(id).map(({ command, url: at }) => ({ command, url: at })), ...(await sessions.changes(id)) };
    }
    if (action === 'diff' && method === 'GET') return { diff: await sessions.diff(id, query.get('path') || '') };
    if (action === 'files' && method === 'GET') return { files: there ? [...take(walk(folder.path), 3000)] : [] };
    if (action === 'file' && method === 'GET') return { text: code.read({ path: query.get('path'), limit: 2000 }, pathIn(folder.path, query.get('path')), query.get('path')) };
    if (method !== 'POST') return null;
    if (action === 'stop') return { stopped: code.stop(id) };
    if (folder.access !== 'write') throw fail(403, tr('Ce dossier est ouvert en lecture seule.', 'This folder is open for reading only.'));
    if (action === 'restore') {
      await sessions.restore(id, (await body()).path);
      return { ok: true, ...(await sessions.changes(id)) };
    }
    if (action === 'git') return { git: await gitDo(folder.path, await body()) };
    if (action === 'tests') {
      const command = testCommandOf(folder.path);
      if (!command) throw fail(404, tr('Aucune commande de tests dans ce dossier.', 'No test command in this folder.'));
      const r = await runCommand({ command, cwd: folder.path, timeoutMs: 600_000 });
      return { command, code: r.code, ms: r.ms, output: r.output.slice(-40_000), tests: testsIn(r.output) };
    }
    return null;
  };
}

function* take(it, n) {
  for (const x of it) {
    if (n-- <= 0) return;
    yield x;
  }
}
const pathIn = (root, p) => resolveInside(root, String(p || ''));
