// The folder of a conversation: what is never opened, one question when a message names one, what changed since the
// start, the page to show, and nothing of it in another conversation.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanFolder, folderIn, freshFolder, refusedFolder } from '../../server/code/folders.mjs';
import { pageOf, Previews } from '../../server/code/preview.mjs';
import { gitDo, gitState, Sessions } from '../../server/code/session.mjs';
import { appHeaders, rawRequest, startTestServer, tempDir } from '../security/helpers.mjs';

const real = () => fs.realpathSync(tempDir());

describe('what is never opened', () => {
  it('the disk, the system, the home, the keys, the data of OpenLab', () => {
    const home = real();
    fs.mkdirSync(path.join(home, '.ssh'));
    fs.mkdirSync(path.join(home, 'Projets', 'site'), { recursive: true });
    const why = (p, o = {}) => refusedFolder(p, { home, ...o });
    expect(why('/')).toMatch(/disque/);
    expect(why(home)).toMatch(/personnel/);
    expect(why(path.dirname(home))).toMatch(/personnel/);
    expect(why(path.join(home, '.ssh'))).toMatch(/clés/);
    expect(why('relatif')).toMatch(/pas valable/);
    if (process.platform !== 'win32') expect(why('/etc')).toMatch(/système/);
    const ok = path.join(home, 'Projets', 'site');
    expect(why(ok)).toBe('');
    expect(why(ok, { dataDir: path.join(ok, 'data') })).toMatch(/OpenLab/);
    expect(cleanFolder({ path: ok, access: 'admin' }, { home })).toEqual({ path: ok, access: 'write' });
    expect(cleanFolder({ path: path.join(home, 'absent'), access: 'write' }, { home })).toBe(null);
  });
  it('finds the folder a message names, spaces included; a new one has the name of the request', () => {
    const home = real();
    const dir = path.join(home, 'Mes photos', 'été');
    fs.mkdirSync(dir, { recursive: true });
    if (process.platform !== 'win32') {
      expect(folderIn(`Range les images de ${dir} par date`, { home })).toBe(dir);
      expect(folderIn('Range ~/Mes photos/été, merci', { home })).toBe(dir);
    }
    expect(folderIn('Va sur https://exemple.fr/a/b et lis', { home })).toBe('');
    expect(folderIn('Explique le rapport 3/4', { home })).toBe('');
    const base = real();
    expect(freshFolder('Crée une application qui gère les réservations de salles', { base })).toEqual({ path: path.join(base, 'application-gere-reservations-salles'), access: 'write', fresh: true });
    fs.mkdirSync(path.join(base, 'projet'));
    expect(freshFolder('!!!', { base }).path).toBe(path.join(base, 'projet-2'));
  });
});

describe('what changed since the start', () => {
  it('by a tool, a command or the user; the Git of the project is not touched; one file goes back', async () => {
    const root = real();
    fs.writeFileSync(path.join(root, 'a.txt'), 'un\ndeux\n');
    fs.writeFileSync(path.join(root, 'b.txt'), 'b\n');
    await gitDo(root, { action: 'init' });
    const s = new Sessions(tempDir());
    expect(await s.start('c', root)).toBe(true);
    expect(await s.changes('c')).toEqual({ known: true, files: [] });
    fs.writeFileSync(path.join(root, 'a.txt'), 'zéro\nun\ndeux\n');
    fs.rmSync(path.join(root, 'b.txt'));
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(root, 'node_modules', 'x'), 'x');
    fs.writeFileSync(path.join(root, 'été.txt'), 'neuf\n');
    const { files } = await s.changes('c');
    expect(files.map((f) => [f.path, f.status, f.added, f.removed])).toEqual([['a.txt', 'changed', 1, 0], ['b.txt', 'deleted', 0, 1], ['été.txt', 'created', 1, 0]]);
    expect(await s.diff('c', 'a.txt')).toMatchObject({ added: 1, removed: 0, status: 'changed' });
    await expect(s.diff('c', '../x')).rejects.toThrow();
    // The same start after a restart: nothing is taken again as the beginning.
    expect((await new Sessions(path.dirname(s.dir)).changes('c')).files).toHaveLength(3);
    await s.restore('c', 'b.txt');
    await s.restore('c', 'été.txt');
    expect(fs.readFileSync(path.join(root, 'b.txt'), 'utf-8')).toBe('b\n');
    expect((await s.changes('c')).files.map((f) => f.path)).toEqual(['a.txt']);
    expect(await gitState(root)).toMatchObject({ repo: true, branch: 'main', changed: expect.any(Number) });
    s.forget('c');
    expect(await s.changes('c')).toEqual({ known: false, files: [] });
  });
  it('a folder that does not exist yet: all of it is new', async () => {
    const root = path.join(real(), 'neuf');
    const s = new Sessions(tempDir());
    expect(await s.start('n', root)).toBe(true);
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'index.html'), '<p>1</p>\n');
    expect((await s.changes('n')).files).toEqual([{ path: 'index.html', status: 'created', added: 1, removed: 0, binary: false }]);
    expect(await s.diff('n', 'index.html')).toMatchObject({ status: 'created', added: 1 });
  });
  it('Git by hand: a branch, a commit; a name that would be an option is refused', async () => {
    const root = real();
    process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'x';
    await gitDo(root, { action: 'init' });
    fs.writeFileSync(path.join(root, '.git', 'config'), '[user]\n\tname = x\n\temail = x@x\n', { flag: 'a' });
    fs.writeFileSync(path.join(root, 'a'), '1');
    expect(await gitDo(root, { action: 'commit', message: 'premier' })).toMatchObject({ branch: 'main', changed: 0 });
    expect(await gitDo(root, { action: 'branch', name: 'essai/1' })).toMatchObject({ branch: 'essai/1' });
    for (const name of ['-f', 'a..b', 'a b', '']) await expect(gitDo(root, { action: 'branch', name })).rejects.toThrow();
  });
});

