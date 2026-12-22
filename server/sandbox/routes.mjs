// Routes under /api/sandbox and /api/files. Seeing and stopping is for every client; the settings, for the computer.
import fs from 'node:fs';
import path from 'node:path';
import { preview } from '../files/preview.mjs';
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
export function createSandboxRoutes({ sandbox, kept, made, db, readText, ingest, desktopOnly }) {
  const status = async (again) => ({
    ...(await sandbox.check(again)),
    system: process.platform,
    hosted: sandbox.hosted,
    settings: sandbox.settings(),
    defaults: LIMITS,
    registries: REGISTRIES,
  });

  /** Kept in the Library, or in a project where its text also joins the documents the models read. */
  const keep = async (file, { name, projectId, ...from }) => {
    if (projectId && !db.listProjects().some((x) => x.id === projectId)) throw fail(tr('Projet introuvable.', 'Project not found.'), 404);
    const copy = await kept.keep(file, { name, projectId, ...from });
    let read = false;
    if (projectId) {
      const text = await readText(file, name).catch(() => '');
      // A picture has none: it is only kept.
      if (text.trim()) {
        await ingest({ projectId, filename: name, content: text });
        read = true;
      }
    }
    return { file: copy, read };
  };
  /** A file of the Library, or one joined to an answer. */
  const found = (id) => (kept.has(id) ? { ...kept.get(id), file: path.join(kept.originals.dir, kept.get(id).id) } : { ...made.get(id), file: made.path(id) });

  return async function handle({ method, path: parts, query, body, res, caller }) {
    const [base, kind, id, action] = parts;
    const get = method === 'GET';
    if (base === 'files') {
      if (get && !kind) return { files: kept.list() };
      if (get && id === 'preview') return { preview: await preview(found(kind).file, found(kind).name) };
      if (get) return (await sendFile(res, found(kind).file, found(kind).name), true);
      if (method === 'POST' && id === 'keep') {
        const f = made.get(kind);
        const [origin, ...originId] = f.owner.split(':');
        return keep(made.path(kind), { name: path.posix.basename(f.name), origin, originId: originId.join(':'), projectId: String((await body()).projectId || ''), model: f.model });
      }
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
      return keep(sandbox.file(run.box_id, p.name), {
        name: path.basename(String(p.name)),
        origin: run.owner.split(':')[0],
        originId: run.owner.split(':').slice(1).join(':'),
        projectId: String(p.projectId || ''),
        model: run.model,
      });
    }
    return null;
  };
}
