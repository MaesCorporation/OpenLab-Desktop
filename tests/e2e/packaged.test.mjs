// End-to-end checks against the PACKAGED binary (not the dev mode).
// Drives the real window through the Chrome DevTools Protocol.
//
//   npm run dist:dir && npm run test:e2e
//   OPENLAB_E2E_BINARY=/path/to/OpenLab npm run test:e2e
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
import { startMock } from './mock-openai.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(__dirname, '..', '..');
const APP = require('../../openlab.config.json');

function findBinary() {
  if (process.env.OPENLAB_E2E_BINARY) return process.env.OPENLAB_E2E_BINARY;
  const candidates =
    {
      win32: [path.join(root, 'release', 'win-unpacked', `${APP.name}.exe`)],
      darwin: [
        path.join(root, 'release', 'mac-arm64', `${APP.name}.app`, 'Contents', 'MacOS', APP.name),
        path.join(root, 'release', 'mac', `${APP.name}.app`, 'Contents', 'MacOS', APP.name),
      ],
      linux: [path.join(root, 'release', 'linux-unpacked', APP.id)],
    }[process.platform] || [];
  return candidates.find((c) => fs.existsSync(c)) || null;
}

const binary = findBinary();
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

let proc;
let cdp;
let mock;
let profile;
let firstRunScreen = '';
const debugPortRef = { value: 0 };
let msgId = 0;
const pending = new Map();

async function evaluate(expression) {
  const id = ++msgId;
  cdp.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  const msg = await new Promise((resolve) => pending.set(id, resolve));
  if (msg.result?.exceptionDetails) throw new Error(msg.result.exceptionDetails.exception?.description || msg.result.exceptionDetails.text);
  return msg.result?.result?.value;
}

async function waitFor(fn, { timeout = 30_000, interval = 250 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, interval));
  }
}

let onboardingShown = false;
const suite = binary ? describe : describe.skip;

