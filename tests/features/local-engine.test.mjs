// Built-in engine: real HTTP downloads (with injected faults) against a local server, and
// real child processes running a stand-in for llama-server.
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LocalEngine, contextFor, splitWav } from '../../server/engine/engine.mjs';
import { ENGINE_BUILDS, ENGINE_TAG, MODEL_CATALOG } from '../../server/engine/manifest.mjs';
import { APP_SECRET, rawRequest, startTestServer, tempDir } from '../security/helpers.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-llama-server.mjs');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function until(fn, what = 'condition', ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timeout: ${what}`);
}

const DATA = { alpha: crypto.randomBytes(3_000_000), beta: crypto.randomBytes(400_000), broken: crypto.randomBytes(1000), ears: crypto.randomBytes(300_000), 'mmproj-ears': crypto.randomBytes(200_000) };
let archive;
let server;
let base;
let fault = null; // (req, res, body, start) => true when it handled the request
let requests = [];

beforeAll(async () => {
  const dir = tempDir();
  const exe = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  fs.mkdirSync(path.join(dir, 'build'));
  fs.writeFileSync(path.join(dir, 'build', exe), 'stand-in');
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-czf', path.join(dir, 'e.tar.gz'), '-C', dir, 'build']);
  archive = fs.readFileSync(path.join(dir, 'e.tar.gz'));
  fs.rmSync(dir, { recursive: true, force: true });
  server = http.createServer((req, res) => {
    const name = path.basename(req.url).replace('.gguf', '');
    const body = name === 'engine' ? archive : DATA[name];
    const start = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
    requests.push({ name, start });
    if (!body) return res.writeHead(404).end();
    if (fault?.(req, res, body, start, name)) return;
    res.writeHead(start ? 206 : 200, { 'Content-Length': body.length - start, ...(start ? { 'Content-Range': `bytes ${start}-${body.length - 1}/${body.length}` } : {}) });
    res.end(body.subarray(start));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const spec = (name) => ({ file: `${name}.gguf`, size: DATA[name].length, sha256: sha(DATA[name]) });
const engines = [];
const options = (extra = {}) => ({
  fetchImpl: (url, init) => fetch(`${base}/${path.posix.basename(new URL(url).pathname)}`, init),
  catalog: ['alpha', 'beta', 'broken'].map((name) => ({ ...spec(name), name, repo: 'a/b', revision: 'r', license: 'MIT', use: ['x', 'x'] })),
  voiceModel: { ...spec('ears'), name: 'ears', repo: 'a/b', revision: 'r', license: 'MIT', projector: spec('mmproj-ears') },
  build: { file: 'engine.tar.gz', url: `${base}/engine`, size: archive.length, sha256: sha(archive) },
  command: (_exe, args) => [process.execPath, [FAKE, ...args]],
  download: { retryDelayMs: 5, retries: 3, stallMs: 400 },
  ...extra,
});
function make(dir = tempDir(), extra = {}) {
  const e = new LocalEngine(dir, options(extra));
  e.dir = dir;
  engines.push(e);
  return e;
}
const job = (e, id) => e.jobs.get(id);
const installed = (e, id) => until(() => e.installed().some((m) => m.id === id) && !job(e, id), `${id} installed`);
const partSize = (e, id) => (fs.existsSync(path.join(e.modelsDir, `${id}.gguf.part`)) ? fs.statSync(path.join(e.modelsDir, `${id}.gguf.part`)).size : 0);
const ask = async (s, content = 'hi') => {
  const res = await fetch(`${s.base_url}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${s.api_key}` }, body: JSON.stringify({ messages: [{ role: 'user', content }] }) });
  const text = await res.text();
  return { text, pid: Number(/pid (\d+)/.exec(text)?.[1]) };
};

afterEach(async () => {
  fault = null;
  requests = [];
  // Two engines can share a folder: close them all before deleting it.
  const used = engines.splice(0);
  await Promise.all(used.map((e) => e.close()));
  for (const e of used) fs.rmSync(e.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('model downloads', () => {
  it('installs the engine, then the model, byte for byte', async () => {
    const e = make();
    await e.download({ id: 'alpha' });
    await installed(e, 'alpha');
    expect(sha(fs.readFileSync(path.join(e.modelsDir, 'alpha.gguf')))).toBe(sha(DATA.alpha));
    expect(e.engineExe()).toBeTruthy();
    expect(fs.existsSync(path.join(e.engineRoot, 'engine.tar.gz'))).toBe(false);
    expect(e.models()[0]).toMatchObject({ fullId: 'openlab:alpha', isLocal: true });
    await expect(e.download({ id: 'alpha' })).rejects.toMatchObject({ status: 409 });
  });

  it('resumes after dropped connections instead of starting over', async () => {
    const e = make();
    let drops = 0;
    fault = (_q, res, body, start, name) => {
      if (name !== 'alpha' || drops++ >= 4) return false;
      res.writeHead(start ? 206 : 200, { 'Content-Length': body.length - start, ...(start ? { 'Content-Range': `bytes ${start}-${body.length - 1}/${body.length}` } : {}) });
      res.write(body.subarray(start, start + 500_000), () => setTimeout(() => res.destroy(), 30));
      return true;
    };
    await e.download({ id: 'alpha' });
    await installed(e, 'alpha');
    const starts = requests.filter((r) => r.name === 'alpha').map((r) => r.start);
    expect(starts.length).toBe(5);
    expect(starts.at(-1)).toBeGreaterThan(1_000_000);
    expect(sha(fs.readFileSync(path.join(e.modelsDir, 'alpha.gguf')))).toBe(sha(DATA.alpha));
  });

  it('recovers from a connection that goes silent, and from a server without Range support', async () => {
    const e = make();
    let n = 0;
    fault = (_q, res, body, _s, name) => {
      if (name !== 'alpha') return false;
      res.writeHead(200, { 'Content-Length': body.length });
      if (n++ === 0) res.write(body.subarray(0, 100_000)); // then nothing more
      else res.end(body);
      return true;
    };
    await e.download({ id: 'alpha' });
    await installed(e, 'alpha');
    expect(sha(fs.readFileSync(path.join(e.modelsDir, 'alpha.gguf')))).toBe(sha(DATA.alpha));
  });

  it('refuses a corrupted file and deletes it; the next attempt works', async () => {
    const e = make();
    fault = (_q, res, body, _s, name) => {
      if (name !== 'beta') return false;
      const wrong = Buffer.from(body);
      wrong[1234] ^= 1;
      res.end(wrong);
      return true;
    };
    await e.download({ id: 'beta' });
    await until(() => job(e, 'beta')?.status === 'error');
    expect(e.installed()).toEqual([]);
    expect(partSize(e, 'beta')).toBe(0);
    fault = null;
    await e.download({ id: 'beta' });
    await installed(e, 'beta');
  });

  it('never runs a corrupted engine', async () => {
    const e = make();
    fault = (_q, res, body, _s, name) => name === 'engine' && (res.end(Buffer.alloc(body.length)), true);
    await e.download({ id: 'beta' });
    await until(() => job(e, 'beta')?.status === 'error');
    expect(e.engineExe()).toBe(null);
    expect(fs.existsSync(e.engineDir)).toBe(false);
  });

  it('keeps the partial file when offline, and resumes after a restart of OpenLab', async () => {
    const dir = tempDir();
    const first = make(dir);
    let n = 0;
    fault = (_q, res, body, start, name) => {
      if (name !== 'alpha') return false;
      if (n++) return res.destroy(), true;
      res.writeHead(200, { 'Content-Length': body.length });
      res.write(body.subarray(start, 900_000), () => setTimeout(() => res.destroy(), 30));
      return true;
    };
    await first.download({ id: 'alpha' });
    await until(() => job(first, 'alpha')?.status === 'error');
    const kept = partSize(first, 'alpha');
    expect(kept).toBeGreaterThan(100_000);
    await first.close();

    fault = null;
    requests = [];
    const second = make(dir);
    expect(job(second, 'alpha')).toMatchObject({ status: 'paused', received: kept });
    await second.download({ id: 'alpha' });
    await installed(second, 'alpha');
    expect(requests.filter((r) => r.name === 'alpha')).toEqual([{ name: 'alpha', start: kept }]);
    expect(sha(fs.readFileSync(path.join(second.modelsDir, 'alpha.gguf')))).toBe(sha(DATA.alpha));
  });

  it('cancels running and queued downloads without leaving files', async () => {
    const e = make();
    fault = (_q, res, body, _s, name) => {
      if (name !== 'alpha') return false;
      res.writeHead(200, { 'Content-Length': body.length });
      const t = setInterval(() => res.write(Buffer.alloc(1000)), 10);
      res.on('close', () => clearInterval(t));
      return true;
    };
    await e.download({ id: 'alpha' });
    await e.download({ id: 'beta' });
    await until(() => partSize(e, 'alpha') > 0);
    e.cancel('beta');
    expect(job(e, 'beta')).toBeUndefined();
    e.cancel('alpha');
    await until(() => !job(e, 'alpha'));
    await e.queue;
    expect(fs.readdirSync(e.modelsDir)).toEqual([]);
  });

  it('refuses to start without enough disk space', async () => {
    const e = make(undefined, { catalog: [{ name: 'huge', repo: 'a/b', revision: 'r', file: 'huge.gguf', size: 1e18, sha256: '0'.repeat(64), license: '', use: ['', ''] }] });
    await expect(e.download({ id: 'huge' })).rejects.toMatchObject({ status: 507 });
  });

  it('rejects model names that would leave the models folder', async () => {
    const e = make();
    for (const id of ['../x', '..', 'a/b', 'a\\b', '']) await expect(e.remove(id)).rejects.toMatchObject({ status: 400 });
    await expect(e.files('../../etc')).rejects.toMatchObject({ status: 400 });
  });
});

describe('running models', () => {
  const ready = async (...ids) => {
    const e = make();
    for (const id of ids) await e.download({ id });
    for (const id of ids) await installed(e, id);
    return e;
  };

  it('shares one process, waits for answers before switching, and stops with the app', async () => {
    process.env.OPENLAB_TEST_TOKEN = 'secret';
    const e = await ready('alpha', 'beta');
    const [a1, a2] = await Promise.all([e.acquire('alpha'), e.acquire('alpha')]);
    const first = await ask(a1);
    delete process.env.OPENLAB_TEST_TOKEN;
    expect(first.text).toContain('alpha:');
    expect(first.text).toContain('env clean');
    expect((await ask(a2)).pid).toBe(first.pid);
    expect((await fetch(`${a1.base_url}/models`)).status).toBe(401);

    let switched = false;
    const b = e.acquire('beta').then((s) => ((switched = true), s));
    a1.release();
    await new Promise((r) => setTimeout(r, 300));
    expect(switched).toBe(false);
    a2.release();
    const beta = await b;
    const second = await ask(beta);
    expect(second.text).toContain('beta:');
    await until(() => !alive(first.pid), 'first engine stopped');
    await expect(e.remove('beta')).rejects.toMatchObject({ status: 409 });
    beta.release();
    await e.close();
    expect(alive(second.pid)).toBe(false);
  });

  it('explains a model that cannot load, then works again', async () => {
    const e = await ready('broken', 'beta');
    await expect(e.acquire('broken')).rejects.toThrow(/[Mm]émoire|memory/);
    const s = await e.acquire('beta');
    expect((await ask(s)).text).toContain('beta:');
    s.release();
  });

  it('can be stopped while loading, and restarts after the engine crashes', async () => {
    const e = await ready('beta');
    const ac = new AbortController();
    const p = e.acquire('beta', ac.signal);
    ac.abort();
    await expect(p).rejects.toThrow();
    const s = await e.acquire('beta');
    const { pid } = await ask(s);
    s.release();
    process.kill(pid, 'SIGKILL');
    await until(() => e.chat.current?.exited);
    const again = await e.acquire('beta');
    expect((await ask(again)).pid).not.toBe(pid);
    again.release();
  });

  it('stops an engine left behind by a crash of OpenLab', async () => {
    const dir = tempDir();
    const port = await new Promise((r) => {
      const s = http.createServer().listen(0, '127.0.0.1', () => {
        const { port: p } = s.address();
        s.close(() => r(p));
      });
    });
    const orphan = spawn(process.execPath, [FAKE, '--alias', 'x', '--host', '127.0.0.1', '--port', String(port)], { env: { ...process.env, LLAMA_API_KEY: 'k' }, stdio: 'ignore' });
    await until(() => fetch(`http://127.0.0.1:${port}/health`).then(() => true, () => false));
    fs.mkdirSync(path.join(dir, 'engine'));
    fs.writeFileSync(path.join(dir, 'engine', 'running.json'), JSON.stringify({ pid: orphan.pid, port, key: 'k' }));
    await make(dir).chat.cleanup;
    await until(() => orphan.exitCode !== null || orphan.signalCode !== null, 'orphan stopped');
  });
});

