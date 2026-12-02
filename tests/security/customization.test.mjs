// Customization layers: validation, confinement, restore points, safe mode, access.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestServer, rawRequest, appHeaders, tempDir } from './helpers.mjs';
import {
  sanitizeTokens,
  sanitizeCss,
  sanitizeLayout,
  loadCustomization,
  writeCustomization,
  listRestorePoints,
  restoreRestorePoint,
  importProfile,
  parseAiProposal,
} from '../../server/customization/store.mjs';

describe('C1 — token and CSS sanitizing', () => {
  it('keeps colour tokens and drops anything that could load or inject', () => {
    const [clean, rejected] = sanitizeTokens({
      '--accent': 'oklch(0.7 0.1 250)',
      '--bg-main': '#101010',
      '--font-sans': "'Inter', sans-serif",
      '--evil': 'url(https://attacker.invalid/x.png)',
      '--break': 'red; } body { display:none',
      '--js': 'javascript:alert(1)',
      notAToken: 'red',
      '--UPPER': 'red',
    });
    expect(clean).toEqual({ '--accent': 'oklch(0.7 0.1 250)', '--bg-main': '#101010', '--font-sans': "'Inter', sans-serif" });
    expect(rejected.sort()).toEqual(['--UPPER', '--break', '--evil', '--js', 'notAToken'].sort());
  });

  it('removes @import and remote url() from CSS but keeps data images', () => {
    const css = sanitizeCss(
      '@import url("https://attacker.invalid/a.css"); .a{background:url(https://attacker.invalid/p.png)} .b{background:url("data:image/png;base64,AAAA")} .c{width:expression(alert(1))}'
    );
    expect(css).not.toMatch(/@import/);
    expect(css).not.toMatch(/attacker\.invalid/);
    expect(css).toMatch(/data:image\/png/);
    expect(css).not.toMatch(/expression\s*\(/);
  });

  it('CSS escapes and image-set() cannot sneak a load past the filter', () => {
    const css = sanitizeCss('.a{background:\\75rl(//attacker.invalid/a)} @\\69mport "//attacker.invalid/b"; .c{background:image-set("//attacker.invalid/c" 1x)} .d{background:-webkit-image-set(url(//attacker.invalid/d) 1x)}');
    // Without the backslash, "75rl(" and "@69mport" are inert text, not url()/@import.
    expect(css).not.toMatch(/\\/);
    expect(css).not.toMatch(/(url|image-set|src)\s*\(/i);
    expect(css).not.toMatch(/@import/i);
    const [clean, rejected] = sanitizeTokens({ '--bg': 'image-set("//attacker.invalid/x" 1x)', '--ok': 'red' });
    expect(clean).toEqual({ '--ok': 'red' });
    expect(rejected).toEqual(['--bg']);
  });

  it('layout keeps only short strings and valid extension ids', () => {
    expect(sanitizeLayout({ hidden: ['sidebar.footer:usage', 3, 'x'.repeat(200)], disabledExtensions: ['ok-ext', '../evil'] })).toEqual({
      hidden: ['sidebar.footer:usage'],
      disabledExtensions: ['ok-ext'],
    });
  });

  it('parses an AI proposal and filters unsafe values', () => {
    const p = parseAiProposal('Voici :\n```json\n{"summary":"bleu","theme":{"dark":{"--accent":"oklch(0.7 0.13 250)","--x":"url(http://a.invalid)"}}}\n```');
    expect(p.theme.dark).toEqual({ '--accent': 'oklch(0.7 0.13 250)' });
    expect(p.rejected).toEqual(['dark.--x']);
    expect(() => parseAiProposal('pas de json')).toThrow();
  });
});

describe('C2 — extensions are confined data', () => {
  let dir;
  beforeAll(() => {
    dir = tempDir('openlab-ext-');
    const ok = path.join(dir, 'extensions', 'good-ext');
    fs.mkdirSync(ok, { recursive: true });
    fs.writeFileSync(path.join(ok, 'style.css'), '.x{color:red}');
    fs.writeFileSync(
      path.join(ok, 'manifest.json'),
      JSON.stringify({ id: 'good-ext', name: 'Good', version: '1.0.0', apiVersion: 1, contributes: { tokens: { dark: { '--accent': '#88ccff' } }, css: 'style.css', prompts: [{ title: 'Résumer', text: 'Résume ce texte.' }] } })
    );
    const esc = path.join(dir, 'extensions', 'escape-ext');
    fs.mkdirSync(esc, { recursive: true });
    fs.writeFileSync(path.join(dir, 'secret.css'), '.secret{}');
    fs.writeFileSync(path.join(esc, 'manifest.json'), JSON.stringify({ id: 'escape-ext', apiVersion: 1, contributes: { css: '../../secret.css' } }));
    const wrongApi = path.join(dir, 'extensions', 'future-ext');
    fs.mkdirSync(wrongApi, { recursive: true });
    fs.writeFileSync(path.join(wrongApi, 'manifest.json'), JSON.stringify({ id: 'future-ext', apiVersion: 99 }));
    const mismatch = path.join(dir, 'extensions', 'named-ext');
    fs.mkdirSync(mismatch, { recursive: true });
    fs.writeFileSync(path.join(mismatch, 'manifest.json'), JSON.stringify({ id: 'other', apiVersion: 1 }));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('loads a valid extension and reports the broken ones without failing', () => {
    const c = loadCustomization(dir);
    expect(c.extensions.map((e) => e.id)).toEqual(['good-ext']);
    expect(c.extensions[0].css).toBe('.x{color:red}');
    expect(c.extensions[0].prompts[0]).toMatchObject({ id: 'good-ext:0', title: 'Résumer' });
    const sources = c.errors.map((e) => e.source).sort();
    expect(sources).toEqual(['extensions/escape-ext', 'extensions/future-ext', 'extensions/named-ext']);
    expect(c.errors.find((e) => e.source === 'extensions/escape-ext').message).toMatch(/hors du dossier/);
  });

  it('safe mode ignores every layer', () => {
    fs.writeFileSync(path.join(dir, 'user.css'), 'body{display:none}');
    const c = loadCustomization(dir, { safeMode: true });
    expect(c.safeMode).toBe(true);
    expect(c.extensions).toEqual([]);
    expect(c.userCss).toBe('');
    fs.rmSync(path.join(dir, 'user.css'));
  });

  it('a corrupt theme.json is reported, the rest still loads', () => {
    fs.writeFileSync(path.join(dir, 'theme.json'), '{ not json');
    const c = loadCustomization(dir);
    expect(c.errors.some((e) => e.source === 'theme.json')).toBe(true);
    expect(c.extensions.length).toBe(1);
    fs.rmSync(path.join(dir, 'theme.json'));
  });
});

describe('C3 — restore points and profiles', () => {
  it('every write is restorable', () => {
    const dir = tempDir('openlab-rp-');
    writeCustomization(dir, { theme: { dark: { '--accent': '#111111' } } }, 'first');
    writeCustomization(dir, { theme: { dark: { '--accent': '#222222' } }, userCss: '.a{}' }, 'second');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'theme.json'), 'utf-8')).dark['--accent']).toBe('#222222');
    const points = listRestorePoints(dir);
    const second = points.find((p) => p.name.endsWith('_second'));
    restoreRestorePoint(dir, second.name); // state just before "second"
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'theme.json'), 'utf-8')).dark['--accent']).toBe('#111111');
    expect(fs.existsSync(path.join(dir, 'user.css'))).toBe(false);
    expect(() => restoreRestorePoint(dir, '../../etc')).toThrow();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('rejects foreign profile files', () => {
    const dir = tempDir('openlab-prof-');
    expect(() => importProfile(dir, { format: 'other' })).toThrow(/olprofile/);
    importProfile(dir, { format: 'olprofile', version: 1, theme: { light: { '--accent': '#333333', '--bad': 'url(x)' } }, userCss: '@import "x"; .a{}' });
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'theme.json'), 'utf-8')).light).toEqual({ '--accent': '#333333' });
    expect(fs.readFileSync(path.join(dir, 'user.css'), 'utf-8')).not.toMatch(/@import "x"/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('C4 — HTTP routes', () => {
  let srv;
  beforeAll(async () => {
    srv = await startTestServer();
  });
  afterAll(async () => {
    await srv.stop();
  });

  it('requires auth and serves the customization to the app', async () => {
    expect((await rawRequest(srv.base, { path: '/api/customization' })).status).toBe(401);
    const r = await rawRequest(srv.base, { path: '/api/customization', headers: appHeaders });
    expect(r.status).toBe(200);
    expect(r.json.apiVersion).toBe(1);
    expect(r.json.slots).toContain('chat.composer.toolbar');
  });

  it('writes with a restore point and validates the payload', async () => {
    const w = await rawRequest(srv.base, { method: 'POST', path: '/api/customization', headers: appHeaders, body: { theme: { dark: { '--accent': '#abcdef', '--x': 'url(a)' } } } });
    expect(w.status).toBe(200);
    expect(w.json.theme.dark).toEqual({ '--accent': '#abcdef' });
    expect(w.json.restorePoint).toBeTruthy();
    const empty = await rawRequest(srv.base, { method: 'POST', path: '/api/customization', headers: appHeaders, body: {} });
    expect(empty.status).toBe(400);
    const bad = await rawRequest(srv.base, { method: 'POST', path: '/api/customization/restore', headers: appHeaders, body: { name: '../x' } });
    expect(bad.status).toBe(400);
  });

  it('paired devices can neither read nor change the customization', async () => {
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: true } } });
    const code = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json.code;
    const token = (await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code, deviceName: 't' } })).json.token;
    const dev = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    for (const p of ['/api/customization', '/api/customization/profile', '/api/customization/restore-points']) {
      expect((await rawRequest(srv.base, { path: p, headers: dev })).status, p).toBe(403);
    }
    for (const p of ['/api/customization', '/api/customization/profile', '/api/customization/restore', '/api/customization/ai']) {
      const r = await rawRequest(srv.base, { method: 'POST', path: p, headers: dev, body: { userCss: 'body{}', prompt: 'x', name: 'x' } });
      expect(r.status, p).toBe(403);
    }
  });

  it('safe mode refuses writes', async () => {
    const safe = await startTestServer({ safeMode: true });
    try {
      const r = await rawRequest(safe.base, { path: '/api/customization', headers: appHeaders });
      expect(r.json.safeMode).toBe(true);
      const w = await rawRequest(safe.base, { method: 'POST', path: '/api/customization', headers: appHeaders, body: { userCss: '.a{}' } });
      expect(w.status).toBe(409);
    } finally {
      await safe.stop();
    }
  });
});
