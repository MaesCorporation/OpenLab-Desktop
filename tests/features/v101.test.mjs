// 1.0.1 features: Code terminal, tool list for per-tool permissions, local
// provider detection (first-launch wizard), highlighted search results.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestServer, rawRequest, appHeaders, tempDir } from '../security/helpers.mjs';
import { likeSnippet } from '../../server/db.mjs';

/** Collects the SSE events of a terminal command. */
async function terminal(base, command) {
  const res = await fetch(`${base}/api/code/terminal/run`, { method: 'POST', headers: appHeaders, body: JSON.stringify({ command }) });
  const text = await res.text();
  return text
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => JSON.parse(l.slice(5)));
}

describe('Code mode terminal', () => {
  let srv;
  let ws;
  beforeAll(async () => {
    srv = await startTestServer();
    ws = tempDir();
    fs.mkdirSync(path.join(ws, 'sub'));
    fs.writeFileSync(path.join(ws, 'sub', 'hello.txt'), 'x');
  });
  afterAll(async () => {
    await srv.stop();
  });

  it('refuses to run without a workspace folder', async () => {
    const ev = await terminal(srv.base, 'echo hi');
    expect(ev.find((e) => e.type === 'err').data).toMatch(/dossier de travail/);
    expect(ev.at(-1)).toEqual({ type: 'exit', code: 1 });
  });

  it('runs a command in the workspace, streams its output and keeps the folder after cd', async () => {
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/codeWorkspace', headers: appHeaders, body: { value: { activeFolder: ws } } });
    const ev = await terminal(srv.base, 'echo openlab-term');
    expect(ev[0]).toMatchObject({ type: 'start', cwd: ws });
    expect(
      ev
        .filter((e) => e.type === 'out')
        .map((e) => e.data)
        .join('')
    ).toContain('openlab-term');
    expect(ev.at(-1)).toEqual({ type: 'exit', code: 0 });

    const cd = await terminal(srv.base, 'cd sub');
    expect(cd[0]).toEqual({ type: 'cwd', cwd: path.join(ws, 'sub') });
    const ls = await terminal(srv.base, process.platform === 'win32' ? 'dir /b' : 'ls');
    expect(
      ls
        .filter((e) => e.type === 'out')
        .map((e) => e.data)
        .join('')
    ).toContain('hello.txt');

    const bad = await terminal(srv.base, 'cd does-not-exist');
    expect(bad.at(-1)).toEqual({ type: 'exit', code: 1 });
    expect((await rawRequest(srv.base, { path: '/api/code/terminal', headers: appHeaders })).json.cwd).toBe(path.join(ws, 'sub'));
  });

  it('makes the folder of a new project, which has none until its first file', async () => {
    const fresh = path.join(ws, 'nouveau', 'projet');
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/codeWorkspace', headers: appHeaders, body: { value: { activeFolder: fresh } } });
    expect((await terminal(srv.base, 'echo ok')).at(-1)).toEqual({ type: 'exit', code: 0 });
    expect(fs.existsSync(fresh)).toBe(true);
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/codeWorkspace', headers: appHeaders, body: { value: { activeFolder: ws } } });
  });

  it('reports a failing command and its exit code', async () => {
    const ev = await terminal(srv.base, 'openlab-definitely-missing-cmd');
    expect(ev.at(-1).type).toBe('exit');
    expect(ev.at(-1).code).not.toBe(0);
  });

  it('is never reachable from a paired device', async () => {
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: true } } });
    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    const token = (
      await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code, deviceName: 't' } })
    ).json.token;
    const dev = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    expect((await rawRequest(srv.base, { method: 'POST', path: '/api/code/terminal/run', headers: dev, body: { command: 'echo x' } })).status).toBe(403);
    expect((await rawRequest(srv.base, { path: '/api/code/terminal', headers: dev })).status).toBe(403);
  });
});

describe('tool list and per-tool permissions', () => {
  let srv;
  beforeAll(async () => {
    srv = await startTestServer();
  });
  afterAll(async () => {
    await srv.stop();
  });

  it('lists tools with their class and the saved permission, including tools no longer available', async () => {
    await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/settings/toolPermissions',
      headers: appHeaders,
      body: { value: { code_read_file: 'deny', mcp__gone__x: 'always' } },
    });
    const tools = (await rawRequest(srv.base, { path: '/api/tools', headers: appHeaders })).json.tools;
    const read = tools.find((t) => t.name === 'code_read_file');
    expect(read).toMatchObject({ source: 'code', kind: 'read', permission: 'deny', active: true });
    expect(tools.find((t) => t.name === 'code_write_file')).toMatchObject({ kind: 'write', permission: 'default' });
    expect(tools.find((t) => t.name === 'mcp__gone__x')).toMatchObject({ source: 'mcp', active: false, permission: 'always' });
  });
});

