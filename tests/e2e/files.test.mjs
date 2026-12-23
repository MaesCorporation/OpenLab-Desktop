// The files an answer makes, in the real application: joined to the message, opened inside OpenLab, kept, then a new version.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const DOC = '# Bilan des ventes\n\nMars est le **meilleur** mois.\n\n| Mois | Ventes |\n|---|---|\n| Janvier | 1200 |\n| Mars | 1430 |\n';
const file = (name, content) => toolCall('sandbox_file', { name, content }).tool_calls[0];
const all = (...calls) => ({ tool_calls: calls.map((c, index) => ({ ...c, index })) });

/** One program, with the libraries of OpenLab, makes a real file of each kind; `film` is a video recorded by the page. */
const KINDS = (film) => `
import base64, json, math, struct, tarfile, wave, zipfile
from pptx import Presentation
from pptx.util import Inches
from docx import Document
from openpyxl import Workbook
from fpdf import FPDF
from PIL import Image, ImageDraw
i = Image.new('RGB', (640, 300), 'white'); d = ImageDraw.Draw(i); d.line([(40, 260), (220, 200), (420, 130), (600, 40)], fill=(31, 111, 84), width=8); i.save('courbe.png')
p = Presentation()
s = p.slides.add_slide(p.slide_layouts[0]); s.shapes.title.text = 'Budget de la boulangerie'; s.placeholders[1].text = '12 mois'
s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'À retenir'; s.placeholders[1].text = 'Total : 4 775,14 €'
s = p.slides.add_slide(p.slide_layouts[5]); s.shapes.title.text = 'Courbe'; s.shapes.add_picture('courbe.png', Inches(1), Inches(2), width=Inches(7))
p.save('diaporama.pptx')
w = Document(); w.add_heading('Bilan', 0); w.add_paragraph('Total : 4 775,14 €'); w.save('bilan.docx')
b = Workbook(); b.active.append(['Mois', 'Budget']); b.active.append([1, 300]); b.save('budget.xlsx')
f = FPDF(); f.add_page(); f.set_font('Helvetica', size=16); f.cell(0, 10, 'Total 4775.14'); f.output('bilan.pdf')
open('budget.csv', 'w').write('mois;budget\\n1;300\\n2;315\\n')
open('calcul.py', 'w').write('def total(n):\\n    return sum(300 * 1.05 ** i for i in range(n))  # euros\\n')
json.dump({'total': 4775.14}, open('donnees.json', 'w'))
open('page.html', 'w').write('<h1>Bonjour</h1><script>document.title = "RUN"</script>')
open('notes.md', 'w').write('# Notes\\n\\n- une\\n')
a = wave.open('bip.wav', 'w'); a.setparams((1, 2, 8000, 0, 'NONE', '')); a.writeframes(b''.join(struct.pack('<h', int(9000 * math.sin(k / 3))) for k in range(8000))); a.close()
open('film.webm', 'wb').write(base64.b64decode('${film}'))
z = zipfile.ZipFile('dossier.zip', 'w'); z.write('calcul.py'); z.write('courbe.png'); z.close()
t = tarfile.open('sauvegarde.tar.gz', 'w:gz'); t.add('calcul.py', 'archive/calcul.py'); t.close()
open('inconnu.xyz', 'wb').write(bytes(range(256)) * 4)
`;
/** A short video, drawn and recorded in the page: it stops once pictures are really in it, however busy the computer is. */
const RECORD = `new Promise((done, failed) => {
  const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }); const x = c.getContext('2d'); let n = 0; let size = 0;
  const stream = c.captureStream(0); const track = stream.getVideoTracks()[0];
  const draw = setInterval(() => { x.fillStyle = 'white'; x.fillRect(0, 0, 320, 180); x.fillStyle = 'green'; x.fillRect((n += 12) % 320, 70, 40, 40); track.requestFrame(); }, 40);
  const r = new MediaRecorder(stream, { mimeType: 'video/webm' }); const parts = [];
  r.ondataavailable = (e) => { parts.push(e.data); size += e.data.size; if (size > 1500 && r.state === 'recording') r.stop(); };
  r.onstop = async () => { clearInterval(draw); const b = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (const v of b) s += String.fromCharCode(v); done(btoa(s)); };
  r.onerror = failed; r.start(200); setTimeout(() => r.state === 'recording' && r.stop(), 20000);
})`;

