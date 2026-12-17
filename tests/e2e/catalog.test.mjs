// The personal assistant at the first start, and the catalogue of agents, in the packaged app.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

describe.skipIf(!binary)('assistant and catalogue', () => {
  const app = new Driver();
  let model;
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`), sel, 15_000);
  const has = (sel, ms) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel, ms || 15_000);
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000); // they fade from one theme to the other
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };
  const boot = () => app.api('/api/bootstrap');

  beforeAll(async () => {
    model = await fakeModel(() => 'Bien noté.');
    await app.start();
    await until(() => app.click('Continuer sans mot de passe'), 'account');
    await has('[data-testid=onboarding]');
    await app.size(1280, 900);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('the first start ends with a personal assistant, ready to talk', async () => {
    // The model of this test is given as an online one: the first screen keeps its key.
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    const { settings } = await boot();
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.mustClick('En ligne', "document.querySelector('[data-testid=onboarding]')");
    await app.fill('[data-testid=onboarding] select', 'openrouter');
    await app.fill('[data-testid=onboarding] input[type=password]', 'cle-de-demonstration');
    await app.mustClick('Enregistrer la clé');
    await has('[data-testid=onboarding-settings]');
    expect(await one('[data-testid=onboarding-settings]')).toContain('Il prépare, vous décidez');
    await app.fill('[data-testid=assistant-level]', 'eager');
    await audit();
    await app.shot2('assistant-premier-lancement');
    await press('[data-testid=onboarding-agent]');
    await until(() => app.ev("document.querySelector('textarea')?.value.includes('vendredi')"), 'first message written');
    const [a] = (await app.api('/api/proactive/agents')).agents;
    expect(a).toMatchObject({ name: 'Assistant personnel', template: 'main', proactivity: { enabled: true, level: 'eager', quiet: { enabled: true } } });
    expect(a.mission).toContain('tu prépares, je décide');
    const { tasks } = await boot();
    expect(tasks).toMatchObject([{ name: 'Point du matin', agent_id: a.id }]);
    await audit();
    await app.shot2('assistant-premier-message');
    // It is the one that answers on the phone.
    expect(await one('[data-testid=recents]')).toContain('Assistant personnel');
  });

  it('a sheet says everything before an agent is added, and one click adds it', async () => {
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await app.mustClick('Catalogue', "document.querySelector('[data-testid=agents]')");
    await has('[data-testid=catalog]');
    expect(await app.ev("document.querySelectorAll('[data-testid=catalog-entry]').length")).toBe(23);
    expect(await one('[data-entry=assistant]')).toContain('Ajouté');
    await audit();
    await app.shot2('catalogue');
    await app.fill('[data-testid=catalog] input', 'argent');
    await until(async () => (await app.ev("document.querySelectorAll('[data-testid=catalog-entry]').length")) < 23, 'filtered');
    await press('[data-entry=budget]');
    await has('[data-testid=catalog-sheet]');
    const sheet = await one('[data-testid=catalog-sheet]');
    for (const x of ['Jamais sans votre accord', 'déplacer de l’argent', 'Aucun accès à votre banque', 'Gratuit']) expect(sheet).toContain(x);
    await audit();
    await app.shot2('catalogue-fiche-budget');
    await press('[data-testid=catalog-add]');
    await until(() => app.ev("document.querySelector('textarea')?.value.startsWith('Vire 200 euros')"), 'first message');
    const agents = (await app.api('/api/proactive/agents')).agents;
    expect(agents.find((x) => x.template === 'cat-budget')).toMatchObject({ name: 'Budget personnel', tools: [], proactivity: { enabled: false } });
  });

  it('an agent of the catalogue goes away like the others', async () => {
    const budget = (await app.api('/api/proactive/agents')).agents.find((x) => x.template === 'cat-budget');
    await app.api(`/api/proactive/agents/${budget.id}/archive`, {});
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await app.mustClick('Catalogue', "document.querySelector('[data-testid=agents]')");
    await has('[data-entry=budget]');
    expect(await one('[data-entry=budget]')).not.toContain('Ajouté');
    expect(await one('[data-testid=recents]')).not.toContain('Budget personnel');
    expect(app.errors).toEqual([]);
  });
});
