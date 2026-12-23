// "Stay unlocked on this computer": comfort, without the password on the disk and with a question before what matters.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer } from '../../server/index.mjs';
import { appHeaders, APP_SECRET, rawRequest, tempDir } from './helpers.mjs';

const PASSWORD = 'Correct-Horse-42';
const KEY = 'ab'.repeat(32); // the key the system protects, given by the main process
const open = [];
afterEach(async () => {
  for (const f of open.splice(0).reverse()) await f();
});

async function start({ dataDir = tempDir(), protection = 'os', verifyUser = null } = {}) {
  const inst = await startServer({ port: 0, dataDir, appSecret: APP_SECRET, dataKeyHex: KEY, keyProtection: protection, verifyUser });
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await inst.close();
    inst.db.db.close();
  };
  open.push(stop);
  const call = async (method, p, body, session) =>
    await rawRequest(`http://127.0.0.1:${inst.port}`, {
      method,
      path: p,
      body,
      headers: { ...appHeaders, ...(session ? { 'x-openlab-session': session } : {}) },
    });
  return {
    ...inst,
    dataDir,
    stop,
    post: (p, b, s) => call('POST', p, b || {}, s),
    get: (p, s) => call('GET', p, undefined, s),
    keep: path.join(dataDir, 'session.keep'),
  };
}
const login = async (srv, more = {}) => (await srv.post('/api/auth/login', { identifier: 'ada', password: PASSWORD, ...more })).json.sessionToken;
async function withAccount(opts) {
  const srv = await start(opts);
  const { sessionToken } = (await srv.post('/api/auth/setup', { username: 'ada', password: PASSWORD })).json;
  return { srv, session: sessionToken };
}
/** The clock of the account moves; nothing else waits. */
const later = (srv, minutes) => {
  const at = Date.now() + minutes * 60_000;
  srv.account.now = () => at;
  srv.account.keeper.now = () => at;
};