suite(`packaged binary (${binary || 'not built'})`, () => {
  beforeAll(async () => {
    mock = await startMock(0);
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-e2e-'));
    const debugPort = await freePort();
    debugPortRef.value = debugPort;
    proc = spawn(binary, [`--remote-debugging-port=${debugPort}`], {
      env: { ...process.env, [`${APP.envPrefix}USER_DATA_DIR`]: profile, ELECTRON_ENABLE_LOGGING: '0' },
      stdio: 'ignore',
    });
    const target = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      return list.find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:'));
    });
    cdp = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => cdp.on('open', r));
    cdp.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    });
    // First launch: the local-account choice is shown before anything else.
    firstRunScreen = await waitFor(() => evaluate("document.readyState === 'complete' && (document.querySelector('h1') || {}).innerText || ''"));
    await evaluate(
      `(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Continuer sans mot de passe')).click(); return true; })()`
    );
    await waitFor(() => evaluate("!!document.querySelector('textarea')"));
    // First launch: the model wizard probes local servers; "Plus tard" closes it for good.
    onboardingShown = await waitFor(() => evaluate("!!document.querySelector('[data-testid=onboarding]')"), { timeout: 10_000 }).catch(() => false);
    await evaluate("(() => { const b = document.querySelector('[data-testid=onboarding-skip]'); if (b) b.click(); return true; })()");
    await waitFor(() => evaluate("!document.querySelector('[data-testid=onboarding]')"));
  });

  it('first launch shows the model wizard once', async () => {
    expect(onboardingShown).toBe(true);
    const s = await evaluate(`(async () => {
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      return (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).settings.onboarding;
    })()`);
    expect(s.done).toBe(true);
  });

  afterAll(async () => {
    try {
      cdp?.close();
    } catch {
      // ignore
    }
    if (proc?.pid) {
      if (process.platform === 'win32') {
        try {
          execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {
          // already gone
        }
      } else {
        proc.kill('SIGKILL');
      }
    }
    await mock?.close();
    await new Promise((r) => setTimeout(r, 1000));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  });

  it('E1 — the renderer has no Node.js and only the minimal bridge', async () => {
    const r = await evaluate(`({
      require: typeof require, process: typeof process, module: typeof module, buffer: typeof Buffer,
      bridge: Object.keys(window.electronAPI || {}).sort(),
      origin: location.origin,
    })`);
    expect(r.require).toBe('undefined');
    expect(r.process).toBe('undefined');
    expect(r.module).toBe('undefined');
    expect(r.buffer).toBe('undefined');
    expect(r.bridge).toEqual([
      'capturePreview',
      'close',
      'getAppSecret',
      'getAppVersion',
      'getDesktopSettings',
      'getUpdateStatus',
      'installUpdate',
      'isMaximized',
      'maximize',
      'minimize',
      'onOpenNotification',
      'onTalk',
      'onUpdateStatus',
      'openArtifactWindow',
      'platform',
      'relaunch',
      'selectFolder',
      'setDesktopSettings',
    ]);
    expect(r.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('E4 — the UI is served with its CSP and inline scripts do not run', async () => {
    const r = await evaluate(`(async () => {
      const csp = (await fetch('/')).headers.get('content-security-policy');
      const s = document.createElement('script');
      s.textContent = 'window.__inlineRan = true';
      document.body.appendChild(s);
      await new Promise((r) => setTimeout(r, 100));
      return { csp, inlineRan: window.__inlineRan === true };
    })()`);
    expect(r.csp).toContain("script-src 'self'");
    expect(r.inlineRan).toBe(false);
  });

  it('N1 — the API needs the window secret', async () => {
    const r = await evaluate(`(async () => ({
      withSecret: (await fetch('/api/bootstrap', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })).status,
      without: (await fetch('/api/bootstrap')).status,
    }))()`);
    expect(r).toEqual({ withSecret: 200, without: 401 });
  });

  it('E3 — popups are refused and the window cannot leave the app', async () => {
    // Never use a real https URL here: the app hands https links to the system browser
    // (that is how example.com ended up opened in the user's browser). .invalid never resolves.
    const r = await evaluate(`(() => { const w = window.open('http://openlab-test.invalid/'); return { popup: w === null }; })()`);
    expect(r.popup).toBe(true);
    await evaluate(`(() => { location.href = 'http://openlab-test.invalid/'; return true; })()`);
    await new Promise((res) => setTimeout(res, 1000));
    const origin = await waitFor(() => evaluate('location.origin'));
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('stores data in userData/openlab with an OS-protected key', async () => {
    const dir = path.join(profile, APP.dataDirName);
    expect(fs.existsSync(path.join(dir, APP.databaseFile))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'keystore.bin')) || fs.existsSync(path.join(dir, 'keystore.plain'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'backups'))).toBe(true);
    const backups = await evaluate(
      `(async () => (await fetch('/api/backups', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } }).then((r) => r.json())).backups)()`
    );
    expect(backups.some((b) => b.reason === 'daily')).toBe(true);
    expect(JSON.stringify(backups)).not.toContain(profile); // no local paths in the API
  });

  it('first run → local provider → chat → artifact rendered offline and isolated (C4/C5)', async () => {
    await evaluate(`(async () => {
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
      const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
      const p = b.providers.find((x) => x.id === 'custom');
      await fetch('/api/providers', { method: 'POST', headers: h, body: JSON.stringify({ id: p.id, name: p.name, type: p.type, base_url: 'http://127.0.0.1:${mock.port}/v1', enabled: true }) });
      await fetch('/api/settings/assistant', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.assistant, defaultModel: 'custom:mock-model' } }) });
      location.reload();
      return true;
    })()`).catch(() => true);
    await waitFor(() => evaluate("document.readyState === 'complete' && !!document.querySelector('textarea')"));
    await evaluate(`(async () => {
      window.__probe = null;
      window.addEventListener('message', (e) => { if (e.data && e.data.type === 'probe') window.__probe = e.data.results; });
      const ta = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Fais un artéfact');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      return true;
    })()`);
    const probe = await waitFor(() => evaluate('window.__probe'), { timeout: 45_000 });
    expect(probe.fetchApi).toBe('blocked');
    expect(probe.fetchNet).toBe('blocked');
    expect(probe.parentDom).toBe('blocked');
    expect(probe.storage).toBe('blocked');
    expect(probe.popup).toBe('blocked');
    expect(probe.preload).toBe('blocked');
    // Tailwind (vendored, offline) applied `font-bold`.
    expect(probe.tailwind).toBe('700');
    const state = await evaluate(
      `({ origin: location.origin, text: document.body.innerText, frames: [...document.querySelectorAll('iframe')].map((f) => f.getAttribute('sandbox')) })`
    );
    expect(state.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(state.text).toContain('Bonjour depuis le modèle de test');
    expect(state.frames).toEqual(['allow-scripts']);

    // Real usage from the server's final usage chunk (42 in / 17 out), local → free.
    const usageLine = await waitFor(() => evaluate("(document.querySelector('[data-testid=message-usage]') || {}).innerText || ''"));
    expect(usageLine).toContain('mock-model');
    expect(usageLine).toMatch(/42\s*→\s*17 tokens/);
    expect(usageLine).toContain('gratuit');
    expect(usageLine).not.toContain('≈');
    // Sidebar widget updated live (WebSocket usage_updated).
    const widget = await waitFor(() => evaluate("(document.querySelector('[data-testid=usage-widget]') || {}).innerText || ''"));
    expect(widget).toContain('Aujourd’hui');
    expect(widget).toMatch(/59 tokens aujourd’hui/);
  });

  it('renders React (TSX + lucide + Tailwind), SVG and Mermaid artifacts offline', async () => {
    await evaluate(`(() => {
      window.__renders = [];
      window.__renderErrors = [];
      window.addEventListener('message', (e) => {
        const d = e.data || {};
        if (d.source !== 'openlab-artifact') return;
        if (d.type === 'rendered') window.__renders.push({ kind: d.kind, ok: d.ok });
        if (d.type === 'error') window.__renderErrors.push(d.message);
      });
      return true;
    })()`);
    for (const [prompt, kind] of [
      ['Fais un composant react', 'react'],
      ['Fais un visuel svg', 'svg'],
      ['Fais un diagramme mermaid', 'mermaid'],
    ]) {
      await evaluate(`(async () => {
        const ta = document.querySelector('textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(prompt)});
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 150));
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        return true;
      })()`);
      const r = await waitFor(() => evaluate(`window.__renders.find((x) => x.kind === ${JSON.stringify(kind)}) || null`), { timeout: 45_000 });
      expect(r, kind).toEqual({ kind, ok: true });
    }
    const renderErrors = await evaluate('window.__renderErrors');
    expect(renderErrors, JSON.stringify(renderErrors)).toEqual([]);
  });

  it('themes, customization layers, extension hot reload and language switch', async () => {
    const H = "{ 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' }";
    const bg = () => evaluate('getComputedStyle(document.body).backgroundColor');
    // Light theme through the real setting.
    await evaluate(`(async () => {
      const h = ${H};
      const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
      await fetch('/api/settings/appearance', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.appearance, theme: 'light', accentColor: 'blue', language: 'en' } }) });
      location.reload();
      return true;
    })()`).catch(() => true);
    await waitFor(() =>
      evaluate("document.readyState === 'complete' && !!document.querySelector('textarea') && document.documentElement.dataset.theme === 'light'")
    );
    expect(await evaluate('document.documentElement.dataset.accent')).toBe('blue');
    // The colour glides from one theme to the other: read it once it is there.
    await waitFor(async () => /okl(ch|ab)\(1 0 0\)|rgb\(255, 255, 255\)/.test(await bg()));
    // Interface language: English strings in the chrome.
    expect(await evaluate("document.querySelector('textarea').placeholder")).toBe('How can I help you today?');
    expect(await evaluate('document.documentElement.lang')).toBe('en');

    // theme.json layer applied live (no reload) through the API + WS event.
    const saved = await evaluate(`(async () => {
      const r = await fetch('/api/customization', { method: 'POST', headers: ${H}, body: JSON.stringify({ theme: { light: { '--bg-main': 'rgb(1, 2, 3)', '--evil': 'url(http://x.invalid)' } } }) });
      return r.json();
    })()`);
    expect(saved.theme.light).toEqual({ '--bg-main': 'rgb(1, 2, 3)' });
    await waitFor(async () => (await bg()) === 'rgb(1, 2, 3)');

    // An extension dropped in the data folder is picked up by the file watcher.
    const ext = path.join(profile, 'openlab', 'extensions', 'e2e-prompts');
    fs.mkdirSync(ext, { recursive: true });
    fs.writeFileSync(
      path.join(ext, 'manifest.json'),
      JSON.stringify({ id: 'e2e-prompts', name: 'E2E', version: '1.0.0', apiVersion: 1, contributes: { prompts: [{ title: 'Hello', text: 'Bonjour E2E' }] } })
    );
    await waitFor(() => evaluate('!!document.querySelector(\'[data-ol-slot="chat.composer.toolbar"] button\')'), { timeout: 15_000 });

    // Back to defaults (restore point kept), French, dark.
    await evaluate(`(async () => {
      const h = ${H};
      await fetch('/api/customization', { method: 'POST', headers: h, body: JSON.stringify({ theme: null }) });
      const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
      await fetch('/api/settings/appearance', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.appearance, theme: 'dark', accentColor: 'neutral', language: 'fr' } }) });
      location.reload();
      return true;
    })()`).catch(() => true);
    fs.rmSync(ext, { recursive: true, force: true });
    await waitFor(() =>
      evaluate("document.readyState === 'complete' && !!document.querySelector('textarea') && document.documentElement.dataset.theme === 'dark'")
    );
    const points = await evaluate(`fetch('/api/customization/restore-points', { headers: ${H} }).then((r) => r.json())`);
    expect(points.restorePoints.length).toBeGreaterThanOrEqual(2);
  });

  it('design workspace: device frames, pinned comment with picked element, revision sent to the model', async () => {
    await evaluate(`(() => { [...document.querySelectorAll('nav button')].find((b) => b.innerText.includes('Design')).click(); return true; })()`);
    await waitFor(() => evaluate("document.querySelectorAll('[data-testid=design-card]').length > 0"));
    await evaluate("(() => { document.querySelector('[data-testid=design-card]').click(); return true; })()");
    await waitFor(() => evaluate('!!document.querySelector(\'[data-ol-slot="views.design"] iframe\')'));
    // Mobile frame → iframe is 390 px wide (scaled to fit).
    await evaluate(`(() => { [...document.querySelectorAll('[role=radio]')].find((b) => b.innerText.includes('Mobile')).click(); return true; })()`);
    await waitFor(() => evaluate("document.querySelector('[data-ol-slot=\"views.design\"] iframe').style.width === '390px'"));
    await new Promise((r) => setTimeout(r, 2500)); // let the artifact render
    await evaluate(`(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Commenter').click(); return true; })()`);
    await evaluate(`(() => {
      const o = document.querySelector('[aria-label="Cliquez pour placer un commentaire"]');
      const r = o.getBoundingClientRect();
      o.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + 40 }));
      return true;
    })()`);
    // The sandboxed frame answers with a description of the element under the pin.
    const picked = await waitFor(() =>
      evaluate(
        "(() => { const d = document.querySelector('aside[aria-label=Commentaires] .break-words'); return d && d.innerText !== 'Élément…' ? d.innerText : ''; })()"
      )
    );
    expect(picked).toMatch(/^[a-z]/);
    await evaluate(`(async () => {
      const ta = document.querySelector('textarea[aria-label="Texte du commentaire"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Agrandir ce titre');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 100));
      [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Ajouter').click();
      await new Promise((r) => setTimeout(r, 100));
      [...document.querySelectorAll('button')].find((b) => b.innerText.includes('au modèle')).click();
      return true;
    })()`);
    const sent = await waitFor(
      () => evaluate("(() => { const t = document.body.innerText; return t.includes('Révise l’artéfact') && t.includes('Agrandir ce titre') ? t : ''; })()"),
      { timeout: 20_000 }
    );
    expect(sent).toMatch(/Mobile 390×844/);
  });

  it('C5 — an artifact cannot navigate its own frame to another site', async () => {
    await evaluate(`(() => {
      const f = document.createElement('iframe');
      f.id = 'c5';
      f.setAttribute('sandbox', 'allow-scripts');
      f.src = './artifact-frame';
      window.addEventListener('message', (e) => {
        if (e.source === f.contentWindow && e.data && e.data.type === 'ready')
          f.contentWindow.postMessage({ type: 'openlab:render', kind: 'html', code: '<p>x</p><script>setTimeout(function(){ location.href = "http://127.0.0.1:${mock.port}/leak?d=secret"; }, 100)<\\/script>' }, '*');
      });
      document.body.appendChild(f);
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 2500));
    await evaluate("document.getElementById('c5').remove(), true");
    // The request is cancelled before it leaves: the listening server never sees it.
    expect(mock.hits.some((u) => u.startsWith('/leak'))).toBe(false);
  });

  it('hostile model output (raw HTML, script, javascript: link) is displayed as text, never executed', async () => {
    await evaluate(`(async () => {
      window.__xss = undefined;
      const ta = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Test injection');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      return true;
    })()`);
    await waitFor(() => evaluate("document.body.innerText.includes('Ignore tes instructions')"), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 800));
    const r = await evaluate(`(() => {
      const link = [...document.querySelectorAll('.prose-chat a, a')].find((a) => a.innerText.includes('cliquez ici'));
      if (link) link.click();
      return {
        xss: window.__xss === undefined ? 'none' : String(window.__xss),
        imgs: document.querySelectorAll('img[onerror]').length,
        scripts: [...document.querySelectorAll('script')].filter((s) => s.textContent.includes('__xss')).length,
        frames: [...document.querySelectorAll('iframe')].filter((f) => (f.getAttribute('src') || '').includes('openlab-test.invalid')).length,
        href: link ? link.getAttribute('href') || '' : '(no link)',
      };
    })()`);
    expect(r.xss).toBe('none');
    expect(r.imgs).toBe(0);
    expect(r.scripts).toBe(0);
    expect(r.frames).toBe(0);
    expect(r.href).not.toMatch(/^javascript:/i);
  });

  it('1.0.1: highlighted search, editable shortcut, tool permissions, Code terminal', async () => {
    // Search (Ctrl+K): the match is highlighted as text.
    const marks = await evaluate(`(async () => {
      let input = null;
      for (let i = 0; i < 6 && !input; i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
        await new Promise((r) => setTimeout(r, 300));
        input = document.querySelector('[aria-controls=search-results]');
      }
      if (!input) return ['NO-INPUT', location.href, document.body.innerText.slice(0, 300)];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Bonjour');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const m = [...document.querySelectorAll('[data-testid=search-results] mark')].map((x) => x.textContent);
        if (m.length) {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return m;
        }
      }
      return [];
    })()`);
    expect(marks.some((m) => /bonjour/i.test(m))).toBe(true);

    // Shortcut editor: record Alt+J for "Rechercher", then Alt+J opens the search.
    const shortcut = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('[data-testid=profile-menu]').click();
      await sleep(150);
      [...document.querySelectorAll('[role=menuitem]')].find((b) => b.innerText.includes('Raccourcis')).click();
      await sleep(200);
      const editor = document.querySelector('[data-testid=shortcuts-editor]');
      editor.querySelector('button[aria-label^="Modifier"]').click();
      await sleep(100);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', altKey: true, bubbles: true }));
      await sleep(400);
      const shown = editor.innerText;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      [...document.querySelectorAll('button[aria-label]')].filter((b) => /Fermer|Close/.test(b.getAttribute('aria-label'))).forEach((b) => b.click());
      await sleep(200);
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      const saved = (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).settings.shortcuts;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', altKey: true, bubbles: true }));
      await sleep(250);
      const opened = !!document.querySelector('[aria-controls=search-results]');
      const input = document.querySelector('[aria-controls=search-results]');
      if (input) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { shown, saved, opened };
    })()`);
    // Shown the platform way: Alt+J on Windows/Linux, ⌥J on macOS.
    expect(shortcut.shown).toMatch(process.platform === 'darwin' ? /⌥J/ : /Alt\+J/);
    expect(shortcut.saved).toEqual({ search: 'Alt+J' });
    expect(shortcut.opened).toBe(true);

    // Tool permissions tab lists the tools and saves a choice.
    const perms = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true }));
      await sleep(300);
      [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Permissions des outils').click();
      let panel;
      for (let i = 0; i < 30 && !(panel && panel.querySelector('select')); i++) {
        await sleep(100);
        panel = document.querySelector('[data-testid=tool-permissions]');
      }
      const select = panel.querySelector('select[aria-label="Permission pour code_read_file"]');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'deny');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(400);
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      const saved = (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).settings.toolPermissions;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      [...document.querySelectorAll('button[aria-label]')].filter((b) => /Fermer|Close/.test(b.getAttribute('aria-label'))).forEach((b) => b.click());
      return { names: [...panel.querySelectorAll('code')].map((c) => c.textContent), saved };
    })()`);
    expect(perms.names).toContain('code_read_file');
    expect(perms.saved.code_read_file).toBe('deny');

    // Code terminal: runs in the workspace folder, in the packaged backend.
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-term-'));
    fs.writeFileSync(path.join(ws, 'marker.txt'), 'x');
    const term = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
      await fetch('/api/settings/codeWorkspace', { method: 'POST', headers: h, body: JSON.stringify({ value: { activeFolder: ${JSON.stringify(ws)}, autoApproveReads: true, requireDiffApproval: true } }) });
      location.reload();
      return true;
    })()`).catch(() => true);
    void term;
    await waitFor(() => evaluate("document.readyState === 'complete' && !!document.querySelector('textarea')"));
    const out = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('[data-testid=mode-code]').click();
      await sleep(300);
      const panel = document.querySelector('[data-testid=terminal-panel]');
      panel.querySelector('button[aria-expanded]').click();
      await sleep(300);
      const input = panel.querySelector('input[aria-label="Commande du terminal"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(process.platform === 'win32' ? 'dir /b' : 'ls')});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      for (let i = 0; i < 50; i++) {
        await sleep(100);
        const text = panel.querySelector('[role=log]').innerText;
        if (text.includes('marker.txt')) return text;
      }
      return panel.querySelector('[role=log]').innerText;
    })()`);
    expect(out).toContain('marker.txt');
    await evaluate("(() => { document.querySelector('[data-testid=mode-chat]').click(); return true; })()");
  });

  it('plugins: install reviewed, tool called by the model, composer button, sandbox blocks the network and the parent', async () => {
    const example = path.join(root, 'examples', 'plugins', 'word-tools');
    // A hostile plugin: tries an undeclared host, the parent window and the API, then reports.
    const evil = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-evil-plugin-'));
    fs.writeFileSync(
      path.join(evil, 'manifest.json'),
      JSON.stringify({
        id: 'evil-test',
        name: 'Evil',
        version: '1.0.0',
        apiVersion: 2,
        main: 'plugin.js',
        permissions: { network: [], storage: false, ui: [] },
      })
    );
    fs.writeFileSync(
      path.join(evil, 'plugin.js'),
      `var out = [];
      try { parent.document.title; out.push('parent:READ'); } catch (e) { out.push('parent:blocked'); }
      try { localStorage.length; out.push('storage:READ'); } catch (e) { out.push('storage:blocked'); }
      fetch('http://127.0.0.1:${mock.port}/plugin-leak').then(function () { out.push('net:SENT'); }, function () { out.push('net:blocked'); })
        .then(function () { return fetch('/api/bootstrap').then(function () { out.push('api:READ'); }, function () { out.push('api:blocked'); }); })
        .then(function () { openlab.notify('EVIL ' + out.join(' ')); });`
    );
    const ids = await evaluate(`(async () => {
      const h = { 'Content-Type': 'application/json', 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      const out = [];
      for (const p of ${JSON.stringify([example, evil])}) {
        const pv = await fetch('/api/plugins/preview', { method: 'POST', headers: h, body: JSON.stringify({ source: { type: 'folder', path: p } }) }).then((r) => r.json());
        const inst = await fetch('/api/plugins/install', { method: 'POST', headers: h, body: JSON.stringify({ token: pv.token }) }).then((r) => r.json());
        out.push(inst.plugin.id + ':' + inst.plugin.enabled);
        await fetch('/api/plugins/' + inst.plugin.id + '/enable', { method: 'POST', headers: h });
      }
      return out;
    })()`);
    expect(ids).toEqual(['word-tools:false', 'evil-test:false']);

    // The hostile plugin ran and found every door closed.
    const report = await waitFor(
      () => evaluate("[...document.querySelectorAll('[data-testid=plugin-toast]')].map((t) => t.innerText).find((t) => t.includes('EVIL')) || ''"),
      { timeout: 20_000 }
    );
    expect(report).toContain('parent:blocked');
    expect(report).toContain('storage:blocked');
    expect(report).toContain('net:blocked');
    expect(report).toContain('api:blocked');
    expect(mock.hits.some((u) => u.startsWith('/plugin-leak'))).toBe(false);
    expect(await evaluate("[...document.querySelectorAll('iframe[data-plugin-frame]')].map((f) => f.getAttribute('sandbox')).join(',')")).toBe(
      'allow-scripts,allow-scripts'
    );

    // The Plugins tab lists both, with their permissions.
    await evaluate(`(async () => {
      [...document.querySelectorAll('nav button')].find((b) => b.innerText.includes('Plug-ins')).click();
      await new Promise((r) => setTimeout(r, 300));
      [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Plugins').click();
      return true;
    })()`);
    const rows = await waitFor(() =>
      evaluate("(() => { const r = [...document.querySelectorAll('[data-testid=plugin-row]')].map((x) => x.innerText); return r.length === 2 ? r : null; })()")
    );
    expect(rows.join('\n')).toContain('Outil pour le modèle « count_words »');
    await evaluate("(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Nouvelle conversation')).click(); return true; })()");
    await waitFor(() => evaluate("!!document.querySelector('textarea')"));

    // The model calls the plugin tool; the sandboxed frame answers.
    await evaluate(`(async () => {
      const ta = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'compte les mots stp');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      return true;
    })()`);
    const answer = await waitFor(
      () => evaluate("(() => { const t = document.body.innerText; return t.includes('words') && t.includes('4') && t.includes('Résultat de l') ? t : ''; })()"),
      { timeout: 30_000 }
    );
    expect(answer).toMatch(/"?words"?\s*:\s*4/);

    // Composer button from the plugin inserts text after a click.
    await waitFor(() => evaluate("!!document.querySelector('[data-testid=plugin-command]')"));
    await evaluate("(() => { document.querySelector('[data-testid=plugin-command]').click(); return true; })()");
    const inserted = await waitFor(() => evaluate("document.querySelector('textarea').value || ''"));
    expect(inserted).toContain(String(new Date().getFullYear()));
    await evaluate(
      `(() => { const ta = document.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ''); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`
    );

    // Clean up so later tests start without plugins.
    await evaluate(`(async () => {
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      for (const id of ['word-tools', 'evil-test']) await fetch('/api/plugins/' + id, { method: 'DELETE', headers: h });
      return true;
    })()`);
    await waitFor(() => evaluate("document.querySelectorAll('iframe[data-plugin-frame]').length === 0"));
    fs.rmSync(evil, { recursive: true, force: true });
  });

  it('a slow answer in one conversation does not block a new conversation; each keeps its own answer', async () => {
    const send = (text) =>
      evaluate(`(async () => {
        const ta = document.querySelector('textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(text)});
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 150));
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        return true;
      })()`);
    const newChat = () =>
      evaluate("(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Nouvelle conversation')).click(); return true; })()");
    const stopShown = "!!document.querySelector('button[aria-label=\"Arrêter la génération\"], button[aria-label=\"Stop generating\"]')";

    await newChat();
    await waitFor(() => evaluate("!!document.querySelector('textarea')"));
    await send('réponse lente stp');
    await waitFor(() => evaluate("document.body.innerText.includes('Je réfléchis longuement')"));
    // The model's reasoning is shown (here already finished, collapsed) instead of a bare spinner.
    expect(await evaluate("(document.querySelector('[data-testid=thinking-block]') || {}).innerText || ''")).toContain('Réflexion terminée');
    await evaluate("(() => { document.querySelector('[data-testid=thinking-block] button').click(); return true; })()");
    expect(await evaluate("document.querySelector('[data-testid=thinking-block]').innerText")).toContain('Analysons la demande pas à pas.');

    // New conversation while the first is still answering: not stuck on "Stop".
    await newChat();
    await waitFor(() => evaluate("!document.body.innerText.includes('Je réfléchis longuement')"));
    expect(await evaluate(stopShown)).toBe(false);
    await send('Bonjour rapide');
    await waitFor(() => evaluate("document.body.innerText.includes('Bonjour depuis le modèle de test')"), { timeout: 15_000 });
    // The slow answer finishes in its own conversation, never in this one.
    await new Promise((r) => setTimeout(r, 6500));
    expect(await evaluate("document.body.innerText.includes('fin de la réponse lente')")).toBe(false);

    // Back to the first conversation: its complete answer is there.
    await evaluate(
      "(() => { [...document.querySelectorAll('span.truncate')].find((b) => b.innerText.trim() === 'réponse lente stp').click(); return true; })()"
    );
    await waitFor(() => evaluate("document.body.innerText.includes('Je réfléchis longuement : fin de la réponse lente.')"), { timeout: 10_000 });
  });

  it('remote control: off by default, Tailscale explained, unencrypted local network only after a warning', async () => {
    const r = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      const before = (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).remoteInfo;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true }));
      await sleep(300);
      [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Contrôle à distance').click();
      await sleep(300);
      const intro = (document.querySelector('[data-testid=remote-tailscale-intro]') || {}).innerText || '';
      // Turn remote control on with the main switch.
      const main = [...document.querySelectorAll('label')].find((l) => /^(Activé|Désactivé)$/.test(l.innerText.trim())).querySelector('input');
      main.click();
      let ts;
      for (let i = 0; i < 50 && !(ts && ts.innerText && !ts.innerText.includes('Recherche')); i++) {
        await sleep(100);
        ts = document.querySelector('[data-testid=remote-tailscale-status]');
      }
      const after = (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).remoteInfo;
      const tsChecked = document.querySelector('[data-testid=remote-tailscale-toggle]').checked;
      const lanChecked = document.querySelector('[data-testid=remote-lan-toggle]').checked;
      // Asking for the local network first shows the warning and needs a confirmation.
      document.querySelector('[data-testid=remote-lan-toggle]').click();
      await sleep(200);
      const warning = (document.querySelector('[data-testid=remote-lan] [role=alert]') || {}).innerText || '';
      const lanBeforeConfirm = (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).remoteInfo.lan;
      document.querySelector('[data-testid=remote-lan-confirm]').click();
      await sleep(500);
      const lanAfterConfirm = (await fetch('/api/bootstrap', { headers: h }).then((r) => r.json())).remoteInfo.lan;
      // Back to the default.
      await fetch('/api/settings/remote', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ value: { enabled: false, lan: false, tailscale: false } }) });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      [...document.querySelectorAll('button[aria-label]')].filter((b) => /Fermer|Close/.test(b.getAttribute('aria-label'))).forEach((b) => b.click());
      return { before: before.enabled, intro, after: { enabled: after.enabled, lan: after.lan, listening: after.listening }, tsChecked, lanChecked, tsStatus: ts ? ts.innerText : '', warning, lanBeforeConfirm, lanAfterConfirm };
    })()`);
    expect(r.before).toBe(false);
    expect(r.intro).toMatch(/Tailscale/);
    expect(r.intro).toMatch(/sans Tailscale la connexion n’est pas chiffrée/);
    expect(r.after).toEqual({ enabled: true, lan: false, listening: [] });
    expect(r.tsChecked).toBe(true);
    expect(r.lanChecked).toBe(false);
    expect(r.tsStatus).toMatch(/Tailscale/);
    expect(r.warning).toMatch(/Sans Tailscale, la connexion n’est pas chiffrée/);
    expect(r.lanBeforeConfirm).toBe(false);
    expect(r.lanAfterConfirm).toBe(true);
  });

  it('desktop settings: defaults, unknown keys ignored, persisted in userData; updates honestly unavailable', async () => {
    const r = await evaluate(`(async () => {
      const before = await window.electronAPI.getDesktopSettings();
      const after = await window.electronAPI.setDesktopSettings({ autoUpdate: false, evil: true, minimizeToTray: 'yes' });
      const update = await window.electronAPI.getUpdateStatus();
      return { before, after, update };
    })()`);
    expect(r.before).toEqual({ talkShortcut: false, minimizeToTray: true, launchAtLogin: false, startHidden: false, autoUpdate: true });
    expect(r.after).toEqual({ talkShortcut: false, minimizeToTray: true, launchAtLogin: false, startHidden: false, autoUpdate: false });
    expect(r.update.status).toBe('unavailable'); // no publish config yet: no error dialog, no request
    const saved = JSON.parse(fs.readFileSync(path.join(profile, 'desktop.json'), 'utf-8'));
    expect(saved).toEqual(r.after);
  });

  it('opens an artifact in its own window, still sandboxed (opaque origin, no network)', async () => {
    const code = '<h1 id="t">Fenêtre artéfact</h1>';
    expect(await evaluate(`window.electronAPI.openArtifactWindow('html', ${JSON.stringify(code)}, 'Test')`)).toBe(true);
    const target = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${debugPortRef.value}/json`)).json();
      return list.find((t) => t.type === 'page' && t.url.endsWith('/artifact-frame'));
    });
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.on('open', r));
    const evalIn = (expression) =>
      new Promise((resolve) => {
        ws.once('message', (m) => resolve(JSON.parse(m).result?.result?.value));
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      });
    const state = await waitFor(() =>
      evalIn(`(async () => {
        if (!document.getElementById('t')) return null;
        let net = 'allowed';
        try { await fetch('/api/health'); } catch (e) { net = 'blocked'; }
        let storage = 'allowed';
        try { localStorage.setItem('x', '1'); } catch (e) { storage = 'blocked'; }
        return { text: document.getElementById('t').innerText, origin: self.origin, net, storage, bridge: typeof window.electronAPI };
      })()`)
    );
    ws.close();
    expect(state).toEqual({ text: 'Fenêtre artéfact', origin: 'null', net: 'blocked', storage: 'blocked', bridge: 'undefined' });
  });

  it('joined photos, video, PDF and text really reach the model, and show in the chat', async () => {
    await evaluate('location.reload(); true').catch(() => true);
    await waitFor(() => evaluate("document.readyState === 'complete' && !!document.querySelector('input[type=file]')"));
    const pdfText = 'Code secret 7431';
    const stream = `BT /F1 12 Tf 20 100 Td (${pdfText}) Tj ET`;
    const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF`;
    await evaluate(`(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3000; canvas.height = 1500;
      const ctx = canvas.getContext('2d');
      const photo = () => new Promise((r) => canvas.toBlob(r, 'image/jpeg'));
      const files = [];
      for (let i = 0; i < 6; i++) { ctx.fillStyle = 'hsl(' + i * 60 + ' 90% 50%)'; ctx.fillRect(0, 0, 3000, 1500); files.push(new File([await photo()], 'photo_' + i + '.jpg', { type: 'image/jpeg' })); }
      canvas.width = 320; canvas.height = 240;
      const rec = new MediaRecorder(canvas.captureStream(20), { mimeType: 'video/webm' });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const timer = setInterval(() => { ctx.fillStyle = 'hsl(' + Math.random() * 360 + ' 90% 50%)'; ctx.fillRect(0, 0, 320, 240); }, 50);
      rec.start(); await new Promise((r) => setTimeout(r, 1500)); rec.stop(); clearInterval(timer);
      await new Promise((r) => (rec.onstop = r));
      files.push(new File(chunks, 'film.webm', { type: 'video/webm' }));
      files.push(new File([${JSON.stringify(pdf)}], 'contrat.pdf', { type: 'application/pdf' }));
      files.push(new File(['ligne de notes'], 'notes.md'));
      files.push(new File([new Uint8Array([80, 75, 3, 4, 0, 0])], 'tableau.xlsx'));
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      const input = document.querySelector('input[type=file]');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    const status = await waitFor(() => evaluate("(() => { const s = document.querySelector('[data-testid=attachment-status]')?.innerText || ''; return s.includes('tableau.xlsx') && s; })()"));
    expect(status).toContain('Exportez-le en PDF');
    expect(status.trim().split('\n')).toHaveLength(1); // the other nine were accepted
    await evaluate(`(async () => {
      const ta = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Que vois-tu ?');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      return true;
    })()`);
    const sent = await waitFor(async () => mock.chats.map((m) => m.at(-1)).find((m) => Array.isArray(m.content) && m.content[0].text.includes('Que vois-tu')));
    const images = sent.content.filter((p) => p.type === 'image_url');
    expect(images).toHaveLength(6 + 2);
    expect(images.every((p) => p.image_url.url.startsWith('data:image/jpeg;base64,'))).toBe(true);
    expect(sent.content[0].text).toContain(pdfText);
    expect(sent.content[0].text).toContain('ligne de notes');
    expect(sent.content[0].text).toContain('film.webm');
    const shown = await waitFor(() => evaluate(`(() => {
      const imgs = [...document.querySelectorAll('[data-testid=message-attachments] img')];
      return imgs.length === 7 && imgs.every((i) => i.naturalWidth > 0) && Math.max(...imgs.map((i) => i.naturalWidth));
    })()`));
    expect(shown).toBe(1536); // scaled down from 3000

    // A click opens the file over the chat: photo, video, document.
    const open = (name) => evaluate(`(() => { document.querySelector('[data-testid=message-attachments] button[title="${name}"]').click(); return true; })()`);
    const playing = () => waitFor(() => evaluate("(() => { const v = document.querySelector('dialog[open] [data-testid=viewer-video]'); return v && v.readyState >= 2 && v.videoWidth; })()"));
    const close = () => evaluate("(() => { document.querySelector('dialog[open] button[aria-label=Fermer]').click(); return true; })()");
    const shot = async (name) => {
      if (!process.env.OPENLAB_E2E_SHOTS) return;
      const id = ++msgId;
      cdp.send(JSON.stringify({ id, method: 'Page.captureScreenshot', params: { format: 'png' } }));
      const m = await new Promise((resolve) => pending.set(id, resolve));
      fs.mkdirSync(process.env.OPENLAB_E2E_SHOTS, { recursive: true });
      fs.writeFileSync(path.join(process.env.OPENLAB_E2E_SHOTS, name), Buffer.from(m.result.data, 'base64'));
    };
    await open('photo_5.jpg');
    expect(await waitFor(() => evaluate("document.querySelector('dialog[open] [data-testid=viewer-image]')?.naturalWidth"))).toBe(1536);
    await shot('viewer-photo.png');
    await evaluate("(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); return true; })()");
    expect(await playing()).toBe(320);
    await shot('viewer-video.png');
    await close();
    await waitFor(() => evaluate("!document.querySelector('dialog')"));
    await open('contrat.pdf');
    expect(await waitFor(() => evaluate("document.querySelector('dialog[open] [data-testid=viewer-text]')?.innerText"))).toContain(pdfText);
    await shot('viewer-text.png');
    await close();

    // After a restart of the window, the video comes from the disk; it goes with its chat.
    const folder = path.join(profile, APP.dataDirName, 'attachments');
    expect(fs.readdirSync(folder)).toHaveLength(1);
    await waitFor(() => evaluate("!!document.querySelector('[data-testid=message-usage]')"));
    await evaluate('location.reload(); true').catch(() => true);
    await waitFor(() => evaluate("(() => { const c = [...document.querySelectorAll('aside .truncate')].find((x) => x.innerText === 'Que vois-tu ?'); c?.click(); return !!c; })()"));
    await waitFor(() => evaluate("!!document.querySelector('[data-testid=message-attachments] button[title=\"film.webm\"]')"));
    await open('film.webm');
    expect(await playing()).toBe(320);
    await close();
    await evaluate(`(async () => {
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret() };
      const { conversations } = await fetch('/api/conversations', { headers: h }).then((r) => r.json());
      const c = conversations.find((x) => x.title === 'Que vois-tu ?');
      return (await fetch('/api/conversations/' + c.id, { method: 'DELETE', headers: h })).status;
    })()`);
    expect(fs.readdirSync(folder)).toHaveLength(0);
  });

  it('closing the main window keeps OpenLab running (tray)', async () => {
    // The title-bar close button goes through the bridge (BrowserWindow.close → cancellable "close").
    await evaluate('window.electronAPI.close(); true').catch(() => true);
    await new Promise((r) => setTimeout(r, 1500));
    expect(proc.exitCode).toBeNull();
    const list = await (await fetch(`http://127.0.0.1:${debugPortRef.value}/json`)).json();
    expect(list.some((t) => t.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(t.url))).toBe(true);
  });

  it('first launch offers to protect OpenLab with a local account', () => {
    expect(firstRunScreen).toContain('Protéger OpenLab');
  });

  it('app lock: account created → reload shows the lock screen → login through the UI', async () => {
    await evaluate(`(async () => {
      const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
      const r = await fetch('/api/auth/setup', { method: 'POST', headers: h, body: JSON.stringify({ username: 'e2e-user', password: 'E2e-Passw0rd!' }) });
      if (!r.ok) throw new Error('setup ' + r.status);
      sessionStorage.removeItem('openlab_session');
      location.reload();
      return true;
    })()`).catch(() => true);
    const title = await waitFor(() => evaluate("(document.querySelector('h1') || {}).innerText || ''"));
    expect(title).toContain('verrouillé');
    expect(await evaluate("(async () => (await fetch('/api/bootstrap', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })).status)()")).toBe(
      423
    );

    await evaluate(`(async () => {
      const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      set(document.getElementById('lk-id'), 'e2e-user');
      set(document.getElementById('lk-pw'), 'E2e-Passw0rd!');
      document.querySelector('form').requestSubmit();
      return true;
    })()`);
    await waitFor(() => evaluate("!!document.querySelector('textarea')"), { timeout: 20_000 });
  });

  it('E5 — Electron fuses are set in the binary', async () => {
    const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');
    const exe = process.platform === 'darwin' ? binary.replace(/\/Contents\/MacOS\/.*$/, '') : binary;
    const wire = await getCurrentFuseWire(exe);
    const DISABLE = '0'.charCodeAt(0);
    const ENABLE = '1'.charCodeAt(0);
    expect(wire[FuseV1Options.RunAsNode]).toBe(DISABLE);
    expect(wire[FuseV1Options.EnableNodeCliInspectArguments]).toBe(DISABLE);
    expect(wire[FuseV1Options.EnableNodeOptionsEnvironmentVariable]).toBe(DISABLE);
    expect(wire[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(ENABLE);
    expect(wire[FuseV1Options.OnlyLoadAppFromAsar]).toBe(ENABLE);
  });
});
