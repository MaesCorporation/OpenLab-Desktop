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
const levels = () => app.ev("[...document.querySelectorAll('[data-testid=reasoning] [role=radio]')].map((b) => b.innerText).join()");
const open = async () => {
  if (!(await app.ev("!!document.querySelector('[data-testid=model-list]')")))
    await app.ev("document.querySelector('[data-testid=composer-model]').click(); true");
  await until(() => app.ev("!!document.querySelector('[data-testid=model-list]')"), 'models');
};
const choose = async (id) => {
  await open();
  await app.ev(`document.querySelector('[data-model="ollama:${id}"]').click(); true`);
  await open();
};
const level = (l) => app.ev(`document.querySelector('[data-level=${l}]').click(); true`);
const ask = async (text) => {
  const n = ollama.seen.length;
  await app.key('Escape');
  await app.ev("if (document.querySelector('[data-testid=model-list]')) document.querySelector('[data-testid=composer-model]').click(); true");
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
    await app.ev('location.reload(); true').catch(() => {});
    await app.ready();
    await app.size(1280, 900);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await ollama?.close();
  });

  it('shows the real levels of each model, with their honest effect', async () => {
    await open();
    await until(async () => (await levels()) === 'Automatique,Aucun,Activé', 'on and off');
    expect(await app.ev("document.querySelector('[data-testid=reasoning-effect]').innerText")).toBe('Réglage d’origine du modèle : activé.');
    await choose('niveaux:20b');
    expect(await levels()).toBe('Automatique,Faible,Moyen,Élevé');
    await level('high');
    expect(await app.ev("document.querySelector('[data-testid=reasoning-effect]').innerText")).toBe('Plus lent, souvent meilleur sur les tâches difficiles.');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('a5-reflexion-niveaux');
    await choose('direct:1b');
    expect(await levels()).toBe('');
    expect(await app.ev("document.querySelector('[data-testid=reasoning-none]').innerText")).toContain('répond directement, sans étape de réflexion');
    await app.shot2('a6-reflexion-sans');
  });

  it('sends exactly the level chosen, says it under the answer, and keeps it for this model', async () => {
    await choose('niveaux:20b');
    expect(await app.ev("document.querySelector('[data-level=high]').getAttribute('aria-checked')")).toBe('true');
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