const wav = (seconds) => {
  const b = Buffer.alloc(44 + seconds * 32000);
  b.write('RIFF');
  b.write('data', 36);
  for (let i = 44; i < b.length; i += 2) b.writeInt16LE(5000 + (i % 1000), i);
  return b;
};

describe('dictation', () => {
  it('cuts long recordings at a pause, without losing a byte', () => {
    const long = wav(70);
    long.fill(0, 44 + 25 * 32000, 44 + 26 * 32000); // a pause at 25 s
    const parts = splitWav(long);
    expect(parts.length).toBe(3);
    expect(parts.every((p) => p.length <= 44 + 30 * 32000 && p.readUInt32LE(40) === p.length - 44)).toBe(true);
    expect(Math.floor((parts[0].length - 44) / 32000)).toBe(25);
    expect(Buffer.concat(parts.map((p) => p.subarray(44))).equals(long.subarray(44))).toBe(true);
  });

  it('installs both files, resumes after a restart, stays out of the chat models, and transcribes next to a chat', async () => {
    const dir = tempDir();
    const first = make(dir);
    await expect(first.transcribe(Buffer.from('RIFF'))).rejects.toMatchObject({ status: 409 });
    let n = 0;
    fault = (_q, res, body, _s, name) => {
      if (name !== 'mmproj-ears') return false;
      if (n++) return res.destroy(), true;
      res.writeHead(200, { 'Content-Length': body.length });
      res.write(body.subarray(0, 90_000), () => setTimeout(() => res.destroy(), 30));
      return true;
    };
    await first.download({ id: 'ears' });
    await until(() => job(first, 'ears')?.status === 'error');
    await first.close();
    fault = null;

    const e = make(dir);
    expect(job(e, 'ears')).toMatchObject({ status: 'paused', total: 500_000 });
    expect(job(e, 'ears').received).toBeGreaterThan(0);
    await e.download({ id: 'ears' });
    await until(() => e.voiceReady() && !job(e, 'ears'));
    expect(e.installed()).toEqual([]);
    expect((await e.state()).voice).toMatchObject({ id: 'ears', size: 500_000, installed: true });

    await e.download({ id: 'beta' });
    await installed(e, 'beta');
    const chat = await e.acquire('beta');
    const { pid } = await ask(chat);
    expect(await e.transcribe(wav(1))).toBe('ears true true');
    expect(await e.transcribe(wav(40))).toBe('ears true true ears true true');
    expect((await ask(chat)).pid).toBe(pid);
    chat.release();
    await e.remove('ears');
    expect(e.voiceReady()).toBe(false);
    expect(fs.readdirSync(e.modelsDir).filter((f) => f.includes('ears'))).toEqual([]);
  });

  it('a model of the catalogue comes with its sight, and one installed before is given it, then loaded again', async () => {
    const seeing = { ...spec('beta'), name: 'beta', repo: 'a/b', revision: 'r', license: 'MIT', use: ['x', 'x'], projector: spec('mmproj-ears') };
    const dir = tempDir();
    const old = make(dir);
    await old.download({ id: 'beta' });
    await installed(old, 'beta');
    expect(old.models()[0].supportsVision).toBe(false);
    await old.close();

    const e = make(dir, { catalog: [seeing] });
    let s = await e.state();
    expect(s.catalog[0]).toMatchObject({ vision: true, size: 600_000 });
    expect(s.installed[0]).toMatchObject({ id: 'beta', vision: false, sight: 200_000 });
    const before = await e.acquire('beta');
    expect((await ask(before)).text).toContain('sees false');
    before.release();
    await e.download({ id: 'beta' });
    await until(() => e.models()[0].supportsVision);
    await until(() => !job(e, 'beta'));
    s = await e.state();
    expect(s.installed[0]).toMatchObject({ vision: true, sight: 0 });
    await expect(e.download({ id: 'beta' })).rejects.toMatchObject({ status: 409 });
    const after = await e.acquire('beta');
    expect((await ask(after)).text).toContain('sees true');
    after.release();
    await e.remove('beta');
    expect(fs.readdirSync(e.modelsDir)).toEqual([]);
  });

  it('is refused without credentials, and for anything but a recording', async () => {
    const srv = await startTestServer({ engineOptions: options() });
    try {
      const headers = { 'X-OpenLab-App': APP_SECRET, 'Content-Type': 'application/json' };
      expect((await rawRequest(srv.base, { method: 'POST', path: '/api/transcribe', body: { wav: 'UklGRg==' } })).status).toBe(401);
      expect((await rawRequest(srv.base, { path: '/api/transcribe', headers })).json).toEqual({ ready: false });
      expect((await rawRequest(srv.base, { method: 'POST', path: '/api/transcribe', headers, body: { wav: 'AAAA' } })).status).toBe(400);
    } finally {
      await srv.stop();
    }
  });
});

