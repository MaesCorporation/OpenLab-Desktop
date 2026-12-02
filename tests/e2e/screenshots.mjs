// Takes screenshots of the PACKAGED app (isolated profile, mock local model).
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
const proc = spawn(exe, [`--remote-debugging-port=${port}`], { env: { ...process.env, [`${APP.envPrefix}USER_DATA_DIR`]: profile }, stdio: 'ignore' });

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
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++id;
    pending.set(i, resolve);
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
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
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
  await shot('01-premier-lancement.png');
  await clickText('button', 'Continuer sans mot de passe');
  await until("!!document.querySelector('textarea')");

  await evaluate(`(async () => {
    const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
    const b = await fetch('/api/bootstrap', { headers: h }).then((r) => r.json());
    await fetch('/api/settings/profile', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.profile, nickname: 'Alex', fullName: 'Alex Martin' } }) });
    await fetch('/api/providers', { method: 'POST', headers: h, body: JSON.stringify({ id: 'custom', name: 'Modèle local (démo)', type: 'openai-compat', base_url: 'http://127.0.0.1:${mock.port}/v1', enabled: true, config: { kind: 'local' } }) });
    await fetch('/api/settings/assistant', { method: 'POST', headers: h, body: JSON.stringify({ value: { ...b.settings.assistant, defaultModel: 'custom:mock-model' } }) });
    location.reload();
    return true;
  })()`).catch(() => {});
  await sleep(1500);
  await until("!!document.querySelector('textarea')");
  await shot('02-accueil.png');

  await ask('Fais-moi un tableau de bord des ventes en React', 'react');
  await shot('03-artefact-react.png');

  await clickText('[role=tab]', 'Côte à côte');
  await shot('04-artefact-cote-a-cote.png');
  await clickText('[role=tab]', 'Aperçu');
  await clickAria('Plein écran');
  await shot('04b-artefact-plein-ecran.png');
  await clickAria('Quitter le plein écran');

  await ask("Montre l'architecture d'OpenLab en diagramme mermaid", 'mermaid');
  await shot('05-artefact-mermaid.png');

  await ask('Dessine une carte de visite en svg', 'svg');
  await shot('06-artefact-svg.png');

  await evaluate("(() => { const b = document.querySelector('[aria-label=\"Fermer le panneau\"]'); if (b) b.click(); return true; })()");
  await evaluate("(() => { const b = document.querySelector('[data-testid=usage-widget]'); if (b) b.click(); return true; })()");
  await sleep(800);
  await shot('07-consommation.png');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true");

  await clickText('nav button', 'Artéfacts');
  await sleep(800);
  await shot('08-galerie-artefacts.png');

  // Design workspace: tablet frame with a pinned comment.
  await clickText('nav button', 'Design');
  await until("document.querySelectorAll('[data-testid=design-card]').length > 0");
  await evaluate("(() => { document.querySelector('[data-testid=design-card]').click(); return true; })()");
  await until("!!document.querySelector('[data-ol-slot=\"views.design\"] iframe')");
  await clickText('[role=radio]', 'Tablette');
  await sleep(2500);
  await clickText('button', 'Commenter');
  await evaluate(`(() => {
    const o = document.querySelector('[aria-label="Cliquez pour placer un commentaire"]');
    const r = o.getBoundingClientRect();
    o.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * 0.3, clientY: r.top + r.height * 0.07 }));
    return true;
  })()`);
  await sleep(600);
  await evaluate(`(async () => {
    const ta = document.querySelector('textarea[aria-label="Texte du commentaire"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Titre plus grand, et ajouter la période sélectionnée');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Ajouter').click();
    return true;
  })()`);
  await shot('12-design-tablette.png');

  // Profile menu (Claude-Desktop-like) and the customization tab.
  await clickText('nav button', 'Projets');
  await evaluate("(() => { document.querySelector('[data-testid=profile-menu]').click(); return true; })()");
  await sleep(400);
  await shot('09-menu-profil.png');
  await clickText('[role=menuitem]', 'Personnalisation');
  await sleep(800);
  await shot('10-personnalisation.png');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true");
  await clickAria('Fermer');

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
  await clickText('nav button', 'Artéfacts');
  await sleep(1500);
  await shot('11-theme-clair.png');
} finally {
  try {
    ws?.close();
  } catch {
    // ignore
  }
  // Demo mode (--keep-open): leave the app running with its demo data; the mock
  // model keeps serving until the window is quit, then everything is cleaned up.
  if (process.argv.includes('--keep-open')) {
    console.log('[demo] OpenLab reste ouvert. Quittez-le (icône de la zone de notification) pour terminer.');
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
