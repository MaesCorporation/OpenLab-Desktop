// The files an answer makes: joined to it, kept with their versions, previewed without being run, and never pretended.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { unconfirmed } from '../../server/ai/trace.mjs';
import { LocalDB } from '../../server/db.mjs';
import { completeFiles, tableIn } from '../../server/files/complete.mjs';
import { withoutTotal } from '../../server/files/total.mjs';
import { makeFile } from '../../server/files/write.mjs';
import { oldWords, Sandbox } from '../../server/sandbox/sandbox.mjs';
import { preview, readCsv, readXlsx } from '../../server/files/preview.mjs';
import { appHeaders, rawRequest } from '../security/helpers.mjs';
import { fakeModel, startWithModel, toolCall } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const start = async (reply) => {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model);
  open.push(
    () => srv.close(),
    () => model.close()
  );
  return srv;
};
const box = await (async () => {
  const db = new LocalDB(fs.mkdtempSync(path.join(os.tmpdir(), 'olmade-')));
  const { ok } = await new Sandbox({ db }).check();
  db.close?.();
  return ok;
})();
const program = (code) => toolCall('sandbox_run', { language: 'javascript', code });
const bytes = async (srv, id) => (await rawRequest(srv.base, { path: `/api/files/${id}`, headers: appHeaders })).body;
const talk = async (api, srv, content, conversationId) => {
  await api('POST', '/api/chat/send', { content, model: 'fake:m', ...(conversationId ? { conversationId } : {}) });
  const conv = srv.db.listConversations(1)[0];
  return srv.db.getConversation(conv.id);
};

