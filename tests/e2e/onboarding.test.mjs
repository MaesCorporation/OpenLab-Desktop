// The very first start of the packaged app: the language, what a model is, and three models chosen for this computer.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
      expect(picks[0].text).toMatch(/Go · texte seul · sait utiliser des outils · vitesse estimée : (rapide|correcte)/);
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
    await app.ev('location.reload(); true').catch(() => {});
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