describe('the page of a folder', () => {
  it('is shown from this computer only, and gives no secret; one that must be built is not', async () => {
    const root = real();
    expect(pageOf(root)).toBe('');
    fs.writeFileSync(path.join(root, 'index.html'), '<script src="/src/main.tsx"></script>');
    expect(pageOf(root)).toBe('');
    fs.writeFileSync(path.join(root, 'index.html'), '<h1>Salut</h1>');
    fs.writeFileSync(path.join(root, '.env'), 'K=secret');
    const p = new Previews();
    const url = await p.open(root);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/index\.html$/);
    expect(await (await fetch(url)).text()).toBe('<h1>Salut</h1>');
    expect((await fetch(new URL('/.env', url))).status).toBe(404);
    expect((await rawRequest(new URL(url).origin, { path: '/%2e%2e/%2e%2e/etc/passwd' })).status).toBe(404);
    expect((await rawRequest(new URL(url).origin, { path: '/index.html', headers: { host: 'pirate.fr' } })).status).toBe(403);
    p.close();
  });

  it('has the same address after a restart: an application finds again what was written in it', async () => {
    const root = real();
    fs.writeFileSync(path.join(root, 'index.html'), '<h1>Salut</h1>');
    let kept = {};
    const ports = { get: () => kept, set: (v) => (kept = v) };
    const one = new Previews(ports);
    const url = await one.open(root);
    one.close();
    const two = new Previews(ports);
    expect(await two.open(root)).toBe(url);
    // Another program took it: shown elsewhere, and its own address is not forgotten.
    const three = new Previews(ports);
    const other = await three.open(root);
    expect(other).not.toBe(url);
    expect(await (await fetch(other)).text()).toBe('<h1>Salut</h1>');
    expect(Object.values(kept)).toEqual([Number(new URL(url).port)]);
    two.close();
    three.close();
  });
});

