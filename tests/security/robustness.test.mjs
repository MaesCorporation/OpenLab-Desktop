// Token lifetime, brute-force throttling, input limits and a seeded fuzz pass
// over the HTTP and WebSocket surface. The server must never crash, never echo
// a secret, and never hand out a stack trace.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { startTestServer, rawRequest, appHeaders, APP_SECRET } from './helpers.mjs';

const PROVIDER_KEY = 'sk-test-ROBUSTNESS-KEY-0123456789';

let srv;
const logged = [];
beforeAll(async () => {
  for (const m of ['log', 'warn', 'error', 'info']) {
    vi.spyOn(console, m).mockImplementation((...args) => logged.push(args.map(String).join(' ')));
  }
  srv = await startTestServer();
  await rawRequest(srv.base, {
    method: 'POST',
    path: '/api/providers',
    headers: appHeaders,
    body: { id: 'openai', name: 'OpenAI', type: 'openai', base_url: 'https://api.openai.com/v1', api_key: PROVIDER_KEY, enabled: true },
  });
});
afterAll(async () => {
  await srv?.stop();
  vi.restoreAllMocks();
});

async function healthy() {
  const r = await rawRequest(srv.base, { path: '/api/health' });
  return r.status === 200;
}

describe('device token lifetime', () => {
  it('expires a token unused for more than 30 days', async () => {
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: true } } });
    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    const { token, deviceId } = (await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code } })).json;
    const dev = { authorization: `Bearer ${token}` };
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: dev })).status).toBe(200);

    const raw = new DatabaseSync(path.join(srv.dataDir, 'openlab.sqlite'));
    raw.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(new Date(Date.now() - 31 * 86400_000).toISOString(), deviceId);
    raw.close();

    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: dev })).status).toBe(401);
    const list = (await rawRequest(srv.base, { path: '/api/devices', headers: appHeaders })).json.devices;
    expect(list.find((d) => d.id === deviceId)).toBeUndefined();
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: false } } });
  });
});

describe('input limits', () => {
  it('rejects an oversized body with 413 and keeps serving', async () => {
    const huge = '{"x":"' + 'a'.repeat(26 * 1024 * 1024) + '"}';
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/conversations', headers: appHeaders, body: huge }).catch((e) => ({
      status: 'socket-closed',
      error: e.message,
    }));
    expect([413, 'socket-closed']).toContain(r.status);
    expect(await healthy()).toBe(true);
  });

  it.each([
    ['invalid JSON', '{"a":'],
    ['JSON array', '[1,2,3]'],
    ['JSON null', 'null'],
    ['JSON number', '42'],
    ['deeply nested', '['.repeat(200_000) + ']'.repeat(200_000)],
  ])('answers 400 to %s', async (_label, body) => {
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/conversations', headers: appHeaders, body });
    expect(r.status).toBe(400);
    expect(await healthy()).toBe(true);
  });
});

