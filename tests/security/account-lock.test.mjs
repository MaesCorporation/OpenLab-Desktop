// Local account (app lock, option A): lock enforcement, vault-encrypted API
// keys, throttling, recovery, password change, disable, reset, devices.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { startTestServer, rawRequest, appHeaders, APP_SECRET } from './helpers.mjs';
import { startServer } from '../../server/index.mjs';
import { AccountManager, checkPasswordStrength, generateRecoveryCode } from '../../server/security/account.mjs';
import { LocalDB } from '../../server/db.mjs';
import { tempDir } from './helpers.mjs';

const KEY = 'sk-test-VAULT-SECRET-0123456789abcdef';
const PASSWORD = 'Correct-Horse-42';

const post = (srv, p, body, headers = appHeaders) => rawRequest(srv.base, { method: 'POST', path: p, headers, body });
const withSession = (token) => ({ ...appHeaders, 'x-openlab-session': token });
const storedKey = (dataDir) => {
  const raw = new DatabaseSync(path.join(dataDir, 'openlab.sqlite'), { readOnly: true });
  const v = raw.prepare("SELECT api_key FROM providers WHERE id = 'openai'").get().api_key;
  raw.close();
  return v;
};

async function setupAccount(srv) {
  await post(srv, '/api/providers', { id: 'openai', name: 'OpenAI', type: 'openai', base_url: 'https://api.openai.com/v1', api_key: KEY, enabled: true });
  const r = await post(srv, '/api/auth/setup', { username: 'ada', email: 'ada@example.org', password: PASSWORD });
  expect(r.status).toBe(200);
  return r.json;
}

describe('first launch', () => {
  it('reports that the choice has not been made yet, then remembers "continue without password"', async () => {
    const srv = await startTestServer();
    const s1 = (await rawRequest(srv.base, { path: '/api/auth/status', headers: appHeaders })).json;
    expect(s1).toMatchObject({ enabled: false, setupDecided: false, unlocked: true });
    await post(srv, '/api/auth/skip-setup', {});
    const s2 = (await rawRequest(srv.base, { path: '/api/auth/status', headers: appHeaders })).json;
    expect(s2.setupDecided).toBe(true);
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).status).toBe(200);
    await srv.stop();
  });

  it('refuses weak passwords and invalid e-mails', async () => {
    expect(checkPasswordStrength('short')).toMatch(/8/);
    expect(checkPasswordStrength('aaaaaaaaaa')).toMatch(/simple/);
    expect(checkPasswordStrength('adalovelace', 'AdaLovelace')).toMatch(/identifiant/);
    expect(checkPasswordStrength(PASSWORD, 'ada')).toBeNull();
    const srv = await startTestServer();
    expect((await post(srv, '/api/auth/setup', { username: 'ada', password: '1234' })).status).toBe(400);
    expect((await post(srv, '/api/auth/setup', { username: 'ada', email: 'pas-un-mail', password: PASSWORD })).status).toBe(400);
    await srv.stop();
  });
});

describe('lock enforcement', () => {
  it('locks the whole API (HTTP and WebSocket) without a session, even with the app secret', async () => {
    const srv = await startTestServer();
    const { recoveryCode, sessionToken } = await setupAccount(srv);
    expect(recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){4}$/);

    for (const p of ['/api/bootstrap', '/api/conversations', '/api/models', '/api/usage', '/api/backups']) {
      expect((await rawRequest(srv.base, { path: p, headers: appHeaders })).status, p).toBe(423);
    }
    expect((await post(srv, '/api/providers', { id: 'x', name: 'x', type: 'x', base_url: 'x' })).status).toBe(423);
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: withSession(sessionToken) })).status).toBe(200);

    const ws = await new Promise((resolve) => {
      const w = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, ['openlab.v1', `openlab.auth.${APP_SECRET}`]);
      w.on('open', () => resolve('open'));
      w.on('unexpected-response', (_q, r) => resolve(r.statusCode));
      w.on('error', () => resolve('error'));
    });
    expect(ws).toBe(423);
    await srv.stop();
  });

  it('"lock now" invalidates every session and closes their sockets', async () => {
    const srv = await startTestServer();
    const { sessionToken } = await setupAccount(srv);
    const w = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, ['openlab.v1', `openlab.auth.${APP_SECRET}`, `openlab.session.${sessionToken}`]);
    await new Promise((r) => w.on('open', r));
    const gotLocked = new Promise((resolve) => w.on('message', (m) => JSON.parse(m).type === 'locked' && resolve(true)));
    const closed = new Promise((r) => w.on('close', r));
    await post(srv, '/api/auth/lock', {}, withSession(sessionToken));
    expect(await gotLocked).toBe(true);
    await closed;
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: withSession(sessionToken) })).status).toBe(423);
    await srv.stop();
  });
});

