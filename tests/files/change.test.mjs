// Office files opened, changed and turned into other formats, without Office. The old formats were written by Microsoft Office itself.
import fs from 'node:fs';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { Book } from '../../server/files/book.mjs';
import { change, convert, modelOf, targets, toMarkdown } from '../../server/files/change.mjs';
import { calculateAll } from '../../server/files/formulas.mjs';
import { writtenAs } from '../../server/files/numbers.mjs';
import { look } from '../../server/files/preview.mjs';
import { makeFile, writeXlsx } from '../../server/files/write.mjs';
import { extractDocumentText } from '../../server/rag/extract.mjs';

const old = {};
beforeAll(async () => {
  const zip = await JSZip.loadAsync(fs.readFileSync(new URL('./fixtures/office.zip', import.meta.url)));
  for (const name of Object.keys(zip.files)) old[name] = await zip.file(name).async('nodebuffer');
});
const rowsOf = async (data, name, sheet = 0) => (await look(data, name)).sheets[sheet].rows;

describe('old and open formats, written by the real Office', () => {
  it.each(['v.xls', 'v.ods'])('%s: sheets, numbers, dates and formulas', async (name) => {
    const p = await look(old[name], name);
    expect(p).toMatchObject({ kind: 'table', edit: 'xlsx', macros: false });
    // Excel itself writes the space as « _ » in an .ods.
    expect(p.sheets.map((s) => s.name.replace('_', ' '))).toEqual(['Ventes', 'Bilan annuel']);
    expect(p.sheets[0].rows.slice(0, 2)).toEqual([
      ['Mois', 'Montant', 'Part'],
      ['Janvier', 100, '10 %'],
    ]);
    expect(p.sheets[0].rows[5].slice(0, 2)).toEqual(['Total', 1000]);
    expect(p.sheets[0].rows[19][6]).toBe('2026-12-22');
    expect(p.sheets[0].f['5,1']).toBe('=SOMME(B2:B5)');
    expect(p.sheets[1].f['2,1']).toBe('=RECHERCHEV("Mars";Ventes!A2:B5;2;FAUX)');
  });
  it.each(['v.xls', 'v.ods'])('%s: changed, it is saved as .xlsx and calculated again', async (name) => {
    const out = await change(old[name], name, [{ op: 'cell', sheet: 0, r: 1, c: 1, v: '150' }]);
    expect(out.name).toBe('v.xlsx');
    expect((await rowsOf(out.data, out.name))[5][1]).toBe(1050);
    expect((await rowsOf(out.data, out.name, 1))[0][1]).toBe(1050);
  });
  it.each(['r.doc', 'r.odt', 'r.rtf'])('%s: its words, its signs, then a Word file', async (name) => {
    const text = await toMarkdown(old[name], name);
    expect(text).toContain('Rapport annuel');
    expect(text).toContain('dit l’équipe');
    expect(text).toContain('1 430 €');
    const out = await change(old[name], name, []);
    expect(out.name).toBe('r.docx');
    expect(JSON.stringify(await modelOf(out.data, out.name))).toContain('Fin du rapport');
  });
  it.each(['s.ppt', 's.odp'])('%s: its slides in order, then a presentation', async (name) => {
    expect((await look(old[name], name)).slides.map((s) => s[0])).toEqual(['Plan 2027', 'Étapes', 'Prix']);
    const out = await change(old[name], name, [{ op: 'box', slide: 0, n: 0, text: 'Plan 2028' }]);
    expect(out.name).toBe('s.pptx');
    expect((await look(out.data, out.name)).slides.map((s) => s[0])).toEqual(['Plan 2028', 'Étapes', 'Prix']);
  });
});

