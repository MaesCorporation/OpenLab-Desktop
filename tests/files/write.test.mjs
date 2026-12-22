// Files made from a plain text, without a program: read back by other libraries than the ones that wrote them.
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';
import { calculate, cleanFormula, evaluate } from '../../server/files/formulas.mjs';
import JSZip from 'jszip';
import { readCsv, readXlsx } from '../../server/files/preview.mjs';
import { owedFiles, wantedFiles } from '../../server/files/wanted.mjs';
import { cellOf, makeFile } from '../../server/files/write.mjs';

const REPORT = `# Ventes 2026

Un **bon** début d’année : *mars* passe devant, à 1 430 €. Voir [la source](https://a.example/x).

## Détail

- janvier « calme »
- mars, œuvre de l’équipe
1. relancer février

| Mois | Ventes |
|------|-------:|
| Janvier | 1200 |
| Février | 950 |
`;

describe('Excel', () => {
  it('holds words, numbers, sheets, and formulas with their result', async () => {
    const { data, about } = await makeFile(
      'v.xlsx',
      '# Ventes\nMois;Total\nJanvier;1200\nFévrier;950,5\nTotal;=SOMME(B2:B3)\n# Notes\nnom,tel\nAnne,0612345678'
    );
    expect(about).toEqual({
      sheets: [
        { name: 'Ventes', rows: 4 },
        { name: 'Notes', rows: 2 },
      ],
      formulas: ['B4 = 2150.5'],
    });
    const { sheets } = await readXlsx(data);
    expect(sheets.map((s) => s.name)).toEqual(['Ventes', 'Notes']);
    expect(sheets[0].rows).toEqual([
      ['Mois', 'Total'],
      ['Janvier', 1200],
      ['Février', 950.5],
      ['Total', 2150.5],
    ]);
    expect(sheets[1].rows[1]).toEqual(['Anne', '0612345678']);
  });
  it('takes a Markdown table too, and gives the same bytes for the same words', async () => {
    const a = await makeFile('v.xlsx', REPORT);
    expect((await readXlsx(a.data)).sheets[0]).toMatchObject({
      name: 'Détail',
      rows: [
        ['Mois', 'Ventes'],
        ['Janvier', 1200],
        ['Février', 950],
      ],
    });
    expect((await makeFile('v.xlsx', REPORT)).data.equals(a.data)).toBe(true);
  });
  it('never writes a formula that reaches outside', () => {
    for (const f of ["=cmd|'/c calc'!A0", '=WEBSERVICE("https://a.example")', '=HYPERLINK("https://a.example")', '=[autre.xlsx]F!A1'])
      expect(cellOf(f), f).toBe(f);
    expect(cleanFormula('=ARRONDI(A1*1,2;2)')).toBe('ROUND(A1*1.2,2)');
  });
  it('works them out, and says a fault as a spreadsheet does', () => {
    const cell = (c, r) =>
      [
        [2, 3],
        ['x', ''],
      ][r]?.[c] ?? '';
    expect(evaluate('SUM(A1:B1)*10%', cell)).toBe(0.5);
    expect(evaluate('IF(A1<B1,"oui","non")', cell)).toBe('oui');
    expect(evaluate('-A1^2+10/4', cell)).toBe(6.5);
    const value = (formula) => calculate([[1, 0, { formula }]])[0][2].value;
    expect(value('A1/B1')).toBe('#DIV/0!');
    expect(value('C1+1')).toBe('#REF!');
    expect(value('SUM(')).toBe('#ERROR!');
  });
});

describe('Word, PDF, CSV', () => {
  it('a Word file holds the titles, lists and tables', async () => {
    const { value } = await mammoth.convertToHtml({ buffer: (await makeFile('r.docx', REPORT)).data });
    expect(value).toContain('<h1>Ventes 2026</h1>');
    expect(value).toContain('<strong>bon</strong>');
    expect(value).toContain('la source (https://a.example/x)');
    expect(value).toMatch(/<table>.*Février.*950.*<\/table>/s);
  });
  it('a PDF is read back with its accents, over as many pages as it takes', async () => {
    const { data, about } = await makeFile(
      'r.pdf',
      REPORT + '\nUne ligne assez longue pour être coupée en deux sur la page, avec des mots simples et un très long lien.\n\n'.repeat(60)
    );
    const { totalPages, text } = await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: true });
    expect(about.pages).toBe(totalPages);
    expect(totalPages).toBeGreaterThan(2);
    for (const w of ['Ventes 2026', 'bon début d’année', '1 430 €', '« calme »', 'œuvre', 'Février']) expect(text.replace(/\s+/g, ' ')).toContain(w);
  });
  it('says plainly what it cannot write', async () => {
    await expect(makeFile('r.pdf', 'Привет')).rejects.toThrow(/Word/);
    await expect(makeFile('r.exe', 'x')).rejects.toThrow(/\.exe/);
    await expect(makeFile('r.docx', ' ')).rejects.toThrow(/content/);
  });
  it('a CSV opens in Excel with its accents and its quotes', async () => {
    expect((await makeFile('c.csv', 'a,b\n"x;1",é')).data.toString()).toBe('\ufeffa;b\r\n"x;1";é\r\n');
  });
});

