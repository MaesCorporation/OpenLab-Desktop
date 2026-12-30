// How much the model thinks, in the packaged app: only the levels each model really has, what is really sent,
// and a level kept for each model.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOllama } from '../proactive/fake-engines.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, until } from './driver.mjs';

const app = new Driver();
let ollama;
const THINKING = {
  'interrupteur:4b': { values: [true, false], default: true },
  'niveaux:20b': { values: ['low', 'medium', 'high'], default: 'medium' },
  'direct:1b': { values: [false] },
};
/** The levels are in their own small menu: opening it never opens the list of models. */
const levels = async () => {
  if (!(await app.ev("!!document.querySelector('[data-testid=composer-level]')"))) return '';
  await app.ev("document.querySelector('[data-testid=level-menu]') || document.querySelector('[data-testid=composer-level]').click(); true");
  await until(() => app.ev("!!document.querySelector('[data-testid=level-menu]')"), 'levels');
  expect(await app.ev("!!document.querySelector('[data-testid=model-list]')")).toBe(false);
  return app.ev("[...document.querySelectorAll('[data-testid=level-menu] [role=menuitemradio]')].map((b) => b.children[0].children[0].innerText).join()");
};
const choose = async (id) => {
  await app.ev("document.querySelector('[data-testid=model-list]') || document.querySelector('[data-testid=composer-model]').click(); true");
  await until(() => app.ev(`!!document.querySelector('[data-model="ollama:${id}"]')`), 'models');
  await app.ev(`document.querySelector('[data-model="ollama:${id}"]').click(); true`);
  await until(() => app.ev(`document.querySelector('[data-testid=composer-model]').innerText.includes('${id}')`), 'chosen');
};
const level = async (l) => {
  await levels();
  await app.ev(`document.querySelector('[data-level=${l}]').click(); true`);
  return app.ev("document.querySelector('[data-testid=composer-level]').innerText");
};
const ask = async (text) => {
  const n = ollama.seen.length;
  await app.key('Escape');
  await app.fill('textarea', text);
  await app.key('Enter');
  await until(() => ollama.seen.length > n, 'request');
  await until(() => app.ev("!!document.querySelector('[data-testid=message-usage]')"), 'answer');
  return ollama.seen.at(-1);
};

describe('thinking level', () => {
  beforeAll(async () => {
    ollama = await fakeOllama(
      Object.keys(THINKING),
      () => 'Réponse.',
      (m) => ({ thinking: THINKING[m], capabilities: ['completion', 'tools'] })
    );
    await app.start();
    await app.welcome();
    await app.api('/api/providers', { id: 'ollama', name: 'Ollama', type: 'ollama', base_url: ollama.url, enabled: true });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'ollama:interrupteur:4b' } });
    await app.api('/api/settings/appearance', { value: { ...settings.appearance, accentColor: 'violet' } });
    await app.send('Page.reload');
    await app.ready();
    await app.size(1280, 900);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await ollama?.close();
  });

  it('shows the real levels of each model, each with its effect in a few words', async () => {
    await until(async () => (await levels()) === 'Automatique,Aucun,Activé', 'on and off');
    expect(await app.ev("document.querySelector('[data-level=auto]').innerText")).toContain('le modèle décide (activé)');
    await choose('niveaux:20b');
    expect(await levels()).toBe('Automatique,Faible,Moyen,Élevé');
    expect(await app.ev("document.querySelector('[data-level=high]').innerText")).toContain('le plus lent, le plus fort');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('a5-reflexion-niveaux');
    expect(await level('high')).toContain('Élevé');
    await choose('direct:1b');
    expect(await levels()).toBe('');
    await app.shot2('a6-reflexion-sans');
  });

  it('sends exactly the level chosen, says it under the answer, and keeps it for this model', async () => {
    await choose('niveaux:20b');
    expect(await app.ev("document.querySelector('[data-testid=composer-level]').innerText")).toContain('Élevé');
    expect((await ask('Bonjour')).think).toBe('high');
    expect(await app.ev("document.querySelector('[data-testid=message-reasoning]').innerText")).toBe('réflexion : élevé');
    expect(await app.ev("document.querySelector('[data-testid=message-usage]').title")).toContain('Envoyé au modèle : {"think":"high"}');
    const { settings } = await app.api('/api/bootstrap');
    expect(settings.assistant.reasoningByModel).toEqual({ 'ollama:niveaux:20b': 'high' });
  });

  it('sends nothing to a model that does not think', async () => {
    await choose('direct:1b');
    expect('think' in (await ask('Encore'))).toBe(false);
  });
});
