// The personal assistant at the first start, and the catalogue of agents, in the packaged app.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

describe.skipIf(!binary)('assistant and catalogue', () => {
  const app = new Driver();
  let model;
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) =>
    until(
      () => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`),
      sel,
      15_000
    );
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
    await press('[data-testid=onboarding-next]');
    await has('[data-testid=onboarding-skip]');
    await app.size(1280, 900);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('the first start ends with a personal assistant, ready to talk', async () => {
    // The model of this test is given as an online one: the first screen keeps its key.
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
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
    expect(a).toMatchObject({ name: 'OpenNova', template: 'main', proactivity: { enabled: true, level: 'eager', quiet: { enabled: true } } });
    expect(a.mission).toContain('tu prépares, je décide');
    const { tasks } = await boot();
    expect(tasks).toMatchObject([{ name: 'Point du matin', agent_id: a.id }]);
    await audit();
    await app.shot2('assistant-premier-message');
    // It is the one that answers on the phone.
    expect(await one('[data-testid=recents]')).toContain('OpenNova');
  });

  it('a sheet says everything before an agent is added, and one click adds it', async () => {
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await app.mustClick('Catalogue', "document.querySelector('[data-testid=agents]')");
    await has('[data-testid=catalog]');
    // One agent per domain of life, the personal assistant first.
    expect(await app.ev("[...document.querySelectorAll('[data-testid=catalog-entry]')].map((e) => e.dataset.entry)")).toEqual([
      'assistant',
      'family',
      'work',
      'money',
      'learn',
      'business',
    ]);
    expect(await one('[data-entry=assistant]')).toContain('Ajouté');
    await audit();
    await app.shot2('catalogue');
    // What a person looks for is often a task: it finds the agent of its domain.
    await app.fill('[data-testid=catalog] input', 'arnaque');
    await until(
      async () => (await app.ev("[...document.querySelectorAll('[data-testid=catalog-entry]')].map((e) => e.dataset.entry).join()")) === 'money',
      'filtered'
    );
    await press('[data-entry=money]');
    await has('[data-testid=catalog-sheet]');
    const sheet = await one('[data-testid=catalog-sheet]');
    for (const x of [
      'Ce qu’il sait faire',
      'Budget personnel',
      'Démarches',
      'Arnaques',
      'Contrats et courriers',
      'Jamais sans votre accord',
      'déplacer de l’argent',
      'envoyer un formulaire',
      'Aucun accès à votre banque',
      'ses outils s’arrêtent à son domaine',
      'Gratuit',
    ])
      expect(sheet).toContain(x);
    await audit();
    await app.shot2('catalogue-fiche-argent');
    await press('[data-testid=catalog-add]');
    await until(() => app.ev("document.querySelector('textarea')?.value.startsWith('Classe mes dépenses')"), 'first message');
    const agents = (await app.api('/api/proactive/agents')).agents;
    const money = agents.find((x) => x.template === 'cat-money');
    // Search only: it cannot open the link of a message it checks, nor read files, nor run anything.
    expect(money).toMatchObject({ name: 'Argent et démarches', tools: ['connector_web_search'], proactivity: { enabled: false } });
    for (const x of ['Chaque opération redemande mon accord', 'arrête-toi avant l’envoi', 'Ton domaine : budget personnel', 'Ce que tu sais faire'])
      expect(money.mission).toContain(x);
  });

  it('an agent of the catalogue goes away like the others', async () => {
    const budget = (await app.api('/api/proactive/agents')).agents.find((x) => x.template === 'cat-money');
    await app.api(`/api/proactive/agents/${budget.id}/archive`, {});
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await app.mustClick('Catalogue', "document.querySelector('[data-testid=agents]')");
    await has('[data-entry=money]');
    expect(await one('[data-entry=money]')).not.toContain('Ajouté');
    expect(await one('[data-testid=recents]')).not.toContain('Argent et démarches');
    expect(app.errors).toEqual([]);
  });
});