describe('what the user asked for', () => {
  const said = (t, known) => wantedFiles(t, known).map((f) => f.name || f.ext);
  it('is read from their words, never from what they only want read', () => {
    expect(said('Fais-moi ventes.csv, ventes.xlsx avec un total')).toEqual(['ventes.csv', 'ventes.xlsx']);
    expect(said('Make a PDF and an Excel file of my sales')).toEqual(['xlsx', 'pdf']);
    expect(said('Prépare un tableau Excel des dépenses')).toEqual(['xlsx']);
    expect(said('Calcule un budget. Donne-moi quatre fichiers : budget.csv, budget.xlsx, budget.docx et budget.pdf.')).toEqual([
      'budget.csv',
      'budget.xlsx',
      'budget.docx',
      'budget.pdf',
    ]);
    expect(said('Give me two files: a.csv and b.pdf')).toEqual(['a.csv', 'b.pdf']);
    expect(said('Fais mon budget et donne-moi budget.xlsx')).toEqual(['budget.xlsx']);
    for (const t of [
      'Donne-moi les informations de contrat.pdf',
      'Give me the point of sales.xlsx',
      'Résume ce pdf',
      'Fais un résumé du PDF',
      'What is in sales.xlsx?',
      'Comment ouvrir un fichier Excel ?',
      'Fais une liste de mots',
    ])
      expect(said(t), t).toEqual([]);
    expect(said('Fais un résumé de contrat.pdf', ['contrat.pdf'])).toEqual([]);
  });
  it('a table whose amounts were cut by their own comma is put back, and nothing else is touched', () => {
    expect(readCsv('Mois,Montant\n1,300,00\n2,315,50\n\nTotal,615,50').rows).toEqual([
      ['Mois', 'Montant'],
      ['1', '300.00'],
      ['2', '315.50'],
      [''],
      ['Total', '615.50'],
    ]);
    expect(readCsv('a,b\n1,2,3').rows).toEqual([
      ['a', 'b'],
      ['1', '2', '3'],
    ]);
    expect(readCsv('a,b,c\n1,20,30').rows[1]).toEqual(['1', '20', '30']);
  });
  it('is owed until a tool made it', () => {
    const w = wantedFiles('Fais a.csv et a.pdf');
    expect(owedFiles(w, []).length).toBe(2);
    expect(
      owedFiles(w, [
        { name: 'sandbox_run', output: '{"status":"failed","output":"a.pdf"}' },
        { name: 'sandbox_file', output: '{"file":"a.csv"}' },
      ])
    ).toEqual([{ name: 'a.pdf', ext: 'pdf' }]);
  });
  it('an Excel file written by a program shows its results, never a wrong one', async () => {
    const zip = new JSZip();
    const cell = (r, v) =>
      typeof v === 'number'
        ? `<c r="${r}"><v>${v}</v></c>`
        : v[0] === '='
          ? `<c r="${r}"><f>${v.slice(1)}</f><v></v></c>`
          : `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`;
    const rows = [
      ['Mois', 'Montant', 'Autre'],
      [1, 300, 2],
      [2, '=B2*1.05', '=Feuil2!A1'],
      ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)'],
    ];
    zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="Budget" sheetId="1" r:id="r1"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>');
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell('ABC'[c] + (i + 1), v)).join('')}</row>`).join('')}</sheetData></worksheet>`
    );
    const { sheets } = await readXlsx(await zip.generateAsync({ type: 'nodebuffer' }));
    expect(sheets[0].rows.slice(2)).toEqual([
      [2, 315, '=Feuil2!A1'],
      ['Total', 615, '=SUM(C2:C3)'],
    ]);
  });
  it('a wrong formula is given back with how to write it', async () => {
    await expect(makeFile('v.xlsx', 'Mois;Ventes\nJanvier;1\nTotal;=SUM(Janvier:Mars)')).rejects.toThrow(/B3 .*=SUM\(B2:B5\)/);
    await expect(makeFile('v.xlsx', 'Mois;Ventes\nJanvier;1\nTotal;=B1+B2')).rejects.toThrow(/#VALUE!/);
  });
});
