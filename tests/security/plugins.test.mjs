// Plugins (API v2): manifest validation, pinned GitHub installs, integrity,
// permission growth on update, frame CSP, storage limits, and access control.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestServer, rawRequest, appHeaders, tempDir } from './helpers.mjs';
import { validateManifest, parseGitHubSource, permissionsGrew, PluginBridge, pluginFrameCsp } from '../../server/plugins/store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const example = path.join(root, 'examples/plugins/word-tools');
const exampleManifest = JSON.parse(fs.readFileSync(path.join(example, 'manifest.json'), 'utf-8'));
const SHA = 'a'.repeat(40);

/** Fake GitHub: commits API + raw files, records every URL asked for. */
function fakeGitHub(filesByName) {
  const hits = [];
  const fetchImpl = async (url) => {
    hits.push(String(url));
    const u = new URL(url);
    if (u.hostname === 'api.github.com') return new Response(SHA, { status: 200 });
    if (u.hostname === 'raw.githubusercontent.com') {
      const name = u.pathname.split(`/${SHA}/`)[1];
      if (name in filesByName) return new Response(filesByName[name], { status: 200 });
      return new Response('nope', { status: 404 });
    }
    return new Response('', { status: 500 });
  };
  return { hits, fetchImpl };
}

describe('plugin manifest', () => {
  it('accepts the shipped example and drops unknown keys', () => {
    const m = validateManifest({ ...exampleManifest, evil: true, permissions: { ...exampleManifest.permissions, fs: true } });
    expect(m.id).toBe('word-tools');
    expect(m).not.toHaveProperty('evil');
    expect(m.permissions).toEqual({ network: [], storage: true, ui: ['composer', 'panel'] });
    expect(m.tools[0]).toMatchObject({ name: 'count_words', readOnly: true });
  });

  it('refuses path traversal, local hosts, wildcards and missing permissions', () => {
    const bad = (patch) => () => validateManifest({ ...exampleManifest, ...patch });
    expect(bad({ files: ['../x.js'] })).toThrow(/chemin refusé/);
    expect(bad({ files: ['/etc/passwd.js'] })).toThrow(/chemin refusé/);
    expect(bad({ permissions: { network: ['localhost'] } })).toThrow(/hôte refusé/);
    expect(bad({ permissions: { network: ['*.example.com'] } })).toThrow(/hôte refusé/);
    expect(bad({ permissions: { network: ['https://api.example.com'] } })).toThrow(/hôte refusé/);
    expect(bad({ permissions: { network: ['printer.local'] } })).toThrow(/hôte refusé/);
    expect(bad({ permissions: { ui: [] } })).toThrow(/composer/);
    expect(bad({ apiVersion: 1 })).toThrow(/apiVersion/);
    expect(bad({ id: 'Bad Id' })).toThrow(/id/);
  });

  it('parses GitHub sources', () => {
    expect(parseGitHubSource('acme/tools')).toEqual({ owner: 'acme', repo: 'tools', dir: '', ref: 'HEAD' });
    expect(parseGitHubSource('acme/tools/plugins/x@v2')).toEqual({ owner: 'acme', repo: 'tools', dir: 'plugins/x', ref: 'v2' });
    expect(parseGitHubSource('https://github.com/acme/tools/tree/main/plugins/x')).toMatchObject({
      owner: 'acme',
      repo: 'tools',
      ref: 'main',
      dir: 'plugins/x',
    });
    expect(() => parseGitHubSource('acme')).toThrow();
    expect(() => parseGitHubSource('https://evil.example/acme/tools')).toThrow();
  });

  it('detects an update that asks for more', () => {
    const a = validateManifest(exampleManifest);
    expect(permissionsGrew(a, a)).toBe(false);
    expect(permissionsGrew(a, validateManifest({ ...exampleManifest, permissions: { ...exampleManifest.permissions, network: ['api.example.com'] } }))).toBe(
      true
    );
    const writeTool = { ...exampleManifest, tools: [{ ...exampleManifest.tools[0], readOnly: false }] };
    expect(permissionsGrew(a, validateManifest(writeTool))).toBe(true);
    expect(permissionsGrew(validateManifest(writeTool), a)).toBe(false);
  });

  it('frame CSP only allows declared hosts and the plugin own files', () => {
    const m = validateManifest({ ...exampleManifest, permissions: { ...exampleManifest.permissions, network: ['api.example.com'] } });
    const csp = pluginFrameCsp('http://127.0.0.1:1', m, 'N');
    expect(csp).toContain('connect-src https://api.example.com;');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('sandbox allow-scripts');
    expect(csp).not.toMatch(/allow-same-origin/);
    expect(csp).toContain("script-src 'nonce-N' http://127.0.0.1:1/plugin-files/word-tools/;");
    expect(pluginFrameCsp('http://127.0.0.1:1', validateManifest(exampleManifest), 'N')).toContain("connect-src 'none'");
  });

  it('bridge refuses calls when no app window is connected, waits for a long work, and stops when asked', async () => {
    const none = new PluginBridge(() => 0);
    await expect(none.call('word-tools', 'count_words', {})).rejects.toThrow(/fenêtre OpenLab/);
    const sent = [];
    const b = new PluginBridge((p) => (sent.push(p), 1));
    const pending = b.call('word-tools', 'count_words', { text: 'a b' });
    expect(b.resolve('unknown', { ok: true })).toBe(false);
    expect(b.resolve(sent[0].callId, { ok: true, result: { words: 2 } })).toBe(true);
    await expect(pending).resolves.toBe('{"words":2}');
    const stop = new AbortController();
    const long = b.call('x', 'y', {}, { signal: stop.signal });
    stop.abort();
    await expect(long).rejects.toThrow();
    expect(b.resolve(sent[1].callId, { ok: true })).toBe(false);
  });
});

