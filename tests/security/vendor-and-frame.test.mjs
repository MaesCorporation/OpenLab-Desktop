// Offline artifact runtime: pinned vendor files, frame CSP, renderer CSP.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startTestServer, rawRequest } from './helpers.mjs';

const root = path.resolve(__dirname, '..', '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'vendor.lock.json'), 'utf-8'));

let srv;
const directives = (csp) => Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
beforeAll(async () => {
  srv = await startTestServer();
});
afterAll(async () => {
  await srv?.stop();
});

describe('S2 (supply chain) — vendored libraries', () => {
  it('pins exact versions with a hash for every file', () => {
    for (const f of lock.files) {
      expect(f.spec).toMatch(/@\d+\.\d+\.\d+$/);
      expect(f.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it.each(lock.files.map((f) => [f.out, f]))('vendor/%s matches its SHA-256 (run `npm run vendor` first)', (_name, f) => {
    const file = path.join(root, 'vendor', f.out);
    expect(fs.existsSync(file), `${file} manquant : lancez npm run vendor`).toBe(true);
    const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    expect(digest).toBe(f.sha256);
  });

  it('serves vendor files to opaque-origin frames, read-only', async () => {
    const r = await rawRequest(srv.base, { path: '/vendor/react.production.min.js' });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/javascript/);
    expect(r.headers['access-control-allow-origin']).toBe('*');
    const post = await rawRequest(srv.base, { method: 'POST', path: '/vendor/react.production.min.js', body: 'x' });
    expect(post.headers['access-control-allow-origin']).toBe('*');
    expect(post.body).not.toContain('"ok"');
  });
});

describe('C4/C5 — artifact frame', () => {
  it('is served with a CSP that forbids every network request and remote script', async () => {
    const r = await rawRequest(srv.base, { path: '/artifact-frame' });
    expect(r.status).toBe(200);
    const csp = directives(r.headers['content-security-policy']);
    expect(csp['default-src']).toEqual(["'none'"]);
    expect(csp['connect-src']).toEqual(["'none'"]);
    expect(csp['form-action']).toEqual(["'none'"]);
    expect(csp['frame-src']).toEqual(["'none'"]);
    expect(csp['script-src']).toContain(`${srv.base}/vendor/`);
    expect(csp['script-src'].filter((s) => /^https?:/.test(s))).toEqual([`${srv.base}/vendor/`]);
    expect(csp['img-src'].some((s) => s === 'https:' || s === '*')).toBe(false);
    // Only this server and XML namespace URIs may appear in the page.
    expect(r.body.replace(/http:\/\/www\.w3\.org\/[^"']*/g, '')).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/);
  });

  it('the bootstrap page contains exactly one script element (no premature </script> in the runtime)', async () => {
    // Regression: an unescaped "</script>" inside the runtime string closed the outer tag
    // early, so the frame never answered and no artifact rendered.
    const r = await rawRequest(srv.base, { path: '/artifact-frame' });
    expect(r.body.match(/<\/script>/gi)).toHaveLength(1);
    const js = r.body.split('<body><script>')[1].split('</script></body>')[0];
    expect(() => new Function(js)).not.toThrow();
  });

  it('refuses an unknown Host (no attacker-controlled origin in the CSP)', async () => {
    const r = await rawRequest(srv.base, { path: '/artifact-frame', headers: { host: 'evil.example' } });
    expect(r.status).toBe(403);
  });
});

describe('E4 — renderer CSP', () => {
  it('index.html is served with a script-src limited to self', async () => {
    const indexFile = path.join(root, 'dist', 'index.html');
    if (!fs.existsSync(indexFile)) return; // UI not built in this run
    const r = await rawRequest(srv.base, { path: '/' });
    const csp = directives(r.headers['content-security-policy'] || '');
    expect(csp['script-src']).toEqual(["'self'"]);
    expect(csp['object-src']).toEqual(["'none'"]);
    expect(csp['frame-ancestors']).toEqual(["'none'"]);
    expect(fs.readFileSync(indexFile, 'utf-8')).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  });
});