describe('API and chat', () => {
  it('downloads through the API, lists the model and answers in a chat; phones are refused', async () => {
    const srv = await startTestServer({ engineOptions: options() });
    const call = (p, body, method = body ? 'POST' : 'GET') => rawRequest(srv.base, { method, path: p, headers: { 'X-OpenLab-App': APP_SECRET, 'Content-Type': 'application/json' }, body });
    try {
      expect((await rawRequest(srv.base, { path: '/api/local-models' })).status).toBe(401);
      expect((await call('/api/local-models/download', { id: 'beta' })).status).toBe(200);
      await until(async () => (await call('/api/local-models')).json.installed.length === 1);
      const { json } = await call('/api/models');
      expect(json.models[0].fullId).toBe('openlab:beta');
      const chat = await call('/api/chat/send', { content: 'hello', model: 'openlab:beta' });
      expect(chat.body).toContain('beta:');
      const conv = (await call('/api/conversations')).json.conversations[0];
      const reply = (await call(`/api/conversations/${conv.id}`)).json.conversation.messages.at(-1);
      expect(reply).toMatchObject({ role: 'assistant', provider: 'openlab' });
      expect(reply.usage).toMatchObject({ output: 3, costUsd: 0 });
      expect((await call('/api/local-models/delete', { id: 'beta' })).json.installed).toEqual([]);
    } finally {
      await srv.stop();
    }
  });
});

