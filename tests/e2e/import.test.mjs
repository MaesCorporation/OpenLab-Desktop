// Moving in from ChatGPT and Claude, with the mouse, in the packaged app. The exports are made by hand.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatgpt, claude, cut, more, recipes, trip } from '../imports/fixtures.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

describe.skipIf(!binary)('import', () => {
  const app = new Driver();
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`), sel, 15_000);
  const has = (sel, ms) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel, ms || 15_000);
  const give = (bytes, name) =>
    app.ev(`(() => { const i = document.querySelector('[data-testid=import-file]'); const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'), (c) => c.charCodeAt(0))], ${JSON.stringify(name)})); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000); // they fade from one theme to the other
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };
  const boot = () => app.api('/api/bootstrap');

  beforeAll(async () => {
    await app.start();
    await app.welcome();
    await app.size(1280, 900);
  }, 120_000);
  afterAll(() => app.dispose());

  it('says how to get the export, and explains a damaged one', async () => {
    await app.mustClick('Projets', "document.querySelector('aside nav')");
    await app.mustClick('Venir de ChatGPT ou Claude');
    await has('[data-testid=import-chats]');
    expect(await one('[data-testid=import-chats]')).toContain('Aucun mot de passe');
    await audit();
    await app.shot2('import-guide');
    await give(cut(await chatgpt()), 'export.zip');
    await until(async () => (await one('[data-testid=import-chats] [role=alert]')).includes('abîmée ou incomplète'), 'damaged');
    await app.shot2('import-zip-abime');
  });

  it('shows a ChatGPT export before writing, then brings it in', async () => {
    await give(await chatgpt(), 'chatgpt.zip');
    await has('[data-testid=import-preview]');
    expect(await one('[data-testid=import-left-out]')).toContain('absentes de l’export');
    expect((await boot()).conversations).toEqual([]);
    await app.fill('[data-testid=import-project] input:not([type=checkbox])', 'Cuisine');
    await audit();
    await app.shot2('import-chatgpt-apercu');
    await press('[data-testid=import-run]');
    await has('[data-testid=import-done]');
    expect(await one('[data-testid=import-done]')).toContain('2 discussions, 1 projet, 2 pièces jointes');
    await audit();
    await app.mustClick('Voir mes discussions');
    await app.mustClick('Recette de gâteau', "document.querySelector('[data-testid=recents]')");
    await until(() => app.seen('Prenez de la compote.'), 'chat');
    expect(await one('[data-testid=imported-from]')).toContain('ChatGPT');
    await audit();
    await app.shot2('import-chatgpt-discussion');
  });

  it('a newer export only adds what is new', async () => {
    await app.ev("window.dispatchEvent(new Event('openlab:import-chats')); true");
    await give(await chatgpt([recipes(more), trip]), 'chatgpt-2.zip');
    await has('[data-testid=import-preview]');
    expect(await one('[data-testid=import-count]')).toBe('1 choisie sur 2');
    expect(await one('[data-testid=import-preview]')).toContain('déjà là');
    await app.shot2('import-sans-doublon');
    await press('[data-testid=import-run]');
    await until(async () => (await one('[data-testid=import-done]')).includes('1 complétée'), 'completed');
    expect((await boot()).conversations).toHaveLength(2);
  });

  it('makes a Claude project again, and its memories wait for a yes', async () => {
    await give(await claude(), 'claude.zip');
    await has('[data-testid=import-preview]');
    expect(await one('[data-testid=import-project]')).toContain('programme.md');
    await app.mustClick('Enseigne les mathématiques');
    await audit();
    await app.shot2('import-claude-apercu');
    await press('[data-testid=import-run]');
    await until(async () => (await one('[data-testid=import-done]')).includes('1 souvenir à valider'), 'done');
    const b = await boot();
    expect(b.projects.map((p) => p.name).sort()).toEqual(['Cours de maths', 'Cuisine']);
    expect(b.memoryProposed).toBe(1);
  });

  it('an import is taken away in one gesture', async () => {
    await has('[data-testid=import-history] li');
    await app.mustClick('Supprimer cet import');
    await app.shot2('import-suppression');
    await app.ev("[...document.querySelectorAll('[role=alertdialog] button')].at(-1).click(); true");
    await until(async () => (await boot()).projects.length === 1, 'removed');
    await until(async () => (await one('[data-testid=import-history]')).includes('Supprimé le'), 'history');
    expect((await boot()).memoryProposed).toBe(0);
    expect(app.errors).toEqual([]);
  });

  it('speaks English, and fits a narrow window', async () => {
    const { appearance } = (await boot()).settings;
    await app.api('/api/settings/appearance', { value: { ...appearance, language: 'en' } });
    await app.send('Page.reload');
    await app.ready();
    await app.ev("window.dispatchEvent(new Event('openlab:import-chats')); true");
    await has('[data-testid=import-chats]');
    await give(await chatgpt(), 'chatgpt.zip');
    await has('[data-testid=import-preview]');
    expect(await one('[data-testid=import-chats]')).not.toMatch(/Rien|Choisir|Décocher|pièce/);
    await app.size(760, 900);
    await until(async () => (await app.overflow()) === 0, 'no overflow', 5000);
  });
});
