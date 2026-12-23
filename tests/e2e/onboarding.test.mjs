// The very first start of the packaged app: the language, what a model is, and three models chosen for this computer.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, until } from './driver.mjs';

const dialog = "document.querySelector('[data-testid=onboarding]')";

describe('first start, on a computer in French', () => {
  const app = new Driver({ env: { OPENLAB_LOCALE: 'fr-FR' } });
  const text = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
  const lang = () => app.ev('document.documentElement.lang');

  beforeAll(() => app.start(), 120_000);
  afterAll(() => app.dispose());

  it('offers the language on the first screen, the one of the system first, and everything follows at once', async () => {
    expect(await lang()).toBe('fr');
    expect(await text('h1')).toBe('Protéger OpenLab');
    expect(
      await app.ev(
        "[...document.querySelectorAll('[data-testid=language-choice] [role=radio]')].map((b) => b.innerText + ':' + b.getAttribute('aria-checked')).join()"
      )
    ).toBe('Français:true,English:false');
    await press('[data-lang=en]');
    await until(async () => (await text('h1')) === 'Protect OpenLab', 'English');
    expect(await lang()).toBe('en');
    await press('[data-lang=fr]');
    await until(async () => (await text('h1')) === 'Protéger OpenLab', 'French again');
    await app.mustClick('Continuer sans mot de passe');
  });

  it('explains what a model is, in less than a minute, with a way to skip', async () => {
    await until(() => app.ev(`!!${dialog}`), 'welcome');
    const said = await text('[data-testid=onboarding]');
    for (const t of [
      'Bienvenue dans OpenLab',
      'C’est quoi, un modèle ?',
      'Sur l’ordinateur (local)',
      'En ligne (API)',
      'Pourquoi plusieurs tailles ?',
      'Si vous débutez, prenez le modèle recommandé',
      'Passer',
    ])
      expect(said).toContain(t);
    expect(said.split(/\s+/).length).toBeLessThan(260);
    // The choice is written down at once: the texts of the server follow too.
    await until(async () => (await app.api('/api/bootstrap')).settings.appearance.language === 'fr', 'kept');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('a1-explications-fr');
  });

  it('proposes three models at most, for this computer, and asks before a download', async () => {
    await press('[data-testid=onboarding-next]');
    await until(async () => (await text('[data-testid=hardware]')).length > 0, 'hardware');
    const state = await app.api('/api/local-models');
    const said = await text('[data-testid=hardware]');
    expect(said).toMatch(/Votre ordinateur : .*Go (de RAM|de mémoire)/);
    expect(said).toContain('jamais envoyé');
    if (state.hardware.gpu.kind === 'unknown') expect(said).toContain('n’a pas pu être lue de façon fiable');
    if (state.hardware.gpu.kind !== 'dedicated') expect(said).not.toContain('mémoire graphique,');
    const picks = await app.ev(
      "[...document.querySelectorAll('[data-testid=model-picks] li')].map((li) => ({ key: li.dataset.testid, model: li.dataset.model, text: li.innerText }))"
    );
    expect(picks.length).toBeLessThanOrEqual(3);
    if (state.picks.recommended) {
      expect(picks[0]).toMatchObject({ key: 'pick-recommended', model: state.picks.recommended });
      expect(picks[0].text).toContain('Recommandé pour votre ordinateur');
      expect(picks[0].text).toMatch(/Go · texte( seul| et images) · sait utiliser des outils · vitesse estimée : (rapide|correcte)/);
      // What is said of its sight is true: the model proposed depends on the computer.
      expect(picks[0].text.includes('texte et images')).toBe(state.catalog.find((m) => m.id === state.picks.recommended).vision);
      // Nothing starts at the first click: the size first.
      await press('[data-testid=pick-recommended] [data-testid^=install-]');
      await until(async () => (await text('[data-testid=pick-recommended]')).includes('à télécharger, il restera'), 'size asked');
      expect((await app.api('/api/local-models')).jobs).toEqual([]);
      await app.mustClick('Annuler', "document.querySelector('[data-testid=pick-recommended]')");
    }
    // Nobody is forced: the whole catalogue and the online services are one click away.
    await press('[data-testid=whole-catalogue]');
    await until(() => app.ev("!!document.querySelector('[data-testid=model-catalogue]')"), 'catalogue');
    const all = await app.ev("new Set([...document.querySelectorAll('[data-testid^=install-]')].map((b) => b.dataset.testid)).size");
    expect(all).toBeGreaterThanOrEqual(state.catalog.length);
    await press('[data-testid=whole-catalogue]');
    expect(await text('[data-testid=onboarding]')).toContain('En ligne');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('a2-propositions-fr');
  });

  it('keeps the language after a restart, and changes it later without one', async () => {
    await press('[data-testid=onboarding-skip]');
    await app.ready();
    const { settings } = await app.api('/api/bootstrap');
    expect(await app.quit()).toBe('clean');
    await app.start();
    await app.ready();
    expect(await lang()).toBe('fr');
    await app.api('/api/settings/appearance', { value: { ...settings.appearance, language: 'en' } });
    await app.send('Page.reload');
    await app.ready();
    await until(async () => (await lang()) === 'en', 'English');
    const nav = await app.ev("document.querySelector('nav').innerText");
    expect(nav).toContain('Library');
    expect(nav).not.toContain('Bibliothèque');
  });
});

