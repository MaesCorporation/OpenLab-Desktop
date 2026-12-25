// A complete application in the packaged app, with a model that answers what it is told: agreed to, made in the real closed box
// with the real packages, tried in a real window, opened, written in, stopped, opened again; then started outside OpenLab.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, serve } from '../proactive/helpers.mjs';
import { applicationAnswers, COMPUTED } from '../research/application.helpers.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, sleep, until } from './driver.mjs';

const APP = createRequire(import.meta.url)('../../openlab.config.json');
const app = new Driver();
const press = async (sel) => {
  await until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && !b.disabled; })()`), sel);
  await app.ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
};
const has = (sel, ms) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel, ms);
const text = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
const shots = async (name) => {
  for (const [w, h] of [[1440, 1000], [720, 1000]]) {
    await app.size(w, h);
    expect(await app.ev(AUDIT), `${name} ${w}`).toEqual([]);
    expect(await app.overflow(), `${name} ${w}`).toBeLessThanOrEqual(2);
    await app.shot(`a-${name}-${w}`);
  }
  await app.size(1440, 1000);
};
/** The window of the application, found among those of OpenLab, and spoken to like a page. */
const windows = async () => (await (await fetch(`http://127.0.0.1:${new URL(app.cdp.url).port}/json`)).json()).filter((t) => t.type === 'page' && t.title === 'Prêts du club');
async function page() {
  const [target] = await until(async () => ((await windows()).length ? windows() : null), 'the window of the application');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let seq = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq;
      const on = (raw) => {
        const m = JSON.parse(raw);
        if (m.id !== id) return;
        ws.off('message', on);
        resolve(m.result);
      };
      ws.on('message', on);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  return { url: target.url, send, ev, close: () => ws.close() };
}
let model;
let engine;
let study = '';
const reply = applicationAnswers((file, a, n) => (file.includes('computed') && n === 1 ? COMPUTED.replaceAll('retour_prevu', 'date_retour') : undefined));

