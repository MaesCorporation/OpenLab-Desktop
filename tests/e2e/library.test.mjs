// A file joined to a message, in the real application: given to the model, opened, changed, its versions, found again in
// the Library by its words, kept in a project. A video in an old format is converted in the box, then looked at.
import fs from 'node:fs';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeFile } from '../../server/files/write.mjs';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const film = fs.readFileSync(new URL('../files/fixtures/film.avi', import.meta.url));

describe.skipIf(!binary)('files that come in', () => {
  const app = new Driver();
  let model;
  const q = (id) => `document.querySelector('dialog[open] [data-testid=${id}]')`;
  const press = async (id) => {
    await until(() => app.ev(`${q(id)} && !${q(id)}.disabled`), id, 15_000);
    await app.ev(`${q(id)}.click(); true`);
  };
  const type = (el, text) =>
    app.ev(
      `(() => { const i = ${el}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(text)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`
    );
  const give = (files) =>
    app.ev(
      `(() => { const i = document.querySelector('input[type=file]'); const d = new DataTransfer(); for (const [n, b] of ${JSON.stringify(files.map(([n, b]) => [n, Buffer.from(b).toString('base64')]))}) d.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n)); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`
    );
  const open = async (n) => {
    await app.ev(`document.querySelectorAll('[data-testid=message-attachments] button')[${n}].click(); true`);
    await until(() => app.ev("!!document.querySelector('dialog[open] [data-testid^=preview]')"), 'the file', 20_000);
  };
  const close = async () => {
    await app.ev("document.querySelector('dialog[open] [data-close]').click(); true");
    await until(() => app.ev("!document.querySelector('dialog[open]')"), 'closed', 5000);
  };
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000);
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };

  beforeAll(async () => {
    model = await fakeModel(() => 'Tout est lu.');
    await app.start();
    await app.welcome();
    await app.size(1500, 1000);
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
    await app.api('/api/projects', { name: 'Atelier' });
    await app.send('Page.reload');
    await app.ready();
  }, 180_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('gives the words of the files and the pictures of an old video to the model', async () => {
    const zip = new JSZip().file('notes/prix.csv', 'objet;prix\nvélo;120').file('notes/lisez-moi.txt', 'Bonjour');
    await give([
      ['ventes.xlsx', (await makeFile('ventes.xlsx', 'Mois;Ventes\nJanvier;1200\nMars;1430\nTotal;=SOMME(B2:B3)')).data],
      ['lettre.docx', (await makeFile('lettre.docx', '# Réparation\n\nLe **vélo** d’Élodie est prêt. Le vélo de Karim attend une roue.')).data],
      ['dossier.zip', await zip.generateAsync({ type: 'nodebuffer' })],
      ['vacances.avi', film],
    ]);
    await until(
      () => app.ev("document.body.innerText.includes('vacances.webm') && !document.querySelector('[data-testid=attachment-status]')"),
      'the files read',
      90_000
    );
    await app.fill('textarea', 'Que contiennent ces fichiers ?');
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
    await until(() => app.ev("[...document.querySelectorAll('.prose-chat')].some((x) => x.innerText.includes('Tout est lu.'))"), 'answer', 60_000);
    const { content } = model.seen[0].messages.findLast((m) => m.role === 'user');
    const words = content.find((p) => p.type === 'text').text;
    expect(words).toContain('2630');
    expect(words).toContain('vélo');
    expect(words).toContain('notes/prix.csv');
    expect(content.filter((p) => p.type === 'image_url').length).toBeGreaterThanOrEqual(2);
  }, 180_000);

  it('a cell is changed: a new version, compared with the first one, which comes back', async () => {
    await open(0);
    await audit();
    await press('file-edit');
    await app.ev(
      "[...document.querySelectorAll('dialog[open] [role=gridcell]')].find((c) => c.innerText === '1430').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true"
    );
    await until(() => app.ev(`${q('cell-name')}?.innerText === 'B3'`), 'the cell', 5000);
    await app.ev(
      "document.querySelector('dialog[open] [role=gridcell][aria-selected=true]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true"
    );
    await until(() => app.ev(`!!${q('cell-input')}`), 'the field', 5000);
    await type(q('cell-input'), '1800');
    await app.key('Enter');
    await until(() => app.ev(`${q('preview-table')}.innerText.replace(/\\s+/g, ' ').includes('Total 3000')`), 'the new total', 10_000);
    await audit();
    await press('file-save');
    await until(() => app.ev(`${q('file-line')}?.innerText.includes('version 2')`), 'version 2', 15_000);
    await press('file-history');
    await until(() => app.ev(`!!${q('version-diff')}`), 'versions', 10_000);
    await press('version-diff');
    await until(() => app.ev(`${q('diff-lines')}?.innerText.includes('1800')`), 'what changed', 10_000);
    await audit();
    await app.shot2('fichier-versions');
    await press('version-restore');
    await until(
      () => app.ev(`${q('file-line')}?.innerText.includes('version 3') && ${q('preview-table')}?.innerText.includes('2630')`),
      'the first one is back',
      15_000
    );
    await close();
  }, 120_000);

  it('looks for words in a document, and opens what an archive holds', async () => {
    await open(1);
    await until(() => app.ev(`!!${q('doc-search')}`), 'search', 5000);
    await type("document.querySelector('dialog[open] [data-testid=doc-search] input')", 'velo');
    await until(() => app.ev(`${q('doc-hits')}?.innerText === '1 / 2'`), 'two places', 10_000);
    await audit();
    await close();
    await open(2);
    await app.ev("document.querySelector('dialog[open] [data-testid=archive-entry]').click(); true");
    await until(() => app.ev(`${q('preview-table')}?.innerText.includes('120')`), 'the table inside', 10_000);
    await close();
    await open(3);
    await until(() => app.ev(`${q('preview-film')}?.videoWidth === 160`), 'the video', 15_000);
    await press('file-given');
    await until(() => app.ev(`!!${q('given')}`), 'what the model was given', 5000);
    await audit();
    await close();
  }, 120_000);

  it('the Library finds it by its words, shows where it comes from, and puts it in a project', async () => {
    await app.mustClick('Bibliothèque');
    await until(() => app.ev("document.querySelectorAll('[data-testid=library-file]').length === 4"), 'four files', 15_000);
    await audit();
    await type("document.querySelector('[data-testid=artifacts] input')", 'karim');
    await until(
      () =>
        app.ev(
          "document.querySelectorAll('[data-testid=library-file]').length === 1 && document.querySelector('[data-testid=file-snippet]')?.innerText.includes('Karim')"
        ),
      'the letter',
      15_000
    );
    await app.shot2('bibliotheque-recherche');
    const { files } = await app.api('/api/files?q=karim');
    expect(files).toMatchObject([{ name: 'lettre.docx', origin: { kind: 'joined' } }]);
    const { projects } = await app.api('/api/projects');
    await app.api(`/api/files/${files[0].id}/keep`, { projectId: projects[0].id });
    await until(async () => (await app.api('/api/projects')).projects[0].documents.some((d) => d.filename === 'lettre.docx'), 'in the project', 10_000);
  }, 90_000);
});
