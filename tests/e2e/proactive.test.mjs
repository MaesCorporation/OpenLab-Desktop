// The proactive agent in the PACKAGED app: consent given with the mouse, engine killed during a
// run, quit and started again. Same variables as packaged.test.mjs; OPENLAB_E2E_SHOTS=<folder>
// also saves a picture of each screen.
import { MOCK_KEYCHAIN } from './driver.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { listenOnFreePort } from '../../server/security/ports.mjs';
import { fakeModel, serve, toolCall } from '../proactive/helpers.mjs';
import http from 'node:http';

const require = createRequire(import.meta.url);
const APP = require('../../openlab.config.json');
const root = path.resolve(__dirname, '..', '..');
const binary = [
  process.env.OPENLAB_E2E_BINARY,
  path.join(root, 'release', 'win-unpacked', `${APP.name}.exe`),
  path.join(root, 'release', 'mac-arm64', `${APP.name}.app`, 'Contents', 'MacOS', APP.name),
  path.join(root, 'release', 'mac', `${APP.name}.app`, 'Contents', 'MacOS', APP.name),
  path.join(root, 'release', 'linux-unpacked', APP.id),
].find((p) => p && fs.existsSync(p));
const shots = process.env.OPENLAB_E2E_SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, timeout = 30_000) {
  for (const end = Date.now() + timeout; ; await sleep(200)) {
    const v = await Promise.resolve()
      .then(fn)
      .catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
  }
}

