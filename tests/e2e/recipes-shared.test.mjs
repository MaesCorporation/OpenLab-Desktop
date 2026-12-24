// A recipe exported from one profile, imported in a fresh one, shown whole, completed by hand and run (lot 13).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, serve } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, until } from './driver.mjs';

const first = new Driver();
const second = new Driver();
let model;
let engine;
const has = (app, sel) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel);
const press = async (app, sel) => {
  await until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && !b.disabled; })()`), sel);
  await app.ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
};
const toRecipes = async (app) => {
  await app.mustClick('Études', "document.querySelector('nav')");
  await press(app, '[data-testid=my-recipes-open]');
  await has(app, '[data-testid=my-recipes]');
};

async function ready(app) {
  await app.start();
  await app.welcome();
  await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
  await app.api('/api/connectors/web_search', { enabled: true, config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${engine.address().port}` } });
  const { settings } = await app.api('/api/bootstrap');
  await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
  await app.send('Page.reload');
  await app.ready();
  await app.size(1440, 1000);
}

describe('recipes shared by file', () => {
  beforeAll(async () => {
    model = await fakeModel(() => 'Une haie se plante en automne [S1].');
    engine = await serve((_req, res) =>
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ results: [{ title: 'Planter une haie', url: 'https://jardin.invalid/haie', content: 'Une haie se plante en automne.' }] }))
    );
    await ready(first);
  }, 120_000);
  afterAll(async () => {
    await first.dispose();
    await second.dispose();
    await model?.close();
    engine?.closeAllConnections();
    engine?.close();
  });

  it('made by hand in one profile, run in a fresh one', async () => {
    await first.api('/api/research/specialists', { name: 'Jardinier du quartier', mission: 'Connaître les haies.', cases: [] });
    await toRecipes(first);
    await press(first, '[data-testid=my-recipe-blank]');
    await first.fill('[data-testid=recipe-name]', 'Planter chez soi');
    await first.fill('[data-testid=recipe-part-title]', 'Quand planter');
    await first.fill('[data-testid=recipe-facts]', 'distance avec le voisin');
    await first.ev(
      "[...document.querySelectorAll('[data-testid=recipe-specialists] label')].find((l) => l.innerText.includes('Jardinier du quartier')).click(); true"
    );
    expect(await first.ev(AUDIT)).toEqual([]);
    await first.shot2('s1-recette');
    await press(first, '[data-testid=recipe-save]');
    await has(first, '[data-testid=my-recipe-list]');
    expect(await first.ev(AUDIT)).toEqual([]);
    await first.shot2('s2-mes-recettes');
    const { recipes } = await first.api('/api/research/recipes');
    const { file } = await first.api(`/api/research/recipes/${recipes[0].id}/export`);
    expect(first.errors).toEqual([]);
    await first.quit();

    await ready(second);
    await toRecipes(second);
    await second.ev(
      `(() => { const i = document.querySelector('[data-testid=my-recipe-import]'); const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(file.content)}], ${JSON.stringify(file.name)})); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`
    );
    // Its specialist stayed in the other profile: nothing is kept before the user chooses.
    await has(second, '[data-testid=recipe-missing]');
    expect(await second.ev("document.querySelector('[data-testid=recipe-save]').disabled")).toBe(true);
    expect(await second.ev(AUDIT)).toEqual([]);
    await second.shot2('s3-import');
    await second.fill('[data-testid=recipe-swap]', 'environment');
    await press(second, '[data-testid=recipe-save]');
    await has(second, '[data-testid=my-recipe-list]');

    await press(second, '[data-testid=my-recipe-try]');
    await has(second, '[data-testid=step-subject]');
    await second.fill('#st-q', 'Comment planter une haie dans mon jardin ?');
    await second.ev("(() => { const b = document.querySelector('[data-testid=study-propose]'); if (b.checked) b.click(); return true; })()");
    await press(second, '[data-testid=study-next]');
    await has(second, '[data-testid=step-team]');
    await press(second, '[data-testid=study-next]');
    await has(second, '[data-testid=recipe]');
    expect(await second.ev("document.querySelector('[data-testid=recipe-choice]').value")).toMatch(/^shared:/);
    await second.shot('s4-essai');
    await press(second, '[data-testid=study-launch]');
    await until(() => second.ev("document.querySelector('[data-testid=study-run]')?.dataset.status === 'done'"), 'the study', 90_000);
    const { studies } = await second.api('/api/research');
    const { study } = await second.api(`/api/research/${studies[0].id}`);
    expect(study.report.sections.map((x) => x.title)).toContain('1. Quand planter');
    expect(study.team.map((m) => m.role)).toContain('environment');

    await press(second, '[data-testid=study-to-recipe]');
    await has(second, '[data-testid=recipe-left]');
    expect(await second.ev(AUDIT)).toEqual([]);
    await second.shot('s5-depuis-etude');
    expect(second.errors).toEqual([]);
  }, 240_000);
});
