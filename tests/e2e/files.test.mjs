// The files an answer makes, in the real application: joined to the message, opened inside OpenLab, kept, then a new version.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const DOC = '# Bilan des ventes\n\nMars est le **meilleur** mois.\n\n| Mois | Ventes |\n|---|---|\n| Janvier | 1200 |\n| Mars | 1430 |\n';
const file = (name, content) => toolCall('sandbox_file', { name, content }).tool_calls[0];
const all = (...calls) => ({ tool_calls: calls.map((c, index) => ({ ...c, index })) });

describe.skipIf(!binary)('files joined to an answer', () => {
  const app = new Driver();
  let model;
  const rows = () =>
    app.ev(
      "[...[...document.querySelectorAll('[data-testid=made-files]')].at(-1).querySelectorAll('[data-testid=made-file]')].map((x) => x.innerText.replace(/\\s+/g, ' '))"
    );
  const send = async (text) => {
    await app.fill('textarea', text);
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
  };
  const openFile = async (n) => {
    await app.ev(
      `[...document.querySelectorAll('[data-testid=made-files]')].at(-1).querySelectorAll('[data-testid=made-file]')[${n}].querySelector('button').click(); true`
    );
    await until(() => app.ev("!!document.querySelector('dialog[open] [data-testid^=preview]')"), 'preview', 15_000);
  };
  const close = () => app.ev("document.querySelector('dialog[open] [data-close]').click(); true");

  beforeAll(async () => {
    model = await fakeModel((b) => {
      const asked = String(b.messages.filter((m) => m.role === 'user').at(-1).content);
      if (b.messages.at(-1).role === 'tool')
        return /faux/.test(asked)
          ? 'Voici bilan.pptx, prêt à télécharger.'
          : /Corrige/.test(asked)
            ? 'C’est corrigé dans ventes.xlsx.'
            : 'Voici vos quatre fichiers.';
      if (/faux/.test(asked)) return 'Voici le diaporama : [bilan.pptx](sandbox:/mnt/data/bilan.pptx)';
      if (/Corrige/.test(asked)) return all(file('ventes.xlsx', 'Mois;Ventes\nJanvier;1200\nMars;1500\nTotal;=SOMME(B2:B3)'));
      return all(
        file('ventes.csv', 'Mois;Ventes\nJanvier;1200'),
        file('ventes.xlsx', 'Mois;Ventes\nJanvier;1200\nMars;1430\nTotal;=SOMME(B2:B3)'),
        file('bilan.docx', DOC),
        file('bilan.pdf', DOC)
      );
    });
    await app.start();
    await app.welcome();
    await app.size(1500, 1075);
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
    await app.api('/api/projects', { name: 'Boutique' });
    await app.send('Page.reload');
    await app.ready();
  }, 180_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('lists each file with its kind and its size', async () => {
    await send('Fais les quatre fichiers');
    await until(() => app.ev("document.querySelectorAll('[data-testid=made-file]').length === 4"), 'four files', 30_000);
    expect(await rows()).toEqual([
      expect.stringMatching(/ventes\.csv Tableau CSV · \d+ octets/),
      expect.stringMatching(/ventes\.xlsx Excel · \d+ Ko/),
      expect.stringMatching(/bilan\.docx Word · \d+ Ko/),
      expect.stringMatching(/bilan\.pdf PDF · \d+ Ko/),
    ]);
    await until(() => app.ev(SETTLED), 'colours settled', 10_000);
    expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
  }, 60_000);

  it('opens a sheet with its total, a Word page and a PDF that is not blank', async () => {
    await openFile(1);
    expect(await app.ev("document.querySelector('[data-testid=preview-table]').innerText.replace(/\\s+/g, ' ')")).toMatch(/4 Total 2630/);
    expect(await app.ev("document.activeElement.getAttribute('aria-label')")).toBe('Fermer');
    await app.key('ArrowRight', 0, 'ArrowRight');
    await until(() => app.ev("document.querySelector('dialog[open] [data-testid=preview-html]')?.srcdoc.includes('Bilan des ventes')"), 'Word', 10_000);
    expect(await app.ev("document.querySelector('[data-testid=preview-html]').getAttribute('sandbox')")).toBe('');
    await app.key('ArrowRight', 0, 'ArrowRight');
    await until(() => app.ev("document.querySelector('[data-testid=preview-pdf]')?.dataset.pages === '1'"), 'PDF page', 20_000);
    const ink = await app.ev(
      "(() => { const i = document.querySelector('[data-testid=preview-pdf] img'); const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight }); c.getContext('2d').drawImage(i, 0, 0); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, white = 0; for (let k = 0; k < d.length; k += 4) { if (d[k + 3] > 200 && d[k] < 100) n++; if (d[k + 3] > 200 && d[k] > 240) white++; } return { n, white: white / (d.length / 4) }; })()"
    );
    // Dark words on a white page, whatever the theme.
    expect(ink.n).toBeGreaterThan(1500);
    expect(ink.white).toBeGreaterThan(0.8);
    await app.shot('fichier-pdf');
    await close();
  }, 60_000);

  it('is kept in the Library and in a project, and opened there', async () => {
    await app.ev("[...document.querySelectorAll('[data-testid=made-file]')][1].querySelector('[data-testid=sandbox-keep]').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=made-file] select')"), 'projects', 5000);
    await app.ev("document.querySelector('[data-testid=sandbox-keep-library]').click(); true");
    await until(() => app.ev("document.body.innerText.includes('Gardé dans la Bibliothèque')"), 'kept', 5000);
    expect((await app.api('/api/files')).files.map((f) => f.name)).toEqual(['ventes.xlsx']);
  }, 30_000);

  it('a new version goes with the new message; a file that does not exist is said', async () => {
    await send('Corrige mars');
    await until(() => app.ev("document.querySelectorAll('[data-testid=made-files]').length === 2"), 'second list', 30_000);
    expect(await rows()).toEqual([expect.stringMatching(/ventes\.xlsx Excel · \d+ Ko · version 2/)]);
    await openFile(0);
    expect(await app.ev("document.querySelector('[data-testid=preview-table]').innerText.replace(/\\s+/g, ' ')")).toMatch(/4 Total 2700/);
    await close();
    await app.ev("document.querySelectorAll('[data-testid=made-file]')[1].querySelector('button').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=preview-table]')?.innerText.includes('2630')"), 'old version', 10_000);
    await close();
    await send('Fais un faux diaporama');
    await until(() => app.ev("document.querySelector('[data-testid=truth-box]')?.innerText.includes('n’existe pas dans OpenLab')"), 'warning', 30_000);
  }, 90_000);
});
