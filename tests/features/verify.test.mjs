// The checks made by the code. For each one: what is right passes, and a planted defect is found.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeFile } from '../../server/files/write.mjs';
import { brokenLinks, checkFile } from '../../server/verify/files.mjs';
import { datesIn, findPassage } from '../../server/verify/passages.mjs';
import { verdict } from '../../server/verify/session.mjs';
import { sumsIn } from '../../server/verify/sums.mjs';
import { tempDir } from '../security/helpers.mjs';

const PAGE = 'Accueil. Vendre en ligne. Depuis le 1er janvier 2025, un vendeur professionnel de jouets doit afficher le marquage CE sur chaque produit. Le droit de rétractation est de 14 jours pour un achat à distance. En 2024, le marché français du jouet a pesé 4,3 milliards d’euros. Contactez-nous.';

describe('a sentence and its source', () => {
  it.each([
    ['said another way', 'L’acheteur a 14 jours pour se rétracter après un achat à distance.'],
    ['with its figure', 'Le marché du jouet en France pesait 4,3 milliards d’euros en 2024.'],
    ['with its date', 'Le marquage CE doit être affiché par le vendeur de jouets depuis le 1er janvier 2025.'],
  ])('found: %s', (_n, s) => expect(findPassage(s, PAGE)).toMatchObject({ found: true, passage: expect.stringContaining(s.includes('14') ? 'rétractation' : s.includes('CE') ? 'marquage CE' : 'milliards') }));
  it.each([
    ['another figure', 'L’acheteur a 30 jours pour se rétracter après un achat à distance.'],
    ['another date', 'Le vendeur de jouets doit afficher le marquage CE depuis le 1er mars 2025.'],
    ['another subject', 'Les trottinettes électriques doivent être assurées par leur propriétaire.'],
  ])('planted: %s', (_n, s) => expect(findPassage(s, PAGE).found).toBe(false));
  it('reads the dates of both languages', () => {
    expect(datesIn('le 3 mars 2026, March 3, 2026, 03/03/2026 et 2026-03-03')).toEqual(['2026-03-03']);
    expect(datesIn('en mars 2026')).toEqual(['2026-03']);
  });
});

describe('a calculation', () => {
  it.each(['12 × 3,5 = 42 €', '120 € − 20 % = 96 €', '10 + 5 x 2 = 20', '1 200 / 4 = 300', '30 / 120 = 25 %', '100 / 3 ≈ 33', '2.5 * 4 = 10'])('right: %s', (s) => expect(sumsIn(s)).toMatchObject([{ ok: true }]));
  it.each([['12 × 3,5 = 44 €', 42], ['120 € − 20 % = 100 €', 96], ['10 + 5 x 2 = 30', 20]])('planted: %s', (s, is) => expect(sumsIn(s)).toMatchObject([{ ok: false, is }]));
  it('leaves alone what is not one', () => expect(['de 10 à 20', '2026-03-05', 'version 1.2.3 = stable', 'ratio 16/9', 'a = 3'].flatMap(sumsIn)).toEqual([]));
});

describe('a file, opened again', () => {
  const made = async (name, content) => (await makeFile(name, content)).data;
  it('Excel, PowerPoint, Word, PDF, CSV, JSON', async () => {
    const table = 'produit;prix\nstylo;2\ncahier;3\n';
    const text = '# Rapport\n\nUn texte assez long pour être lu, avec plusieurs mots.\n\n## Suite\n\nEncore une phrase entière.';
    expect(await checkFile('a.xlsx', await made('a.xlsx', table))).toMatchObject({ ok: true });
    expect(await checkFile('a.pptx', await made('a.pptx', text))).toMatchObject({ ok: true });
    expect(await checkFile('a.docx', await made('a.docx', text))).toMatchObject({ ok: true });
    expect(await checkFile('a.pdf', await made('a.pdf', text))).toMatchObject({ ok: true });
    expect(await checkFile('a.csv', Buffer.from(table))).toMatchObject({ ok: true });
    expect(await checkFile('a.json', Buffer.from('{"a":1}'))).toMatchObject({ ok: true });
    expect(await checkFile('a.txt', Buffer.from('x'))).toBe(null);
  });
  it.each([
    ['a.xlsx', 'pas un classeur', /ne s’ouvre pas/],
    ['a.docx', 'pas un document', /ne s’ouvre pas/],
    ['a.pdf', 'pas un pdf', /ne s’ouvre pas|aucun texte/],
    ['a.json', '{a:1', /ne s’ouvre pas/],
    ['a.csv', 'a;b\n1;2;3\n', /ligne 2 a 3 colonnes au lieu de 2/],
    ['a.csv', 'a;a\n1;2\n', /même titre/],
    ['a.csv', 'a;b\n', /aucune ligne/],
    ['a.csv', '', /vide/],
  ])('planted in %s: %j', async (name, content, why) => expect(await checkFile(name, Buffer.from(content))).toMatchObject({ ok: false, why: expect.stringMatching(why) }));
  it('a page that calls for a file that is not there', () => {
    const there = (p) => ['style.css', 'a/index.html'].includes(p);
    expect(brokenLinks('<link href="style.css"><script src="app.js"></script><a href="a/">x</a><a href="https://x.fr">y</a><img src="data:x">', there)).toEqual(['app.js']);
    expect(brokenLinks('<!-- <script src="vieux.js"></script> --><a href="#ici">z</a>', there)).toEqual([]);
  });
});