describe('a workbook changed here', () => {
  const sales = () => writeXlsx([{ name: 'Ventes', rows: [['Mois', 'Montant'], ['Mars', 10], ['Avril', 20], ['Total', { formula: 'SUM(B2:B3)' }]] }, { name: 'Bilan', rows: [['Double', { formula: 'Ventes!B4*2' }]] }]); // prettier-ignore
  it('calculates again after a cell, and in the other sheets', async () => {
    const { data } = await change(await sales(), 'v.xlsx', [{ op: 'cell', sheet: 0, r: 1, c: 1, v: '15,5' }]);
    expect((await rowsOf(data, 'v.xlsx'))[3][1]).toBe(35.5);
    expect((await rowsOf(data, 'v.xlsx', 1))[0][1]).toBe(71);
  });
  it('moves the formulas with the rows and the columns', async () => {
    const { data } = await change(await sales(), 'v.xlsx', [
      { op: 'addRow', sheet: 0, at: 2 },
      { op: 'cell', sheet: 0, r: 2, c: 0, v: 'Bis' },
      { op: 'cell', sheet: 0, r: 2, c: 1, v: '100' },
      { op: 'addCol', sheet: 0, at: 1 },
      { op: 'renameSheet', sheet: 0, name: 'Ventes d’avril' },
    ]);
    const p = await look(data, 'v.xlsx');
    expect(p.sheets[0].rows[4]).toEqual(['Total', '', 130]);
    expect(p.sheets[0].f['4,2']).toBe('=SOMME(C2:C4)');
    expect(p.sheets[1].f['0,1']).toBe("='Ventes d’avril'!C5*2");
    expect(p.sheets[1].rows[0][1]).toBe(260);
  });
  it('takes the French names of the functions, adds a sheet and a chart', async () => {
    const { data } = await change(await sales(), 'v.xlsx', [
      { op: 'addSheet', name: 'Calculs' },
      { op: 'cell', sheet: 2, r: 0, c: 0, v: '=SI(Ventes!B4>25;"oui";"non")' },
      { op: 'chart', sheet: 0, kind: 'bar', labels: 0, values: [1], from: 1, to: 2, head: 0, title: 'Par mois' },
    ]);
    const p = await look(data, 'v.xlsx');
    expect(p.sheets[2].rows[0][0]).toBe('oui');
    expect(p.sheets[0].charts).toMatchObject([{ kind: 'bar', title: 'Par mois', series: [{ name: 'Montant', labels: ['Mars', 'Avril'], values: [10, 20] }] }]);
  });
  it('refuses what is not a change, and a formula that would go outside', async () => {
    await expect(change(await sales(), 'v.xlsx', [{ op: 'nope' }])).rejects.toMatchObject({ status: 400 });
    await expect(change(await sales(), 'v.xlsx', 'x')).rejects.toMatchObject({ status: 400 });
    await expect(change(await sales(), 'v.xlsx', [{ op: 'cell', sheet: 0, r: 5, c: 0, v: '=WEBSERVICE("http://x")' }])).rejects.toMatchObject({ status: 400 });
  });
  it('keeps the macros in the file, and never runs them', async () => {
    const zip = await JSZip.loadAsync(await sales());
    zip.file('xl/vbaProject.bin', Buffer.from('macro'));
    const { data, name } = await change(await zip.generateAsync({ type: 'nodebuffer' }), 'm.xlsm', [{ op: 'cell', sheet: 0, r: 1, c: 1, v: '1' }]);
    expect(name).toBe('m.xlsm');
    expect((await look(data, name)).macros).toBe(true);
    expect(await (await JSZip.loadAsync(data)).file('xl/vbaProject.bin').async('string')).toBe('macro');
  });
  it('a formula that turns round itself says so and hangs nothing', () => {
    const [{ rows }] = calculateAll([{ name: 'A', rows: [[{ formula: 'B1' }, { formula: 'A1' }]] }]);
    expect(String(rows[0][0].value)).toMatch(/^#/);
  });
  it('is read back the same by the same editor', async () => {
    const book = await Book.open(await sales());
    expect(book.formulas(0)).toEqual({ '3,1': '=SOMME(B2:B3)' });
  });
});

describe('a Word file, a presentation, a CSV, a text', () => {
  it('Word: words, style, bold, a line of a table', async () => {
    const doc = (await makeFile('r.docx', '# Titre\n\nUn texte simple.\n\n- Un\n- Deux\n\n| A | B |\n|---|---|\n| 1 | 2 |\n')).data;
    const { data } = await change(doc, 'r.docx', [
      { op: 'words', n: 1, text: 'Un texte changé.' },
      { op: 'mark', n: 1, from: 3, to: 8, mark: 'b', on: true },
      { op: 'add', after: 1, text: 'Suite', style: 'h2' },
    ]);
    const text = await toMarkdown(data, 'r.docx');
    expect(text).toContain('# Titre');
    expect(text).toContain('Un **texte** changé.');
    expect(text).toContain('## Suite');
    expect(text).toContain('| 1 | 2 |');
  });
  it('PowerPoint: slides that a model numbers or parts are that many slides, called by their title', async () => {
    const titles = async (text) => {
      const { data, about } = await makeFile('p.pptx', text);
      const model = await modelOf(data, 'p.pptx');
      expect(about.slides).toBe(model.slides.length);
      return model.slides.map((s) => s.boxes.map((b) => b.text));
    };
    const numbered = await titles(
      '# Diapositive 1/3\n\n## Titre : Bien arroser\n\n## Sous-titre : Guide pratique\n\n---\n\n# Diapositive 2/3\n\n## Les besoins\n\n### Sol\n\n- Argileux\n\n---\n\n**Diapositive 3 : Résumé**\n\n- Le matin'
    );
    expect(numbered.map((s) => s[0])).toEqual(['Bien arroser', 'Les besoins', 'Résumé']);
    expect(numbered[0][1]).toBe('Guide pratique');
    expect(numbered[1][1]).toMatch(/Sol[^]*Argileux/);
    expect((await titles('# Plan\n\n## Pour qui\n\nTous\n\n---\n\n# Prix\n\n## Détail\n\n- 10\n\n---\n\n# Fin\n\nMerci')).map((s) => s[0])).toEqual([
      'Plan',
      'Prix',
      'Fin',
    ]);
    // Twelve lines stay on their slide, a little smaller; a very long list goes on with another one.
    const lines = (n) => `# Plan\n\nBonjour\n\n# Quand arroser\n\n${Array.from({ length: n }, (_, i) => `- Conseil ${i}`).join('\n')}`;
    expect(await titles(lines(12))).toHaveLength(2);
    expect(await titles(lines(30))).toHaveLength(4);
    // A plain text with titles is as before.
    expect((await titles('# Plan\n\nÉquipe\n\n---\n\n## Étapes\n\n- Vendre')).map((s) => s[0])).toEqual(['Plan', 'Étapes']);
  });
  it('PowerPoint: written from a text, changed, moved, with notes', async () => {
    const { data: deck, about } = await makeFile(
      'p.pptx',
      '# Plan\n\nÉquipe\n\n## Étapes\n\n- Préparer\n- Vendre\n\n## Prix\n\n| Mois | Montant |\n|---|---|\n| Mars | 10 |\n'
    );
    expect(about.slides).toBe(3);
    const { data } = await change(deck, 'p.pptx', [
      { op: 'moveSlide', slide: 2, to: 1 },
      { op: 'addSlide', after: 2, title: 'Fin', text: 'Merci' },
      { op: 'notes', slide: 0, text: 'Parler lentement' },
      { op: 'dropSlide', slide: 2 },
    ]);
    const model = await modelOf(data, 'p.pptx');
    expect(model.slides.map((s) => s.boxes[0].text)).toEqual(['Plan', 'Prix', 'Fin']);
    expect(model.slides[0].notes).toBe('Parler lentement');
  });
  it('CSV: its separator, its marks and its line ends stay', async () => {
    const { data } = await change(Buffer.from('a;b\r\n1;"x;y"\r\n'), 'n.csv', [{ op: 'cell', r: 2, c: 1, v: 'dit "oui"' }, { op: 'addCol', at: 1 }]); // prettier-ignore
    expect(data.toString()).toBe('a;;b\r\n1;;"x;y"\r\n;;"dit ""oui"""\r\n');
    await expect(change(data, 'n.csv', [{ op: 'chart' }])).rejects.toMatchObject({ status: 400 });
  });
  it('a text keeps its line ends; a picture is not changed here', async () => {
    expect((await change(Buffer.from('a\r\nb'), 'n.txt', [{ op: 'text', text: 'a\nc' }])).data.toString()).toBe('a\r\nc');
    await expect(change(Buffer.from([0x89, 0x50, 0, 1]), 'i.png', [{ op: 'text', text: 'x' }])).rejects.toMatchObject({ status: 415 });
  });
});

describe('turned into another format', () => {
  it('every format on offer is written, and read back', async () => {
    const files = { ...old, 'c.csv': Buffer.from('Mois;Montant\nMars;1 430,5\n'), 'n.md': Buffer.from('# Titre\n\nDu texte') };
    for (const [name, data] of Object.entries(files))
      for (const to of targets(name)) {
        const out = await convert(data, name, to);
        expect(out.name.endsWith(`.${to}`)).toBe(true);
        const { text } = await extractDocumentText({ filename: out.name, data: out.data });
        expect(text, `${name} → ${to}`).toMatch(/Rapport annuel|Ventes|Mois|Plan 2027|Titre/);
      }
  }, 60_000);
  it('a CSV becomes a workbook with real numbers', async () => {
    const { data } = await convert(Buffer.from('Mois;Montant\nMars;1 430,5\n'), 'c.csv', 'xlsx');
    expect(await rowsOf(data, 'c.xlsx')).toEqual([['Mois', 'Montant'], ['Mars', 1430.5]]); // prettier-ignore
  });
  it('refuses a format that is not on offer', async () => {
    await expect(convert(Buffer.from('x'), 'a.png', 'pdf')).rejects.toMatchObject({ status: 415 });
  });
});

describe('what a model reads of a joined file', () => {
  it('a workbook: its tables, its formulas and what was left out', async () => {
    const { text, kind } = await extractDocumentText({ filename: 'v.xls', data: old['v.xls'] });
    expect(kind).toBe('table');
    expect(text).toContain('| Janvier | 100 | 10 % |');
    expect(text).toContain('Ventes B6 =SOMME(B2:B5)');
  });
  it('a chart written by a Python library, without the prefixes of Excel, is shown and kept', async () => {
    const { data } = await change(await makeFile('v.xlsx', 'Mois;Ventes\nMai;12\nJuin;30').then((f) => f.data), 'v.xlsx', [
      { op: 'chart', sheet: 0, kind: 'bar', labels: 0, values: [1], from: 1, to: 2, head: 0, title: 'Ventes' },
    ]);
    const zip = await JSZip.loadAsync(data);
    const name = Object.keys(zip.files).find((n) => /charts\/chart\d+\.xml$/.test(n));
    const xml = await zip.file(name).async('string');
    zip.file(name, xml.replaceAll('<c:', '<').replaceAll('</c:', '</').replace('xmlns:c=', 'xmlns='));
    const bare = await zip.generateAsync({ type: 'nodebuffer' });
    const chart = (await look(bare, 'v.xlsx')).sheets[0].charts;
    expect(chart).toMatchObject([{ kind: 'bar', title: 'Ventes', series: [{ values: [12, 30] }] }]);
    const next = await change(bare, 'v.xlsx', [{ op: 'cell', sheet: 0, r: 2, c: 1, v: '40' }]);
    expect((await look(next.data, 'v.xlsx')).sheets[0].charts[0].series[0].values).toEqual([12, 40]);
  });

  it('a number is shown as its author wants it read; what is no plain number stays as it is', () => {
    const w = (n, code) => writtenAs(n, code).replace(/[\u202f\u00a0]/g, ' ');
    expect(w(4611, '#,##0.00 "€"')).toBe('4 611,00 €');
    expect(w(-12.5, '#,##0.00\\ [$€-40C]')).toBe('-12,50 €');
    expect(w(-12.5, '#,##0;[Red](#,##0)')).toBe('(13)');
    expect(w(7, '000')).toBe('007');
    expect(w(1250000, '0.0,,"M"')).toBe('1,3M');
    expect(w(0, '0.00;-0.00;"néant"')).toBe('néant');
    for (const code of ['', 'General', '0.00E+00', '# ?/?', 'dd/mm/yyyy', '@', '[>100]0;0.0']) expect(w(12.345, code)).toBe('');
  });

  it('an unknown file says what it seems to be and shows its words, whatever its name', async () => {
    expect(await look(Buffer.from('SQLite format 3\0 the prices of the garden\0\x01\x02', 'latin1'), 'x.qqq')).toMatchObject({
      kind: 'unknown',
      seems: expect.stringMatching(/SQLite/),
      passages: expect.stringContaining('prices of the garden'),
    });
    expect((await look(Buffer.from('MZ\x90\0\x03\0', 'latin1'), 'photo.exe')).seems).toMatch(/Windows/);
  });

  it('an archive is listed, not unpacked; a scanned PDF and a damaged file say so', async () => {
    const zip = new JSZip().file('a/b.txt', 'bonjour');
    const { text } = await extractDocumentText({ filename: 'x.zip', data: await zip.generateAsync({ type: 'nodebuffer' }) });
    expect(text).toContain('a/b.txt (7 octets)');
    expect(text).not.toContain('bonjour');
    await expect(extractDocumentText({ filename: 'x.docx', data: Buffer.from('abc') })).rejects.toMatchObject({ status: 422 });
    const empty = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]>>endobj\ntrailer<</Root 1 0 R>>'
    );
    await expect(extractDocumentText({ filename: 'x.pdf', data: empty })).rejects.toMatchObject({ status: 422, code: 'scanned', pages: 1 });
  });
});