/** Processes started by `pid`, with their command line. */
function childrenOf(pid) {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`], { encoding: 'utf-8' });
    return out.split(/\r?\n/).filter(Boolean);
  }
  return execFileSync('ps', ['-Ao', 'ppid=,pid=,args='], { encoding: 'utf-8' })
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith(`${pid} `))
    .map((l) => l.slice(String(pid).length + 1).trim());
}

(binary ? describe : describe.skip)(`proactive agent, packaged (${binary || 'not built'})`, () => {
  let proc;
  let cdp;
  let model;
  let site;
  let profile;
  let seq = 0;
  const pending = new Map();
  const errors = [];
  const hits = [];
  let hold = false; // the model keeps the request open

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const t = setTimeout(() => reject(new Error(`cdp ${method}`)), 20_000);
      pending.set(id, (m) => (clearTimeout(t), resolve(m.result)));
      cdp.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const api = (p, body, method = body ? 'POST' : 'GET') =>
    evaluate(`fetch(${JSON.stringify(p)}, { method: '${method}', headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' }${body ? `, body: ${JSON.stringify(JSON.stringify(body))}` : ''} }).then((r) => r.json())`);
  const click = (text, scope = 'document') =>
    evaluate(`(() => { const b = [...${scope}.querySelectorAll('button, [role=tab]')].find((x) => x.innerText.trim().startsWith(${JSON.stringify(text)})); if (b) b.click(); return !!b; })()`);
  const seen = (text) => evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const shot = async (name) => {
    if (!shots) return;
    await sleep(400);
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  };

  async function start() {
    const holder = await listenOnFreePort(() => http.createServer());
    const { port } = holder.address();
    await new Promise((r) => holder.close(r));
    proc = spawn(binary, [`--remote-debugging-port=${port}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...MOCK_KEYCHAIN], {
      env: { [`${APP.envPrefix}LOCALE`]: 'fr-FR', ...process.env, [`${APP.envPrefix}USER_DATA_DIR`]: profile },
      stdio: 'ignore',
    });
    const page = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:')), 'window');
    cdp = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => cdp.on('open', r));
    cdp.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    });
    await send('Runtime.enable');
    await waitFor(() => evaluate("!!document.querySelector('h1')"), 'first screen');
  }
  /** Quits like a user does, and waits for the process to be gone. */
  async function quit() {
    const gone = new Promise((r) => proc.once('exit', r));
    send('Browser.close').catch(() => {});
    const how = await Promise.race([gone.then(() => 'clean'), sleep(12_000).then(() => 'stuck')]);
    cdp.close();
    return how;
  }
  const database = () => path.join(profile, fs.readdirSync(profile, { recursive: true }).map(String).find((f) => path.basename(f) === APP.databaseFile));
  const last = async (taskId) => (await api(`/api/tasks/${taskId}/runs`)).runs[0];
  let task;

  beforeAll(async () => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-e2e-pro-'));
    site = await serve((req, res) => {
      hits.push(req.method);
      res.end('posted');
    });
    model = await fakeModel((r) => {
      if (hold) return undefined;
      const lastMsg = r.messages.at(-1);
      if (lastMsg.role === 'tool') return 'Le rapport est envoyé.';
      return /envoie/.test(lastMsg.content) ? toolCall('connector_http_fetch', { url: `http://127.0.0.1:${site.address().port}/rapport`, method: 'POST', body: '{"total": 42}' }) : 'Rien à signaler.';
    });
    await start();
    await click('Continuer sans mot de passe');
    await waitFor(() => evaluate("!!document.querySelector('[data-testid=onboarding-pass]')"), 'first screen');
    await evaluate("document.querySelector('[data-testid=onboarding-pass]').click()");
    await waitFor(() => evaluate("!!document.querySelector('[data-testid=onboarding-skip]')"), 'wizard');
    await evaluate("document.querySelector('[data-testid=onboarding-skip]').click()");
    await waitFor(() => evaluate("!!document.querySelector('textarea')"), 'chat');
    await api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    await api('/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
    task = (await api('/api/tasks', { name: 'Envoi du rapport', prompt: 'envoie le rapport', cron_expr: '0 9 * * *', model: 'fake:m' })).tasks[0];
  });

  afterAll(async () => {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
      else proc.kill('SIGKILL');
    } catch {
      // already gone
    }
    await model?.close();
    site?.closeAllConnections();
    site?.close();
    await sleep(1000);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  });

  it('a task asks, survives a restart of the app, and acts once after a click', async () => {
    await api(`/api/tasks/${task.id}/run`, {});
    await waitFor(async () => (await last(task.id)).status === 'waiting_approval', 'question');
    expect(hits).toEqual([]);
    expect(await quit()).toBe('clean');

    await start();
    await waitFor(() => evaluate("document.querySelector('[data-testid=activity-count]')?.innerText"), 'badge');
    await click('Activité');
    await waitFor(() => evaluate("!!document.querySelector('[data-testid=approval]')"), 'card');
    // Folded: one sentence first, the detail on a click.
    expect(await evaluate("document.querySelector('[data-testid=approval] pre').textContent")).toContain('\\"total\\": 42');
    await click('Autoriser aussi la suite', "document.querySelector('[data-testid=approval]')");
    await shot('1-accord');
    await click('Autoriser aussi la suite', "document.querySelector('[data-testid=approval]')");
    await click('Autoriser une fois', "document.querySelector('[data-testid=approval]')");
    await waitFor(async () => (await last(task.id)).status === 'succeeded', 'end');
    expect(hits).toEqual(['POST']);
    await waitFor(() => seen('« Envoi du rapport » est terminée'), 'message');
    expect(await evaluate("!!document.querySelector('[data-testid=approval]')")).toBe(false);
    await shot('2-messages');
  });

  it('the engine dies during a run: the app starts it again and the run finishes', async () => {
    const t = (await api('/api/tasks', { name: 'Veille', prompt: 'regarde', cron_expr: '0 9 * * *', model: 'fake:m' })).tasks.find((x) => x.name === 'Veille');
    hold = true;
    const before = model.seen.length;
    await api(`/api/tasks/${t.id}/run`, {});
    await waitFor(() => model.seen.length > before, 'request');
    const engine = childrenOf(proc.pid).find((c) => /node\.mojom\.NodeService/.test(c));
    expect(engine).toBeTruthy();
    process.kill(Number(engine.split(' ')[0]), 'SIGKILL');
    hold = false;
    await waitFor(async () => (await fetch(await evaluate('location.origin + "/api/health"'))).ok, 'engine back');
    await waitFor(() => evaluate("!!document.querySelector('textarea')"), 'window back');
    // The dead engine's hold on the run ends by itself (45 s), then the run goes on.
    const run = await waitFor(async () => ['succeeded', 'failed'].includes((await last(t.id))?.status) && last(t.id), 'run', 90_000);
    expect(run).toMatchObject({ status: 'succeeded', attempt: 2 });
  }, 150_000);

  it('quitting during a run puts it back in the queue', async () => {
    const t = (await api('/api/tasks')).tasks?.[0] || (await api('/api/bootstrap')).tasks.find((x) => x.name === 'Veille');
    hold = true;
    const before = model.seen.length;
    await api(`/api/tasks/${t.id}/run`, {});
    await waitFor(() => model.seen.length > before, 'request');
    expect(await quit()).toBe('clean');
    hold = false;
    const db = new DatabaseSync(database(), { readOnly: true });
    const row = db.prepare('SELECT status, error_code FROM agent_runs ORDER BY created_at DESC LIMIT 1').get();
    db.close();
    expect(row).toMatchObject({ status: 'queued', error_code: 'interrupted' });
    await start();
    await waitFor(() => evaluate("!!document.querySelector('textarea')"), 'chat');
    await waitFor(async () => (await last(t.id)).status === 'succeeded', 'end');
  });

  it('every new screen opens, in French and in English, without an error', async () => {
    await api('/api/proactive/memory/goals', { title: 'Ouvrir la boutique', description: 'Première vente' });
    await api('/api/proactive/memory/items', { title: 'Relancer le fournisseur', next_check_at: '2999-01-01T09:00:00.000Z' });
    await api('/api/proactive/memory/memories', { content: 'Préfère les réponses courtes', kind: 'preference' });
    // Right after a reload, the page before is still there: a click is tried until its target exists.
    const go = (text) => waitFor(() => click(text), text);
    const visit = async (lang, words) => {
      await go(words.activity);
      for (const [tab, what, name] of [
        [words.runs, 'history', 'historique'],
        [words.permissions, 'permissions', 'autorisations'],
        [words.health, 'health', 'sante'],
      ]) {
        await go(tab);
        await waitFor(() => evaluate(`!!document.querySelector('[data-testid=${what}]')`), tab);
        await shot(`${lang}-${name}`);
      }
      await go(words.goals);
      await go(words.memories);
      await waitFor(() => evaluate("document.querySelectorAll('[data-testid=memory]').length === 1"), 'memory');
      await shot(`${lang}-objectifs`);
      await go(words.tasks);
      await waitFor(() => evaluate("!!document.querySelector('[data-testid=pause-tasks]')"), 'tasks');
      await go(words.newTask);
      await shot(`${lang}-tache`);
      await go(words.watch);
      await waitFor(() => evaluate("!!document.querySelector('[data-testid=watch]')"), 'watching');
      await shot(`${lang}-surveillance`);
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true }))");
      await go(words.settings);
      await waitFor(() => evaluate("!!document.querySelector('[data-testid=proactivity-settings]')"), 'settings panel');
      await shot(`${lang}-reglages`);
      await go(words.messaging);
      await waitFor(() => evaluate("!!document.querySelector('[data-testid=channel-telegram]')"), 'telegram');
      await shot(`${lang}-telegram`);
      await evaluate("[...document.querySelectorAll('button[aria-label]')].filter((b) => /^(Fermer|Close)/.test(b.getAttribute('aria-label'))).forEach((b) => b.click())");
      await sleep(300);
    };
    await visit('fr', { activity: 'Activité', runs: 'Historique', watch: 'Surveillance', memories: 'Souvenirs', permissions: 'Autorisations', health: 'Santé', goals: 'Mémoire', tasks: 'Tâches', newTask: 'Nouvelle tâche', settings: 'Agent proactif', messaging: 'Messageries' });
    const { appearance } = (await api('/api/bootstrap')).settings;
    await api('/api/settings/appearance', { value: { ...appearance, language: 'en' } });
    await send('Page.reload');
    await waitFor(() => evaluate("!!document.querySelector('textarea')"), 'reload');
    await visit('en', { activity: 'Activity', runs: 'History', watch: 'Watching', memories: 'Memories', permissions: 'Permissions', health: 'Health', goals: 'Memory', tasks: 'Tasks', newTask: 'New task', settings: 'Proactive agent', messaging: 'Messaging' });
    expect(errors).toEqual([]);
  });
});