describe('in a conversation', () => {
  let srv;
  let model;
  let next = [];
  const seen = [];
  beforeAll(async () => {
    model = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        if (req.url.endsWith('/models')) return res.end('{"data":[]}');
        seen.push(JSON.parse(b));
        const r = next.shift() || 'Fini.';
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ choices: [{ delta: typeof r === 'string' ? { content: r } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: r[0], arguments: JSON.stringify(r[1]) } }] } }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise((r) => model.listen(0, '127.0.0.1', r));
    srv = await startTestServer();
    await post('/api/providers', { id: 'f', name: 'f', type: 'openai-compat', base_url: `http://127.0.0.1:${model.address().port}/v1`, enabled: true });
  });
  beforeEach(() => ((seen.length = 0), (next = [])));
  afterAll(async () => {
    await srv.stop();
    model.close();
  });
  const post = (p, body) => rawRequest(srv.base, { method: 'POST', path: p, headers: appHeaders, body });
  const get = async (p) => (await rawRequest(srv.base, { path: p, headers: appHeaders })).json;
  /** Sends, and answers the question about the folder as the user would. */
  const send = async (body, answer) => {
    const res = await fetch(`${srv.base}/api/chat/send`, { method: 'POST', headers: appHeaders, body: JSON.stringify({ model: 'f:deepseek-v4-1-flash', ...body }) });
    const events = [];
    let held = '';
    for await (const chunk of res.body) {
      held += Buffer.from(chunk).toString('utf-8');
      const parts = held.split('\n\n');
      held = parts.pop();
      for (const p of parts) {
        const ev = JSON.parse(p.slice(5));
        events.push(ev);
        if (ev.type === 'folder_request') await post('/api/code/folder/answer', { id: ev.id, path: ev.path, access: answer });
      }
    }
    return { events, id: events.find((e) => e.type === 'started').conversationId, asked: events.find((e) => e.type === 'folder_request'), tools: (seen[0]?.tools || []).map((t) => t.function.name) };
  };

  it.skipIf(process.platform === 'win32').each([
    ['write', ['code_shell', 'code_edit_file', 'code_read_file']],
    ['read', ['code_read_file']],
    ['deny', []],
  ])('a message in Chat that names a folder: asked once, answered « %s »', async (answer, has) => {
    const root = real();
    const { asked, tools, id } = await send({ content: `Que contient ${root} ?` }, answer);
    expect(asked).toMatchObject({ path: root });
    expect(has.every((t) => tools.includes(t))).toBe(true);
    if (answer !== 'write') expect(tools.filter((t) => /shell|edit|write|delete/.test(t) && t.startsWith('code_'))).toEqual([]);
    if (answer === 'deny') return expect(tools.some((t) => t.startsWith('code_'))).toBe(false);
    // Not asked again there; and closed for every other conversation.
    seen.length = 0;
    expect((await send({ content: `Et ${root} ?`, conversationId: id })).asked).toBeUndefined();
    seen.length = 0;
    expect((await send({ content: 'Bonjour' })).tools.some((t) => t.startsWith('code_'))).toBe(false);
  });

  it('in Code without a folder: one of its own, made with the first file; its changes and its page are there', async () => {
    const home = os.homedir;
    os.homedir = () => base;
    const base = real();
    next = [['code_write_file', { path: 'index.html', content: '<h1>Salles</h1>\n' }]];
    const { id } = await send({ content: 'Crée un site de réservation', mode: 'code', folder: null });
    const s = await get(`/api/code/session/${id}`);
    os.homedir = home;
    expect(s).toMatchObject({ folder: { access: 'write', there: true }, files: [{ path: 'index.html', status: 'created', added: 1 }], url: expect.stringMatching(/^http:\/\/127\.0\.0\.1/) });
    expect((await get(`/api/code/session/${id}/diff?path=index.html`)).diff.hunks[0].lines[0].text).toBe('<h1>Salles</h1>');
    expect((await get(`/api/code/session/${id}/files`)).files).toEqual(['index.html']);
    // Found again in the Library, under the name its page gives itself; two readings at once do not fight.
    fs.writeFileSync(path.join(s.folder.path, 'index.html'), '<title>Salles &amp; clés</title>\n');
    const made = (await Promise.all([get('/api/code/made'), get(`/api/code/session/${id}`), get('/api/code/made')]))[2].made;
    expect(made.filter((m) => m.conversation_id === id)).toEqual([expect.objectContaining({ title: 'Salles & clés', name: s.folder.name, path: s.folder.path, page: true, files: 1 })]);
    expect((await get(`/api/code/session/${id}/page`)).url).toBe(s.url);
    await post(`/api/code/session/${id}/restore`, { path: 'index.html' });
    expect((await get(`/api/code/session/${id}`)).files).toEqual([]);
    expect((await get('/api/code/made')).made.some((m) => m.conversation_id === id)).toBe(false);
    fs.rmSync(s.folder.path, { recursive: true, force: true });
  });

  it('a phone reads it only, and cannot open one: a command in Auto is for the computer', async () => {
    const root = real();
    const { id } = await send({ content: 'salut', mode: 'code', folder: { path: root, access: 'write' } });
    await post('/api/settings/remote', { value: { enabled: true } });
    const { code } = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json;
    const { token } = (await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code } })).json;
    const phone = (body) => rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: { model: 'f:deepseek-v4-1-flash', mode: 'code', executionMode: 'Auto', ...body } });
    seen.length = 0;
    next = [['code_shell', { command: 'touch pirate' }]];
    await phone({ content: 'vas-y', conversationId: id });
    expect(seen[0].tools.map((t) => t.function.name).filter((n) => /^code_(shell|write|edit|delete)/.test(n))).toEqual([]);
    expect(fs.readdirSync(root)).toEqual([]);
    seen.length = 0;
    await phone({ content: 'ouvre', folder: { path: root, access: 'write' } });
    expect(seen[0].tools?.some((t) => t.function.name.startsWith('code_'))).toBeFalsy();
    // The folder of the conversation itself did not change.
    expect((await get(`/api/conversations/${id}`)).conversation.settings.folder.access).toBe('write');
    await post('/api/settings/remote', { value: { enabled: false } });
  });

  it('the window gives a folder, or takes it back; a place that is never opened is not', async () => {
    const root = real();
    const { id } = await send({ content: 'salut', mode: 'chat', folder: { path: root, access: 'read' } });
    expect((await get(`/api/conversations/${id}`)).conversation.settings.folder).toMatchObject({ path: root, access: 'read' });
    await send({ content: 'salut', conversationId: id, folder: null });
    expect((await get(`/api/conversations/${id}`)).conversation.settings.folder).toBe(null);
    const no = await send({ content: 'salut', folder: { path: '/', access: 'write' } });
    expect((await get(`/api/conversations/${no.id}`)).conversation.settings.folder).toBe(null);
    expect((await post('/api/code/folder/check', { path: '/' })).json).toMatchObject({ ok: false });
  });
});
