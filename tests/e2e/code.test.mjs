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
});