describe('seeded fuzzing of the HTTP surface', () => {
  // Small deterministic PRNG so failures are reproducible.
  let seed = 0x5eed;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const paths = [
    '/api/bootstrap', '/api/models', '/api/conversations', '/api/conversations/x', '/api/search', '/api/chat/send',
    '/api/artifacts', '/api/projects', '/api/projects/x/documents', '/api/documents/x', '/api/mcp', '/api/mcp/x/start',
    '/api/mcp/import', '/api/connectors/shell', '/api/connectors/filesystem/test', '/api/skills', '/api/skills/preview', '/api/skills/install',
    '/api/tasks', '/api/tasks/x/run', '/api/usage', '/api/settings/profile', '/api/settings/remote', '/api/providers',
    '/api/pair', '/api/remote/pairing', '/api/remote/tunnel', '/api/devices', '/api/devices/x/revoke', '/api/tools/approvals',
    '/api/tools/approvals/x', '/api/code/folder/check', '/api/code/folder/answer', '/api/code/session/x', '/api/code/session/x/git', '/api/favicon', '/vendor/x', '/', '/assets/x',
  ];
  const weird = [
    '', ' ', '\u0000', '\u202e', '%00', '..', '../..', '%2e%2e%2f', 'é', '🙂', '\uFFFF', 'a'.repeat(5000), '{"__proto__":{"x":1}}',
    'null', '-1', '1e309', 'C:\\Windows\\win.ini', '/etc/passwd', '\\\\server\\share', 'javascript:alert(1)', '<script>', '${7*7}',
  ];
  const bodies = [
    () => ({}),
    () => ({ name: pick(weird), command: pick(weird), args: [pick(weird)] }),
    () => ({ value: { enabled: rand() > 0.5, token: pick(weird) } }),
    () => ({ content: pick(weird), conversationId: pick(weird), model: pick(weird) }),
    () => ({ __proto__: { polluted: true }, constructor: { prototype: { polluted: true } } }),
    () => ({ code: pick(weird), deviceName: pick(weird) }),
    () => ({ decision: pick(['allow', 'always', 'deny', pick(weird)]) }),
    () => ({ id: pick(weird), api_key: pick(weird), base_url: pick(weird), name: pick(weird), type: pick(weird) }),
  ];

  it('300 random requests: no crash, no secret, no stack trace, no prototype pollution', async () => {
    let fiveHundreds = 0;
    for (let i = 0; i < 300; i++) {
      const method = pick(['GET', 'POST', 'DELETE', 'PUT', 'PATCH']);
      let p = pick(paths);
      if (rand() > 0.6) p += (p.includes('?') ? '&' : '?') + `q=${encodeURIComponent(pick(weird))}&path=${encodeURIComponent(pick(weird))}`;
      if (rand() > 0.8) p = p.replace('/x', '/' + encodeURIComponent(pick(weird)));
      const withAuth = rand() > 0.3;
      const headers = { ...(withAuth ? appHeaders : { 'content-type': 'application/json' }) };
      if (rand() > 0.85) headers['x-openlab-app'] = pick(weird).replace(/[^\x20-\x7e]/g, '');
      const body = method === 'GET' ? undefined : bodies[Math.floor(rand() * bodies.length)]();
      const r = await rawRequest(srv.base, { method, path: p, headers, body });
      if (r.status >= 500) fiveHundreds++;
      expect(r.body, `${method} ${p}`).not.toContain(APP_SECRET);
      expect(r.body, `${method} ${p}`).not.toContain(PROVIDER_KEY);
      expect(r.body, `${method} ${p}`).not.toMatch(/\n\s+at .+\(.+:\d+:\d+\)/);
    }
    expect(({}).polluted).toBeUndefined();
    expect(await healthy()).toBe(true);
    // A 5xx means bad input reached SQLite or a module unvalidated.
    expect(fiveHundreds, 'every malformed input must be answered with a 4xx, never a 500').toBe(0);
  }, 60_000);

  it('garbage WebSocket frames do not affect the server', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, ['openlab.v1', `openlab.auth.${APP_SECRET}`]);
    await new Promise((r) => ws.on('open', r));
    for (let i = 0; i < 50; i++) ws.send(Buffer.from(Array.from({ length: 64 }, () => Math.floor(rand() * 256))));
    ws.send('{"type":"__proto__","x":' + '['.repeat(1000) + ']'.repeat(1000) + '}');
    await new Promise((r) => setTimeout(r, 100));
    ws.close();
    expect(await healthy()).toBe(true);
  });
});

describe('secrets never reach the logs', () => {
  it('no app secret or provider key in anything the server printed', () => {
    const all = logged.join('\n');
    expect(all).not.toContain(APP_SECRET);
    expect(all).not.toContain(PROVIDER_KEY);
  });
});

describe('brute-force throttling (runs last: it saturates the limiter for 127.0.0.1)', () => {
  it('answers 429 after repeated failures, while valid credentials keep working', async () => {
    let last;
    for (let i = 0; i < 60; i++) {
      last = await rawRequest(srv.base, { path: '/api/bootstrap', headers: { 'x-openlab-app': `wrong-${i}` } });
    }
    expect(last.status).toBe(429);
    const ok = await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders });
    expect(ok.status).toBe(200);
  });
});
