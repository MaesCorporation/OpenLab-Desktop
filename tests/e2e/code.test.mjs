// The preview of Code, in the packaged app: the window has rules of its own, that a browser does not have.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

describe.skipIf(!binary)('code', () => {
  const app = new Driver();
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-e2e-code-')));
  // A site that is not the preview: a visit would carry what the page knows.
  const visits = [];
  const site = http.createServer((req, res) => (visits.push(req.url), res.end()));
  let model;

  beforeAll(async () => {
    await new Promise((r) => site.listen(0, '127.0.0.1', r));
    // Each page says that it is shown; the second one then tries to leave for a site.
    fs.writeFileSync(path.join(folder, 'index.html'), '<h1>Accueil</h1><script>parent.postMessage("accueil", "*"); setTimeout(() => (location.href = "suite.html"), 300)</script>');
    fs.writeFileSync(path.join(folder, 'suite.html'), `<h1>Suite</h1><script>parent.postMessage("suite", "*"); location.href = "http://127.0.0.1:${site.address().port}/?secret=1"</script>`);
    model = await fakeModel(() => 'Bonjour.');
    await app.start();
    await app.welcome();
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.ev(`localStorage.setItem('openlab.folders', ${JSON.stringify(JSON.stringify([folder]))}); true`);
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    site.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it('shows the page of the folder, follows its links, and never lets it out to a site', async () => {
    await app.ev("window.shown = []; addEventListener('message', (e) => typeof e.data === 'string' && window.shown.push(e.data)); true");
    await app.mustClick('Code');
    await app.mustClick('Projet ou dossier');
    await app.mustClick(path.basename(folder));
    await app.mustClick('Lecture et écriture');
    await app.fill('textarea', 'Salut');
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
    await until(() => app.ev("window.shown.includes('suite')"), 'the preview', 30_000).catch(async (e) => {
      throw new Error(`${e.message}: ${await app.ev('JSON.stringify(window.shown)')}`, { cause: e });
    });
    await sleep(1500);
    expect(visits).toEqual([]);
  }, 60_000);

  it('Chat and Code are two places: each has its home, its list, and finds again what was open in it', async () => {
    const see = () =>
      app.ev(`(() => ({
        code: document.querySelector('[data-testid=mode-code]').getAttribute('aria-pressed') === 'true',
        home: document.querySelector('main h1, h1')?.innerText || '',
        tiles: !!document.querySelector('[data-testid=code-tiles]'),
        list: document.querySelector('[data-testid=recents]').innerText,
        groups: [...document.querySelectorAll('[data-testid=folder-group] h3')].map((h) => h.innerText),
        agents: !!document.querySelector('[data-testid=new-agent]'),
        projects: !!document.querySelector('[data-testid=sidebar-projects]'),
        typed: document.querySelector('textarea')?.value,
        open: document.querySelector('[data-testid=recents] [aria-current=page]')?.innerText || '',
      }))()`);
    const go = (m) => app.ev(`document.querySelector('[data-testid=mode-${m}]').click(); true`);
    const say = async (text) => {
      await app.fill('textarea', text);
      await app.ev("document.querySelector('textarea').focus(); true");
      await app.key('Enter');
    };
    // The session of the test before, under the name of its folder. What belongs to the agents stays in Chat.
    const session = await until(async () => ((x) => x.groups.length && x.open && x)(await see()), 'the session in the list');
    expect(session).toMatchObject({ code: true, groups: [path.basename(folder)], agents: false, projects: true });

    // From an open session, Chat leads to its own home, without the session.
    await go('chat');
    const chat = await until(async () => ((x) => !x.code && x.home && x)(await see()), 'the home of Chat');
    expect(chat).toMatchObject({ tiles: false, groups: [], agents: true, projects: true, open: '' });
    expect(chat.list).not.toContain(session.open);
    await say('Une question de Chat');
    const talk = await until(async () => ((x) => x.open && x)(await see()), 'the conversation of Chat');

    // Each side finds again what was open in it.
    await go('code');
    const back = await until(async () => ((x) => x.code && x.open && x)(await see()), 'the session again');
    expect(back.open).toBe(session.open);
    expect(back.list).not.toContain(talk.open);
    await go('chat');
    expect((await until(async () => ((x) => !x.code && x.open && x)(await see()), 'the conversation again')).open).toBe(talk.open);

    // From another screen, the button of the side already chosen leads back to it.
    await app.mustClick('Plug-ins');
    await until(() => app.ev("!document.querySelector('textarea') || !document.querySelector('[data-testid=recents] [aria-current=page]')"), 'the plug-ins');
    await go('chat');
    await until(async () => (await see()).open === talk.open, 'the conversation from the plug-ins');

    // A new session in a folder already used: the home of Code, and the folder is asked for again.
    await go('code');
    await until(async () => (await see()).code, 'Code');
    await app.ev("document.querySelector('[data-testid=folder-group] button').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=folder-card]')?.innerText || ''").then((x) => x.includes(path.basename(folder))), 'the question about the folder');
    expect(await see()).toMatchObject({ code: true, tiles: true, open: '' });
  }, 90_000);

  it('what a session made in a folder is found again in the Library, and opens its session', async () => {
    fs.writeFileSync(path.join(folder, 'index.html'), '<title>Salles du club</title><h1>Salles</h1>');
    await app.mustClick('Bibliothèque');
    const card = () => app.ev("document.querySelector('[data-testid=library-made]')?.innerText || ''");
    await until(async () => (await card()).includes('Salles du club'), 'the site in the Library');
    expect(await card()).toContain(path.basename(folder));
    expect(await app.ev("document.querySelector('[data-testid=artifacts]').innerText")).not.toContain('Rien pour le moment');
    await app.shot2('bibliotheque-code');
    await app.ev("document.querySelector('[data-testid=library-made] li button').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=mode-code]').getAttribute('aria-pressed') === 'true' && !!document.querySelector('[data-testid=recents] [aria-current=page]')"), 'its session');
  }, 60_000);
});
