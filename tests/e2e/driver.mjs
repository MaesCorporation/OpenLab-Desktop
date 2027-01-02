// Drives the packaged app like a user would: its own profile, real window, clicks and keys.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
import { listenOnFreePort } from '../../server/security/ports.mjs';

const require = createRequire(import.meta.url);
const APP = require('../../openlab.config.json');
const root = path.resolve(import.meta.dirname, '..', '..');

export const binary = [
  process.env.OPENLAB_E2E_BINARY,
  { win32: path.join(root, 'release', 'win-unpacked', `${APP.name}.exe`), linux: path.join(root, 'release', 'linux-unpacked', APP.id), darwin: path.join(root, 'release', 'mac-arm64', `${APP.name}.app`, 'Contents', 'MacOS', APP.name) }[process.platform],
].find((p) => p && fs.existsSync(p));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, what, ms = 30_000) {
  for (const end = Date.now() + ms; ; await sleep(150)) {
    const v = await Promise.resolve()
      .then(fn)
      .catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
  }
}

/** On macOS, the second start of an app that is not signed waits for someone to answer the system keychain. */
export const MOCK_KEYCHAIN = process.platform === 'darwin' ? ['--use-mock-keychain'] : [];

export class Driver {
  constructor({ shots = process.env.OPENLAB_E2E_SHOTS, args = [], env = {} } = {}) {
    this.args = args;
    this.env = env;
    this.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-e2e-drv-'));
    this.shots = shots;
    this.errors = [];
  }

