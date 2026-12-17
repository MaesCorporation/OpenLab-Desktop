// OpenLab on a server: no key in clear, nothing before the passphrase, no program run, and every client logs in.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createVault, openVault, weakPassphrase } from '../../server/host.mjs';
import { listenOnFreePort } from '../../server/security/ports.mjs';
import { rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeModel, startWithModel, toolsOf, until } from '../proactive/helpers.mjs';
import http from 'node:http';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const PASS = 'cinq mots pour un serveur sûr';

describe('the vault', () => {
  it('keeps the key only under the passphrase', () => {
    const file = path.join(tempDir(), 'v.json');
    const key = createVault(file, PASS);
    const stored = fs.readFileSync(file, 'utf-8');
    expect(stored).not.toContain(key);
    expect(stored).not.toContain(Buffer.from(key, 'hex').toString('base64'));
    expect(openVault(file, PASS)).toBe(key);
    expect(() => openVault(file, 'une autre phrase bien longue')).toThrow('Phrase secrète incorrecte.');
    expect(() => createVault(file, PASS)).toThrow(); // never replaced
    expect(weakPassphrase('court')).toMatch(/16 caractères/);
    expect(weakPassphrase(PASS)).toBe('');
  });
});

describe('a server', () => {
  it('waits for the passphrase, then makes the account; a wrong one is refused and waits', async () => {
    const data = tempDir();
    const holder = await listenOnFreePort(() => http.createServer());
    const port = holder.address().port;
    await new Promise((r) => holder.close(r));
    const run = path.join(data, 'run');
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/host.mjs'], { env: { ...process.env, OPENLAB_DATA_DIR: data, OPENLAB_PORT: String(port), OPENLAB_PUBLIC_HOST: 'openlab.localhost', TMPDIR: run, TEMP: run, TMP: run } });
    open.push(() => child.kill());
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const base = `http://127.0.0.1:${port}`;
    await until(() => out.includes('en attente de la phrase secrète'), 'locked', 20_000);
    expect((await fetch(`${base}/api/health`)).status).toBe(503);
    expect(await (await fetch(base)).text()).toContain('Premier démarrage');
    const post = (form) => fetch(`${base}/unlock`, { method: 'POST', body: new URLSearchParams(form) }).then((r) => r.text());
    expect(await post({ passphrase: 'trop court', confirm: 'trop court', username: 'a', password: 'x' })).toContain('16 caractères');
    expect(await post({ passphrase: PASS, confirm: PASS, username: 'staline', password: 'un mot de passe long' })).toContain('C’est parti');
    await until(() => out.includes('compte créé'), 'started', 60_000);
    expect(fs.readdirSync(path.join(data, 'openlab'))).not.toContain('local.key'); // no key in clear
    const secret = fs.readFileSync(path.join(run, 'openlab-run', 'app-secret'), 'utf-8');
    expect(fs.existsSync(path.join(data, 'openlab', 'host-vault.json'))).toBe(true);

    // A pairing code, from inside only; a device then has to log in.
    const pair = spawn(process.execPath, ['server/host.mjs', 'pair'], { env: { ...process.env, OPENLAB_DATA_DIR: data, TMPDIR: run, TEMP: run, TMP: run } });
    let said = '';
    pair.stdout.on('data', (d) => (said += d));
    await new Promise((r) => pair.on('exit', r));
    const code = /valable 10 minutes : (\d{6})/.exec(said)?.[1];
    expect(code).toBeTruthy();
    expect(said).toContain('https://openlab.localhost/?pair=');
    const { token } = (await rawRequest(base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code, deviceName: 'téléphone' } })).json;
    expect((await rawRequest(base, { path: '/api/bootstrap', headers: { authorization: `Bearer ${token}` } })).status).toBe(423);
    // A request for another name than the one of the server is refused.
    expect((await rawRequest(base, { path: '/api/health', headers: { host: 'evil.example' } })).status).toBe(403);
    expect(secret).toMatch(/^\d+\n/);

    // Restarted: the passphrase again, and a wrong one makes the next try wait.
    child.kill();
    await new Promise((r) => child.on('exit', r));
    const again = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/host.mjs'], { env: { ...process.env, OPENLAB_DATA_DIR: data, OPENLAB_PORT: String(port), TMPDIR: run, TEMP: run, TMP: run } });
    open.push(() => again.kill());
    let out2 = '';
    again.stdout.on('data', (d) => (out2 += d));
    await until(() => out2.includes('en attente'), 'locked again', 20_000);
    expect(await (await fetch(base)).text()).toContain('Ce serveur a redémarré');
    expect(await post({ passphrase: 'pas la bonne phrase du tout' })).toContain('Phrase secrète incorrecte');
    expect(await post({ passphrase: PASS })).toContain('Trop d’essais');
  }, 120_000);

  it('runs no program and no terminal', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = await fakeModel(() => 'ok');
    const srv = await startWithModel(model, { hosted: { publicHost: 'openlab.localhost', listenHost: '127.0.0.1' } });
    open.push(() => srv.stop(), () => model.close());
    expect((await srv.api('POST', '/api/code/terminal/run', { command: 'whoami' })).status_code).toBe(403);
    // Even in Code mode, with the shell turned on: the model is offered none of them.
    await srv.api('POST', '/api/connectors/shell', { enabled: true });
    await srv.api('POST', '/api/chat/send', { content: 'Lance whoami', model: 'fake:m', mode: 'code' });
    const offered = toolsOf(model.seen.at(-1));
    expect(offered.filter((n) => /^(connector_shell|code_|skill_exec_)/.test(n))).toEqual([]);
    expect((await rawRequest(srv.base, { path: '/api/health', headers: { host: 'openlab.localhost' } })).status).toBe(200);
  });
});
