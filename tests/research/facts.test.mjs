// One study, several results: the facts made by the code, their marks in a text, and the results made from them.
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { readSlides, readXlsx } from '../../server/files/preview.mjs';
import { wantedResult } from '../../server/files/wanted.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import {
  factLines,
  figuresOf,
  fromChecks,
  fromPoints,
  fromTable,
  merged,
  once,
  quotedMarks,
  settle,
  shownOf,
  unitOf,
  written,
} from '../../server/research/facts.mjs';
import { lineOf, sumsOf } from '../../server/research/build/budget.mjs';
import { partsIn } from '../../server/research/recipes/business-plan.mjs';
import { RECIPES } from '../../server/research/recipes/index.mjs';
import { RESEARCH_MIGRATIONS } from '../../server/research/schema.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
  setServerLang('fr');
});

const check = (text, over = {}) => ({ text, cites: [1], verdict: 'confirmed', why: '', read: [{ n: 1, text }], ...over });
const SOURCES = [
  { n: 1, title: 'A', published: '2024-05-02' },
  { n: 2, title: 'B', published: '' },
];
const fact = (n, value, unit = '', over = {}) => ({
  n,
  value,
  unit,
  label: `Fait ${n}`,
  date: '',
  sources: [1],
  passage: '',
  status: 'checked',
  origin: 'report',
  version: 1,
  before: [],
  ...over,
});

describe('a figure and its unit', () => {
  it('reads what is counted, not a year, a rank nor a source', () => {
    const of = (s) => figuresOf(s).map((f) => [f.value, f.unit]);
    expect(of('En 2024, 42,5 % des 1 200 salles paient 24,99 € par mois [S12].')).toEqual([
      [42.5, '%'],
      [1200, ''],
      [24.99, '€ par mois'],
    ]);
    expect(of('Entre 20 et 30 €/m² pour 1,7 M€ de ventes, soit 1,9 salle pour 10 000 habitants')).toEqual([
      [20, '€/m²'],
      [30, '€/m²'],
      [1.7, 'M€'],
      [1.9, ''],
    ]);
    expect(of('Un marché de 2,5 milliards d’euros et 40 euros par personne')).toEqual([
      [2.5, 'milliards d’euros'],
      [40, '€ par personne'],
    ]);
    setServerLang('en');
    expect(of('It costs $1,200 per month, or $2.5 million')).toEqual([
      [1200, '$ per month'],
      [2.5, 'million $'],
    ]);
  });
  it('is written the way of the language', () => {
    expect([written(1200, '€'), written(24.9, '€ par mois'), written(89, '%'), written(1.7, 'M€')]).toEqual(['1 200 €', '24,90 € par mois', '89 %', '1,7 M€']);
    setServerLang('en');
    expect([written(1200, '$ per month'), written(89, '%'), written(2.5, 'million $')]).toEqual(['$1,200 per month', '89%', '$2.5 million']);
    expect(unitOf('million $')).toEqual({ scale: 1e6, base: '$', per: '' });
  });
});