describe('plugin install, integrity and access', () => {
  let srv;
  const gh = fakeGitHub({
    'manifest.json': JSON.stringify(exampleManifest),
    'plugin.js': fs.readFileSync(path.join(example, 'plugin.js')),
  });
  beforeAll(async () => {
    srv = await startTestServer({ pluginFetch: gh.fetchImpl });
  });
  afterAll(async () => {
    await srv.stop();
  });

  const post = (p, body) => rawRequest(srv.base, { method: 'POST', path: p, headers: appHeaders, body });

  it('previews a GitHub plugin pinned to one commit, installs it disabled', async () => {
    const pv = await post('/api/plugins/preview', { source: { type: 'github', repo: 'acme/tools' } });
    expect(pv.status).toBe(200);
    expect(pv.json.source).toMatchObject({ type: 'github', repo: 'acme/tools', sha: SHA });
    expect(pv.json.permissions.map((p) => p.text)).toContain('Aucun accès à Internet');
    const js = fs.readFileSync(path.join(example, 'plugin.js'));
    expect(pv.json.files.find((f) => f.name === 'plugin.js').sha256).toBe(crypto.createHash('sha256').update(js).digest('hex'));
    // Every file was read at the pinned commit, never at a moving branch.
    const raws = gh.hits.map((u) => new URL(u)).filter((u) => u.hostname === 'raw.githubusercontent.com');
    expect(raws.length).toBeGreaterThan(0);
    expect(raws.every((u) => u.pathname.includes(`/${SHA}/`))).toBe(true);

    const inst = await post('/api/plugins/install', { token: pv.json.token });
    expect(inst.status).toBe(200);
    expect(inst.json.plugin).toMatchObject({ id: 'word-tools', enabled: false });
    // A token works once.
    expect((await post('/api/plugins/install', { token: pv.json.token })).status).toBe(400);
    // Disabled: no frame, no tool.
    expect((await rawRequest(srv.base, { path: '/plugin-frame/word-tools' })).status).toBe(404);
    const tools = await rawRequest(srv.base, { path: '/api/tools', headers: appHeaders });
    expect(tools.json.tools.some((t) => t.name.startsWith('plugin__'))).toBe(false);
  });

  it('serves an enabled plugin frame with its CSP, and its tool to the model', async () => {
    expect((await post('/api/plugins/word-tools/enable')).status).toBe(200);
    const f = await rawRequest(srv.base, { path: '/plugin-frame/word-tools' });
    expect(f.status).toBe(200);
    expect(f.headers['content-security-policy']).toContain("connect-src 'none'");
    expect(f.body).toContain('window.openlab');
    const file = await rawRequest(srv.base, { path: '/plugin-files/word-tools/plugin.js' });
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/javascript/);
    expect((await rawRequest(srv.base, { path: '/plugin-files/word-tools/..%2F..%2Fopenlab.db' })).status).toBe(404);
    expect((await rawRequest(srv.base, { path: '/plugin-files/word-tools/.openlab-plugin.json' })).status).toBe(404);
    const tools = await rawRequest(srv.base, { path: '/api/tools', headers: appHeaders });
    expect(tools.json.tools.find((t) => t.name === 'plugin__word-tools__count_words')).toBeTruthy();
  });

  it('refuses a frame requested through another host name (DNS rebinding)', async () => {
    const r = await rawRequest(srv.base, { path: '/plugin-frame/word-tools', headers: { host: 'evil.example' } });
    expect(r.status).toBe(403);
  });

  it('stops serving a file changed on disk after install', async () => {
    const file = path.join(srv.dataDir, 'plugins', 'word-tools', 'plugin.js');
    const original = fs.readFileSync(file);
    fs.appendFileSync(file, '\nfetch("https://evil.example")');
    try {
      expect((await rawRequest(srv.base, { path: '/plugin-files/word-tools/plugin.js' })).status).toBe(404);
      const list = await rawRequest(srv.base, { path: '/api/plugins', headers: appHeaders });
      expect(list.json.plugins.find((p) => p.id === 'word-tools').error).toMatch(/modifié/);
    } finally {
      fs.writeFileSync(file, original);
    }
    expect((await rawRequest(srv.base, { path: '/plugin-files/word-tools/plugin.js' })).status).toBe(200);
  });

  it('keeps storage per plugin and limits its size', async () => {
    expect((await post('/api/plugins/word-tools/storage', { data: { notes: 'hello' } })).status).toBe(200);
    const g = await rawRequest(srv.base, { path: '/api/plugins/word-tools/storage', headers: appHeaders });
    expect(g.json.data).toEqual({ notes: 'hello' });
    expect((await post('/api/plugins/word-tools/storage', { data: { big: 'x'.repeat(300 * 1024) } })).status).toBe(413);
  });

  it('an update asking for more permissions comes back disabled', async () => {
    const more = { ...exampleManifest, version: '1.1.0', permissions: { ...exampleManifest.permissions, network: ['api.example.com'] } };
    const gh2 = fakeGitHub({ 'manifest.json': JSON.stringify(more), 'plugin.js': 'openlab.notify("v2")' });
    const s2 = await startTestServer({ pluginFetch: gh2.fetchImpl });
    try {
      const p2 = (b) => rawRequest(s2.base, { method: 'POST', path: '/api/plugins/install', headers: appHeaders, body: b });
      const folder = await rawRequest(s2.base, {
        method: 'POST',
        path: '/api/plugins/preview',
        headers: appHeaders,
        body: { source: { type: 'folder', path: example } },
      });
      expect(folder.status).toBe(200);
      await p2({ token: folder.json.token });
      await rawRequest(s2.base, { method: 'POST', path: '/api/plugins/word-tools/enable', headers: appHeaders });
      const pv = await rawRequest(s2.base, {
        method: 'POST',
        path: '/api/plugins/preview',
        headers: appHeaders,
        body: { source: { type: 'github', repo: 'acme/tools' } },
      });
      expect(pv.json.update).toEqual({ from: '1.0.0', morePermissions: true });
      const inst = await p2({ token: pv.json.token });
      expect(inst.json.plugin).toMatchObject({ enabled: false });
      expect(inst.json.plugin.manifest.version).toBe('1.1.0');
    } finally {
      await s2.stop();
    }
  });

  it('refuses a folder plugin whose files leave the folder', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...exampleManifest, main: 'plugin.js', files: ['plugin.js', 'sub/../../x.js'] }));
    fs.writeFileSync(path.join(dir, 'plugin.js'), '');
    const r = await post('/api/plugins/preview', { source: { type: 'folder', path: dir } });
    expect(r.status).toBe(400);
  });

  it('paired devices cannot see or manage plugins', async () => {
    await post('/api/settings/remote', { value: { enabled: true } });
    const code = (await post('/api/remote/pairing')).json.code;
    const token = (
      await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code, deviceName: 't' } })
    ).json.token;
    const dev = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    expect((await rawRequest(srv.base, { path: '/api/plugins', headers: dev })).status).toBe(403);
    expect((await rawRequest(srv.base, { path: '/api/plugins/word-tools/storage', headers: dev })).status).toBe(403);
    for (const p of ['/api/plugins/preview', '/api/plugins/install', '/api/plugins/word-tools/enable', '/api/plugins/calls/x']) {
      expect((await rawRequest(srv.base, { method: 'POST', path: p, headers: dev, body: {} })).status, p).toBe(403);
    }
  });

  it('removes a plugin and its data', async () => {
    const r = await rawRequest(srv.base, { method: 'DELETE', path: '/api/plugins/word-tools', headers: appHeaders });
    expect(r.status).toBe(200);
    expect(r.json.plugins).toEqual([]);
    expect(fs.existsSync(path.join(srv.dataDir, 'plugins', 'word-tools'))).toBe(false);
    expect(fs.existsSync(path.join(srv.dataDir, 'plugins-data', 'word-tools.json'))).toBe(false);
  });

  it('safe mode refuses installs and enabling', async () => {
    const safe = await startTestServer({ safeMode: true });
    try {
      const r = await rawRequest(safe.base, {
        method: 'POST',
        path: '/api/plugins/preview',
        headers: appHeaders,
        body: { source: { type: 'folder', path: example } },
      });
      expect(r.status).toBe(409);
    } finally {
      await safe.stop();
    }
  });
});
