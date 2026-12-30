// Replays every attack from AUDIT.md against a real backend instance.
// Each test fails if the corresponding protection regresses.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { startTestServer, rawRequest, appHeaders, APP_SECRET, tempDir } from './helpers.mjs';

let srv;
beforeAll(async () => {
  srv = await startTestServer();
});
afterAll(async () => {
  await srv?.stop();
});

/** Connects like the real client: credential in the `openlab.auth.*` subprotocol. */
function wsConnect(url, headers = {}, credential = '') {
  return new Promise((resolve) => {
    const protocols = credential ? ['openlab.v1', `openlab.auth.${credential}`] : ['openlab.v1'];
    const ws = new WebSocket(url, protocols, { headers });
    ws.on('open', () => resolve({ ok: true, ws, protocol: ws.protocol }));
    ws.on('unexpected-response', (_req, res) => resolve({ ok: false, status: res.statusCode }));
    ws.on('error', (err) => resolve({ ok: false, error: err.message }));
  });
}

describe('S0/S1 — no implicit trust of localhost, no CORS', () => {
  it('rejects an API call from 127.0.0.1 without credentials', async () => {
    const r = await rawRequest(srv.base, { path: '/api/bootstrap' });
    expect(r.status).toBe(401);
  });

  it('answers preflights without any Access-Control-Allow-* header', async () => {
    const r = await rawRequest(srv.base, {
      method: 'OPTIONS',
      path: '/api/mcp',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect(r.headers['access-control-allow-headers']).toBeUndefined();
  });

  it('blocks the drive-by MCP spawn from the audit (no credentials, foreign origin)', async () => {
    const marker = path.join(os.tmpdir(), `openlab-poc-${Date.now()}.txt`);
    const r = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/mcp',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: { name: 'poc', command: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)},'x')`] },
    });
    expect([401, 403]).toContain(r.status);
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    const list = await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders });
    expect(list.json.mcpServers).toHaveLength(0);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('rejects a foreign Origin even with a valid secret (CSRF)', async () => {
    const r = await rawRequest(srv.base, {
      path: '/api/bootstrap',
      headers: { ...appHeaders, origin: 'https://evil.example' },
    });
    expect(r.status).toBe(403);
  });

  it('rejects an unknown Host header (DNS rebinding)', async () => {
    const r = await rawRequest(srv.base, {
      path: '/api/bootstrap',
      headers: { ...appHeaders, host: `evil.example:${srv.port}` },
    });
    expect(r.status).toBe(403);
  });

  it('S12 — a sandboxed artifact (opaque origin "null") cannot call the API', async () => {
    const noCreds = await rawRequest(srv.base, { path: '/api/bootstrap', headers: { origin: 'null' } });
    expect(noCreds.status).toBe(403);
    expect(noCreds.headers['access-control-allow-origin']).toBeUndefined();
    const post = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/chat/send',
      headers: { origin: 'null', 'content-type': 'text/plain' },
      body: '{"content":"x"}',
    });
    expect([401, 403]).toContain(post.status);
  });

  it('accepts the desktop secret from the same origin', async () => {
    const r = await rawRequest(srv.base, {
      path: '/api/bootstrap',
      headers: { ...appHeaders, origin: srv.base },
    });
    expect(r.status).toBe(200);
    expect(r.json.caller).toBe('app');
  });

  it('rejects a wrong secret of the same length', async () => {
    const wrong = APP_SECRET.slice(0, -1) + (APP_SECRET.endsWith('a') ? 'b' : 'a');
    const r = await rawRequest(srv.base, { path: '/api/bootstrap', headers: { 'x-openlab-app': wrong } });
    expect(r.status).toBe(401);
  });
});

describe('S2 — network exposure', () => {
  it('listens on loopback only while remote control is off', async () => {
    expect(srv.server.address().address).toBe('127.0.0.1');
    const r = await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders });
    expect(r.json.remoteInfo.enabled).toBe(false);
    expect(r.json.remoteInfo.listening).toEqual([]);
  });
});

