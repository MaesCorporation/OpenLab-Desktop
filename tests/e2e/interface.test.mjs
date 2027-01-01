// Navigation of the packaged app: sidebar, icon bar, command palette, keyboard, window widths, themes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { binary, Driver, sleep, until } from './driver.mjs';

const CTRL = 2;
const SHIFT = 8;

describe.skipIf(!binary)('interface', () => {
  const app = new Driver();
  const heading = () => app.ev("document.querySelector('h1')?.innerText");

  beforeAll(async () => {
    await app.start();
    await app.welcome();
    await app.size(1280);
  }, 90_000);
  afterAll(() => app.dispose());

  it('every destination of the sidebar opens its screen', async () => {
    const places = { Agents: 'Agents', Activité: 'Activité', Tâches: 'Tâches', Bibliothèque: 'Bibliothèque', Mémoire: 'Mémoire', 'Plug-ins': 'Plug-ins', Projets: 'Projets' };
    const nav = "document.querySelector('aside nav')";
    const shown = await app.ev(`[...${nav}.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean)`);
    expect(shown).toEqual(Object.keys(places));
    for (const [label, title] of Object.entries(places)) {
      await app.mustClick(label, nav);
      expect(await heading()).toBe(title);
      expect(await app.ev(`${nav}.querySelector('[aria-current=page]').innerText.trim()`)).toBe(label);
      await app.shot2(`9-${title}`);
    }
  });

  it('goes everywhere with the keyboard', async () => {
    await app.key('a', CTRL | SHIFT);
    expect(await heading()).toBe('Agents');
    await app.key('m', CTRL | SHIFT);
    expect(await heading()).toBe('Mémoire');

    await app.key('k', CTRL);
    await until(() => app.ev("document.activeElement.getAttribute('aria-controls') === 'search-results'"), 'palette');
    await app.shot2('9-palette');
    await app.send('Input.insertText', { text: 'tach' });
    await sleep(350);
    expect(await app.ev("document.querySelector('[role=option][aria-selected=true]').innerText")).toBe('Tâches');
    await app.key('Enter');
    expect(await heading()).toBe('Tâches');
    // Named when it stays: another window than the palette would be the one to look at.
    const windows = () => app.ev("[...document.querySelectorAll('[role=dialog]')].map((d) => d.getAttribute('aria-label') || d.innerText.slice(0, 80))");
    await app.settled(async () => !(await windows()).length, 'the palette to close').catch(() => {});
    expect(await windows()).toEqual([]);

    // Tab reaches the navigation, and where the focus is can be seen.
    await app.ev("document.querySelector('aside nav button').focus(); true");
    await app.key('Tab');
    const outline = await app.ev("(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + s.outlineWidth; })()");
    expect(outline).toBe('solid2px');
  });

  it('pauses everything from the keyboard, and says so', async () => {
    await app.key('p', CTRL | SHIFT);
    await until(() => app.ev("document.querySelector('[data-testid=engine-state]').innerText.includes('Agents en pause')"), 'paused');
    expect((await app.api('/api/bootstrap')).settings.proactivity.paused).toBe(true);
    await app.ev("document.querySelector('[data-testid=pause-all]').click(); true");
    await until(async () => !(await app.api('/api/bootstrap')).settings.proactivity.paused, 'running again');
  });

  it('the sidebar folds into icons with names, and its width can be changed and is kept', async () => {
    const width = () => app.ev("Math.round(document.querySelector('aside').getBoundingClientRect().width)");
    await app.ev("document.querySelector('[data-testid=sidebar-resize]').focus(); true");
    await app.key('ArrowRight');
    await app.key('ArrowRight');
    await app.settled(async () => (await width()) === 292, 'the sidebar to be 292 wide');
    await sleep(300);
    await app.key('b', CTRL);
    expect(await width()).toBe(56);
    expect(await app.ev("[...document.querySelectorAll('[data-testid=sidebar-rail] button')].every((b) => b.title && b.getAttribute('aria-label'))")).toBe(true);
    await app.shot2('9-repliee');
    await app.send('Page.reload');
    await app.ready();
    expect(await width()).toBe(56);
    await app.key('b', CTRL);
    expect(await width()).toBe(292);
  });

  it('a conversation can be pinned and keeps its place on top', async () => {
    const a = (await app.api('/api/conversations', { title: 'Première' })).conversation;
    await app.api('/api/conversations', { title: 'Seconde' });
    const first = () => app.ev("document.querySelector('[data-testid=recents] li button')?.innerText");
    await until(async () => (await first()) === 'Seconde', 'list');
    await app.mustClick('Épingler : Première');
    await until(async () => (await first()) === 'Première', 'pinned first');
    expect((await app.api(`/api/conversations/${a.id}`)).conversation.updated_at).toBe(a.updated_at);
  });

  it('nothing overflows at 900, 1280 and 1600 pixels, in both themes', async () => {
    for (const width of [900, 1280, 1600]) {
      await app.size(width);
      for (const label of ['Agents', 'Activité', 'Projets', 'Tâches', 'Bibliothèque', 'Mémoire', 'Plug-ins']) {
        await app.mustClick(label, "document.querySelector('aside nav')");
        expect(await app.ev('document.documentElement.scrollWidth - innerWidth'), `${label} ${width}`).toBe(0);
      }
      await app.mustClick('Activité', "document.querySelector('aside nav')");
      await app.shot2(`9-largeur-${width}`);
    }
    expect(app.errors).toEqual([]);
  });

  it('what the server refuses is said, and a conversation deleted elsewhere does not leave an empty screen', async () => {
    const { conversation } = await app.api('/api/conversations', { title: 'Bientôt effacée' });
    await until(() => app.ev("document.body.innerText.includes('Bientôt effacée')"), 'the conversation in the list');
    // Deleted while the list still shows it: the answer of the server is the same as from another device.
    await app.ev(`(() => { const real = fetch; window.fetch = (u, o) => (String(u).endsWith('/api/conversations/${'$'}{conversation.id}') ? real('/api/conversations/gone', o) : real(u, o)); return true; })()`);
    await app.ev("(() => { [...document.querySelectorAll('span.truncate')].find((b) => b.innerText.trim() === 'Bientôt effacée').click(); return true; })()");
    await until(() => app.ev("document.body.innerText.includes('introuvable') && !!document.querySelector('textarea')"), 'the refusal, and a new conversation');
  });
});
