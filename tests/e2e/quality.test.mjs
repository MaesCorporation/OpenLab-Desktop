// Scenario 14 of the plan, and the speed of the packaged app: every screen, in two themes and four widths.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const NAV = "document.querySelector('aside nav')";
const VIEWS = ['Agents', 'Études', 'Activité', 'Projets', 'Tâches', 'Bibliothèque', 'Mémoire', 'Plug-ins'];

describe.skipIf(!binary)('quality', () => {
  const app = new Driver();
  const times = {};
  let model;
  beforeAll(async () => {
    model = await fakeModel(() => 'Bien reçu.');
    const t = Date.now();
    await app.start();
    times.start = Date.now() - t;
    await app.welcome();
    await app.size(1280);
    await app.api('/api/providers', { id: 'fake', name: 'Test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    await app.api('/api/proactive/agents', { name: 'Veille emploi', mission: 'Repérer les offres.', goal: { title: 'Trouver un poste' }, task: { name: 'Offres', prompt: 'p', cron_expr: '30 8 * * 1-5' } });
    await app.api('/api/projects', { name: 'Recherche', description: 'CV et lettres' });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    console.log(`[speed] ${JSON.stringify(times)}`);
    await app.dispose();
    await model?.close();
  });

  it('the audit sees a bad element', async () => {
    await app.ev(`document.body.insertAdjacentHTML('beforeend', '<button id="bad" style="position:fixed;top:0;left:0;width:12px;height:12px;min-width:0;min-height:0"></button>'); true`);
    expect((await app.ev(AUDIT)).length).toBeGreaterThanOrEqual(2);
    await app.ev("document.getElementById('bad').remove(); true");
  });

  for (const theme of ['dark', 'light'])
    for (const width of [640, 900, 1280, 1600])
      it(`every screen is readable and fits: ${theme}, ${width} px`, async () => {
        await app.ev(`document.documentElement.dataset.theme = '${theme}'; true`);
        await app.size(width, width === 640 ? 410 : 820); // 640 is 1280 at 200 %
        const found = {};
        for (const v of VIEWS) {
          await app.mustClick(v, NAV);
          await new Promise((r) => setTimeout(r, 300));
          const bad = await app.ev(AUDIT);
          if (bad.length) found[v] = bad;
          if (theme === 'dark' || width === 1280) await app.shot(`14-${theme}-${width}-${v}`);
        }
        expect(found).toEqual({});
      });

  it('a project is listed with its description', async () => {
    await app.mustClick('Projets', NAV);
    expect(await app.ev("document.querySelector('[data-testid=project-line]').innerText")).toContain('CV et lettres');
  });

  it('every section of the settings too, with the keyboard kept inside', async () => {
    await app.size(1280);
    await app.key(',', 2, 'Comma');
    await until(() => app.ev("!!document.querySelector('[role=dialog][aria-modal=true]')"), 'settings');
    const found = {};
    const n = await app.ev("document.querySelectorAll('[role=dialog] aside button').length");
    expect(n).toBe(23);
    for (let i = 0; i < n; i++) {
      const name = await app.ev(`(() => { const b = document.querySelectorAll('[role=dialog] aside button')[${i}]; b.click(); return b.innerText.trim(); })()`);
      await new Promise((r) => setTimeout(r, 250));
      const bad = await app.ev(AUDIT);
      if (bad.length) found[name] = bad;
    }
    expect(found).toEqual({});
    for (let i = 0; i < 40; i++) await app.key('Tab');
    expect(await app.ev("!!document.activeElement.closest('[role=dialog]')")).toBe(true);
    await app.key('Escape');
    await until(() => app.ev("!document.querySelector('[role=dialog][aria-modal=true]')"), 'closed');
  });

  it('answers quickly: screens, palette, search', async () => {
    const measure = (action, done) => app.ev(`(async () => { const t = performance.now(); ${action}; while (!(${done})) await new Promise(requestAnimationFrame); return Math.round(performance.now() - t); })()`);
    times.screen = 0;
    for (const v of VIEWS)
      times.screen = Math.max(times.screen, await measure(`[...${NAV}.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith('${v}')).click()`, `document.querySelector('h1')?.innerText === '${v}'`));
    times.palette = await measure("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))", "document.querySelector('[role=combobox]')");
    await app.key('Escape');
    const t = Date.now();
    await app.api('/api/search?q=offres');
    times.search = Date.now() - t;
    // Wide limits: they catch a screen that hangs, not a busy computer.
    expect(times.screen).toBeLessThan(1500);
    expect(times.palette).toBeLessThan(1000);
    expect(times.search).toBeLessThan(1000);
    expect(app.errors).toEqual([]);
  });
});