  async start() {
    const holder = await listenOnFreePort(() => http.createServer());
    const { port } = holder.address();
    await new Promise((r) => holder.close(r));
    this.proc = spawn(binary, [`--remote-debugging-port=${port}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...MOCK_KEYCHAIN, ...this.args], {
      // The system's language, whatever computer runs the tests.
      env: { [`${APP.envPrefix}LOCALE`]: 'fr-FR', ...process.env, ...this.env, [`${APP.envPrefix}USER_DATA_DIR`]: this.profile },
      stdio: 'ignore',
    });
    const page = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:')), 'window', 60_000);
    this.cdp = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => this.cdp.on('open', r));
    this.seq = 0;
    this.pending = new Map();
    this.cdp.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      this.pending.get(m.id)?.(m);
      this.pending.delete(m.id);
    });
    await this.send('Runtime.enable');
    await this.shows("!!document.querySelector('h1, textarea')", 'first screen');
  }
  /** Waits for it; when it does not come, says what the window and the engine were at. */
  shows(expression, what) {
    return until(() => this.ev(expression), what).catch(async (e) => {
      throw new Error(`${e.message}. ${await this.stuckOn()}`, { cause: e });
    });
  }
  /** What a window that stays empty shows, and whether the page and the engine behind it still answer. */
  async stuckOn() {
    const soon = (p) => Promise.race([p.catch((e) => `error: ${e.message}`), sleep(8000).then(() => 'no answer in 8 s')]);
    const page = soon(this.ev("JSON.stringify({ url: location.href, state: document.readyState, root: document.getElementById('root')?.innerHTML.slice(0, 300) })"));
    const engine = soon(this.ev("fetch('/api/auth/status', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() }, signal: AbortSignal.timeout(6000) }).then(async (r) => r.status + ' ' + (await r.text()).slice(0, 300))"));
    return `page: ${await page}; engine: ${await engine}; errors: ${this.errors.join(' | ').slice(0, 600) || 'none'}`;
  }

  /** First launch: no password, no wizard. */
  async welcome() {
    await this.mustClick('Continuer sans mot de passe');
    await this.shows("!!document.querySelector('[data-testid=onboarding-pass]')", 'welcome');
    await this.ev("document.querySelector('[data-testid=onboarding-pass]').click()");
    await until(() => this.ev("!!document.querySelector('[data-testid=onboarding-skip]')"), 'wizard');
    await this.ev("document.querySelector('[data-testid=onboarding-skip]').click()");
    // It is a window too: still closing on a slow computer, it would be taken for the next one.
    await until(() => this.ev("!document.querySelector('[data-testid=onboarding],[data-testid=onboarding-skip]')"), 'wizard closed');
    await this.ready();
  }
  /** After a reload, the page that is going away is not the one waited for: what is typed in it would be lost. */
  ready() {
    return until(() => this.ev("!window.leaving && document.readyState === 'complete' && !!document.querySelector('textarea')"), 'chat');
  }

  async send(method, params = {}) {
    if (method === 'Page.reload') await this.ev('window.leaving = true');
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const t = setTimeout(() => reject(new Error(`cdp ${method}`)), 30_000);
      this.pending.set(id, (m) => (clearTimeout(t), resolve(m.result)));
      this.cdp.send(JSON.stringify({ id, method, params }));
    });
  }
  async ev(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  }
  api(p, body, method = body ? 'POST' : 'GET') {
    return this.ev(
      `fetch(${JSON.stringify(p)}, { method: '${method}', headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' }${body ? `, body: ${JSON.stringify(JSON.stringify(body))}` : ''} }).then((r) => r.json())`
    );
  }
  /** Clicks the first visible control whose text or accessible name starts with `text`. */
  click(text, scope = 'document') {
    return this.ev(
      `(() => { const b = [...${scope}.querySelectorAll('button, [role=tab], [role=option], label')].find((x) => x.offsetParent !== null && (x.innerText.trim().startsWith(${JSON.stringify(text)}) || (x.getAttribute('aria-label') || '').startsWith(${JSON.stringify(text)}) || x.title === ${JSON.stringify(text)})); if (b) b.click(); return !!b; })()`
    );
  }
  async mustClick(text, scope) {
    await until(() => this.click(text, scope), `button "${text}"`, 10_000);
    await sleep(120);
  }
  /** Types in a field found by selector, the way React sees it. */
  fill(selector, value) {
    return this.ev(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('no field ${selector.replace(/['"\\]/g, '')}'); const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] || HTMLInputElement; el.focus(); Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`
    );
  }
  /** A real key press. `mods`: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift. */
  async key(key, mods = 0, code = key.length === 1 ? `Key${key.toUpperCase()}` : key) {
    const vk = { Tab: 9, Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Space: 32 }[code] || key.toUpperCase().charCodeAt(0);
    const p = { key: code === 'Space' ? ' ' : key, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(code === 'Enter' ? { text: '\r' } : {}) };
    await this.send('Input.dispatchKeyEvent', { type: mods || !p.text ? 'rawKeyDown' : 'keyDown', ...p });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
    await sleep(80);
  }
  seen(text) {
    return this.ev(`document.body.innerText.includes(${JSON.stringify(text)})`);
  }
  async size(width, height = 820) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
  }
  async theme(theme) {
    const { appearance } = (await this.api('/api/bootstrap')).settings;
    await this.api('/api/settings/appearance', { value: { ...appearance, theme } });
    await this.ev(`document.documentElement.dataset.theme = '${theme}'; true`);
  }
  async shot(name) {
    if (!this.shots) return;
    await sleep(300);
    fs.mkdirSync(this.shots, { recursive: true });
    fs.writeFileSync(path.join(this.shots, `${name}.png`), Buffer.from((await this.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  /** Both themes of what is on the screen. */
  async shot2(name) {
    if (!this.shots) return;
    for (const t of ['light', 'dark']) {
      await this.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await this.shot(`${name}-${t === 'light' ? 'clair' : 'sombre'}`);
    }
  }
  /**
   * Waits for something that moves on the screen. A system that shows the window to nobody (macOS on GitHub) may draw no
   * frame, and what slides then never arrives: a picture asked for makes it draw one.
   */
  settled(fn, what) {
    return until(async () => {
      await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 1 });
      return fn();
    }, what);
  }
  /** A shortcut that opens a window: pressed again when the page was not listening yet. */
  async opens(key, mods, code) {
    await until(
      async () => {
        const open = () => this.ev("!!document.querySelector('[role=dialog]')");
        if (await open()) return true;
        await this.key(key, mods, code);
        // A slow window is waited for: pressed again too soon, the shortcut could close it.
        for (let i = 0; i < 12 && !(await open()); i++) await sleep(250);
        return open();
      },
      `the window of ${key}`
    );
  }
  /** Horizontal overflow of the page, in pixels. */
  overflow() {
    return this.ev('Math.max(0, document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll("main, [data-testid]")].filter((e) => getComputedStyle(e).overflowX === "visible").map((e) => e.scrollWidth - e.clientWidth - 2))');
  }

  /** Quits like a user does, and waits for the process to be gone. */
  async quit() {
    const gone = new Promise((r) => this.proc.once('exit', r));
    this.send('Browser.close').catch(() => {});
    const how = await Promise.race([gone.then(() => 'clean'), sleep(12_000).then(() => 'stuck')]);
    this.cdp.close();
    return how;
  }
  /** Closed like a user does, then started again on the same data. */
  async restart() {
    if ((await this.quit()) !== 'clean') this._kill();
    await sleep(500);
    await this.start();
  }
  _kill() {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(this.proc.pid), '/T', '/F'], { stdio: 'ignore' });
      else this.proc.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
  async dispose() {
    this._kill();
    await sleep(1000);
    fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
  }
}