describe('S3 — WebSocket authentication', () => {
  it('refuses a WebSocket without credentials', async () => {
    const r = await wsConnect(`ws://127.0.0.1:${srv.port}/ws`);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
  });

  it('refuses a cross-site WebSocket even with the secret', async () => {
    const r = await wsConnect(`ws://127.0.0.1:${srv.port}/ws`, { origin: 'https://evil.example' }, APP_SECRET);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
  });

  it('accepts the app secret and never echoes it back', async () => {
    const r = await wsConnect(`ws://127.0.0.1:${srv.port}/ws`, {}, APP_SECRET);
    expect(r.ok).toBe(true);
    expect(r.protocol).toBe('openlab.v1');
    r.ws.close();
  });

  it('ignores credentials placed in the URL (they would end up in logs/history)', async () => {
    const r = await wsConnect(`ws://127.0.0.1:${srv.port}/ws?auth=${APP_SECRET}`);
    expect(r.ok).toBe(false);
    const http = await rawRequest(srv.base, { path: `/api/bootstrap?auth=${APP_SECRET}` });
    expect(http.status).toBe(401);
  });
});

describe('S4/S10 — secrets never leave the backend in clear', () => {
  it('masks provider keys in API responses and encrypts them at rest', async () => {
    const key = 'sk-or-v1-SECRETKEY-1234567890-abcd';
    const save = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/providers',
      headers: appHeaders,
      body: { id: 'openrouter', name: 'OpenRouter', type: 'openrouter', base_url: 'https://openrouter.ai/api/v1', api_key: key, enabled: true },
    });
    expect(save.status).toBe(200);
    expect(save.body).not.toContain(key);

    const boot = await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders });
    expect(boot.body).not.toContain(key);
    expect(boot.body).not.toContain('SECRETKEY');
    const p = boot.json.providers.find((x) => x.id === 'openrouter');
    expect(p.has_key).toBe(true);
    expect(p.api_key).toBe('');
    expect(boot.json.settings.remote.token).toBeUndefined();

    const raw = new DatabaseSync(path.join(srv.dataDir, 'openlab.sqlite'), { readOnly: true });
    const stored = raw.prepare("SELECT api_key FROM providers WHERE id = 'openrouter'").get().api_key;
    raw.close();
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain('SECRETKEY');
    expect(srv.db.listProviders().find((x) => x.id === 'openrouter').api_key).toBe(key);
  });

  it('keeps the stored key when a provider is saved without api_key', async () => {
    await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/providers',
      headers: appHeaders,
      body: { id: 'openrouter', name: 'OpenRouter', type: 'openrouter', base_url: 'https://openrouter.ai/api/v1', enabled: false },
    });
    expect(srv.db.listProviders().find((x) => x.id === 'openrouter').api_key).toContain('SECRETKEY');
  });
});

