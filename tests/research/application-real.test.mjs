// Real cases, written without seeing the rules: they catch a rule that is the wrong way round, a missing one, and a missing field.
import { describe, expect, it } from 'vitest';
import { missingOf } from '../../server/research/build/application/docs.mjs';
import { askReal, playReal, realMissing } from '../../server/research/build/application/real.mjs';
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
    const a = { tests: { failed: 0, list: [] }, built: 'x', trial: { problems: [] }, proof: { steps: [], untried: [] }, real: open };
    expect(missingOf(a, s)).toHaveLength(2);
  });
});

describe('who writes the cases', () => {
  it('never sees the rules, and keeps only what a second reading finds again', async () => {
    const s = sheetOf([order('fin', 'debut')], undefined);
    const asked = [];
    const model = (answer) => ({ json: async (task, clean) => (asked.push(task), clean(answer)) });
    const ctx = { study: { question: 'Réserver des salles sans doublon' }, answer: () => '' };
    const kept = await askReal(ctx, s, { writer: model({ cases: CASES }), reader: model({ refused: [false, true, null] }), tablesText: tablesText(s) });
    expect(kept.map((c) => c.said)).toEqual(['Réserver de 10 h à 12 h', 'Finir avant de commencer']);
    for (const task of asked) expect(task).not.toMatch(/Horaires dans l’ordre|doit être après/);
    expect(asked[1]).not.toMatch(/→ (?:refusé|accepté)/);
  });
});
