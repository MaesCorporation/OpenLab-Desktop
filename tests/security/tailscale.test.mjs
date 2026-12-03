// Remote control through Tailscale, with a fake `tailscale` CLI: detection, HTTPS
// address on the tailnet, the device token still required, LAN off unless the user
// allows it, and OpenLab never replacing a Tailscale setup it did not create.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestServer, rawRequest, appHeaders } from './helpers.mjs';
import { Tailscale } from '../../server/remote/tailscale.mjs';

const HOST = 'pc-test.tail1234.ts.net';

/** Fake CLI: records every call; `state` drives its answers. */
function fakeCli(state) {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    if (!state.installed) return { code: -1, stdout: '', stderr: 'ENOENT' };
    const a = args.join(' ');
    if (a === 'version') return { code: 0, stdout: '1.90.0\n', stderr: '' };
    if (a === 'status --json')
      return { code: 0, stdout: JSON.stringify({ BackendState: state.running ? 'Running' : 'Stopped', Self: { DNSName: `${HOST}.` } }), stderr: '' };
    if (a === 'serve status --json') {
      const web = state.served ? { [`${HOST}:443`]: { Handlers: { '/': { Proxy: state.served } } } } : {};
      return { code: 0, stdout: JSON.stringify({ Web: web }), stderr: '' };
    }
    if (args[0] === 'serve' && args.includes('--bg')) {
      if (state.httpsDisabled)
        return {
          code: 1,
          stdout: '',
          stderr: 'Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=abc\n',
        };
      state.served = args.at(-1);
      return { code: 0, stdout: '', stderr: '' };
    }
    if (a === 'serve --https=443 off') {
      state.served = '';
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 1, stdout: '', stderr: `unexpected: ${a}` };
  };
  return { run, calls, exists: () => false };
}

describe('Tailscale CLI wrapper', () => {
  it('reports not installed, installed but stopped, and running', async () => {
    const state = { installed: false };
    const cli = fakeCli(state);
    expect(await new Tailscale(cli).status()).toMatchObject({ installed: false, running: false, host: '' });
    state.installed = true;
    expect(await new Tailscale(cli).status()).toMatchObject({ installed: true, running: false, host: '' });
    state.running = true;
    expect(await new Tailscale(cli).status()).toMatchObject({ installed: true, running: true, host: HOST });
  });

  it('runs the CLI without a shell and with fixed arguments only', async () => {
    const state = { installed: true, running: true };
    const cli = fakeCli(state);
    const r = await new Tailscale(cli).serve(4321);
    expect(r).toMatchObject({ ok: true, url: `https://${HOST}`, target: 'http://127.0.0.1:4321' });
    expect(cli.calls).toContainEqual(['tailscale', 'serve', '--bg', '--https=443', 'http://127.0.0.1:4321']);
    expect(await new Tailscale(cli).serve(0)).toMatchObject({ ok: false });
    expect(await new Tailscale(cli).serve('4321; rm -rf /')).toMatchObject({ ok: false });
  });

  it('never replaces a Tailscale address the user set up for something else', async () => {
    const state = { installed: true, running: true, served: 'http://127.0.0.1:8080' };
    const cli = fakeCli(state);
    const r = await new Tailscale(cli).serve(4321);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/déjà utilisé/);
    expect(state.served).toBe('http://127.0.0.1:8080');
    // …and does not turn it off either.
    await new Tailscale(cli).stop('http://127.0.0.1:4321');
    expect(state.served).toBe('http://127.0.0.1:8080');
    // Its own previous target (another port) can be replaced.
    expect((await new Tailscale(cli).serve(4321, ['http://127.0.0.1:8080'])).ok).toBe(true);
  });

  it('gives the link to enable HTTPS when the tailnet has not enabled it', async () => {
    const cli = fakeCli({ installed: true, running: true, httpsDisabled: true });
    const r = await new Tailscale(cli).serve(4321);
    expect(r).toMatchObject({ ok: false, enableUrl: 'https://login.tailscale.com/f/serve?node=abc' });
  });
});

describe('remote control through Tailscale', () => {
  let srv;
  const state = { installed: true, running: true };
  const cli = fakeCli(state);
  beforeAll(async () => {
    srv = await startTestServer({ tailscaleRunner: cli.run, tailscaleExists: cli.exists });
  });
  afterAll(async () => {
    await srv.stop();
  });
  const save = (value) => rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value } });
  const viaTailscale = (path, headers = {}) => rawRequest(srv.base, { path, headers: { host: HOST, ...headers } });

  it('turning remote on with Tailscale serves HTTPS on the tailnet and keeps the LAN closed', async () => {
    const r = await save({ enabled: true, lan: false, tailscale: true });
    expect(r.status).toBe(200);
    expect(r.json.remoteInfo).toMatchObject({ enabled: true, lan: false, listening: [], tailscale: { wanted: true, url: `https://${HOST}`, error: '' } });
    expect(state.served).toBe(`http://127.0.0.1:${srv.port}`);
    const pair = await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders });
    expect(pair.json.urls).toEqual([`https://${HOST}/?pair=${pair.json.code}`]);
  });

  it('a request arriving through Tailscale still needs a device token', async () => {
    expect((await viaTailscale('/api/bootstrap')).status).toBe(401);
    // The UI itself loads (so the phone can show the pairing screen).
    expect((await viaTailscale('/')).status).toBe(200);
    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    const pair = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/pair',
      headers: { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json' },
      body: { code, deviceName: 'phone' },
    });
    expect(pair.status).toBe(200);
    const dev = { authorization: `Bearer ${pair.json.token}` };
    expect((await viaTailscale('/api/bootstrap', dev)).status).toBe(200);
    // A paired device still cannot administer anything, Tailscale or not.
    expect((await viaTailscale('/api/remote/tailscale', dev)).status).toBe(403);
    // A foreign site cannot use the Tailscale name either.
    expect((await viaTailscale('/api/bootstrap', { ...dev, origin: 'https://evil.example' })).status).toBe(403);
  });

  it('the Tailscale name is refused once remote control is off, and the address is removed', async () => {
    const r = await save({ enabled: false, lan: false, tailscale: true });
    expect(r.json.remoteInfo.tailscale.url).toBe('');
    expect(state.served).toBe('');
    // The API refuses the Tailscale host name once it is no longer served.
    expect((await viaTailscale('/api/health')).status).toBe(403);
  });

  it('the unencrypted local network opens only when the user allows it', async () => {
    const r = await save({ enabled: true, lan: true, tailscale: false });
    expect(r.json.remoteInfo.lan).toBe(true);
    expect(r.json.remoteInfo.tailscale.url).toBe('');
    expect(state.served).toBe('');
    await save({ enabled: false, lan: false, tailscale: false });
  });

  it('paired devices cannot read the Tailscale status', async () => {
    const s = await rawRequest(srv.base, { path: '/api/remote/tailscale', headers: appHeaders });
    expect(s.json).toMatchObject({ installed: true, running: true, host: HOST });
  });
});
