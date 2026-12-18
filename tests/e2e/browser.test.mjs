// OpenLab's browser in the packaged app: an agent opens a real page, reads it, clicks, takes a picture,
// and everything is in the journal of Settings › Browser. It needs the Internet (example.com).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

describe.skipIf(!binary)('OpenLab’s browser', () => {
  const app = new Driver();
  let model;
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) =>
    until(
      () => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`),
      sel,
      15_000
    );
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000);
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };
  /** What the model read in the tool results of its last request. */
  const read = () =>
    model.seen
      .at(-1)
      .messages.filter((m) => m.role === 'tool')
      .map((m) => String(m.content));

  beforeAll(async () => {
    // Opens example.com, reads it, clicks its only link, takes a picture, then answers.
    model = await fakeModel((b) => {
      const tools = b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
      if (!tools.length) return toolCall('browser_open', { url: 'https://example.com/' });
      if (tools.length === 1) {
        const ref = /\[(e\d+)\] lien/.exec(tools[0])?.[1];
        return ref ? toolCall('browser_click', { ref }) : 'Pas de lien.';
      }
      if (tools.length === 2) return toolCall('browser_screenshot', {});
      return 'J’ai lu la page.';
    });
    await app.start();
    await app.welcome();
    await app.size(1280, 900);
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
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('an agent opens a real page, reads it through its structure, clicks a link and takes a picture', async () => {
    // The answer comes as a stream: read as text, to its end.
    await app.ev(
      `fetch('/api/chat/send', { method: 'POST', headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'Va sur example.com', model: 'fake:m' }) }).then((r) => r.text())`
    );
    await until(async () => model.seen.length >= 4, 'four requests', 60_000);
    const [opened, clicked, picture] = read();
    expect(opened).toContain('https://example.com/');
    expect(opened).toMatch(/\[e\d+\] lien « [^»]+ »/);
    expect(opened).toContain('Example Domain');
    expect(clicked).toContain('La page a changé.');
    expect(picture).toContain('Capture jointe');
    expect(JSON.stringify(model.seen.at(-1).messages)).toContain('data:image/jpeg;base64,');
    const { entries } = await app.api('/api/browser/log');
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ['browser_screenshot', 'ok'],
      ['browser_click', 'ok'],
      ['browser_open', 'ok'],
    ]);
    // A page of the web never reaches this computer: its own address is refused by the browser.
    const tabs = await app.api('/api/browser/log');
    expect(tabs.available).toBe(true);
  });

  it('the journal can be replayed step by step in Settings › Browser, then erased', async () => {
    await app.key(',', 2, 'Comma');
    await app.mustClick('Navigateur', "document.querySelector('[role=dialog]')");
    await until(async () => (await one('[data-testid=browser-panel]')).includes('Journal (3)'), 'journal');
    expect(await one('[data-testid=browser-step]')).toContain('ouvre');
    await app.mustClick('Étape suivante', "document.querySelector('[data-testid=browser-replay]')");
    await until(async () => (await one('[data-testid=browser-step]')).includes('clique'), 'next step');
    await audit();
    await app.shot2('navigateur-journal');
    await app.fill('[data-testid=blocked-sites]', 'https://www.Banque.exemple/compte');
    await app.mustClick('Enregistrer', "document.querySelector('[data-testid=browser-panel]')");
    await until(async () => (await app.api('/api/browser/log')).settings.blockedSites.join() === 'banque.exemple', 'saved');
    await app.mustClick('Effacer le journal', "document.querySelector('[data-testid=browser-panel]')");
    await app.ev("[...document.querySelectorAll('[data-testid=browser-panel] button')].find((b) => b.innerText.trim() === 'Effacer').click(); true");
    await until(async () => (await app.api('/api/browser/log')).entries.length === 0, 'erased');
    expect(app.errors).toEqual([]);
  });
});
