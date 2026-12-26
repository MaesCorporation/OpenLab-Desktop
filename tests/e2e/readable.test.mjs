// Read at a glance, in the real application: models by price in one same panel everywhere, the Library with its folders
// and favourites, a first plugin made in place, and a permission taken back in one press.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, serve } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

const NAV = "document.querySelector('aside nav')";

describe.skipIf(!binary)('read at a glance', () => {
  const app = new Driver();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-readable-'));
  let model;
  let cloud;
  const text = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const count = (sel) => app.ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const press = (sel) =>
    until(
      () => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`),
      sel,
      15_000
    );
  const audit = async (what) => expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings')).join('; '), what).toBe('');
  const shown = () => app.ev("[...document.querySelectorAll('[data-testid=model-list] [data-model]')].map((m) => m.dataset.model)");
  /** Words that do not fit where they are: hidden behind an ellipsis, or out of their box. */
  const cut = (root) =>
    app.ev(
      `[...document.querySelectorAll('${root} *')].filter((e) => !e.children.length && e.textContent.trim() && e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.textContent.trim().slice(0, 60))`
    );

  beforeAll(async () => {
    model = await fakeModel(() => '```html\n<!doctype html><html><head><title>Menu du jour</title></head><body><h1>Soupe</h1></body></html>\n```');
    cloud = await serve((req, res) =>
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ data: ['big-paid', 'small-paid', 'open-free-with-a-rather-long-name-instruct-2026'].map((id) => ({ id })) }))
    );
    await app.start();
    await app.welcome();
    await app.size(1366, 850);
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
    await app.api('/api/providers', {
      id: 'cloudy',
      name: 'Nuage',
      type: 'openai-compat',
      base_url: `http://127.0.0.1:${cloud.address().port}/v1`,
      api_key: 'not-a-real-key',
      enabled: true,
      config: { kind: 'cloud' },
    });
    const { settings, providers } = await app.api('/api/bootstrap');
    // The public list of OpenRouter changes every day: this test has its own.
    await app.api('/api/providers', { ...providers.find((p) => p.id === 'openrouter'), enabled: false });
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/settings/modelPrices', {
      value: {
        'cloudy:big-paid': { in: 5, out: 15 },
        'cloudy:small-paid': { in: 0.1, out: 0.4 },
        'cloudy:open-free-with-a-rather-long-name-instruct-2026': { in: 0, out: 0 },
      },
    });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    cloud?.closeAllConnections();
    cloud?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const FREE = 'cloudy:open-free-with-a-rather-long-name-instruct-2026';

  it('a free model online is found and chosen, never hidden behind the paid ones', async () => {
    await press('[data-testid=composer-model]');
    await until(async () => (await shown()).includes(FREE), 'the models');
    // Free ones come before the paid ones, without any filter.
    const all = await shown();
    expect(all.indexOf(FREE)).toBeLessThan(all.indexOf('cloudy:small-paid'));
    await press('[data-testid=model-panel] [data-filter=free]');
    // The computer of the tests can have an Ollama of its own: its models are not looked at here.
    expect((await shown()).filter((x) => !x.startsWith('ollama:')).sort()).toEqual([FREE, 'fake:m'].sort());
    expect(await text(`[data-model="${FREE}"]`)).toMatch(/0 €/);
    await press('[data-testid=model-panel] [data-filter=cloud]');
    expect(await shown()).toEqual([FREE]);
    await audit('free');
    await app.shot2('m1-modeles-gratuits');
    await press('[data-testid=model-panel] [data-filter=paid]');
    await app.fill('[data-testid=model-sort]', 'price');
    expect(await shown()).toEqual(['cloudy:small-paid', 'cloudy:big-paid']);
    await app.fill('[data-testid=model-search]', 'nuage big');
    expect(await shown()).toEqual(['cloudy:big-paid']);
    await app.fill('[data-testid=model-search]', '');
    await press('[data-testid=model-panel] [data-filter=free]');
    await press(`[data-model="${FREE}"]`);
    await until(async () => /open-free/.test(await text('[data-testid=composer-model]')), 'chosen');
  });

  it('says it simply when the provider has none, with two ways out', async () => {
    await app.api('/api/settings/modelPrices', {
      value: { 'cloudy:big-paid': { in: 5, out: 15 }, 'cloudy:small-paid': { in: 0.1, out: 0.4 }, [FREE]: { in: 1, out: 1 } },
    });
    await app.send('Page.reload');
    await app.ready();
    await press('[data-testid=composer-model]');
    await until(async () => (await shown()).length >= 4, 'the models');
    await press('[data-testid=model-panel] [data-filter=free]');
    await press('[data-testid=model-panel] [data-filter=cloud]');
    expect(await text('[data-testid=no-free]')).toMatch(/Nuage[^]*local/);
    expect(await count('[data-testid=no-free] button')).toBeGreaterThanOrEqual(2);
    await audit('no free');
    await app.shot2('m2-aucun-gratuit');
    await app.key('Escape');
  });

  it('is the same panel for an agent and a study, and cuts no word at 100 % nor at 125 %', async () => {
    for (const [w, h] of [
      [1366, 850],
      [1093, 680],
    ]) {
      await app.size(w, h); // a window of 1366 px seen at 125 %
      await press('[data-testid=composer-model]');
      await until(async () => (await shown()).length >= 4, 'the models');
      expect(await cut('[data-testid=model-list]'), `${w} px`).toEqual([]);
      await audit(`${w} px`);
      await app.shot2(`m3-selecteur-${w}`);
      await app.key('Escape');
      await until(async () => !(await count('[data-testid=model-panel]')), 'closed');
    }
    await app.size(1366, 850);
    await app.mustClick('Études', NAV);
    await press('[data-testid=new-study-button]');
    await app.fill('#st-q', 'Les marchés de quartier');
    await press('[data-testid=study-next]');
    await press('[data-testid=open-team]');
    await press('[data-testid=add-all-roles]'); // a small team has no analyst
    await press('[data-member=analyst] [data-testid=member-open]');
    await press('[data-testid=member-settings] [aria-haspopup=dialog]');
    await until(async () => (await count('[data-testid=model-panel] [data-filter=free]')) === 1, 'the same panel');
    await app.key('Escape');
  });

  it('the Library has its folders in the page, its kinds, its favourites, and asks before it erases', async () => {
    const { agent } = await app.api('/api/proactive/agents', { name: 'Cuisinier', mission: 'Proposer des menus.' });
    await app.send('Page.reload');
    await app.ready();
    await app.mustClick('Cuisinier');
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-header]')"), 'its conversation');
    await app.fill('textarea', 'Un menu');
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
    await until(async () => (await app.api('/api/artifacts')).artifacts.length === 1, 'an artifact', 30_000);
    const before = await app.ev(`[...${NAV}.querySelectorAll('button')].map((b) => b.innerText.trim()).join()`);
    await app.mustClick('Bibliothèque', NAV);
    await until(async () => (await count('[data-testid=library-artifact]')) === 1, 'its card');
    expect(await app.ev(`[...${NAV}.querySelectorAll('button')].map((b) => b.innerText.trim()).join()`)).toBe(before);
    expect(await app.ev("[...document.querySelectorAll('[data-testid=library-kinds] button')].map((b) => b.innerText)")).toEqual([
      'Tout',
      'Artefacts',
      'Fichiers',
      'Images',
      'Documents',
      'Résultats de tâches',
      'Favoris',
    ]);
    expect(await text('[data-testid=library-artifact]')).toMatch(/Page web · v1 · [^]*Cuisinier/);
    await press(`[data-testid=library-folders] [data-folder="${agent.id}"]`);
    expect(await count('[data-testid=library-artifact]')).toBe(1);
    await press('[data-testid=library-star]');
    await until(async () => (await app.api('/api/bootstrap')).settings.library?.favorites?.length === 1, 'kept');
    await press('[data-testid=library-kinds] [data-kind=favorites]');
    expect(await text('[data-testid=library-count]')).toBe('1 élément');
    await audit('library');
    await app.shot2('m4-bibliotheque');
    await press('[data-testid=library-kinds] [data-kind=files]');
    expect(await count('[data-testid=library-artifact]')).toBe(0);
    await press('[data-testid=library-kinds] [data-kind=all]');
    await app.mustClick('Supprimer ', "document.querySelector('[data-testid=artifacts]')");
    expect((await app.api('/api/artifacts')).artifacts).toHaveLength(1);
    expect(await text('[data-testid=artifacts]')).toContain('sans retour possible');
    await app.ev(
      "[...document.querySelectorAll('[data-testid=artifacts] [role=alertdialog] button')].find((b) => /Supprimer/.test(b.innerText)).click(); true"
    );
    await until(async () => (await app.api('/api/artifacts')).artifacts.length === 0, 'erased');
  });

  it('a permission given for good is taken back in one press', async () => {
    const { agents } = await app.api('/api/bootstrap');
    await app.api('/api/proactive/agents', {
      ...agents[0],
      tools: ['connector_web_search', 'connector_http_fetch'],
      freedom: { level: 'free' },
      perms: { connector_http_fetch: 'always' },
    });
    await app.send('Page.reload');
    await app.ready();
    await app.mustClick('Agents', NAV);
    await press('[data-testid=agent-line]');
    await press('[data-testid=agent-build]');
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-card]')"), 'builder');
    await app.mustClick('Avancé', "document.querySelector('[data-testid=agent-builder]')");
    await press('[data-section=tools]');
    await until(() => app.ev("document.querySelector('[data-tool=connector_http_fetch]')?.dataset.word === 'always'"), 'always');
    await press('[data-tool=connector_http_fetch] [data-choice=ask] input');
    await until(() => app.ev("document.querySelector('[data-tool=connector_http_fetch]').dataset.word !== 'always'"), 'taken back');
    await press('[data-testid=agent-create]');
    await until(async () => (await app.api('/api/bootstrap')).agents[0].perms.connector_http_fetch !== 'always', 'saved');
  });

  it('a first plugin is made in place, read, then installed by the user', async () => {
    await app.mustClick('Plug-ins', NAV);
    await until(() => app.ev("!!document.querySelector('[data-testid=plugins]')"), 'plug-ins');
    await audit('plug-ins');
    await app.shot2('m5-plugins');
    const made = await app.api('/api/plugins/create', { path: dir, name: 'Mon bouton' });
    expect(fs.existsSync(path.join(made.path, 'manifest.json'))).toBe(true);
    expect((await app.api('/api/plugins')).plugins).toEqual([]);
    await sleep(200);
    expect(app.errors).toEqual([]);
  });
});