describe.skipIf(!binary)('files joined to an answer', () => {
  const app = new Driver();
  let model;
  let film = '';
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
            : /chaque sorte/.test(asked)
              ? 'Tout est là, joint à ce message.'
              : 'Voici vos quatre fichiers.';
      if (/chaque sorte/.test(asked)) return toolCall('sandbox_run', { language: 'python', code: KINDS(film), why: 'Crée un fichier de chaque sorte' });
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
    expect(await app.ev("document.querySelector('[data-testid=preview-html]').getAttribute('sandbox')")).toBe('allow-same-origin'); // no script, whatever the document holds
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
    // Every file is there, the kept one only once.
    expect((await app.api('/api/files')).files.map((f) => f.name).sort()).toEqual(['bilan.docx', 'bilan.pdf', 'ventes.csv', 'ventes.xlsx']);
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

  it('every kind of file has its own logo in the message, and opens here without ever being run', async () => {
    film = await app.ev(RECORD);
    expect(film.length).toBeGreaterThan(500);
    const before = await app.ev("document.querySelectorAll('[data-testid=made-files]').length");
    await send('Fais un fichier de chaque sorte');
    await until(() => app.ev(`document.querySelectorAll('[data-testid=made-files]').length === ${before + 1}`), 'the files', 90_000);
    const logos = await app.ev(
      "Object.fromEntries([...[...document.querySelectorAll('[data-testid=made-files]')].at(-1).querySelectorAll('[data-testid=made-file]')].map((x) => [x.querySelector('.truncate').innerText, x.querySelector('[data-testid=file-logo]').dataset.family]))"
    );
    expect(logos).toEqual({
      'courbe.png': 'image',
      'diaporama.pptx': 'slides',
      'bilan.docx': 'word',
      'budget.xlsx': 'sheet',
      'bilan.pdf': 'pdf',
      'budget.csv': 'sheet',
      'calcul.py': 'code',
      'donnees.json': 'data',
      'page.html': 'web',
      'notes.md': 'text',
      'bip.wav': 'sound',
      'film.webm': 'film',
      'dossier.zip': 'archive',
      'sauvegarde.tar.gz': 'archive',
      'inconnu.xyz': 'other',
    });
    // The picture is in the message itself.
    await until(() => app.ev("[...document.querySelectorAll('[data-testid=made-files]')].at(-1).querySelector('[data-testid=made-picture] img')?.naturalWidth === 640"), 'picture', 10_000);
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000);
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
    await app.ev("[...document.querySelectorAll('[data-testid=made-files]')].at(-1).scrollIntoView({ block: 'end' }); true");
    await app.shot2('fichiers-toutes-sortes');
    const seen = async (name, what, sure) => {
      await openFile(Object.keys(logos).indexOf(name));
      await until(() => app.ev(`(() => { const p = document.querySelector('dialog[open] [data-testid=${what}]'); return Boolean(p) && (${sure}); })()`), `${name} open`, 20_000);
      await app.shot(`fichier-ouvert-${name.split('.').pop()}`);
      await close();
    };
    await seen('diaporama.pptx', 'preview-slides', "p.dataset.slides === '3' && p.innerText.includes('4 775,14 €') && p.querySelector('img').naturalWidth === 640");
    await seen('bilan.docx', 'preview-html', "p.srcdoc.includes('Bilan')");
    await seen('budget.xlsx', 'preview-table', "p.innerText.includes('300')");
    await seen('budget.csv', 'preview-table', "p.innerText.includes('315')");
    await seen('bilan.pdf', 'preview-pdf', "p.dataset.pages === '1'");
    await seen('calcul.py', 'preview-code', "p.querySelector('.hljs-keyword')?.innerText === 'def'");
    await seen('donnees.json', 'preview-code', "Boolean(p.querySelector('.hljs-number'))");
    // Its words are shown, its script never runs.
    await openFile(Object.keys(logos).indexOf('page.html'));
    await until(() => app.ev("document.querySelector('dialog[open] [data-testid=preview-page]')?.srcdoc.includes('Bonjour')"), 'page.html open', 20_000);
    expect(await app.ev("document.querySelector('[data-testid=preview-page]').getAttribute('sandbox')")).toBe('');
    await app.ev("[...document.querySelectorAll('dialog[open] button')].find((b) => b.innerText === 'Source').click(); true");
    await until(() => app.ev("(() => { const p = document.querySelector('dialog[open] [data-testid=preview-code]'); return p?.innerText.includes('<script>') && !p.querySelector('script') && document.title !== 'RUN'; })()"), 'its source', 10_000);
    await close();
    await seen('notes.md', 'preview-text', "p.querySelector('h1')?.innerText === 'Notes'");
    await seen('courbe.png', 'preview-image', 'p.naturalWidth === 640');
    await seen('bip.wav', 'preview-sound', 'p.duration === 1');
    await seen('film.webm', 'preview-film', 'p.videoWidth === 320 && p.readyState >= 2');
    await seen('dossier.zip', 'preview-list', "p.innerText.includes('courbe.png')");
    await seen('sauvegarde.tar.gz', 'preview-list', "p.innerText.includes('archive/calcul.py')");
    await seen('inconnu.xyz', 'preview-none', "p.innerText.includes('Téléchargez-le')");
  }, 240_000);
});