describe('a photo sent to a model of the engine', () => {
  it('reaches the one that sees, and is refused by the one that does not', async () => {
    const [plain, eyes] = ['alpha', 'beta'].map((name) => ({ ...spec(name), name, repo: 'a/b', revision: 'r', license: 'MIT', use: ['x', 'x'] }));
    const srv = await startTestServer({ engineOptions: options({ catalog: [plain, { ...eyes, projector: spec('mmproj-ears') }] }) });
    const call = (p, body, method = body ? 'POST' : 'GET') => rawRequest(srv.base, { method, path: p, headers: { 'X-OpenLab-App': APP_SECRET, 'Content-Type': 'application/json' }, body });
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const photo = { id: 'p1', name: 'a.png', type: 'image/png', size: 70, dataUrl: `data:image/png;base64,${png}` };
    try {
      for (const id of ['alpha', 'beta']) {
        await call('/api/local-models/download', { id });
        await until(async () => (await call('/api/local-models')).json.installed.some((m) => m.id === id));
      }
      const { models } = (await call('/api/models')).json;
      expect(['alpha', 'beta'].map((id) => models.find((m) => m.id === id).supportsVision)).toEqual([false, true]);
      const ask = async (model) => (await call('/api/chat/send', { content: 'Que vois-tu ?', model: `openlab:${model}`, attachments: [photo] })).body;
      expect(await ask('beta')).toContain('pictures 1');
      expect(await ask('alpha')).not.toContain('pictures 1');
    } finally {
      await srv.stop();
    }
  });
});

describe('manifest', () => {
  it('pins every download and picks a reasonable model', () => {
    for (const b of Object.values(ENGINE_BUILDS)) {
      expect(b.url).toContain(`github.com/ggml-org/llama.cpp/releases/download/${ENGINE_TAG}/`);
      expect(b.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const m of MODEL_CATALOG) {
      expect(m.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      if (m.projector) expect(m.projector).toEqual({ file: expect.stringMatching(/^mmproj-.*\.gguf$/), size: expect.any(Number), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    }
    const GB = 1024 ** 3;
    expect(contextFor(32 * GB)).toBe(32768);
  });
});
