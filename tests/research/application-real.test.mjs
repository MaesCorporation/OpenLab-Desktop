// Real cases, written without seeing the rules: they catch a rule that is the wrong way round, a missing one, and a missing field.
import { describe, expect, it } from 'vitest';
import { missingOf } from '../../server/research/build/application/docs.mjs';
import { askReal, playReal, realMissing, situations } from '../../server/research/build/application/real.mjs';
import { cleanAppSheet, tablesText } from '../../server/research/build/application/sheet.mjs';

const TABLES = [
  { name: 'salles', one: 'salle', fields: [{ label: 'Nom', type: 'text', required: true }] },
  {
    name: 'réservations',
    one: 'réservation',
    fields: [
      { label: 'Salle', type: 'link', to: 'salles', required: true },
      { label: 'Jour', type: 'date', required: true },
      { label: 'Début', type: 'time', required: true },
      { label: 'Fin', type: 'time', required: true },
    ],
  },
];
const order = (first, next) => ({ table: 'reservations', label: 'Horaires dans l’ordre', kind: 'order', first, next, same: false });
const APART = { table: 'reservations', label: 'Une salle à la fois', kind: 'apart', same: ['salle', 'jour'], from: 'debut', to: 'fin' };
const line = (debut, fin) => ({ salle: 1, jour: '2026-06-17', debut, fin });
const CASES = [
  { said: 'Réserver de 10 h à 12 h', table: 'reservations', record: line('10:00', '12:00'), others: { salles: [{ id: 1 }] }, refused: false },
  { said: 'Finir avant de commencer', table: 'reservations', record: line('12:00', '10:00'), others: { salles: [{ id: 1 }] }, refused: true },
  {
    said: 'Deux réservations qui se chevauchent',
    table: 'reservations',
    record: line('11:00', '13:00'),
    others: { salles: [{ id: 1 }], reservations: [{ id: 1, ...line('10:00', '12:00') }] },
    refused: true,
  },
];
const sheetOf = (rules, real = CASES, tables = TABLES) => cleanAppSheet({ name: 'Salles', tables, rules, real }, 'Réserver des salles', 0, null, { proposed: true });
const gaps = (s) => s.real.filter((c) => c.gap).map((c) => c.said);

describe('real cases on the sheet', () => {
  it('says nothing of a right sheet, and stays the same when it is read again', () => {
    const s = sheetOf([order('debut', 'fin'), APART]);
    expect(s.rules).toHaveLength(2);
    expect(s.real).toHaveLength(3);
    expect(gaps(s)).toEqual([]);
    expect(cleanAppSheet(structuredClone(s), 'Réserver des salles').real).toEqual(s.real);
  });

  it('finds the two errors of the sheet of the rooms: times the wrong way round, and lines that cross', () => {
    const s = sheetOf([order('fin', 'debut'), { table: 'reservations', label: 'Pas deux fois', kind: 'once', same: ['salle', 'jour', 'debut'] }]);
    expect(s.real.find((c) => c.said.startsWith('Réserver')).gap).toContain('Horaires dans l’ordre');
    expect(gaps(s)).toContain('Deux réservations qui se chevauchent');
    expect(gaps(s)).toContain('Finir avant de commencer');
    expect(s.real.find((c) => c.said.startsWith('Deux')).gap).toMatch(/^(?:rien sur la fiche|seule « Horaires)/);
    const missing = realMissing(s, []);
    expect(missing).toHaveLength(3);
  });

  it('finds a budget without a limit, with or without a field for it', () => {
    const real = [{ said: 'Une dépense qui dépasse la limite du mois', refused: true, cannot: 'aucun champ pour la limite' }];
    const tables = [{ name: 'dépenses', one: 'dépense', fields: [{ label: 'Montant', type: 'money', required: true }] }];
    expect(sheetOf([], real, tables).real[0].gap).toContain('aucun champ pour la limite');
    const two = [
      { name: 'catégories', one: 'catégorie', fields: [{ label: 'Nom', type: 'text', required: true }, { label: 'Limite', type: 'money', required: true }] },
      { name: 'dépenses', one: 'dépense', fields: [{ label: 'Catégorie', type: 'link', to: 'catégories', required: true }, { label: 'Montant', type: 'money', required: true }] },
    ];
    const over = [{ said: 'Dépasser la limite', table: 'depenses', record: { categorie: 1, montant: 120 }, others: { categories: [{ id: 1, limite: 100 }] }, refused: true }];
    expect(gaps(sheetOf([], over, two))).toEqual(['Dépasser la limite']);
    const most = { table: 'depenses', label: 'Limite du budget', kind: 'most', same: ['categorie'], of: 'montant', max: 'categorie.limite' };
    expect(gaps(sheetOf([most], over, two))).toEqual([]);
  });

  it('keeps, and says, a case whose fields the person took away', () => {
    const s = sheetOf([order('debut', 'fin'), APART]);
    s.tables[1].fields = s.tables[1].fields.filter((f) => f.key !== 'fin');
    s.rules = [];
    expect(cleanAppSheet(s, 'x').real.every((c) => c.gap)).toBe(true);
  });
});