describe('the facts of a study', () => {
  it('come from the verdicts: checked, not checked, hypothesis; a contradicted sentence gives none', () => {
    const out = fromChecks(
      [
        check('Le loyer est de 12 € par m² en 2023.'),
        check('La ville a 43 000 habitants.', { verdict: 'unverified', why: 'figure' }),
        check('Il faudrait 300 abonnés.', { cites: [], verdict: 'unverified', why: 'none', read: [] }),
        check('Le marché baisse de 5 %.', { verdict: 'contradicted' }),
        check('Les salles ouvrent le dimanche.'),
      ],
      SOURCES
    );
    expect(out.map((f) => [f.value, f.unit, f.status, f.sources, f.date])).toEqual([
      [12, '€ par m²', 'checked', [1], '2023'],
      [43000, '', 'unverified', [1], '2024-05-02'],
      [300, '', 'hypothesis', [], ''],
      [null, '', 'checked', [1], '2024-05-02'],
    ]);
    expect(out[0].passage).toContain('Le loyer est de 12 €');
  });
  it('a table gives a fact for each figure, with the names of its line and of its column', () => {
    const out = fromTable({
      columns: ['Mois', 'Coût (€)', 'Avis'],
      rows: [
        [1, 1200, 'bon'],
        ['Total', '3 400 € [S2]', ''],
      ],
    });
    expect(out.map((f) => [f.label, f.value, f.unit, f.sources])).toEqual([
      ['Mois 1, Coût (€)', 1200, '€', []],
      ['Total, Coût (€)', 3400, '€', [2]],
    ]);
  });
  it('one point: only the figures of a sentence that answers it, and an amount when a price is asked', () => {
    const said = [
      { n: 1, text: 'Le prix affiché ne représente que 60 % du coût réel.' },
      { n: 2, text: 'Loyer annuel moyen d’un local commercial à Lille (59000) en 2026 : 201 €/m². Voir 14 autres villes.' },
    ];
    const out = fromPoints(
      {
        asks: [
          { q: 'Quel est le loyer d’un local commercial à Lille ?', part: 'point-a', state: 'covered', said },
          { q: 'Autre ?', state: 'covered', said },
        ],
      },
      SOURCES
    );
    expect(out.map((f) => [f.value, f.unit, f.status, f.sources, f.date])).toEqual([[201, '€/m²', 'checked', [2], '2026']]);
  });
  it('the same figure of the same source is one fact, the surest', () => {
    const out = once(
      fromChecks([check('Environ 89 % des habitants trient leurs déchets.', { verdict: 'unverified', why: 'disagree' }), check('89 % trient.')], SOURCES)
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ value: 89, status: 'checked', label: '89 % trient.' });
  });
  it('keep their number when the study goes on; another value is another version, and no number is given twice', () => {
    const first = merged([], fromChecks([check('Le loyer est de 12 € par m².'), check('La ville a 43 000 habitants.')], SOURCES), 't1');
    expect(first.map((f) => [f.n, f.version])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    // Said otherwise, in another order, with one that is new.
    const second = merged(
      first,
      fromChecks([check('Le prix est de 30 € par mois.'), check('Valenciennes compte 43 000 habitants.'), check('Le loyer est de 14 € par m².')], SOURCES),
      't2'
    );
    expect(second.map((f) => [f.n, f.value, f.version])).toEqual([
      [1, 14, 2],
      [2, 43000, 1],
      [3, 30, 1],
    ]);
    expect(second[0].before).toMatchObject([{ version: 1, value: 12, unit: '€ par m²', at: 't1' }]);
    const third = merged(second, fromChecks([check('Une séance dure 45 minutes.')], SOURCES), 't3');
    expect(third.filter((f) => !f.gone).map((f) => f.n)).toEqual([4]);
    expect(merged(third, fromChecks([check('Le prix est de 30 € par mois.')], SOURCES)).find((f) => f.value === 30)).toMatchObject({ n: 3, gone: false });
  });
  it('what an earlier plan supposed and the next one does not is not given again', () => {
    const plan = (n, over) => fact(n, 10, '€', { origin: 'plan', key: `plan:${n}`, sources: [], ...over });
    const out = merged([plan(1), plan(2, { gone: true })], fromChecks([check('Le loyer est de 12 € par m².')], SOURCES));
    expect(out.map((f) => [f.n, f.gone])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ]);
  });
  it('are given to a model in the room there is, with their state and their source', () => {
    const list = [fact(1, 12, '€', { label: 'Loyer de 12 €.' }), fact(2, 5, '%', { label: 'Taux de 5 %.', status: 'hypothesis', sources: [] })];
    expect(factLines(list, 'loyer', 5000)).toBe('- F1 = 12 € · Loyer de 12 €. [S1]\n- F2 = 5 % · Taux de 5 %. (hypothèse)');
    expect(factLines(list, 'loyer', 45)).toBe('- F1 = 12 € · Loyer de 12 €. [S1]');
  });
});