describe('the final state of a session', () => {
  const session = (files) => {
    const root = tempDir();
    for (const [f, t] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), t);
    }
    return { root, files: Object.keys(files).map((p) => ({ path: p, status: 'created' })), tools: [{ name: 'code_write_file', args: {} }] };
  };
  const PKG = '{"type":"module","scripts":{"test":"node --test"}}';
  const test = (ok) => `import test from 'node:test';\nimport assert from 'node:assert';\ntest('a', () => assert.equal(1, ${ok ? 1 : 2}));\ntest('b', () => {});\n`;
  it('tests that pass prove it, whatever the model says', async () => {
    expect(await verdict(session({ 'package.json': PKG, 'a.test.js': test(true) }))).toMatchObject({ state: 'verified', items: expect.arrayContaining([{ ok: true, text: '2 tests réussis' }]) });
  });
  it('planted: a test that fails, though the model said it was done', async () => {
    const v = await verdict(session({ 'package.json': PKG, 'a.test.js': test(false) }));
    expect(v).toMatchObject({ state: 'partial', items: expect.arrayContaining([{ ok: false, text: '1 test échoue sur 2' }]) });
    expect(v.defects.join('\n')).toMatch(/not ok|✖|Expected/);
  });
  it('tests that passed before the last change prove nothing: they are run again', async () => {
    const s = session({ 'package.json': PKG, 'a.test.js': test(false) });
    const old = { name: 'code_shell', args: { command: 'npm test' }, view: { kind: 'shell', tests: { passed: 2, failed: 0 } } };
    expect(await verdict({ ...s, tools: [old, ...s.tools] })).toMatchObject({ state: 'partial' });
    expect(await verdict({ ...s, tools: [...s.tools, old] })).toMatchObject({ state: 'verified' });
  });
  it('planted: a page without its script', async () => {
    expect(await verdict(session({ 'index.html': '<script src="app.js"></script>' }))).toMatchObject({ state: 'partial', items: [{ ok: false, text: 'index.html appelle app.js, qui n’existe pas' }] });
  });
  it('nothing to check it with: said, never « verified »', async () => {
    expect((await verdict(session({ 'index.html': '<p>ok</p>' }))).state).toBe('unchecked');
    expect((await verdict(session({ 'notes.md': 'x' }))).state).toBe('unchecked');
    expect((await verdict({ ...session({ 'notes.md': 'x' }), ending: 'budget' })).state).toBe('blocked');
    expect(await verdict({ ...session({}), tools: [{ name: 'code_read_file', args: {} }] })).toBe(null);
  });
  it('a report and its slides that do not give the same figure, in real files', async () => {
    const made = async (name, content) => (await makeFile(name, content)).data;
    const report = '# Réservations\n\nLe budget de l’association pour l’année.\n\n- Budget total : 12 400 €\n- Salles : 3\n';
    const slides = (n) => `# Réservations\n\n- Budget total : ${n} €\n- Salles : 3\n`;
    const same = await verdict(session({ 'rapport.docx': await made('rapport.docx', report), 'slides.pptx': await made('slides.pptx', slides('12 400')) }));
    expect(same).toMatchObject({ state: 'verified', items: expect.arrayContaining([{ ok: true, text: '2 chiffres identiques d’un fichier à l’autre' }]) });
    const off = await verdict(session({ 'rapport.docx': await made('rapport.docx', report), 'slides.pptx': await made('slides.pptx', slides('12 900')) }));
    expect(off.state).toBe('partial');
    expect(off.defects[0]).toMatch(/« Budget total » : 12 400 € dans rapport\.docx, 12 900 € dans slides\.pptx/);
  });
});