describe('a complete application', () => {
  beforeAll(async () => {
    model = await fakeModel((r) => {
      const last = String(r.messages.at(-1).content).split(/# (?:Ce qu’on te demande|What you are asked)/).at(-1);
      if (/recherches web courtes/.test(last)) return 'prêt matériel association';
      if (/Compare chaque phrase/.test(last)) return [...last.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
      return reply(last) ?? 'Les associations notent leurs prêts sur papier [S1].';
    });
    engine = await serve((_req, res) =>
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ results: [{ title: 'Prêts', url: 'https://prets.invalid/a', content: 'Les associations notent leurs prêts sur papier.' }] }))
    );
    await app.start();
    await app.welcome();
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    await app.api('/api/connectors/web_search', { enabled: true, config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${engine.address().port}` } });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.send('Page.reload');
    await app.ready();
    await app.size(1440, 1000);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    engine?.closeAllConnections();
    engine?.close();
  });

  it('is ticked, agreed to on its sheet, then made while its progress is told', async () => {
    await app.mustClick('Études', "document.querySelector('nav')");
    await press('[data-testid=new-study-button]');
    await has('[data-testid=ticks]');
    await app.fill('#st-q', 'Les prêts de matériel d’une association de quartier');
    await app.ev("(() => { const b = document.querySelector('[data-testid=study-propose]'); if (b.checked) b.click(); return true; })()");
    await press('[data-tick=report]');
    await press('[data-tick=application-complete]');
    await shots('case');
    await press('[data-testid=study-next]');
    // One box for two more members, and none of them stays when it is unticked.
    await has('[data-testid=team-mode]');
    await press('[data-testid=team-mode]');
    expect(await app.ev("document.querySelector('[data-testid=team-mode]').checked")).toBe(true);
    expect(await app.ev('document.body.innerText')).toMatch(/Vérificateur, Contradicteur|Contradicteur, Vérificateur/);
    await shots('mode-equipe');
    await press('[data-testid=team-mode]');
    expect(await app.ev('document.body.innerText')).not.toMatch(/Vérificateur, Contradicteur|Contradicteur, Vérificateur/);
    await press('[data-testid=study-launch]');
    await has('[data-testid=app-sheet]', 60_000);
    // The technical choices are behind « See the detail », closed.
    expect(await app.ev("document.querySelector('[data-testid=app-sheet]').textContent")).toMatch(/registry\.npmjs\.org/);
    await shots('fiche');
    // Read first, changed only by who wants to.
    for (const part of ['tables', 'rules']) await press(`[data-testid=app-${part}] button`);
    await shots('fiche-ouverte');
    await app.fill('[data-testid=app-name]', 'Prêts du club');
    await press('[data-testid=app-agree]');
    await until(async () => /fichiers créés/.test(await text('[data-testid=outcome-progress]')), 'its progress', 60_000);
    await shots('en-cours');
    await has('[data-testid=application]', 240_000);
    // The application is shown a moment before its archive.
    await until(async () => /prets-du-club\.zip/.test(await text('[data-testid=outcomes]')), 'its archive', 60_000);
    const said = await text('[data-testid=outcomes]');
    expect(said).toMatch(/Application complète locale · version 1/);
    expect(said).toMatch(/1 correction après une erreur trouvée par les tests/);
    expect(said).toMatch(/(\d+) tests réussis sur \1/);
    expect(said).toMatch(/Essayée dans une vraie fenêtre : (\d+) étapes sur \1, \d+ boutons pressés/);
    expect(said).toMatch(/prets-du-club\.zip/);
    await shots('prete');
    study = (await app.api('/api/research')).studies[0].id;
  }, 400_000);

  it('opens in its own window, that reaches neither OpenLab nor the network; its data are there after a stop', async () => {
    await press('[data-testid=app-open]');
    const one = await page();
    await until(() => one.ev("!!document.querySelector('[data-do=examples]')"), 'the first screen, empty');
    const own = new URL(one.url).port;
    const openlab = new URL(await app.ev('location.href')).port;
    expect(own).not.toBe(openlab);
    // Its own rules first, then the walls of its window alone.
    const reach = (u) => one.ev(`fetch(${JSON.stringify(u)}, { mode: 'no-cors' }).then(() => 'reached', () => 'closed')`);
    expect(await reach(`http://127.0.0.1:${openlab}/api/bootstrap`)).toBe('closed');
    await one.send('Page.setBypassCSP', { enabled: true });
    await one.send('Page.reload');
    await until(() => one.ev("document.readyState === 'complete' && !!document.querySelector('[data-do=examples]')"), 'again');
    for (const u of [`http://127.0.0.1:${openlab}/api/bootstrap`, `http://localhost:${openlab}/`, 'https://registry.npmjs.org/']) expect(await reach(u), u).toBe('closed');
    expect(await reach(`http://127.0.0.1:${own}/api/health`)).toBe('reached');
    await one.ev(`location.href = 'http://127.0.0.1:${openlab}/'; true`);
    await sleep(500);
    expect(new URL((await windows())[0].url).port).toBe(own);
    expect(await one.ev("typeof window.electronAPI + typeof window.require + document.cookie")).toBe('undefinedundefined');

    // Written as a person does.
    const set = (sel, v) => one.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const p = el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
    await one.ev("location.hash = '/materiels/new'; true");
    await until(() => one.ev("!!document.querySelector('#f-nom')"), 'the form');
    await set('#f-nom', 'Échelle double');
    await one.ev("document.querySelector('[data-do=save]').click(); true");
    await until(() => one.ev("document.querySelector('h1')?.innerText.includes('Échelle double')"), 'saved');
    one.close();
    expect(await app.ev("document.querySelector('[data-testid=application]').dataset.running")).toBe('true');
    await app.shot('a-en-marche');
    await press('[data-testid=app-stop]');
    await until(async () => (await windows()).length === 0, 'its window is closed');
    await until(() => app.ev("document.querySelector('[data-testid=application]').dataset.running === 'false'"), 'stopped');
    await press('[data-testid=app-open]');
    const two = await page();
    await until(() => two.ev("location.hash = '/materiels', !!document.querySelector('[data-total=\"1\"]') && document.body.innerText.includes('Échelle double')"), 'the data');
    // The screens of the application itself: names, contrast, size of the targets, at both widths, with its examples.
    await two.ev("fetch('/api/examples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status)");
    const wrong = [];
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      await two.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      for (const [name, to] of [['accueil', ''], ['liste', 'prets'], ['fiche', 'materiels/1'], ['formulaire', 'prets/new'], ['agenda', 'agenda']]) {
        await two.ev(`location.hash = '/${to}'; true`);
        await sleep(700);
        wrong.push(...(await two.ev(AUDIT)).map((x) => `${name} ${w}: ${x}`));
        if ((await two.ev('document.documentElement.scrollWidth - innerWidth')) > 1) wrong.push(`${name} ${w}: too wide`);
        if (process.env.OPENLAB_E2E_SHOTS) fs.writeFileSync(path.join(process.env.OPENLAB_E2E_SHOTS, `app-${name}-${w}.png`), Buffer.from((await two.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      }
    }
    expect(wrong).toEqual([]);
    // By the keyboard alone: the first stop leads to the content, and a dialog is left with Escape.
    await two.ev("location.hash = '/materiels/1'; true");
    await until(() => two.ev("!!document.querySelector('[data-do=remove]')"), 'the record');
    await two.ev("document.querySelector('[data-do=remove]').focus(); document.querySelector('[data-do=remove]').click(); true");
    await until(() => two.ev("!!document.querySelector('dialog[open]')"), 'the question');
    for (const type of ['rawKeyDown', 'keyUp']) await two.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await until(() => two.ev("!document.querySelector('dialog[open]') && document.activeElement?.dataset.do === 'remove'"), 'left, and the focus is back');
    await two.ev("fetch('/api/examples', { method: 'DELETE' }).then((r) => r.status)");
    two.close();
  }, 120_000);

  it('OpenLab closed and opened again: the data are still there; a new version keeps them', async () => {
    await app.restart();
    await app.ready();
    await app.size(1440, 1000);
    const act = (body) => app.api(`/api/research/${study}/application`, body);
    const { sheet } = (await app.api(`/api/research/${study}`)).study.report.build;
    sheet.tables[0].fields.push({ label: 'Prix', type: 'money' });
    expect((await act({ do: 'change', sheet })).error).toBeUndefined();
    await until(async () => (await app.api(`/api/research/${study}`)).study.status === 'done', 'the new version', 200_000);
    const { application } = (await app.api(`/api/research/${study}`)).study;
    expect(application).toMatchObject({ version: 2, complete: true, missing: [] });
    await act({ do: 'open' });
    const one = await page();
    await until(() => one.ev("location.hash = '/materiels', document.body.innerText.includes('Échelle double') && document.body.innerText.includes('Prix')"), 'the data in the new version');
    one.close();
    await act({ do: 'stop' });
  }, 300_000);

  it('its archive starts outside OpenLab with one command, without installing anything, and its tests pass there', async () => {
    const { outcomes } = (await app.api(`/api/research/${study}`)).study;
    const zip = outcomes[0].files.find((f) => f.name.endsWith('.zip'));
    const archive = await JSZip.loadAsync(fs.readFileSync(path.join(app.profile, APP.dataDirName, 'attachments', zip.id)));
    const to = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-e2e-application-'));
    for (const [name, f] of Object.entries(archive.files)) {
      if (f.dir) continue;
      const at = path.join(to, name);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, await f.async('nodebuffer'));
    }
    const cwd = path.join(to, 'prets-du-club');
    const shell = process.platform === 'win32';
    const tests = spawnSync('npm', ['test'], { cwd, encoding: 'utf8', shell });
    expect(tests.status, tests.stdout.slice(-1500)).toBe(0);
    const run = spawn(process.execPath, ['server/start.mjs'], { cwd, env: { ...process.env, PORT: '43917' } });
    try {
      let said = '';
      run.stdout.on('data', (d) => (said += d));
      const url = await until(() => /http:\/\/127\.0\.0\.1:\d+/.exec(said)?.[0], 'started');
      expect((await fetch(`${url}/api/health`)).status).toBe(200);
      const html = await (await fetch(url)).text();
      expect((await fetch(url + /src="([^"]+\.js)"/.exec(html)[1])).status).toBe(200);
    } finally {
      run.kill();
      await new Promise((r) => run.once('exit', r));
      fs.rmSync(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }, 120_000);
});
