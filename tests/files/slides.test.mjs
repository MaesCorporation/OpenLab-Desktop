// The layouts of a PowerPoint file, chosen by the code from the content: no word is lost, and the preview draws them.
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { change, modelOf } from '../../server/files/change.mjs';
import { readDeck } from '../../server/files/deck.mjs';
import { layoutOf, slidesOf, themeOf, THEMES } from '../../server/files/slides.mjs';
import { partOf } from '../../server/files/xml.mjs';
import { blocksOf, makeFile } from '../../server/files/write.mjs';

const TASKS = ['Trouver un local', 'Signer le bail', 'Déposer les statuts', 'Ouvrir un compte', 'Demander les aides', 'Former les bénévoles', 'Commander le matériel', 'Annoncer l’ouverture'];
const COSTS = '| Poste | Montant |\n| --- | --- |\n| Travaux | 12 000 € |\n| Matériel | 6 000 € |\n| Stock | 1 500,50 € |';
const kind = (md, first = false) => layoutOf(slidesOf(blocksOf(md))[0], first);
const xmlOf = async (data, n = 1) => (await JSZip.loadAsync(data)).file(`ppt/slides/slide${n}.xml`).async('string');
const wordsOf = async (data) => (await modelOf(data, 'p.pptx')).slides.map((s) => s.boxes.map((b) => b.text).join('\n'));
const bars = (xml) => [...xml.matchAll(/name="Barre \d+"[\s\S]*?<a:ext cx="(\d+)"/g)].map((m) => Number(m[1]));

it('cover: a title and one line; list: usual lines', () => {
  expect(kind('# Projet\n\nDécembre 2026', true)).toBe('cover');
  expect(kind('# Conseils\n\n- Un\n- Deux\n- Trois')).toBe('list');
});

it('columns: a long list of short lines, whole and in order; long lines stay in one', async () => {
  const md = `# À faire\n\n${TASKS.map((t) => `- ${t}`).join('\n')}`;
  expect(kind(md)).toBe('columns');
  expect((await wordsOf((await makeFile('p.pptx', md)).data))[0].split('\n')).toEqual(['À faire', ...TASKS]);
  expect(kind(`# À faire\n\n${TASKS.map((t) => `- ${t} ${'avec soin '.repeat(6)}`).join('\n')}`)).toBe('list');
});

it('figure: one figure in bold is written big, its sentence stays whole; two of them, or a word, are not', async () => {
  const md = '# Un besoin\n\n**42 %** des habitants sont loin de tout';
  expect(kind(md)).toBe('figure');
  const { data } = await makeFile('p.pptx', `# Projet\n\n${md}`);
  expect(await wordsOf(data)).toEqual(['Projet\n', 'Un besoin\n42 % des habitants sont loin de tout']);
  expect(await xmlOf(data, 2)).toMatch(/sz="7200" b="1"[^]*?<a:t>42 %<\/a:t>/);
  expect(kind('# X\n\n- **42 %** ici\n- **58 %** là')).toBe('list');
  expect(kind('# X\n\n- **Important** : lire')).toBe('list');
});

it('bars: plain shapes beside the table, as long as its figures; they follow a changed figure', async () => {
  const { data } = await makeFile('p.pptx', `# Budget\n\n${COSTS}`);
  const xml = await xmlOf(data);
  const [a, b, c] = bars(xml);
  expect(b / a).toBeCloseTo(0.5, 2);
  expect(c / a).toBeCloseTo(0.125, 2);
  expect(xml).not.toMatch(/chart/);
  expect((await wordsOf(data))[0]).toMatch(/Travaux\n12 000 €\nMatériel\n6 000 €/);
  const boxes = (await modelOf(data, 'p.pptx')).slides[0].boxes;
  const n = boxes.find((x) => x.text === '6 000 €').n;
  const next = (await change(data, 'p.pptx', [{ op: 'box', slide: 0, n, text: '12 000 €' }])).data;
  const [d, e] = bars(await xmlOf(next));
  expect(d).toBe(e);
  // No longer a figure: no bar pretends to know it.
  expect(bars(await xmlOf((await change(data, 'p.pptx', [{ op: 'box', slide: 0, n, text: 'inconnu' }])).data))).toEqual([]);
});

it.each([
  ['two columns of figures', '| A | B | C |\n| --- | --- | --- |\n| x | 1 € | 2 % |\n| y | 2 € | 3 % |'],
  ['years', '| A | B |\n| --- | --- |\n| x | 2024 |\n| y | 2025 |'],
  ['two units', '| A | B |\n| --- | --- |\n| x | 10 € |\n| y | 20 % |'],
  ['a total', '| A | B |\n| --- | --- |\n| x | 10 € |\n| y | 20 € |\n| Total | 30 € |'],
  ['a loss', '| A | B |\n| --- | --- |\n| x | -10 € |\n| y | 20 € |'],
  ['words', '| A | B |\n| --- | --- |\n| x | oui |\n| y | non |'],
])('table, without bars: %s', (_, md) => {
  expect(kind(`# T\n\n${md}`)).toBe('table');
});

it('three themes; the number of slides asked is kept; the preview draws the cover, the bars and the strip', async () => {
  expect(['', 'Océan', 'couleurs de la terre', 'earth', 'rose'].map(themeOf)).toEqual(['violet', 'ocean', 'terre', 'terre', 'violet']);
  const md = `# Projet\n\nDécembre\n\n# À faire\n\n${TASKS.map((t) => `- ${t}`).join('\n')}\n\n# Budget\n\n${COSTS}`;
  const { data, about } = await makeFile('p.pptx', md, { slides: 3, theme: 'ocean' });
  expect(about.slides).toBe(3);
  const zip = await JSZip.loadAsync(data);
  const deck = await readDeck({ zip, partOf, unescape: (s) => s });
  expect(deck.slides[0].ground).toBe(`#${THEMES.ocean.night}`);
  expect(deck.slides[0].shapes.flatMap((s) => s.lines || []).flatMap((l) => l.words).every((w) => w.c === '#FFFFFF')).toBe(true);
  expect(deck.slides[2].shapes.filter((s) => s.fill === `#${THEMES.ocean.accents[0]}`)).toHaveLength(4);
  // White words on the ground of each cover, and its title on white, are easy to read.
  const light = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const t of Object.values(THEMES)) expect(1.05 / (light(t.night) + 0.05)).toBeGreaterThan(7);
});
