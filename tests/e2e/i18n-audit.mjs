// English audit of the PACKAGED app: switches a fresh profile to English, opens every
// main view and every settings tab, and lists visible text that still looks French.
// Heuristic (accents and common French words): a review aid, not a pass/fail test.
// Usage: npm run dist:dir && node tests/e2e/i18n-audit.mjs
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });

const mock = await startMock(0);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-i18n-'));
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
  new Promise((resolve, reject) => {
    const i = ++id;
    const timer = setTimeout(() => {
      pending.delete(i);
      reject(new Error(`CDP timeout: ${method}`));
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
const clickText = (sel, text) =>
  evaluate(
    `(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.innerText.trim() === ${JSON.stringify(text)}) || [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.innerText.trim().includes(${JSON.stringify(text)})); if (el) el.click(); return !!el; })()`
  );

// Visible text plus accessible names and placeholders (what a screen reader reads too).
const COLLECT = `(() => {
  const out = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const el = n.parentElement;
    if (!el || el.closest('script,style,pre,code,textarea,[contenteditable],iframe')) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') continue;
    const t = n.textContent.trim();
    if (t) out.add(t);
  }
  for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
    for (const a of ['aria-label', 'title', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v) out.add(v.trim());
    }
  }
  return [...out];
})()`;
const FRENCH =
  /[àâçéèêëîïôûùüÿœ]|\b(le|la|les|des|du|une|est|pour|avec|dans|sur|vous|votre|vos|aucun|aucune|cette|ces|pas|mais|ou bien|activer|désactiver|enregistrer|supprimer|ajouter|fermer|annuler|paramètres|modèle|clé|fichier|dossier|conversation|tâche|jour|mois|semaine)\b/i;
// Product names, sample data, and the language picker itself are not UI to translate.
const ALLOW = /^(Français|English|OpenLab|Ollama|LM Studio|OpenRouter|Mermaid|React|SVG|HTML|Tailwind|Alex( Martin)?|mock-model|Local model \(demo\))$/;

const findings = new Map();
async function audit(where) {
  await sleep(700);
  const texts = (await evaluate(COLLECT)) || [];
  for (const t of texts) {
    if (ALLOW.test(t) || !FRENCH.test(t)) continue;
    if (!findings.has(t)) findings.set(t, where);
  }
}

try {
  await connect();
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await until("!!document.querySelector('h1')");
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
  await audit('first launch');
  await clickText('button', 'Continue without a password');
  await until("!!document.querySelector('textarea')");
  await evaluate(`(async () => {
    const h = { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' };
    await fetch('/api/providers', { method: 'POST', headers: h, body: JSON.stringify({ id: 'custom', name: 'Local model (demo)', type: 'openai-compat', base_url: 'http://127.0.0.1:${mock.port}/v1', enabled: true, config: { kind: 'local' } }) });
    location.reload();
    return true;
  })()`).catch(() => {});
  await sleep(1500);
  await until("!!document.querySelector('textarea')");
  await audit('home / onboarding');
  await clickText('button', 'Skip');
  await audit('home / models');
  await clickText('button', 'Later');
  await audit('home');

  for (const view of ['Agents', 'Studies', 'Activity', 'Projects', 'Library', 'Tasks', 'Memory', 'Plugins']) {
    await clickText('nav button', view);
    await audit(`view: ${view}`);
  }
  await clickText('button', 'Code');
  await audit('view: Code');
  await clickText('button', 'Chat');

  await evaluate("(() => { document.querySelector('[data-testid=profile-menu]').click(); return true; })()");
  await audit('profile menu');
  await clickText('[role=menuitem]', 'Settings');
  await until("!!document.querySelector('[role=dialog][aria-label=Settings]')");
  const tabs =
    (await evaluate(
      "[...document.querySelectorAll('[role=dialog][aria-label=Settings] nav button, [role=dialog][aria-label=Settings] aside button')].map((b) => b.innerText.trim()).filter(Boolean)"
    )) || [];
  for (const tab of tabs) {
    await clickText('[role=dialog][aria-label=Settings] button', tab);
    await audit(`settings: ${tab}`);
  }
  console.log(`[i18n-audit] ${tabs.length} settings tabs: ${tabs.join(', ')}`);
  console.log(`[i18n-audit] ${findings.size} text(s) that look French:`);
  for (const [t, where] of findings) console.log(`  [${where}] ${t.slice(0, 160)}`);
} finally {
  try {
    ws?.close();
  } catch {
    // ignore
  }
  if (process.platform === 'win32') {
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