describe('real cases in the application', () => {
  const s = sheetOf([order('debut', 'fin'), APART]);
  it('is complete only when every case was played as expected', async () => {
    const right = await playReal(s, async (c) => c.refused, async () => {});
    expect(realMissing(s, right)).toEqual([]);
    const open = await playReal(s, async () => false, async () => {});
    expect(realMissing(s, open)).toHaveLength(2);
    const unplayed = await playReal(s, async () => null, async () => {});
    expect(realMissing(s, unplayed)).toHaveLength(3);
    expect(realMissing({ ...s, real: [] }, [])).toHaveLength(1);
    expect(realMissing({ ...s, real: undefined }, undefined)).toEqual([]);
    // One kind of case only: it could accept everything.
    const only = { ...s, real: s.real.filter((c) => !c.refused) };
    expect(realMissing(only, right)).toEqual([expect.stringMatching(/^aucun cas à refuser/)]);
    const a = { tests: { failed: 0, list: [] }, built: 'x', trial: { problems: [] }, proof: { steps: [], untried: [] }, real: open };
    expect(missingOf(a, s)).toHaveLength(2);
  });
});

describe('who writes the cases', () => {
  it('never sees the rules, judges what the fields make possible, and keeps only what both agree on', async () => {
    const s = sheetOf([order('fin', 'debut')], undefined);
    const asked = [];
    const good = (task) =>
      Object.fromEntries(
        [...task.matchAll(/^(\d+)\. .*?(\{.*)$/gm)].map(([, n, x]) => {
          const { ligne, ['déjà là']: there } = JSON.parse(x);
          const over = (there.reservations || []).some((y) => y.debut < ligne.fin && ligne.debut < y.fin);
          return [n, !ligne.debut ? 'pas sûr' : ligne.fin <= ligne.debut || over ? 'refuser' : 'accepter'];
        })
      );
    const model = (id, unsure) => ({
      model: id,
      json: async (task, clean) => {
        asked.push(task);
        const v = /Écris 4 à/.test(task) ? { cases: [{ ...CASES[0], refused: true }] } : { ...good(task), ...unsure };
        return clean(v);
      },
    });
    const ctx = { study: { question: 'Réserver des salles sans doublon' }, answer: () => '', model: 'a' };
    const cases = await askReal(ctx, s, { writer: model('a'), reader: model('b'), tablesText: tablesText(s) });
    expect(cases.filter((c) => c.refused).map((c) => c.said)).toEqual(['réservation : « Fin » avant « Début »', 'réservation : même salle, en partie au même moment qu’une autre']);
    // The case that the first one judged wrongly is not kept.
    expect(cases.map((c) => c.said)).not.toContain(CASES[0].said);
    for (const task of asked) expect(task).not.toMatch(/Horaires dans l’ordre|doit être après/);
    const found = cleanAppSheet({ ...s, real: cases }, 'x').real.filter((c) => c.gap).map((c) => c.said);
    expect(found).toHaveLength(4);
    // One voice against: the lines that cross are not kept. A start before its end needs nobody.
    const doubt = await askReal({ ...ctx, model: 'c', json: async (task, clean) => clean({ 1: 'pas sûr', 2: 'pas sûr', 3: 'pas sûr' }) }, s, { writer: model('a'), reader: model('b'), tablesText: tablesText(s) });
    expect(doubt.map((c) => [c.said, c.refused])).toEqual([['réservation : « Fin » avant « Début »', true], ['réservation : « Fin » après « Début »', false]]);
  });
});

it('the thing that is shared is what counts: the same room for two people, before the same person twice', () => {
  const s = cleanAppSheet(
    { name: 'Salles', tables: [{ name: 'membres', one: 'membre', fields: [{ label: 'Nom', type: 'text', required: true }] }, TABLES[0], { ...TABLES[1], fields: [{ label: 'Membre', type: 'link', to: 'membres', required: true }, ...TABLES[1].fields] }] },
    'x'
  );
  const list = situations(s).filter((x) => /en partie au même moment/.test(x.said));
  expect(list.map((x) => x.said)).toEqual(['réservation : même salle, en partie au même moment qu’une autre', 'réservation : même membre, en partie au même moment qu’une autre']);
  const [{ record, others }] = list;
  expect(record.salle).toBe(others.reservations[0].salle);
  expect(record.membre).not.toBe(others.reservations[0].membre);
});

it('a return comes after its loan: nobody is asked', () => {
  const s = cleanAppSheet({ name: 'Livres', tables: [{ name: 'livres', one: 'livre', fields: [{ label: 'Titre', type: 'text', required: true }, { label: 'Date de prêt', type: 'date' }, { label: 'Date de retour prévue', type: 'date' }] }] }, 'x');
  expect(situations(s).filter((x) => /prêt/.test(x.said)).map((x) => [x.said, x.sure])).toEqual([
    ['livre : « Date de retour prévue » après « Date de prêt »', false],
    ['livre : « Date de retour prévue » avant « Date de prêt »', true],
  ]);
});
