// Above an answer: the thinking of the model as it gave it, and what OpenLab really did. Never mixed, never a secret.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, serve, toolCall } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const KEY = 'sk-abcdefghijklmnop0123456789';

describe.skipIf(!binary)('thinking and actions', () => {
  const app = new Driver();
  let model;
  let engine;
  const BLOCK = '[data-testid=thinking-block]';
  const last = (sel) => app.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].at(-1)?.innerText || ''`);
  const click = (sel) => app.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].at(-1).click(); true`);
  const ask = async (text, answer) => {
    await app.fill('textarea', text);
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
    await until(
      () => app.ev(`document.body.innerText.includes(${JSON.stringify(answer)}) && !document.querySelector('button[aria-label="Arrêter la génération"]')`),
      answer
    );
  };
  const audit = async () => {
    await until(() => app.ev(SETTLED), 'colours settled', 10_000);
    expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
  };

  beforeAll(async () => {
    model = await fakeModel((b) => {
      const asked = String(b.messages.filter((m) => m.role === 'user').at(-1).content);
      const after = b.messages.at(-1).role === 'tool';
      if (/muet/.test(asked)) return after ? 'Sans réflexion, avec une recherche.' : toolCall('connector_web_search', { query: 'heures d’ouverture' });
      if (/prétends/.test(asked)) return 'J’ai enregistré le fichier sur votre bureau. Bonne journée.';
      if (/prix/.test(asked))
        return after
          ? { reasoning_content: 'Le premier résultat suffit.', content: 'Un paquet coûte 1,29 €.' }
          : {
              reasoning_content: `The user wants a price. Je note la clé ${KEY} vue plus haut. Il faut chercher.`,
              ...toolCall('connector_web_search', { query: 'prix chips paprika' }),
            };
      return 'Bonjour.';
    });
    engine = await serve((_req, res) =>
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ results: [{ title: 'Chips paprika 150 g', url: 'https://www.exemple.fr/chips', content: '1,29 €' }] }))
    );
    await app.start();
    await app.welcome();
    await app.size(1910, 1075);
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/connectors/web_search', { enabled: true, config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${engine.address().port}` } });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    engine?.closeAllConnections();
    engine?.close();
  });

  it('closed, with the time; open, the words of the model and the real actions, with their sources', async () => {
    await ask('Quel est le prix ?', '1,29 €.');
    expect(await last(BLOCK)).toMatch(/^Réflexion pendant \d+ secondes? · 1 action$/);
    await click(`${BLOCK} button`);
    const thinking = await last('[data-testid=trace-thinking]');
    expect(thinking).toContain('The user wants a price.'); // in its own language, not rewritten
    expect(thinking).toContain('Le premier résultat suffit.');
    expect(thinking).toContain('ne prouvent aucune action');
    expect(thinking).not.toContain('Recherche sur le web');
    expect(await last('[data-testid=trace-actions]')).toContain('Recherche sur le web : « prix chips paprika », 1 résultat');
    expect(await app.ev("document.querySelector('[data-testid=trace-actions] a').href")).toBe('https://www.exemple.fr/chips');
    await audit();
    await app.shot2('d2-reflexion-et-actions');
  }, 60_000);

  it('a secret is neither shown nor saved', async () => {
    expect(await app.ev('document.body.innerText')).not.toContain(KEY);
    const { conversations } = await app.api('/api/conversations');
    const saved = JSON.stringify(await app.api(`/api/conversations/${conversations[0].id}`));
    expect(saved).toContain('The user wants a price');
    expect(saved).not.toContain(KEY);
  });

  it('a model that gives no thinking: said, with the actions only', async () => {
    await ask('Reste muet et cherche', 'Sans réflexion, avec une recherche.');
    expect(await last(BLOCK)).toMatch(/^1 action en \d+ secondes?$/);
    await click(`${BLOCK} button`);
    expect(await last('[data-testid=trace-thinking]')).toContain('Ce modèle n’a pas donné sa réflexion.');
    await app.shot2('d2-sans-reflexion');
  }, 60_000);

  it('the answer claims what nothing shows: the truth is written under it', async () => {
    await ask('prétends', 'Bonne journée.');
    expect(await last('[data-testid=truth-box]')).toContain('OpenLab n’a trace d’aucun changement de fichier');
    await audit();
    await app.shot2('d2-encadre-verite');
  }, 60_000);

  it('detailed: what each tool received and gave, step by step; hidden: nothing but the truth', async () => {
    const level = async (label) => {
      await click('[data-testid=profile-menu]');
      await app.mustClick('Apparence');
      await until(() => app.ev("!!document.querySelector('[data-testid=traces-setting]')"), 'setting');
      await app.mustClick(label, "document.querySelector('[data-testid=traces-setting]')");
      await app.shot2(`d2-reglage-${label === 'Masquées' ? 'masquees' : 'detaillees'}`);
      await app.key('Escape');
      await until(() => app.ev("!document.querySelector('[data-testid=traces-setting]')"), 'closed');
    };
    await level('Détaillées');
    await app.mustClick('Revoir pas à pas');
    expect(await last('[data-testid=trace-replay]')).toMatch(/Étape 1 sur 1[\s\S]*"query": "[\s\S]*Chips paprika 150 g/);
    await app.shot2('d2-pas-a-pas');
    await level('Masquées');
    expect(await app.ev(`document.querySelectorAll('${BLOCK}').length`)).toBe(0);
    expect(await app.ev("document.querySelectorAll('[data-testid=truth-box]').length")).toBe(1);
    const { settings } = await app.api('/api/bootstrap');
    expect(settings.appearance.traces).toBe('hidden');
  }, 60_000);
});