describe('first start, on a computer in English', () => {
  const app = new Driver({ env: { OPENLAB_LOCALE: 'en-US' } });
  beforeAll(() => app.start(), 120_000);
  afterAll(() => app.dispose());

  it('is in English from the first screen to the proposals, without a French word', async () => {
    expect(await app.ev("document.querySelector('h1').innerText")).toBe('Protect OpenLab');
    await app.mustClick('Continue without a password');
    await until(() => app.ev(`!!${dialog}`), 'welcome');
    expect(await app.ev(`${dialog}.innerText`)).toContain('What is a model?');
    await app.shot2('a3-explanations-en');
    await app.ev("document.querySelector('[data-testid=onboarding-next]').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=hardware]')?.innerText.includes('Your computer')"), 'hardware');
    const said = await app.ev(`${dialog}.innerText`);
    expect(said).not.toMatch(/\b(votre|ordinateur|modèle|télécharger|vitesse|Aucun)\b/i);
    expect(said).toMatch(/\d(\.\d)? GB/);
    await app.shot2('a4-suggestions-en');
  });
});

describe('first start, on a slow computer', () => {
  const app = new Driver({ env: { OPENLAB_LOCALE: 'fr-FR' } });
  beforeAll(() => app.start(), 120_000);
  afterAll(() => app.dispose());

  it('“Later” closes the welcome for good, even when a state read before the click arrives after it', async () => {
    // The language of the first start is written down, then the state is read again: this second answer is held back.
    await app.ev(`(() => {
      const real = window.fetch;
      let n = 0;
      window.late = 0;
      window.fetch = async (url, ...rest) => {
        const res = await real(url, ...rest);
        if (String(url).endsWith('/api/bootstrap') && n++) {
          await new Promise((r) => setTimeout(r, 2500));
          setTimeout(() => window.late++, 300);
        }
        return res;
      };
      return true;
    })()`);
    await app.welcome();
    expect(await app.ev('window.late')).toBe(0);
    await until(() => app.ev('window.late > 0'), 'the late answer', 10_000);
    expect(await app.ev(`!!${dialog}`)).toBe(false);
    expect((await app.api('/api/bootstrap')).settings.onboarding.done).toBe(true);
  }, 60_000);

  it('a message sent before the state is read goes to the model of the user, once it is', async () => {
    const model = await fakeModel(() => 'Bien reçu.');
    try {
      await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
      const { settings } = await app.api('/api/bootstrap');
      await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
      await app.send('Page.enable');
      await app.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `(() => { const real = window.fetch; window.fetch = async (url, ...rest) => { const res = await real(url, ...rest); if (/api\\/(bootstrap|models)/.test(String(url))) await new Promise((r) => setTimeout(r, 2500)); return res; }; })()`,
      });
      await app.send('Page.reload');
      await app.ready();
      await app.fill('textarea', 'Bonjour');
      await app.ev("document.querySelector('textarea').focus(); true");
      await app.key('Enter');
      await until(() => app.ev("document.body.innerText.includes('Bien reçu.')"), 'the answer', 15_000);
      expect(await app.ev("document.body.innerText.includes('Erreur')")).toBe(false);
    } finally {
      await model.close();
    }
  }, 60_000);
});