describe('staying unlocked on this computer', () => {
  it('is kept after a restart, with nothing readable on the disk', async () => {
    const { srv } = await withAccount();
    await srv.post(
      '/api/providers',
      { id: 'openai', name: 'O', type: 'openai', base_url: 'https://api.openai.com/v1', api_key: 'sk-test-0123456789', enabled: true },
      await login(srv)
    );
    expect(fs.existsSync(srv.keep)).toBe(false); // nothing is kept before the user says so
    await login(srv, { stay: true, autoLockMinutes: 0 });
    const vaultKey = srv.account._vaultKey;
    await srv.stop();
    for (const f of fs.readdirSync(srv.dataDir).filter((x) => fs.statSync(path.join(srv.dataDir, x)).isFile())) {
      const raw = fs.readFileSync(path.join(srv.dataDir, f));
      for (const secret of [PASSWORD, 'sk-test-0123456789', vaultKey.toString('base64'), vaultKey.toString('hex')]) expect(raw.includes(secret), f).toBe(false);
      expect(raw.includes(vaultKey), f).toBe(false);
    }
    const again = await start({ dataDir: srv.dataDir });
    expect(again.db.listProviders().find((p) => p.id === 'openai').api_key).toBe('sk-test-0123456789'); // the scheduled work can go on
    expect((await again.get('/api/bootstrap')).status).toBe(423); // but the window still has to ask for its session
    const status = (await again.get('/api/auth/status')).json;
    expect(status).toMatchObject({ unlocked: false, canResume: true, stayOpen: true, autoLockMinutes: 0 });
    const { sessionToken } = (await again.post('/api/auth/resume')).json;
    expect((await again.get('/api/bootstrap', sessionToken)).status).toBe(200);
    expect((await again.get('/api/auth/journal', sessionToken)).json.entries[0]).toMatchObject({ event: 'unlocked', by: 'kept' });
  });

  it('ends after the chosen delay, also while OpenLab is closed, and not with a clock set back', async () => {
    const { srv } = await withAccount();
    const s = await login(srv, { stay: true, autoLockMinutes: 60 });
    later(srv, 59);
    expect((await srv.get('/api/bootstrap', s)).status).toBe(200);
    later(srv, 59 + 61);
    expect((await srv.get('/api/bootstrap', s)).status).toBe(423);
    expect(fs.existsSync(srv.keep)).toBe(false);
    expect((await srv.post('/api/auth/resume')).status).toBe(401);

    later(srv, 0);
    await login(srv, { stay: true, autoLockMinutes: 60 });
    later(srv, 61);
    expect((await srv.get('/api/auth/status')).json.canResume).toBe(false);
    later(srv, -120);
    expect((await srv.get('/api/auth/status')).json.canResume).toBe(false);
  });

  it('is forgotten by a manual lock, a box left unticked, a new password, and the end of the lock', async () => {
    const { srv } = await withAccount();
    const first = await login(srv, { stay: true });
    expect(fs.existsSync(srv.keep)).toBe(true);
    await srv.post('/api/auth/lock', {}, first);
    expect(fs.existsSync(srv.keep)).toBe(false);
    await login(srv, { stay: true });
    await login(srv, { stay: false });
    expect(fs.existsSync(srv.keep)).toBe(false);

    const s = await login(srv, { stay: true });
    const old = fs.readFileSync(srv.keep);
    expect((await srv.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Another-Horse-43' }, s)).status).toBe(200);
    fs.writeFileSync(srv.keep, old); // a copy put aside before the change
    expect((await srv.get('/api/auth/status')).json.canResume).toBe(false);
    expect((await srv.post('/api/auth/disable', { password: 'Another-Horse-43' }, s)).status).toBe(200);
    expect(fs.existsSync(srv.keep)).toBe(false);
  });

  it('is refused, and said, when the system protects nothing; a paired device never gets it', async () => {
    const { srv, session } = await withAccount({ protection: 'weak' });
    expect((await srv.get('/api/auth/status', session)).json.canStay).toBe(false);
    await login(srv, { stay: true });
    expect(fs.existsSync(srv.keep)).toBe(false);
    const r = await srv.post('/api/auth/settings', { stayOpen: true }, session);
    expect([r.status, r.json.error]).toEqual([409, expect.stringContaining('coffre')]);
  });

  it('a copy of the file is noise without the key of the system', async () => {
    const { srv } = await withAccount();
    await login(srv, { stay: true });
    srv.account.keeper.box = { ...srv.account.keeper.box, isEncrypted: () => true, decrypt: () => '' };
    expect((await srv.post('/api/auth/resume')).status).toBe(401);
  });
});

describe('sensitive actions, while unlocked', () => {
  it('ask who is there, once for five minutes', async () => {
    const { srv } = await withAccount();
    await login(srv, { stay: true, autoLockMinutes: 0 });
    const { sessionToken: s } = (await srv.post('/api/auth/resume')).json;
    for (const p of ['/api/auth/settings', '/api/settings/remote', '/api/remote/pairing', '/api/backups/restore']) {
      const r = await srv.post(p, { value: {} }, s);
      expect([p, r.status, r.json.code]).toEqual([p, 403, 'confirm']);
    }
    expect((await srv.post('/api/auth/confirm', { password: 'nope' }, s)).status).toBe(401);
    expect((await srv.post('/api/auth/confirm', { password: PASSWORD }, s)).status).toBe(200);
    expect((await srv.post('/api/auth/settings', { lockOnSleep: true }, s)).json.lockOnSleep).toBe(true);
    later(srv, 6);
    expect((await srv.post('/api/auth/settings', { lockOnSleep: false }, s)).status).toBe(403);
  });

  it('a saved key does not follow a changed address without that question', async () => {
    const { srv } = await withAccount();
    const p = { id: 'openai', name: 'O', type: 'openai', base_url: 'https://api.openai.com/v1', enabled: true };
    await srv.post('/api/providers', { ...p, api_key: 'sk-test-0123456789' }, await login(srv, { stay: true }));
    const { sessionToken: s } = (await srv.post('/api/auth/resume')).json;
    expect((await srv.post('/api/providers', { ...p, name: 'Autre nom' }, s)).status).toBe(200);
    expect((await srv.post('/api/providers', { ...p, base_url: 'https://ailleurs.exemple/v1' }, s)).json.code).toBe('confirm');
  });
});

describe('the system', () => {
  it('locks OpenLab with it only when that was chosen', async () => {
    const { srv, session } = await withAccount();
    srv.systemLocked();
    expect((await srv.get('/api/bootstrap', session)).status).toBe(200);
    await srv.post('/api/auth/settings', { lockOnSleep: true, stayOpen: true }, session);
    srv.systemLocked();
    expect((await srv.get('/api/bootstrap', session)).status).toBe(423);
    expect((await srv.post('/api/auth/resume')).status).toBe(401);
  });

  it('its own check opens OpenLab where it was turned on, and only when it says yes', async () => {
    let yes = true;
    const { srv, session } = await withAccount({ verifyUser: async (op) => op === 'check' || yes });
    await new Promise((r) => setTimeout(r, 20));
    expect((await srv.post('/api/auth/system')).status).toBe(409); // not turned on
    expect((await srv.post('/api/auth/settings', { systemUnlock: true, stayOpen: false, autoLockMinutes: 0 }, session)).status).toBe(200);
    await srv.post('/api/auth/lock', {}, session);
    expect((await srv.get('/api/auth/status')).json).toMatchObject({ systemUnlock: true, canResume: false });
    yes = false;
    expect((await srv.post('/api/auth/system')).status).toBe(401);
    yes = true;
    const { sessionToken: s } = (await srv.post('/api/auth/system')).json;
    expect((await srv.get('/api/bootstrap', s)).status).toBe(200);
    const events = (await srv.get('/api/auth/journal', s)).json.entries.map((e) => `${e.event}:${e.by}`);
    expect(events.slice(0, 3)).toEqual(['unlocked:system', 'refused:system', 'locked:user']);
  });
});