describe('API keys sealed by the password', () => {
  it('stores keys in the vault (enc:v2) and cannot read them after a restart until login', async () => {
    const dataDir = tempDir();
    let inst = await startServer({ port: 0, dataDir, appSecret: APP_SECRET });
    let srv = { ...inst, base: `http://127.0.0.1:${inst.port}` };
    await setupAccount(srv);
    expect(storedKey(dataDir).startsWith('enc:v2:')).toBe(true);
    expect(storedKey(dataDir)).not.toContain('VAULT-SECRET');
    await inst.close();
    inst.db.close();

    // Fresh process: the vault is closed.
    inst = await startServer({ port: 0, dataDir, appSecret: APP_SECRET });
    srv = { ...inst, base: `http://127.0.0.1:${inst.port}` };
    expect(inst.db.listProviders().find((p) => p.id === 'openai').api_key).toBe('');

    const bad = await post(srv, '/api/auth/login', { identifier: 'ada', password: 'wrong-password' });
    expect(bad.status).toBe(401);
    const good = await post(srv, '/api/auth/login', { identifier: 'ADA@example.org', password: PASSWORD });
    expect(good.status).toBe(200);
    expect(inst.db.listProviders().find((p) => p.id === 'openai').api_key).toBe(KEY);
    const boot = await rawRequest(srv.base, { path: '/api/bootstrap', headers: withSession(good.json.sessionToken) });
    expect(boot.body).not.toContain(KEY);
    await inst.close();
    inst.db.close();
  });
});

describe('throttling', () => {
  it('blocks after 5 wrong passwords, with a growing delay', async () => {
    const srv = await startTestServer();
    await setupAccount(srv);
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await post(srv, '/api/auth/login', { identifier: 'ada', password: `nope-${i}-xxxx` })).status);
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
    // Even the right password waits until the delay is over.
    expect((await post(srv, '/api/auth/login', { identifier: 'ada', password: PASSWORD })).status).toBe(429);
    await srv.stop();
  });
});