describe('the marks in a text', () => {
  const facts = [
    fact(3, 24.99, '€ par mois', { label: 'L’abonnement coûte 24,99 € par mois.', sources: [7] }),
    fact(4, 89, '%', { label: '89 % des habitants trient leurs déchets.', sources: [2] }),
    fact(5, 12000, '€', { label: 'Dépenses de départ', status: 'hypothesis', sources: [] }),
    fact(6, 43000, '', { label: 'La ville a 43 000 habitants.', status: 'unverified', sources: [2] }),
    fact(8, null, '', { label: 'Les salles ouvrent le dimanche.', sources: [2] }),
  ];
  const put = (s, o) => settle(s, facts, o).text;
  it('become the value, the unit and the source, and nothing is said twice', () => {
    expect(put('Il coûte {{fait:F3}}.')).toBe('Il coûte 24,99 € par mois [S7].');
    expect(put('Il coûte {{ fait : F3 }} € par mois [S7].')).toBe('Il coûte 24,99 € par mois [S7].');
    expect(put('Soit 89 % ({{fait:F4}}) des habitants')).toBe('Soit 89 % [S2] des habitants');
    expect(put('Soit [F4] des habitants et F3', { bare: true })).toBe('Soit 89 % [S2] des habitants et 24,99 € par mois [S7]');
    expect(put('- {{fait:F8}}\n- Le dimanche compte {{fait:F8}}.')).toBe('- Les salles ouvrent le dimanche [S2]\n- Le dimanche compte [S2].');
  });
  it('a hypothesis and a doubt are said each time, in a title and in a table too', () => {
    expect(put('# Il faut {{fait:F5}}')).toBe('# Il faut 12 000 € (hypothèse)');
    expect(put('| Départ | {{fait:F5}} |\n| --- | --- |\n| Ville | {{fait:F6}} habitants |')).toBe(
      '| Départ | 12 000 € (hypothèse) |\n| --- | --- |\n| Ville | 43 000 [S2] (non vérifié) habitants |'
    );
  });
  it('an unknown mark is said, never shown; what is missing is named', () => {
    const out = settle('Le loyer : {{fait:F99}}. Il faut {{manque:le loyer au m² à Lille}}. {{truc}}', facts);
    expect(out.text).toBe('Le loyer : (chiffre introuvable). Il faut (à trouver : le loyer au m² à Lille). (chiffre introuvable)');
    expect(out).toMatchObject({ unknown: ['F99', 'truc'], missing: ['le loyer au m² à Lille'] });
    expect(out.text).not.toMatch(/\{\{|F99/);
  });
  it('a figure written by hand is its fact when it is plainly one, else it is not verified', () => {
    expect(put('Un abonnement à 24,99 € attire.')).toBe('Un abonnement à 24,99 € par mois [S7] attire.');
    // The same figure of something else is not this fact.
    const out = settle('Une remise de 89 % est prévue, pour 250 clients.', facts);
    expect(out.text).toBe('Une remise de 89 % (non vérifié) est prévue, pour 250 (non vérifié) clients.');
    expect(out.stray).toEqual(['89 %', '250']);
    expect(put('Avec 2 500 € de budget', { own: new Set([2500]) })).toBe('Avec 2 500 € de budget');
    expect(put('Marie, 250 clients', { loose: true })).toBe('Marie, 250 clients');
  });
  it('marks used as one cites a source are read as such, whatever a small model does with them', () => {
    const read = (s) => put(s, { bare: true });
    expect(read('Le budget est de 12 000 € [{{fait:F5}}].')).toBe('Le budget est de 12 000 € (hypothèse).');
    expect(read('Un prix de 24,99 € attire du monde ici [{{fait:F3}}].')).toBe('Un prix de 24,99 € par mois [S7] attire du monde ici.');
    expect(read('Les clubs ouvrent tard [{{fait:F8}}].')).toBe('Les clubs ouvrent tard [S2].');
    expect(read('Un site web de réservation [{{fait:F5}}].')).toBe('Un site web de réservation (12 000 €, hypothèse).');
    expect(read('Des cartes {{fait:F5}}{{fait:F3}}')).toBe('Des cartes 12 000 € (hypothèse), 24,99 € par mois [S7]');
    // The number of a fact taken for the number of a source: no source is lent to a hypothesis.
    expect(read('Le budget est de 12 000 € [S5].')).toBe('Le budget est de 12 000 € (hypothèse).');
    expect(read('12 000 € [S5]')).toBe('12 000 € (hypothèse)');
    expect(read('Il faut {{fait:F5}} pour couvrir les dépenses {{fait:F5}}.')).toBe('Il faut 12 000 € (hypothèse) pour couvrir les dépenses.');
    expect(read('Il faut {{fait:F5}} au départ ({{fait:F5}}).')).toBe('Il faut 12 000 € (hypothèse) au départ.');
    // Lined up at the end, after a figure the sentence has just said.
    expect(read('Le budget est de 12 000 € (hypothèse) {{fait:F5}}.')).toBe('Le budget est de 12 000 € (hypothèse).');
    expect(read('Un départ de 12 000 € et 24,99 € par mois {{fait:F5}}, {{fait:F3}}.')).toBe('Un départ de 12 000 € (hypothèse) et 24,99 € par mois [S7].');
    expect(read('Entre {{fait:F5}} et {{fait:F3}}.')).toBe('Entre 12 000 € (hypothèse) et 24,99 € par mois [S7].');
    expect(read('Une niche peut trouver sa place [S9].')).toBe('Une niche peut trouver sa place.');
    expect(read('Les habitants trient [S2].')).toBe('Les habitants trient [S2].');
    expect(settle('Une perte de 700 €.', [fact(9, -700, '€', { status: 'hypothesis', how: 'sum' })]).text).toBe('Une perte de 700 € (hypothèse).');
    expect(put('89 %')).toBe('89 % [S2]');
    const total = [fact(9, 88500, '€', { label: 'Total des dépenses de départ', status: 'hypothesis', how: 'sum', sources: [] })];
    expect(settle('L’investissement est de 88 500 €.', total).text).toBe('L’investissement est de 88 500 € (hypothèse).');
  });
  it('going through it twice changes nothing', () => {
    const text = 'Il coûte {{fait:F3}}, avec {{fait:F5}} au départ et 250 clients.\n\n| {{fait:F6}} | 89 % des déchets |\n\n- {{fait:F8}}';
    const one = put(text);
    expect(put(one)).toBe(one);
    expect(put(put(one))).toBe(one);
    const two = put('Un site [{{fait:F5}}] et une perte.', { bare: true });
    expect(put(two)).toBe(two);
  });
  it('a mark without quotes does not break JSON', () => {
    expect(JSON.parse(quotedMarks('{"a": {{fait:F3}}, "b": "voir {{fait:F4}}", "c": [{{fait:F5}}]}'))).toEqual({
      a: '{{fait:F3}}',
      b: 'voir {{fait:F4}}',
      c: ['{{fait:F5}}'],
    });
  });
});

describe('the budget of a business plan', () => {
  const facts = [
    fact(1, 180, '€/m²/an', { label: 'Le loyer d’un local commercial est de 180 €/m²/an.' }),
    fact(2, 1.7, 'M€', { label: 'Le marché des salles pèse 1,7 M€.' }),
    fact(3, 24.99, '€', { label: 'L’abonnement coûte 24,99 €.' }),
  ];
  it('takes a fact only for what it is', () => {
    expect(lineOf({ name: 'Loyer du local', price: '{{fait:F1}}', quantity: 200 }, 'monthly', facts)).toMatchObject({ amount: 3000 });
    expect(lineOf({ name: 'Loyer du local', price: '{{fait:F1}}' }, 'monthly', facts).refused).toContain('quantité');
    const said = [
      fact(4, 120, '€/m²', { label: 'Loyer annuel moyen d’un local : 120 €/m².' }),
      fact(5, 900, '€ par mois', { label: 'Total des loyers', how: 'sum', origin: 'plan' }),
    ];
    expect(lineOf({ name: 'Loyer', price: '{{fait:F4}}', quantity: 100 }, 'monthly', said)).toMatchObject({ amount: 1000 });
    expect(lineOf({ name: 'Loyers', price: '{{fait:F5}}' }, 'monthly', said).refused).toContain('total');
    expect(lineOf({ name: 'Loyer du local', price: 180 }, 'monthly', facts).refused).toContain('quantité');
    expect(lineOf({ name: 'Marché des salles', price: '{{fait:F2}}' }, 'sales', facts).refused).toContain('pas un prix');
    expect(lineOf({ name: 'Assurance', price: '{{fait:F3}}' }, 'monthly', facts).refused).toContain('autre chose');
    expect(lineOf({ name: 'Assurance', price: '{{fait:F9}}' }, 'monthly', facts).refused).toBeTruthy();
    expect(lineOf({ name: 'Machines', price: '1 200 €', quantity: '3' }, 'start', facts)).toMatchObject({ amount: 3600 });
    expect(lineOf({ name: '', price: 3 }, 'start', facts)).toBeNull();
  });
  it('a mark without its braces is still a fact, never its number in euros; an aid is not a cost', () => {
    const facts = [fact(1, 18, '€', { label: 'Une déviation de roue coûte 18 €.' })];
    for (const price of ['F1', 'fait:F1', '{fait:F1}', '"F1"']) expect(lineOf({ name: 'Déviation de roue', price, quantity: 15 }, 'sales', facts)).toMatchObject({ amount: 270 });
    expect(lineOf({ name: 'Déviation de roue', price: 'F7', quantity: 15 }, 'sales', facts).refused).toMatch(/n’existe pas/);
    expect(lineOf({ name: 'Aide « Coup de pouce »', price: 50 }, 'start', facts).refused).toMatch(/pas une dépense/);
    expect(lineOf({ name: 'Aide à domicile', price: 50 }, 'monthly', facts).amount).toBe(50);
  });
  it('an amount in another currency is refused, never added as if it were the same', () => {
    const facts = [fact(1, 300000, '$', { label: 'L’achat d’un local commercial coûte 300 000 $.' })];
    for (const price of ['{{fait:F1}}', 300000]) expect(lineOf({ name: 'Achat du local commercial', price }, 'start', facts, '€').refused).toMatch(/autre monnaie/);
    expect(lineOf({ name: 'Achat du local commercial', price: '{{fait:F1}}' }, 'start', facts, '$').amount).toBe(300000);
  });
  it('is added up by the code', () => {
    const l = (amount) => ({ amount });
    expect(sumsOf({ start: [l(1000.1), l(2000.2)], monthly: [l(500)], sales: [l(800)] })).toEqual({
      start: 3000.3,
      monthly: 500,
      sales: 800,
      result: 300,
      year: 3600,
      share: 62.5,
      months: 11,
      gap: null,
    });
    expect(sumsOf({ start: [], monthly: [l(500)], sales: [l(100)] })).toMatchObject({ result: -400, months: null, share: null, gap: 400 });
  });
  it('its parts are read by their titles, and the request gets its recipe', () => {
    expect([...partsIn('Voici.\n## 1. En résumé\nUn.\n**Les risques** :\nDeux.', ['En résumé', 'Les risques'])]).toEqual([
      ['En résumé', 'Un.'],
      ['Les risques', 'Deux.'],
    ]);
    expect(wantedResult('Fais-moi un business plan pour une boulangerie', RECIPES)?.recipe).toBe('business-plan');
  });
});

it('the migration opens a database of before, twice if need be', () => {
  const db = new DatabaseSync(':memory:');
  for (const m of RESEARCH_MIGRATIONS.filter((m) => m.version < 38)) m.up(db);
  db.prepare("INSERT INTO research (id, title, question, created_at, updated_at) VALUES ('a', 't', 'q', '', '')").run();
  const last = RESEARCH_MIGRATIONS.find((m) => m.version === 38);
  last.up(db);
  last.up(db);
  expect(db.prepare('SELECT from_id FROM research').get()).toEqual({ from_id: '' });
  expect(db.prepare('SELECT COUNT(*) AS n FROM research_facts').get().n).toBe(0);
});

describe('results made from a finished study', () => {
  it('a business plan, slides and a prototype say the same figures, without a search and without the sources', async () => {
    const srv = await boot(answers);
    const s = await srv.study();
    const base = await srv.facts(s.id);
    expect(base.map((f) => [f.n, f.value, f.status])).toEqual(
      expect.arrayContaining([
        [expect.any(Number), 43000, 'checked'],
        [expect.any(Number), 24.99, 'checked'],
        [expect.any(Number), 650, 'hypothesis'],
      ])
    );
    const [searches, calls] = [srv.searched.length, srv.seen.length];

    const plan = await srv.reach((await srv.make(s.id, 'business-plan')).study.id);
    expect(plan.steps.map((x) => x.kind)).toEqual(['build']);
    expect(plan).toMatchObject({ from_id: s.id, title: 'Business plan : Ouvrir une salle de sport à Valenciennes' });
    expect(plan.report.build.sums).toEqual({ start: 20000, monthly: 2000, sales: 7497, result: 5497, year: 65964, share: 26.7, months: 4, gap: null });
    const md = plan.markdown;
    for (const w of [
      '24,99 € [[2]](https://prix.exemple/abonnement)',
      '20 000 € (hypothèse)',
      '(à trouver : le loyer au m²)',
      '777 (non vérifié) abonnés',
      '(chiffre introuvable)',
      '65 964 €',
      '### Hypothèses, à vérifier',
    ])
      expect(md).toContain(w);
    expect(md).not.toMatch(/\{\{|F999/);
    // The figure written by hand was a known fact: it has its source.
    expect(md).toContain('43 000 [[1]](https://insee.exemple/ville) habitants');
    expect(plan.report.build.missing).toEqual([
      'le loyer au m²',
      'Quel est le loyer d’un local commercial à Valenciennes ?',
      'Combien de clubs pour 555 abonnés ?',
    ]);
    expect(plan.events.some((e) => /F999/.test(e.body) && e.kind === 'error')).toBe(true);
    const book = await readXlsx(srv.file(plan.id, 'budget.xlsx'));
    expect(JSON.stringify(book)).toContain('7497');
    expect(JSON.stringify(book)).toContain('hypothèse');
    const word = await (await JSZip.loadAsync(srv.file(plan.id, 'business-plan.docx'))).file('word/document.xml').async('string');
    expect(word).toContain('24,99 €');
    expect(word).not.toContain('{{');

    // What the plan supposed is known of the next result, with the same number.
    const after = await srv.facts(s.id);
    const machines = after.find((f) => f.label === 'Machines');
    expect(machines).toMatchObject({ value: 20000, status: 'hypothesis', origin: 'plan', version: 1 });
    const deck = await srv.reach((await srv.make(s.id, 'slides')).study.id);
    const slides = JSON.stringify(await readSlides(srv.file(deck.id, 'presentation.pptx')));
    for (const w of ['24,99 € [2]', '20 000 € (hypothèse)', '999 (non vérifié) clients']) expect(slides).toContain(w);
    expect(slides).not.toMatch(/\{\{|F\d/);

    const proto = await srv.reach((await srv.make(s.id, 'site')).study.id, (x) => x.awaiting === 'sheet');
    expect(proto.report.build.sheet.site).toBe(true);
    await srv.api('POST', `/api/research/${proto.id}/sheet`, {});
    const end = await srv.reach(proto.id);
    const page = srv.db.getArtifact(end.report.build.artifact_id).versions.at(-1).content;
    expect(page).toContain('Un abonnement coûte 24,99 € [2] dans la ville.');
    expect(page).toContain('[2] Prix');
    expect(page).toContain('Yoga, 45 places');
    expect(page).not.toMatch(/5 000 membres|\{\{fait/);

    // Not one search, and no page of a source in what the models read.
    expect(srv.searched.length).toBe(searches);
    for (const { all } of srv.seen.slice(calls)) expect(all).not.toContain('font du sport chaque semaine');
    expect(srv.seen.slice(calls).some(({ all }) => all.includes('# Faits de l’étude'))).toBe(true);
    // They are listed by their study, and go with it into a project.
    expect((await srv.get(s.id)).made_from.map((x) => x.recipe)).toEqual(['business-plan', 'slides', 'site']);
    const { id: project } = srv.db.saveProject({ name: 'Salle' });
    await srv.api('POST', `/api/research/${s.id}/project`, { project_id: project });
    expect((await srv.get(deck.id)).project_id).toBe(project);
    expect(srv.db.getArtifact(end.report.build.artifact_id).project_id).toBe(project);
    // A result has no report beside its files.
    expect(srv.research.made.last(`study:${deck.id}`).map((f) => f.name)).toEqual(['presentation.pptx']);
  }, 60_000);

  it('a point that is missing is searched alone, and the result is made again with it', async () => {
    const srv = await boot(answers);
    const s = await srv.study();
    const plan = await srv.reach((await srv.make(s.id, 'business-plan')).study.id);
    const [before, calls, report] = [srv.searched.length, srv.seen.length, s.markdown];
    const out = await srv.api('POST', `/api/research/${plan.id}/point`, { ask: 'Quel est le loyer d’un local commercial à Valenciennes ?' });
    expect(out.study.id).toBe(s.id);
    const now = await srv.reach(s.id, (x) => x.status === 'done' && x.report.points?.[0]?.done);
    const added = srv.searched.slice(before);
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((q) => /loyer/i.test(q))).toBe(true);
    // Nobody writes nor checks the report again.
    expect(srv.seen.slice(calls).every(({ a }) => !/Écris|Compare chaque/.test(a) || /recherches? web/.test(a))).toBe(true);
    expect(now.report.sections).toEqual(s.report.sections);
    expect(report).toBeTruthy();
    const rent = (await srv.facts(s.id)).find((f) => f.value === 140);
    expect(rent).toMatchObject({ unit: '€ par m²', sources: [3], origin: 'point' });
    expect(now.report.points[0].facts).toContain(rent.n);
    expect((await srv.get(plan.id)).home.points).toHaveLength(1);
    const again = await srv.api('POST', `/api/research/${plan.id}/relaunch`);
    expect(again.study.from_id).toBe(s.id);
    await srv.reach(again.study.id);
    expect((await srv.facts(again.study.id)).some((f) => f.value === 140)).toBe(true);
    // Made twice, the same hypotheses keep their numbers.
    expect((await srv.facts(s.id)).filter((f) => f.label === 'Machines')).toMatchObject([{ value: 20000, version: 1 }]);
    expect((await srv.get(again.study.id)).markdown).toContain('| Machines | 20 000 € (hypothèse) | Matériel de base |');
  }, 60_000);

  it('a study of before makes its facts at the first request; without any, it says why', async () => {
    const srv = await boot(answers);
    const s = await srv.study();
    const { checks: _c, ...old } = srv.research._row(s.id).report;
    srv.research._set(s.id, { report_json: JSON.stringify(old) });
    expect((await srv.facts(s.id)).map((f) => f.value)).toEqual(expect.arrayContaining([43000, 24.99]));
    expect(srv.research._row(s.id).report.checks).toBeUndefined();
    srv.research._set(s.id, { report_json: JSON.stringify({ sections: [] }) });
    expect(await srv.make(s.id, 'slides')).toMatchObject({ status_code: 409 });
    expect((await srv.make(s.id, 'detailed-report')).error).toBeTruthy();
    // A result stays whole when its study is deleted.
  }, 60_000);

  it('a business plan asked for at the launch is made after the check, from its facts', async () => {
    const srv = await boot(answers);
    const s = await srv.study({ recipe: { id: 'business-plan', answers: { known: 'loyer 2 000 €' } } });
    expect(s.steps.at(-1)).toMatchObject({ kind: 'build', state: 'done' });
    expect(s.report.build.sums.start).toBe(20000);
    expect(s.markdown).toContain('Donné par vous.');
    expect(srv.file(s.id, 'budget.xlsx').length).toBeGreaterThan(0);
  }, 60_000);

  it('a result outlives its study', async () => {
    const srv = await boot(answers);
    const s = await srv.study();
    const deck = await srv.reach((await srv.make(s.id, 'slides')).study.id);
    await srv.api('DELETE', `/api/research/${s.id}`);
    const left = await srv.get(deck.id);
    expect(left).toMatchObject({ status: 'done', home: null });
    expect((await srv.facts(deck.id)).length).toBeGreaterThan(1);
    expect((await srv.api('POST', `/api/research/${deck.id}/point`, { ask: 'Un loyer' })).status_code).toBe(409);
    const again = await srv.api('POST', `/api/research/${deck.id}/relaunch`);
    await srv.reach(again.study.id);
  }, 60_000);
});
it('shows a fact without a figure by its sentence', () => expect(shownOf(fact(1, null, '', { label: 'Une phrase.' }))).toBe('Une phrase.'));
