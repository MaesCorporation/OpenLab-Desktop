// Routes under /api/sandbox and /api/files. Seeing and stopping is for every client; the settings, for the computer.
import fs from 'node:fs';
import path from 'node:path';
import { REGISTRIES } from './sandbox.mjs';
import { LIMITS } from './platform.mjs';
import { tr } from '../i18n.mjs';

const fail = (message, status) => Object.assign(new Error(message), { status });

/** Never shown as a page by the browser: the window reads the bytes, or saves them. */
export function sendFile(res, file, name) {
  const fd = fs.openSync(file, 'r');
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`,
    'Content-Length': fs.fstatSync(fd).size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  return new Promise((done) =>
    fs
      .createReadStream('', { fd })
      .on('error', () => res.destroy())
      .pipe(res)
      .on('close', done)
  );
}

/** @returns {Promise<object|null|true>} the answer, null when there is no such route, true when it was already sent */
export function createSandboxRoutes({ sandbox, kept, db, readText, ingest, desktopOnly }) {
  const status = async (again) => ({
    ...(await sandbox.check(again)),
    system: process.platform,
    hosted: sandbox.hosted,
    settings: sandbox.settings(),
    defaults: LIMITS,
    registries: REGISTRIES,
  });

  return async function handle({ method, path: parts, query, body, res, caller }) {
    const [base, kind, id, action] = parts;
    const get = method === 'GET';
    if (base === 'files') {
      if (get && !kind) return { files: kept.list() };
      if (get) return (await sendFile(res, path.join(kept.originals.dir, kept.get(kind).id), kept.get(kind).name), true);
      if (method === 'DELETE' && kind) return (kept.remove(kind), { files: kept.list() });
      return null;
    }
    if (!kind) return get ? status(false) : null;
    if (kind === 'check' && method === 'POST') return status(true);
    if (kind === 'settings' && method === 'POST') {
      desktopOnly(caller);
      const p = await body();
      db.setSetting('sandbox', { ...(db.getSetting('sandbox', {}) || {}), ...p });
      db.setSetting('sandbox', sandbox.settings()); // only what is known, cleaned
      sandbox.changed();
      return status(false);
    }
    if (kind === 'boxes') {
      if (get) return { boxes: sandbox.boxes() };
      if (method === 'DELETE') {
        for (const b of sandbox.boxes()) if (!id || b.id === id) await sandbox.destroy(b.id);
        return { boxes: sandbox.boxes() };
      }
      return null;
    }
    if (kind !== 'runs') return null;
    if (!id) return get ? { runs: sandbox.list({ owner: query.get('owner') || '' }) } : null;
    const run = sandbox.get(id);
    if (get && !action) return { run };
    if (get && action === 'file') return (await sendFile(res, sandbox.file(run.box_id, query.get('name')), query.get('name')), true);
    if (method !== 'POST') return null;
    if (action === 'stop') return (sandbox.stop(id), { ok: true });
    if (action === 'again') {
      const out = await sandbox.again(id, await body());
      return out.ask ? out : { run: sandbox.get(out.run_id) };
    }
    if (action === 'keep') {
      const p = await body();
      const projectId = String(p.projectId || '');
      if (projectId && !db.listProjects().some((x) => x.id === projectId)) throw fail(tr('Projet introuvable.', 'Project not found.'), 404);
      const file = sandbox.file(run.box_id, p.name);
      const name = path.basename(String(p.name));
      const made = await kept.keep(file, {
        name,
        origin: run.owner.split(':')[0],
        originId: run.owner.split(':').slice(1).join(':'),
        projectId,
        model: run.model,
      });
      // In a project, its text also joins the documents the models read. A picture has none: it is only kept.
      let read = false;
      if (projectId) {
        const text = await readText(file, name).catch(() => '');
        if (text.trim()) {
          await ingest({ projectId, filename: name, content: text });
          read = true;
        }
      }
      return { file: made, read };
    }
    return null;
  };
}