describe('first-launch detection', () => {
  let srv;
  let fake;
  beforeAll(async () => {
    srv = await startTestServer();
    const http = await import('node:http');
    fake = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [{ id: 'local-model-a' }, { id: 'local-model-b' }] }));
    });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r));
    // The disabled "custom" local endpoint points at the fake server.
    await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/providers',
      headers: appHeaders,
      body: { id: 'custom', name: 'Custom', type: 'openai-compat', base_url: `http://127.0.0.1:${fake.address().port}/v1`, enabled: false },
    });
  });
  afterAll(async () => {
    await new Promise((r) => fake.close(r));
    await srv.stop();
  });

  it('probes local providers, even disabled ones, without enabling anything', async () => {
    const local = (await rawRequest(srv.base, { path: '/api/providers/detect', headers: appHeaders })).json.local;
    const custom = local.find((p) => p.id === 'custom');
    expect(custom).toMatchObject({ online: true, enabled: false, type: 'openai-compat', models: ['local-model-a', 'local-model-b'] });
    // Cloud providers are not probed here.
    expect(local.some((p) => p.id === 'openai')).toBe(false);
    const after = (await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).json.providers.find((p) => p.id === 'custom');
    expect(after.enabled).toBe(false);
  });

  it('remembers that onboarding is done', async () => {
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/settings/onboarding', headers: appHeaders, body: { value: { done: true } } });
    expect(r.status).toBe(200);
    const s = (await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).json.settings;
    expect(s.onboarding).toEqual({ done: true });
  });
});

describe('search highlighting', () => {
  let srv;
  beforeAll(async () => {
    srv = await startTestServer();
    const conv = srv.db.createConversation({ title: 'Voyage' });
    srv.db.addMessage({ conversation_id: conv.id, role: 'user', content: 'Préparer le budget du voyage à Lisbonne en <b>mai</b>' });
  });
  afterAll(async () => {
    await srv.stop();
  });

  it('a request that makes no sense is a wrong request, not an error of the program', async () => {
    const c = srv.db.createConversation({ title: 'Une' });
    const post = (path, body, method = 'POST') => rawRequest(srv.base, { method, path, headers: { ...appHeaders, 'content-type': 'application/json' }, body });
    for (const [path, body, method] of [['/api/conversations', { id: c.id }], ['/api/conversations', { title: null }], ['/api/conversations', { model: {} }], [`/api/conversations/${c.id}`, { title: true }], ['/api/projects/%s%n/documents', undefined, 'GET']])
      expect((await post(path, body, method)).status, path + JSON.stringify(body)).toBe(400);
    expect(srv.db.getConversation(c.id).title).toBe('Une');
  });
  it('a renamed conversation is found by its name, accents or not, first; a hidden one is not', async () => {
    const make = (title, hidden) => {
      const c = srv.db.createConversation({ title, hidden });
      srv.db.addMessage({ conversation_id: c.id, role: 'user', content: 'rien de commun' });
      return c.id;
    };
    const id = make('Réunion très longue');
    make('Réunion cachée', true);
    for (const q of ['Très longue', 'tres long', 'REUNION']) {
      const r = (await rawRequest(srv.base, { path: `/api/search?q=${encodeURIComponent(q)}`, headers: appHeaders })).json.results;
      expect(r.map((x) => x.conversation_id), q).toEqual([id]);
    }
  });

  it('returns an excerpt with match markers, matching word prefixes', async () => {
    const r = (await rawRequest(srv.base, { path: '/api/search?q=lisbon', headers: appHeaders })).json.results;
    expect(r).toHaveLength(1);
    expect(r[0].snippet).toContain('\u0001Lisbonne\u0002');
  });

  it('survives FTS syntax characters in the query', async () => {
    const r = (await rawRequest(srv.base, { path: `/api/search?q=${encodeURIComponent('budget" (* -:^')}`, headers: appHeaders })).json.results;
    expect(r.length).toBe(1);
    expect(r[0].snippet).toContain('\u0001budget\u0002');
  });

  it('LIKE fallback marks the first occurrence', () => {
    expect(likeSnippet('abc Bonjour def', 'bonjour')).toBe('abc \u0001Bonjour\u0002 def');
    expect(likeSnippet('rien', 'x')).toBe('rien');
  });
});