describe('S5 — per-device tokens, pairing and revocation', () => {
  it('refuses pairing while remote control is off', async () => {
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code: '000000' } });
    expect(r.status).toBe(403);
  });

  it('pairs a device, restricts it, and revokes it immediately (HTTP and open WebSocket)', async () => {
    const on = await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: true } } });
    expect(on.status).toBe(200);

    const bad = await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code: '999999x' } });
    expect(bad.status).toBe(401);

    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    expect(code).toMatch(/^\d{6}$/);
    const paired = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/pair',
      headers: { 'content-type': 'application/json' },
      body: { code, deviceName: 'Test phone' },
    });
    expect(paired.status).toBe(200);
    const token = paired.json.token;

    // Single use
    const reuse = await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code } });
    expect(reuse.status).toBe(401);

    // Stored hashed only
    const raw = new DatabaseSync(path.join(srv.dataDir, 'openlab.sqlite'), { readOnly: true });
    const rows = raw.prepare('SELECT token_hash FROM devices').all();
    raw.close();
    expect(rows.some((r) => r.token_hash === token)).toBe(false);

    const dev = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const boot = await rawRequest(srv.base, { path: '/api/bootstrap', headers: dev });
    expect(boot.status).toBe(200);
    expect(boot.json.caller).toBe('device');

    // Desktop-only actions are refused to devices
    for (const [method, p, body] of [
      ['POST', '/api/mcp', { name: 'x', command: 'x' }],
      // Escalation found by the fuzz pass: pointing Code mode at C:\ then asking the model to read files.
      ['POST', '/api/settings/codeWorkspace', { value: { activeFolder: os.homedir() } }],
      ['POST', '/api/settings/toolPermissions', { value: { connector_shell_exec: 'always' } }],
      ['POST', '/api/connectors/shell', { enabled: true }],
      ['POST', '/api/settings/remote', { value: { enabled: true } }],
      ['POST', '/api/remote/pairing', {}],
      ['GET', '/api/devices', undefined],
      ['GET', '/api/code/session/x', undefined],
      ['POST', '/api/code/folder/answer', { id: 'x', path: os.homedir(), access: 'write' }],
    ]) {
      const r = await rawRequest(srv.base, { method, path: p, headers: dev, body });
      expect(r.status, `${method} ${p}`).toBe(403);
    }

    const sock = await wsConnect(`ws://127.0.0.1:${srv.port}/ws`, {}, token);
    expect(sock.ok).toBe(true);
    const closed = new Promise((resolve) => sock.ws.on('close', resolve));

    const deviceId = (await rawRequest(srv.base, { path: '/api/devices', headers: appHeaders })).json.devices[0].id;
    await rawRequest(srv.base, { method: 'POST', path: `/api/devices/${deviceId}/revoke`, headers: appHeaders });

    await closed; // open socket is closed by revocation
    const after = await rawRequest(srv.base, { path: '/api/bootstrap', headers: dev });
    expect(after.status).toBe(401);
  });

  it('turning remote control off invalidates every device token', async () => {
    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    const token = (await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code } })).json.token;
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: false } } });
    const r = await rawRequest(srv.base, { path: '/api/bootstrap', headers: { authorization: `Bearer ${token}` } });
    expect(r.status).toBe(401);
    expect(srv.server.address().address).toBe('127.0.0.1');
  });

  it('invalidates a pairing code after 5 wrong attempts', async () => {
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: true } } });
    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code: wrong } });
    }
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code } });
    expect(r.status).not.toBe(200);
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: false } } });
  });
});

describe('S13/S14 — a session of code is confined to its folder', () => {
  it('gives no file outside of it, and nothing for a conversation without a folder', async () => {
    const ws = tempDir();
    fs.writeFileSync(path.join(ws, 'dedans.txt'), 'dedans');
    const sibling = `${ws}-evil`;
    fs.mkdirSync(sibling, { recursive: true });
    fs.writeFileSync(path.join(sibling, 'x.txt'), 'TOP-SECRET');
    const conv = srv.db.createConversation({ title: 'x' });
    const get = (p) => rawRequest(srv.base, { path: `/api/code/session/${conv.id}${p}`, headers: appHeaders });
    expect((await get('')).status).toBe(404);
    srv.db.updateConversation(conv.id, { settings: { folder: { path: ws, access: 'read' } } });
    expect((await get('/file?path=dedans.txt')).json.text).toBe('dedans');
    for (const p of [path.join(sibling, 'x.txt'), `../${path.basename(sibling)}/x.txt`, '/etc/passwd']) {
      const r = await get(`/file?path=${encodeURIComponent(p)}`);
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.body).not.toContain('TOP-SECRET');
    }
    // Open for reading: nothing is run nor changed, whoever asks.
    for (const a of ['tests', 'git', 'restore']) expect((await rawRequest(srv.base, { method: 'POST', path: `/api/code/session/${conv.id}/${a}`, headers: appHeaders, body: { path: 'dedans.txt', action: 'init' } })).status).toBe(403);
  });
});

describe('S11 — static file serving', () => {
  const attempts = [
    '/..%2f..%2fpackage.json',
    '/%2e%2e/%2e%2e/package.json',
    '/..%5c..%5cpackage.json',
    '/%2e%2e%5c%2e%2e%5cpackage.json',
    '/assets/..%2f..%2f..%2fpackage.json',
    '/vendor/..%2f..%2fpackage.json',
    '/vendor/%2e%2e%5cpackage.json',
    '/%00../package.json',
  ];
  for (const a of attempts) {
    it(`does not serve files outside dist/ or vendor/: ${a}`, async () => {
      const r = await rawRequest(srv.base, { path: a });
      expect(r.body).not.toContain('"devDependencies"');
    });
  }
});