describe('recovery, password change, disable, reset', () => {
  it('recovery code sets a new password, is single-use, and keeps the keys', async () => {
    const srv = await startTestServer();
    const { recoveryCode } = await setupAccount(srv);
    const r = await post(srv, '/api/auth/recover', { identifier: 'ada', recoveryCode: recoveryCode.toLowerCase(), newPassword: 'Brand-New-Pass-7' });
    expect(r.status).toBe(200);
    expect(r.json.recoveryCode).not.toBe(recoveryCode);
    expect((await post(srv, '/api/auth/login', { identifier: 'ada', password: PASSWORD })).status).toBe(401);
    expect((await post(srv, '/api/auth/login', { identifier: 'ada', password: 'Brand-New-Pass-7' })).status).toBe(200);
    expect((await post(srv, '/api/auth/recover', { identifier: 'ada', recoveryCode, newPassword: 'Another-Pass-99' })).status).toBe(401);
    expect(srv.db.listProviders().find((p) => p.id === 'openai').api_key).toBe(KEY);
    await srv.stop();
  });

  it('change password, then disable: keys go back under the OS key, no session needed', async () => {
    const srv = await startTestServer();
    const { sessionToken } = await setupAccount(srv);
    const h = withSession(sessionToken);
    expect((await post(srv, '/api/auth/change-password', { currentPassword: 'wrong-one-123', newPassword: 'Second-Pass-55' }, h)).status).toBe(401);
    expect((await post(srv, '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Second-Pass-55' }, h)).status).toBe(200);
    expect((await post(srv, '/api/auth/disable', { password: 'Second-Pass-55' }, h)).status).toBe(200);
    expect(storedKey(srv.dataDir).startsWith('enc:v1:')).toBe(true);
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).status).toBe(200);
    expect(srv.db.listProviders().find((p) => p.id === 'openai').api_key).toBe(KEY);
    await srv.stop();
  });

  it('reset after losing everything deletes the sealed keys but keeps conversations', async () => {
    const srv = await startTestServer();
    const { sessionToken } = await setupAccount(srv);
    await post(srv, '/api/conversations', { title: 'garder' }, withSession(sessionToken));
    await post(srv, '/api/auth/lock', {}, withSession(sessionToken));
    expect((await post(srv, '/api/auth/reset-forgotten', { confirm: 'oui' })).status).toBe(400);
    expect((await post(srv, '/api/auth/reset-forgotten', { confirm: 'RÉINITIALISER' })).status).toBe(200);
    expect(storedKey(srv.dataDir)).toBe('');
    const boot = await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders });
    expect(boot.status).toBe(200);
    expect(boot.json.conversations.map((c) => c.title)).toContain('garder');
    await srv.stop();
  });
});

describe('paired devices', () => {
  it('a phone must also log in, and cannot administer the account', async () => {
    const srv = await startTestServer();
    await setupAccount(srv);
    const login = await post(srv, '/api/auth/login', { identifier: 'ada', password: PASSWORD });
    const h = withSession(login.json.sessionToken);
    await post(srv, '/api/settings/remote', { value: { enabled: true } }, h);
    const code = (await post(srv, '/api/remote/pairing', {}, h)).json.code;
    const { token } = (await post(srv, '/api/pair', { code }, { 'content-type': 'application/json' })).json;
    const dev = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: dev })).status).toBe(423);
    for (const p of ['/api/auth/recover', '/api/auth/reset-forgotten']) {
      expect((await post(srv, p, { identifier: 'ada', recoveryCode: 'x', newPassword: 'y', confirm: 'RÉINITIALISER' }, dev)).status, p).toBe(403);
    }
    const devLogin = await post(srv, '/api/auth/login', { identifier: 'ada', password: PASSWORD }, dev);
    expect(devLogin.status).toBe(200);
    const devH = { ...dev, 'x-openlab-session': devLogin.json.sessionToken };
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: devH })).status).toBe(200);
    expect((await post(srv, '/api/auth/disable', { password: PASSWORD }, devH)).status).toBe(403);
    await srv.stop();
  });
});

describe('auto-lock', () => {
  it('expires idle sessions', async () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    let now = Date.now();
    const acc = new AccountManager(db, { now: () => now });
    const { sessionToken } = await acc.setup({ username: 'ada', password: PASSWORD });
    acc.setAutoLock(5);
    expect(acc.isSessionValid(sessionToken)).toBe(true);
    now += 4 * 60_000;
    expect(acc.isSessionValid(sessionToken)).toBe(true); // activity resets the timer
    now += 4 * 60_000;
    expect(acc.isSessionValid(sessionToken)).toBe(true);
    now += 6 * 60_000;
    expect(acc.isSessionValid(sessionToken)).toBe(false);
    db.close();
  });

  it('recovery codes are long and unambiguous', () => {
    const codes = new Set(Array.from({ length: 50 }, generateRecoveryCode));
    expect(codes.size).toBe(50);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){4}$/);
  });
});
