// Routes under /api/sandbox and /api/files. Seeing and stopping is for every client; the settings, for the computer.
import fs from 'node:fs';
import path from 'node:path';
import { extOf } from '../files/preview.mjs';
import { diffLines } from '../skills/diff.mjs';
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
export function createSandboxRoutes({ sandbox, kept, library, db, readText, ingest, desktopOnly }) {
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
  /** Bytes made for this answer, given as a file to save. */
  const sendBytes = (res, { data, name }) => {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`,
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
    return true;
  };

  async function files({ method, id, action, query, body, res }) {
    if (method === 'GET') {
      if (!id) return { files: await library.list(Object.fromEntries(query)) };
      if (action === 'preview') return { preview: await library.preview(id, query.get('entry') || '') };
      if (action === 'about') return { file: library.about(id) };
      if (action === 'text') return { text: await library.text(id) };
      if (action === 'diff') {
        const table = await library.changes(id, query.get('from')).catch(() => null);
        // A table is text with bars for a model; for the user, the bars go.
        const words = async (which) => (await library.text(which)).replace(/^\|[-:| ]+\|\n/gm, '').replace(/^\| (.*) \|$/gm, (_, l) => l.replaceAll(' | ', ' · '));
        return { table, lines: table ? null : diffLines(await words(query.get('from')), await words(id)) };
      }
      if (action === 'model') return { model: await library.model(id) };
      if (action === 'entry') return sendBytes(res, { data: await library.entry(id, query.get('name')), name: query.get('name') });
      if (action === 'export') return sendBytes(res, await library.export(id, query.get('to'), { sheet: Number(query.get('sheet')) || 0 }));
      if (action) return null;
      const f = library.find(id);
      if (query.get('use') === 'save') library.note(id, 'downloaded');
      return (await sendFile(res, f.file, f.name), true);
    }
    if (method === 'DELETE' && id && !action) return (await library.remove(id), { files: await library.list() });
    if (method !== 'POST') return null;
    if (action === 'try') return library.attempt(id, (await body()).ops);
    if (action === 'edit') return { file: await library.edit(id, (await body()).ops) };
    if (action === 'restore') return { file: await library.restore(id) };
    if (action === 'unpack') return library.unpack(id);
    if (action === 'run') {
      // The program of the user's own file: in the same box as its chat, under the same rules as one of a model.
      const f = library.find(id);
      const language = { py: 'python', js: 'javascript', mjs: 'javascript', cjs: 'javascript' }[extOf(f.name)];
      if (!language) throw fail(tr('Ce fichier n’est pas un programme que le bac à sable sait lancer.', 'This file is not a program the sandbox can run.'), 415);
      const owner = f.from === 'kept' ? `file:${f.id}` : f.row.owner;
      const out = await sandbox.run({ language, code: fs.readFileSync(f.file, 'utf8'), purpose: f.name }, { run: { box: owner }, author: tr('Vous', 'You') });
      return { runId: out.run_id || '', status: out.status || '', message: out.message || '' };
    }
    if (action !== 'keep') return null;
    const f = library.find(id);
    const [origin, ...rest] = f.from === 'kept' ? [f.row.origin, f.row.origin_id] : f.row.owner.split(':');
    const out = await keep(f.file, { name: f.name, origin, originId: rest.join(':'), projectId: String((await body()).projectId || ''), model: f.row.model || '', author: f.row.author || '' });
    library.note(id, 'kept');
    return out;
  }

  return async function handle({ method, path: parts, query, body, res, caller }) {
    const [base, kind, id, action] = parts;
    const get = method === 'GET';
    if (base === 'files') return files({ method, id: kind, action: id, query, body, res });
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