describe.skipIf(!box)('joined to the answer', () => {
  it('a file, then its new version with the new message; the old one stays', async () => {
    const steps = [
      program("require('fs').writeFileSync('ventes.csv', 'mois;total\\njanvier;40\\n')"),
      'Voici ventes.csv.',
      program("const fs = require('fs'); fs.writeFileSync('ventes.csv', 'mois;total\\njanvier;42\\n'); fs.writeFileSync('notes.md', '# Notes')"),
      'C’est corrigé.',
      'Le fichier ventes.csv est toujours là.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, steps.length - 1)]);
    const { api } = srv;
    let conv = await talk(api, srv, 'Fais un CSV');
    const first = conv.messages.at(-1).meta.files;
    expect(first).toEqual([{ id: expect.any(String), name: 'ventes.csv', size: 22, version: 1 }]);
    expect(conv.messages.at(-1).meta.unconfirmed).toBeUndefined();
    conv = await talk(api, srv, 'Corrige', conv.id);
    const second = conv.messages.at(-1).meta.files;
    expect(second.map((f) => [f.name, f.version])).toEqual([
      ['notes.md', 1],
      ['ventes.csv', 2],
    ]);
    expect(await bytes(srv, first[0].id)).toContain('40');
    expect(await bytes(srv, second[1].id)).toContain('42');
    // Named again without being made again: the same version is joined.
    conv = await talk(api, srv, 'Où est-il ?', conv.id);
    expect(conv.messages.at(-1).meta.files).toEqual([second[1]]);
    // Emptying the box changes nothing.
    for (const b of (await api('GET', '/api/sandbox/boxes')).boxes) await api('DELETE', `/api/sandbox/boxes/${b.id}`);
    expect((await api('GET', `/api/files/${second[1].id}/preview`)).preview.sheets[0].rows[1]).toEqual(['janvier', '42']);
    const { project } = await api('POST', '/api/projects', { name: 'Boutique' });
    expect(await api('POST', `/api/files/${second[1].id}/keep`, { projectId: project.id })).toMatchObject({
      read: true,
      file: { name: 'ventes.csv', project_id: project.id },
    });
  }, 60_000);
});

describe('what is not the file', () => {
  it('a placeholder is refused, a text that speaks of one is not', async () => {
    for (const t of ['S17 content placeholder', 'Lorem ipsum dolor sit amet', 'Contenu à venir', 'Insert your data here'])
      await expect(makeFile('notes.txt', t), t).rejects.toThrow(/provisoire|placeholder/);
    expect(
      (await makeFile('notes.md', '# Formulaires\n\nUn placeholder est le texte gris affiché dans un champ vide avant la saisie.')).data.length
    ).toBeGreaterThan(40);
  });
  it('a file with next to nothing in it says so', async () => {
    expect((await makeFile('a.csv', 'mois;total')).thin).toBe(true);
    expect((await makeFile('a.xlsx', 'mois;total\njanvier;40')).thin).toBe(false);
    expect((await makeFile('a.docx', '# Titre')).thin).toBe(true);
  });
});

describe.skipIf(!box)('drafts', () => {
  it('the files the answer names come first, those made on the way are set apart, and placeholders are left out', async () => {
    const steps = [
      program(
        "const fs = require('fs'); fs.writeFileSync('essai.csv', 'a;b\\n1;2\\n'); fs.writeFileSync('ventes.csv', 'mois;total\\njanvier;40\\n'); fs.writeFileSync('S17.txt', 'S17 content placeholder')"
      ),
      'Voici ventes.csv.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 1)]);
    const files = (await talk(srv.api, srv, 'Fais un CSV')).messages.at(-1).meta.files;
    expect(files.map((f) => [f.name, Boolean(f.draft)])).toEqual([
      ['ventes.csv', false],
      ['essai.csv', true],
    ]);
    // Set apart, never lost: it opens like the others.
    expect((await srv.api('GET', `/api/files/${files[1].id}/preview`)).preview.kind).toBe('table');
  }, 60_000);
  it('a document or a picture that the answer forgot to name stays in sight', async () => {
    const steps = [
      program("const fs = require('fs'); for (const n of ['b.csv', 'essai.csv', 'courbe.png', 'bilan.pdf', 'trace.log', 'calcul.py']) fs.writeFileSync(n, 'contenu de ' + n)"),
      'Voici b.csv.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 1)]);
    const files = (await talk(srv.api, srv, 'Fais un CSV')).messages.at(-1).meta.files;
    expect(files.filter((f) => !f.draft).map((f) => f.name)).toEqual(['b.csv', 'bilan.pdf', 'courbe.png']);
    expect(files.filter((f) => f.draft).map((f) => f.name).sort()).toEqual(['calcul.py', 'essai.csv', 'trace.log']);
  }, 60_000);
  it('a call that the server of the model could not read is asked again, twice at most', async () => {
    const unread = { status: 500, body: '{"error":"The model produced output that does not match the expected peg-native format"}' };
    const srv = await start((_b, n) => (n < 3 ? unread : 'Bonjour.'));
    expect((await talk(srv.api, srv, 'Bonjour')).messages.at(-1).content).toBe('Bonjour.');
    let asked = 0;
    const never = await start(() => (asked++, unread));
    await talk(never.api, never, 'Bonjour').catch(() => {});
    expect(asked).toBe(3);
  }, 60_000);
  it('a program to run oneself is not the answer once the files are there; it stays with the thinking', async () => {
    const steps = [
      'Voici un script à lancer :\n```python\nprint(1)\n```',
      toolCall('sandbox_file', { name: 'ventes.csv', content: 'Mois;Ventes\nJanvier;12' }),
      'Voici ventes.csv.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 2)]);
    const m = (await talk(srv.api, srv, 'Crée ventes.csv')).messages.at(-1);
    expect(m.content).toBe('Voici ventes.csv.');
    expect(m.meta.trace.thinking.text).toContain('print(1)');
    // Asked for, the program is the answer.
    const both = await start((_b, n) => steps[Math.min(n - 1, 2)]);
    expect((await talk(both.api, both, 'Crée ventes.csv et montre le script')).messages.at(-1).content).toContain('print(1)');
  }, 60_000);
  it('a model that breaks down after its files does not take them away', async () => {
    const unread = { status: 500, body: '{"error":"The model produced output that does not match the expected peg-native format"}' };
    const srv = await start((_b, n) => (n === 1 ? toolCall('sandbox_file', { name: 'ventes.csv', content: 'Mois;Ventes\nJanvier;12' }) : unread));
    const m = (await talk(srv.api, srv, 'Crée ventes.csv')).messages.at(-1);
    expect(m.content).toBe('Le modèle n’a pas pu finir sa réponse. Voici ce qui a été créé : ventes.csv.');
    expect(m.meta.files.map((f) => f.name)).toEqual(['ventes.csv']);
  }, 60_000);
  it('a total asked for and not in the table is seen, asked for once, then said', async () => {
    const months = Array.from({ length: 12 }, (_, i) => [i + 1, (300 * 1.05 ** i).toFixed(2)]);
    const csv = (more = '') => Buffer.from(`Mois,Montant\n${months.map((r) => r.join(',')).join('\n')}\n${more}`);
    const look = (asked, text, data) => withoutTotal({ asked, text, files: [{ name: 'budget.csv', data }] });
    expect(await look('Un budget avec le total', 'Le total est dans le fichier.', csv())).toEqual(['budget.csv']);
    expect(await look('Un budget avec le total', 'Le total est de 4 775,14 €.', csv())).toEqual([]);
    expect(await look('Un budget avec le total', 'Voilà.', csv('Total,4775.14'))).toEqual([]);
    expect(await look('Un budget sur 12 mois', 'Voilà.', csv())).toEqual([]);
    const wish = 'Crée budget.csv avec le total';
    const bare = "require('fs').writeFileSync('budget.csv', 'Mois,Montant\\n1,300\\n2,315\\n3,330.75\\n4,347.29')";
    const full = "require('fs').writeFileSync('budget.csv', 'Mois,Montant\\n1,300\\n2,315\\n3,330.75\\n4,347.29\\nTotal,1293.04')";
    const right = [program(bare), 'budget.csv contient le total.', program(full), 'budget.csv est corrigé.'];
    const good = await start((_b, n) => right[Math.min(n - 1, 3)]);
    const m = (await talk(good.api, good, wish)).messages.at(-1);
    expect(m.content).toContain('est corrigé');
    expect(m.content).not.toContain('Vérifié par OpenLab');
    expect(m.meta.files).toHaveLength(1);
    const wrong = [program(bare), 'budget.csv contient le total.', 'Tout y est.'];
    const bad = await start((_b, n) => wrong[Math.min(n - 1, 2)]);
    expect((await talk(bad.api, bad, wish)).messages.at(-1).content).toMatch(/Vérifié par OpenLab :\*\* le total demandé n’est pas dans budget\.csv/);
  }, 90_000);
  it('an answer that names none keeps them all in sight', async () => {
    const steps = [program("const fs = require('fs'); fs.writeFileSync('a.csv', 'a;b\\n1;2\\n'); fs.writeFileSync('b.csv', 'a;b\\n3;4\\n')"), 'C’est fait.'];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 1)]);
    const files = (await talk(srv.api, srv, 'Fais deux CSV')).messages.at(-1).meta.files;
    expect(files.map((f) => Boolean(f.draft))).toEqual([false, false]);
  }, 60_000);
});

describe('a model that forgets the file', () => {
  const file = (name, content) => toolCall('sandbox_file', { name, content });
  const last = (b) => String(b.messages.at(-1).content);
  it('is asked once more, then the file is there', async () => {
    const { api, db } = await start((b) => {
      if (b.messages.at(-1).role === 'tool') return 'Voilà.';
      return /Rappel d’OpenLab|Reminder from OpenLab/.test(last(b)) ? file('ventes.xlsx', 'a;b\n1;2') : 'Lancez ce programme pour obtenir ventes.xlsx.';
    });
    const conv = await talk(api, { db }, 'Fais ventes.xlsx');
    expect(conv.messages.at(-1)).toMatchObject({ content: expect.stringContaining('Voilà.'), meta: { files: [{ name: 'ventes.xlsx' }] } });
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });
  it('is asked once only, and a question gets no reminder', async () => {
    let turns = 0;
    const { api, db } = await start(() => (turns++, 'Non.'));
    await talk(api, { db }, 'Fais ventes.xlsx');
    expect(turns).toBe(2);
    await talk(api, { db }, 'Comment ouvrir un fichier Excel ?');
    expect(turns).toBe(3);
  });
  it.skipIf(!box)(
    'after two failed programs, the safe way is said',
    async () => {
      const seen = [];
      const { api, db } = await start((b) => {
        seen.push(last(b));
        if (/Rappel d’OpenLab|Reminder from OpenLab/.test(last(b))) return file('ventes.pdf', '# Ventes');
        return b.messages.some((m) => m.role === 'tool' && /ventes.pdf/.test(m.content)) ? 'Voilà.' : program(`absent(${seen.length});`);
      });
      const conv = await talk(api, { db }, 'Fais ventes.pdf');
      expect(seen.length).toBe(4);
      expect(conv.messages.at(-1).meta.files).toMatchObject([{ name: 'ventes.pdf' }]);
    },
    60_000
  );
});

describe('files a model cannot make', () => {
  const last = (b) => String(b.messages.at(-1).content);
  it('are made from the table it worked out, and nothing else', async () => {
    const files = [{ name: 'budget.csv', data: Buffer.from('Mois;Montant\n3;330.75\n12;513.10\n') }];
    const out = await completeFiles({
      owed: [
        { name: 'budget.docx', ext: 'docx' },
        { name: '', ext: 'xlsx' },
        { name: 'budget.pdf', ext: 'pdf' },
      ],
      files,
      text: '',
    });
    expect(out.map((f) => [f.name, f.from])).toEqual([
      ['budget.docx', 'budget.csv'],
      ['budget.xlsx', 'budget.csv'],
      ['budget.pdf', 'budget.csv'],
    ]);
    expect((await readXlsx(out[1].data)).sheets[0].rows[2]).toEqual([12, 513.1]);
    expect(tableIn('Voici\n| a | b |\n|---|---|\n| 1 | **2** |\nfin')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    // Nothing worked out: nothing is made up.
    expect(
      await completeFiles({
        owed: [
          { name: '', ext: 'xlsx' },
          { name: '', ext: 'pdf' },
        ],
        files: [],
        text: 'Je n’y arrive pas.',
      })
    ).toEqual([]);
  });
  it.skipIf(!box)(
    'after two failed programs they are there, and the answer says who made them',
    async () => {
      const seen = [];
      const { api, db } = await start((b) => {
        seen.push(last(b));
        return last(b).startsWith('[OpenLab]')
          ? 'C’est prêt.'
          : program("require('fs').writeFileSync('budget.csv', 'Mois;Montant\\n3;330.75\\n12;513.10\\n'); require('docx');");
      });
      const m = (await talk(api, { db }, 'Crée budget.csv, budget.docx et budget.pdf')).messages.at(-1);
      expect(seen.length).toBe(3);
      expect(m.meta.files.map((f) => f.name).sort()).toEqual(['budget.csv', 'budget.docx', 'budget.pdf']);
      expect(m.content).toContain('OpenLab a créé lui-même budget.docx, budget.pdf, avec le contenu de budget.csv.');
    },
    60_000
  );
  it('a model that never uses the tool still gives the file of its own table', async () => {
    const { api, db } = await start(() => 'Voici :\n\n| Mois | Montant |\n|---|---|\n| 3 | 330,75 |\n| 12 | 513,10 |');
    const m = (await talk(api, { db }, 'Crée ventes.xlsx')).messages.at(-1);
    expect(m.meta.files).toMatchObject([{ name: 'ventes.xlsx' }]);
    expect(m.meta.files[0].thin).toBeUndefined();
  });
});

describe('JavaScript as models write it', () => {
  it('require and import both work, and what the program declares itself is left alone', () => {
    expect(oldWords("const fs = require('fs')")).toContain('createRequire');
    expect(oldWords("import fs from 'node:fs'; fs.writeFileSync('a', '')")).toBe('');
    expect(oldWords("import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); require('fs')")).toBe('');
    expect(oldWords('path.join(__dirname, "a")')).toBe('const __dirname = process.cwd(); ');
    expect(oldWords("a.require('x')")).toBe('');
  });
});

describe('previews, without running anything', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'olprev-'));
  const file = (name, data) => {
    fs.writeFileSync(path.join(dir, name), data);
    return preview(path.join(dir, name), name);
  };
  it('reads a CSV whatever its separator, quotes and encoding', async () => {
    expect(readCsv('a;b\n"x;1";"dit ""oui"""\n').rows).toEqual([
      ['a', 'b'],
      ['x;1', 'dit "oui"'],
    ]);
    expect(readCsv('a,b\r\n1,2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect((await file('l.csv', Buffer.from('nom;prix\ncaf\xe9;2', 'latin1'))).sheets[0].rows[1]).toEqual(['café', '2']);
    expect(readCsv('a\n'.repeat(50), 10)).toMatchObject({ cut: true });
  });
  const xlsx = async (parts) => {
    const zip = new JSZip();
    for (const [n, v] of Object.entries(parts)) zip.file(n, v);
    return zip.generateAsync({ type: 'nodebuffer' });
  };
  it('reads the sheets of an Excel file: words, dates, percents, and a formula without its result', async () => {
    const data = await xlsx({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Ventes &amp; stock" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Mois</t></si><si><r><t>Jan</t></r><r><t>vier</t></r></si></sst>',
      'xl/styles.xml': '<styleSheet><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Fin</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"><v>45658</v></c><c r="C3" s="2"><v>0.2</v></c><c r="D3"><f>SUM(A1:A2)</f></c><c r="E3"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>',
      'xl/vbaProject.bin': 'x',
    });
    const r = await readXlsx(data);
    expect(r.macros).toBe(true);
    expect(r.sheets).toEqual([
      { name: 'Ventes & stock', cut: false, formulas: 2, rows: [['Mois', '', 'Fin'], [], ['Janvier', '2025-01-01', '20 %', '=SUM(A1:A2)', 2]] },
    ]);
    expect((await file('macro.xlsm', data)).kind).toBe('table');
  });
  it('says what it cannot open, and never fails', async () => {
    expect(await file('faux.xlsx', 'pas un classeur')).toMatchObject({ kind: 'unknown', why: expect.stringMatching(/abîmé|damaged/) });
    expect(await file('x.bin', Buffer.from([0, 1, 2, 3]))).toEqual({ kind: 'unknown' });
    expect(await file('page.html', '<script>alert(1)</script>')).toMatchObject({ kind: 'text', text: '<script>alert(1)</script>' });
    expect(await file('a.zip', await xlsx({ 'dossier/a.txt': 'x' }))).toMatchObject({ kind: 'list', files: [{ name: 'dossier/a.txt' }] });
  });
});

describe('nothing pretended', () => {
  const kinds = (text, calls, proof) => unconfirmed(text, calls, proof).map((c) => [c.kind, c.quote]);
  const ran = (output) => [{ name: 'sandbox_run', args: {}, output }];
  it('a file that is not there is said, one that is there is not', () => {
    expect(kinds('Voici le tableau : [ventes.csv](sandbox:/mnt/data/ventes.csv)', [])).toEqual([['missing-file', 'ventes.csv']]);
    expect(kinds('J’ai créé rapport.pdf, prêt à télécharger.', [])).toEqual([['missing-file', 'rapport.pdf']]);
    expect(kinds('J’ai créé rapport.pdf.', ran(''), { files: ['rapport.pdf'] })).toEqual([]);
    // The program that should have made it failed: naming it in its code is no proof.
    expect(kinds('Voici rapport.pdf.', [{ name: 'sandbox_run', args: { code: "save('rapport.pdf')" }, output: '{"status":"failed"}' }])).toEqual([
      ['missing-file', 'rapport.pdf'],
    ]);
    expect(kinds('Vous pouvez créer ventes.csv dans Excel.', [])).toEqual([]);
    expect(kinds('Enregistrez-le sous `ventes.csv`.', [])).toEqual([]);
  });
  it('a link or a figure that was never read is said', () => {
    const texts = ['Donne le prix'];
    const read = [{ name: 'connector_http_fetch', args: { url: 'https://a.example/prix' }, output: 'Le prix est de 1 250,50 €.' }];
    expect(kinds('Le prix est de 1 250,50 € (https://a.example/prix).', read, { texts })).toEqual([]);
    expect(kinds('Le prix est de 1 399,90 € (https://b.example/x).', read, { texts })).toEqual([
      ['link', 'https://b.example/x'],
      ['figure', expect.stringContaining('1399.9')],
    ]);
    expect(kinds('Environ 1 399,90 €.', [], { texts })).toEqual([]);
  });
});
