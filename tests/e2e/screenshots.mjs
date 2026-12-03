// Takes screenshots of the PACKAGED app (isolated profile, mock local model), with the
// app in English (Settings › Appearance › Language), the language of the README images.
// Usage: npm run dist:dir && node tests/e2e/screenshots.mjs
// Output: docs/screenshots/*.png (used by the README).
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { startMock } from './mock-openai.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = JSON.parse(fs.readFileSync(path.join(root, 'openlab.config.json'), 'utf-8'));
const exe = process.env.OPENLAB_E2E_BINARY || path.join(root, 'release', 'win-unpacked', `${APP.name}.exe`);
const outDir = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const freePort = () =>
  new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mock = await startMock(0);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-shots-'));
const port = await freePort();
// A window behind others is not painted by default, which stalls screenshots: keep it rendering.
const proc = spawn(exe, [`--remote-debugging-port=${port}`, '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], { env: { ...process.env, [`${APP.envPrefix}USER_DATA_DIR`]: profile }, stdio: 'ignore' });

let ws;
let id = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const t = list.find((x) => x.type === 'page' && x.url.startsWith('http://127.0.0.1:'));
      if (t) {
        ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((r) => ws.on('open', r));
        ws.on('message', (m) => {
          const msg = JSON.parse(m);
          pending.get(msg.id)?.(msg);
          pending.delete(msg.id);
        });
        return;
      }
    } catch {
      // not ready
    }
    await sleep(500);
  }
  throw new Error('window not found');
}
// Every CDP call is bounded: a blocked page must fail loudly, not hang the run.
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const i = ++id;
    const timer = setTimeout(() => {
      pending.delete(i);
      reject(new Error(`CDP timeout: ${method} ${String(params.expression || '').slice(0, 80)}`));
    }, 60000);
    pending.set(i, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
async function until(expr, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evaluate(expr).catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`timeout: ${expr}`);
}
async function shot(name) {
  await sleep(600);
  const capture = () => send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const r = await capture().catch(async () => {
    await send('Page.bringToFront').catch(() => {});
    return capture();
  });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('[shot]', name);
}
const clickText = (sel, text) =>
  evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.innerText.trim().includes(${JSON.stringify(text)})); if (el) el.click(); return !!el; })()`);
const clickAria = (label) =>
  evaluate(`(() => { const b = [...document.querySelectorAll('[aria-label]')].find((e) => e.getAttribute('aria-label') === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`);
async function ask(prompt, kind) {
  await evaluate(`(async () => {
    window.__rendered = window.__rendered || [];
    if (!window.__listening) { window.__listening = true; window.addEventListener('message', (e) => { if (e.data && e.data.type === 'rendered') window.__rendered.push(e.data.kind); }); }
    const ta = document.querySelector('textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(prompt)});
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    return true;
  })()`);
  if (kind) await until(`(window.__rendered || []).filter((k) => k === ${JSON.stringify(kind)}).length > 0`, 45000);
  await evaluate('window.__rendered = []; true');
}

try {
  await connect();
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await until("!!document.querySelector('h1')");
  // Switch the fresh profile to English through the real setting, then reload.
  await evaluate(`(async () => {
    const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
    const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
    await fetch('/api/settings/appearance', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.appearance, language: 'en' } }) });
    localStorage.setItem('openlab_lang', 'en');
    location.reload();
    return true;
  })()`).catch(() => {});
  await sleep(1500);
  await until("document.documentElement.lang === 'en' && !!document.querySelector('h1')");
  await shot('01-first-launch.png');
  await clickText('button', 'Continue without a password');
  await until("!!document.querySelector('textarea')");

  await evaluate(`(async () => {
    const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
    const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
    await fetch('/api/settings/profile', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.profile, nickname: 'Alex', fullName: 'Alex Martin' } }) });
    await fetch('/api/providers', { method: 'POST', headers: h, body: JSON.stringify({ id: 'custom', name: 'Local model (demo)', type: 'openai-compat', base_url: 'http://127.0.0.1:${mock.port}/v1', enabled: true, config: { kind: 'local' } }) });
    await fetch('/api/settings/assistant', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.assistant, defaultModel: 'custom:mock-model' } }) });
    location.reload();
    return true;
  })()`).catch(() => {});
  await sleep(1500);
  await until("!!document.querySelector('textarea')");
  await shot('02-home.png');

  await ask('Make me a sales dashboard in React', 'react');
  await shot('03-react-artifact.png');

  await clickText('[role=tab]', 'Side by side');
  await shot('04-artifact-side-by-side.png');
  await clickText('[role=tab]', 'Preview');
  await clickAria('Full screen');
  await shot('04b-artifact-full-screen.png');
  await clickAria('Exit full screen');

  await ask("Show OpenLab's architecture as a mermaid diagram", 'mermaid');
  await shot('05-mermaid-artifact.png');

  await ask('Draw a business card in svg', 'svg');
  await shot('06-svg-artifact.png');

  await evaluate('(() => { const b = document.querySelector(\'[aria-label="Close the panel"]\'); if (b) b.click(); return true; })()');
  await evaluate("(() => { const b = document.querySelector('[data-testid=usage-widget]'); if (b) b.click(); return true; })()");
  await sleep(800);
  await shot('07-usage.png');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true");

  await clickText('nav button', 'Artifacts');
  await sleep(800);
  await shot('08-artifact-gallery.png');

  // Design workspace: tablet frame with a pinned comment.
  await clickText('nav button', 'Design');
  await until("document.querySelectorAll('[data-testid=design-card]').length > 0");
  await evaluate("(() => { document.querySelector('[data-testid=design-card]').click(); return true; })()");
  await until('!!document.querySelector(\'[data-ol-slot="views.design"] iframe\')');
  await clickText('[role=radio]', 'Tablet');
  await sleep(2500);
  await clickText('button', 'Comment');
  await evaluate(`(() => {
    const o = document.querySelector('[aria-label="Click to place a comment"]');
    const r = o.getBoundingClientRect();
    o.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * 0.3, clientY: r.top + r.height * 0.07 }));
    return true;
  })()`);
  await sleep(600);
  await evaluate(`(async () => {
    const ta = document.querySelector('textarea[aria-label="Comment text"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Bigger title, and show the selected period');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Add').click();
    return true;
  })()`);
  await shot('12-design-tablet.png');

  // Profile menu (Claude-Desktop-like) and the customization tab.
  await clickText('nav button', 'Projects');
  await evaluate("(() => { document.querySelector('[data-testid=profile-menu]').click(); return true; })()");
  await sleep(400);
  await shot('09-profile-menu.png');
  await clickText('[role=menuitem]', 'Customization');
  await sleep(800);
  await shot('10-customization.png');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true");
  await clickAria('Close');

  // Light theme, blue accent, through the real setting.
  await evaluate(`(async () => {
    const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
    const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
    await fetch('/api/settings/appearance', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.appearance, theme: 'light', accentColor: 'blue' } }) });
    location.reload();
    return true;
  })()`).catch(() => {});
  await sleep(1500);
  await until("document.documentElement.dataset.theme === 'light' && !!document.querySelector('textarea')");
  await clickText('nav button', 'Artifacts');
  await sleep(1500);
  await shot('11-light-theme.png');
} finally {
  try {
    ws?.close();
  } catch {
    // ignore
  }
  // Demo mode (--keep-open): leave the app running with its demo data; the mock
  // model keeps serving until the window is quit, then everything is cleaned up.
  if (process.argv.includes('--keep-open')) {
    console.log('[demo] OpenLab stays open. Quit it (notification area icon) to finish.');
    await new Promise((r) => proc.on('exit', r));
  } else if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // gone
    }
  } else proc.kill('SIGKILL');
  await mock.close();
  await sleep(800);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
