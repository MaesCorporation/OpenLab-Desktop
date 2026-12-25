// The common rules, values, actions and figures of an application, carried out by the code: what a real local model could not
// build becomes a strict form, is refused aloud, or is judged by examples that nobody changes afterwards.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setServerLang } from '../../server/i18n.mjs';
import { Applications } from '../../server/research/build/application/application.mjs';
import { agrees, caseWords, casesOf, dated, fitExamples } from '../../server/research/build/application/cases.mjs';
import { missingOf } from '../../server/research/build/application/docs.mjs';
import { inOrder } from '../../server/research/build/application/proof.mjs';
import { formFile, namesOf } from '../../server/research/build/application/forms.mjs';
import { askFor, businessIndex, contractFile, modulesOf } from '../../server/research/build/application/modules.mjs';
import { cleanAppSheet, cleanExamples } from '../../server/research/build/application/sheet.mjs';
import { migrationFor, skeleton } from '../../server/research/build/application/skeleton.mjs';
import { tempDir } from '../security/helpers.mjs';
import { without } from './application.helpers.mjs';

afterEach(() => setServerLang('fr'));

/** A library of tools: objects, members, loans, and the visits made for a loan. */
const TABLES = [
  { one: 'objet', many: 'objets', fields: [{ label: 'Nom', type: 'text', required: true }, { label: 'Quantité', type: 'number' }, { label: 'Seuil', type: 'number' }, { label: 'Prix', type: 'money' }] },
  { one: 'membre', many: 'membres', fields: [{ label: 'Nom', type: 'text', required: true }, { label: 'Statut', type: 'choice', choices: ['Actif', 'Urgence', 'Parti'] }, { label: 'Départ', type: 'date' }] },
  {
    one: 'prêt',
    many: 'prêts',
    fields: [
      { label: 'Objet', type: 'link', to: 'objets', required: true },
      { label: 'Membre', type: 'link', to: 'membres' },
      { label: 'Début', type: 'date' },
      { label: 'Fin prévue', type: 'date' },
      { label: 'Retour', type: 'date' },
      { label: 'Nombre', type: 'number' },
      { label: 'État', type: 'choice', choices: ['Demandé', 'Sorti', 'Rendu', 'Payé'] },
      { label: 'Note', type: 'long' },
    ],
  },
  { one: 'visite', many: 'visites', fields: [{ label: 'Prêt', type: 'link', to: 'prêts', required: true }, { label: 'De', type: 'time' }, { label: 'À', type: 'time' }, { label: 'Faite', type: 'yesno' }] },
];
const OUT = 'etat = Sorti';
const PARTS = {
  rules: [
    { table: 'prêts', label: 'Fin après début', kind: 'order', first: 'debut', next: 'fin_prevue' },
    // “Do not lend more than there is”, where a loan has no quantity: each one counts for one.
    { table: 'prêts', label: 'Pas plus que le stock', kind: 'most', same: ['objet'], max: 'objet.quantite', when: [OUT] },
    // Two ideas in one sentence, once: “only for a loan that is back, and never once it is paid”.
    { table: 'visites', label: 'Visite d’un prêt rendu', kind: 'refuse', when: ['pret.etat != Rendu | Payé'] },
    { table: 'prêts', label: 'Payé ne change plus', kind: 'locked', field: 'etat', once: ['etat = Payé'] },
    { table: 'visites', label: 'Une visite à la fois', kind: 'apart', same: ['pret'], from: 'de', to: 'a' },
  ],
  computed: [
    { table: 'objets', label: 'Stock libre', type: 'number', kind: 'total', plus: ['quantite', { sum: 'nombre', of: 'prets', when: ['etat = Rendu'] }], minus: [{ sum: 'nombre', of: 'prets', when: [OUT] }] },
    { table: 'objets', label: 'À commander', type: 'text', kind: 'test', when: ['stock_libre <= seuil'] },
    { table: 'prêts', label: 'Jours de retard', type: 'number', kind: 'late', planned: 'fin_prevue', done: 'retour' },
    { table: 'membres', label: 'Adhésion', type: 'text', kind: 'words', cases: [{ when: ['statut = Actif', ['depart empty', 'depart >= today']], say: 'Actif' }], otherwise: 'Parti' },
  ],
  actions: [
    // What it changes is in two lists.
    { table: 'visites', label: 'Terminer la visite', kind: 'set', set: { faite: true, 'pret.etat': 'Payé', retour: 'today' } },
    { table: 'prêts', label: 'Ajouter une note', kind: 'set', when: ['etat = Sorti | Rendu'], ask: { field: 'note', how: 'append' } },
  ],
  indicators: [
    { label: 'Membres urgents servis', type: 'number', kind: 'count', of: 'membres', when: ['statut = Urgence'], some: [{ of: 'prets', when: ['etat = Sorti | Demandé'] }] },
    { label: 'Valeur dehors', type: 'money', kind: 'sum', of: 'prets', field: 'objet.prix', when: [OUT] },
  ],
};
const sheetOf = (parts = PARTS, o = { proposed: true }) => cleanAppSheet({ name: 'Outils', goal: 'Prêter', tables: TABLES, ...parts }, 'x', 0, null, o);
const KINDS = ['rules', 'computed', 'actions', 'indicators'];
const allOf = (sheet) => KINDS.flatMap((kind) => sheet[kind].map((part) => ({ kind, part })));

/** The files of an application whose business is only forms, and its own tests, really run. */
function tested(sheet, more = {}, dir = tempDir()) {
  const names = namesOf(sheet.tables, sheet.computed);
  const a = new Applications({ dataDir: dir, ...without().options });
  const { sql } = migrationFor(sheet, null);
  const own = modulesOf(sheet).filter((m) => m.part.form || m.file in more);
  const files = {
    ...skeleton(sheet, { version: 1, migrations: [{ name: '001.sql', sql }] }),
    'server/examples.json': JSON.stringify(fitExamples(cleanExamples(null, sheet), sheet)),
    ...Object.fromEntries(own.map((m) => [m.file, more[m.file] ?? formFile(m.kind, m.part, names, dated(casesOf(m.kind, m.part, names), m.kind, m.part, names))])),
    'business/index.mjs': businessIndex(own),
    'business/contract.json': contractFile(own),
  };
  for (const [f, c] of Object.entries(files)) a.write('essai', f, c);
  a._prepare('essai');
  const r = spawnSync(process.execPath, ['.openlab/inside.mjs', 'test', 'business.test.mjs'], { cwd: path.dirname(a.project('essai')), encoding: 'utf8' });
  const said = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  return { a, passed: said.filter((x) => x.test && x.ok).length, failed: said.filter((x) => x.test && !x.ok).map((x) => `${x.test}: ${x.why}`) };
}

describe('the lines a small model could not build', () => {
  it('are read as strict forms, and their examples pass in the application itself', () => {
    const sheet = sheetOf();
    expect(sheet.refused).toBeUndefined();
    expect(sheet.clashes).toBeUndefined();
    for (const { part } of allOf(sheet)) expect(part.form, part.label).toBeTruthy();
    const { passed, failed } = tested(sheet);
    expect(failed).toEqual([]);
    expect(passed).toBe(allOf(sheet).length + 1);
  });
  it('a loan due yesterday and not back is late; one due today is not', () => {
    const { says, how } = sheetOf().computed.find((c) => c.label === 'Jours de retard');
    expect(how).toMatch(/jusqu’à aujourd’hui tant que c’est vide/);
    expect(says).toContain('prêt (fin prévue : hier ; retour : vide) → 1');
    expect(says).toContain('prêt (fin prévue : aujourd’hui ; retour : vide) → 0');
  });
  it('what comes back is never counted as gone', () => {
    const sheet = sheetOf();
    const part = sheet.computed.find((c) => c.label === 'Stock libre');
    const names = namesOf(sheet.tables, sheet.computed);
    const world = { record: { id: 1, quantite: 10 }, others: { prets: [{ id: 1, objet: 1, nombre: 4, etat: 'Sorti' }, { id: 2, objet: 1, nombre: 3, etat: 'Rendu' }, { id: 3, objet: 2, nombre: 9, etat: 'Sorti' }] } };
    expect(agrees('computed', part, names, { ...world, expected: 9 })).toBe(true);
    expect(agrees('computed', part, names, { ...world, expected: 3 })).toBe(false);
    // The stock that another value reads is the same one.
    expect(sheet.computed.find((c) => c.label === 'À commander').type).toBe('yesno');
  });
  it('what cannot be built is refused aloud, with the reason, and stays on the sheet', () => {
    const { refused, rules, actions } = sheetOf({
      rules: [
        { table: 'prêts', label: 'Quantité disponible', kind: 'refuse', when: [] },
        { table: 'prêts', label: 'Heure réelle', kind: 'order', first: 'debut', next: 'heure_reelle' },
        { table: 'prêts', label: 'Mauvais état', kind: 'refuse', when: ['etat = Perdu'] },
      ],
      actions: [{ table: 'prêts', label: 'Noter une sortie', how: 'ajouter une ligne Sorti au prêt' }],
    });
    expect([rules, actions]).toEqual([[], []]);
    expect(refused.map((x) => [x.label, x.why])).toEqual([
      ['Quantité disponible', 'elle ne dit pas ce qui est refusé'],
      ['Heure réelle', expect.stringMatching(/« heure_reelle » n’est nulle part/)],
      ['Mauvais état', '« Perdu » n’est pas un choix de « État »'],
      ['Noter une sortie', expect.stringMatching(/se fait avec le formulaire/)],
    ]);
    // The same from the user: the application is never called complete without it.
    const mine = sheetOf({ actions: [{ table: 'prêts', label: 'Noter une sortie', how: 'ajouter une ligne Sorti au prêt' }] }, {});
    expect(missingOf({ tests: { failed: 0 }, built: 'x', trial: { problems: [] } }, mine)).toEqual([expect.stringMatching(/« Noter une sortie » n’est pas dans l’application/)]);
  });
  it('two rules that no line can follow together are seen before anything is built', () => {
    const rule = (label, first, next) => ({ table: 'prêts', label, kind: 'order', first, next });
    const both = sheetOf({ rules: [rule('A', 'debut', 'fin_prevue'), rule('B', 'fin_prevue', 'debut')] });
    expect(both.clashes).toBeUndefined(); // an empty date follows both
    const strict = structuredClone(TABLES);
    for (const f of strict[2].fields.slice(2, 4)) f.required = true;
    expect(sheetOf({ tables: strict, rules: [rule('A', 'debut', 'fin_prevue'), rule('B', 'fin_prevue', 'debut')] }).clashes).toEqual([{ a: 'A', b: 'B' }]);
  });
  it('the words of the user are never replaced by a form read before they changed', () => {
    const sheet = sheetOf();
    const [first, ...rules] = sheet.rules;
    const next = cleanAppSheet({ ...sheet, rules: [{ ...first, how: 'refuser le dimanche' }, ...rules] }, 'x', 0, sheet);
    expect(next.rules[0]).toEqual({ table: 'prets', label: 'Fin après début', how: 'refuser le dimanche' });
    expect(next.rules.slice(1).every((r) => r.form)).toBe(true);
  });
});

describe('what has no form', () => {
  const how = 'refuser si la note cite un nom de membre';
  const judges = { how, list: [{ record: { note: 'Pour Camille' }, others: { membres: [{ id: 1, nom: 'Camille' }] }, refused: true }, { record: { note: 'Fragile' }, others: { membres: [{ id: 1, nom: 'Camille' }] }, refused: false }] };
  const sheet = sheetOf({ rules: [{ table: 'prêts', label: 'Pas de nom', how, judges }] }, {});
  const [m] = modulesOf(sheet);
  const file = (test, cases = '') => `export const rule = { field: 'note', check(record, h) { return ${test} ? 'Pas de nom ici.' : ''; }${cases} };`;
  const NAMED = "h.all('membres').some((x) => (record.note || '').includes(x.nom))";
  it('is judged by the examples of the sheet: those of the file change nothing', () => {
    expect(sheet.rules[0].says[0]).toBe('prêt (note : « Pour Camille »), avec membre (nom : « Camille ») → refusé');
    expect(askFor(m, sheet)).toMatch(/acceptés d’avance[^]*N’écris pas « cases »/);
    expect(askFor(m, sheet)).not.toMatch(/cases: \[/);
    expect(tested(sheet, { [m.file]: file(NAMED) }).failed).toEqual([]);
    // A wrong rule that brings its own cases to say it is right.
    const lies = tested(sheet, { [m.file]: file("record.note === 'x'", ", cases: [{ record: { note: 'x' }, refused: true }, { record: {}, refused: false }]") });
    expect(lies.failed.join()).toMatch(/cas 1 : attendu refusé, obtenu accepté/);
  });
  it('an example that names what does not exist is not kept', () => {
    const bad = { how, list: [judges.list[0], { record: { note: 'a' }, others: { members: [{ id: 1 }] }, refused: false }] };
    expect(sheetOf({ rules: [{ table: 'prêts', label: 'Pas de nom', how, judges: bad }] }, {}).rules[0].judges).toBeUndefined();
  });
});

it('invented lines follow the rules of the sheet, or are left out', () => {
  const sheet = sheetOf({ rules: [PARTS.rules[0], { table: 'prêts', label: 'Un à la fois', kind: 'once', same: ['objet'], when: [OUT] }] });
  const raw = cleanExamples({ prets: Array.from({ length: 5 }, () => ({ objet: 1, debut: 4, fin_prevue: -4, etat: 'Sorti' })) }, sheet);
  const { prets } = fitExamples(raw, sheet);
  expect(prets.length).toBeGreaterThan(2);
  expect(prets.every((p) => p.fin_prevue > p.debut)).toBe(true);
});

it('in English, the same forms and the same results', () => {
  setServerLang('en');
  const sheet = sheetOf();
  const names = namesOf(sheet.tables, sheet.computed);
  for (const { kind, part } of allOf(sheet)) expect(casesOf(kind, part, names)?.length, part.label).toBeGreaterThan(0);
  expect(sheet.rules[0].how).toBe('“fin prévue” must be after “début”; equal is refused');
  expect(caseWords('rules', sheet.rules[0], names, casesOf('rules', sheet.rules[0], names)[0])).toMatch(/yesterday\) → refused$/);
});

describe('a day and its hour taken together', () => {
  const TABLES = [
    { name: 'salles', one: 'salle', fields: [{ label: 'Nom', type: 'text', required: true }] },
    { name: 'réservations', one: 'réservation', fields: [{ label: 'Salle', type: 'link', to: 'salles', required: true }, ...['Date de début', 'Date de fin'].map((label) => ({ label, type: 'date', required: true })), ...['Heure de début', 'Heure de fin'].map((label) => ({ label, type: 'time', required: true }))] },
  ];
  const START = ['date_de_debut', 'heure_de_debut'];
  const END = ['date_de_fin', 'heure_de_fin'];
  const sheet = (rules) => cleanAppSheet({ name: 'Salles', tables: TABLES, rules }, 'x', 0, null, { proposed: true });
  const RULES = [
    { table: 'reservations', label: 'Fin après début', kind: 'order', first: START, next: END, same: false },
    { table: 'reservations', label: 'Une salle à la fois', kind: 'apart', same: ['salle'], from: START, to: END },
  ];
  it('the same day, the hour decides; over the night, the day does', () => {
    const s = sheet(RULES);
    expect(s.rules.map((r) => r.form.kind)).toEqual(['order', 'apart']);
    // Read again, as each time it is shown, kept or agreed to: the hour is still there.
    const again = cleanAppSheet(structuredClone(s), 'x');
    expect(again.rules).toEqual(s.rules);
    const names = namesOf(s.tables, []);
    const at = (d1, h1, d2, h2) => ({ salle: 1, date_de_debut: d1, heure_de_debut: h1, date_de_fin: d2, heure_de_fin: h2 });
    const refused = (i, record, before) => !agrees('rules', s.rules[i], names, { record, others: { salles: [{ id: 1 }], reservations: before ? [{ id: 9, ...before }] : [] }, refused: false });
    expect([refused(0, at(1, '10:00', 1, '12:00')), refused(0, at(1, '12:00', 1, '10:00')), refused(0, at(1, '22:00', 2, '02:00')), refused(0, at(2, '10:00', 1, '12:00'))]).toEqual([false, true, false, true]);
    const night = at(1, '22:00', 2, '02:00');
    expect([refused(1, at(2, '01:00', 2, '03:00'), night), refused(1, at(2, '02:00', 2, '04:00'), night), refused(1, at(1, '10:00', 1, '12:00'), night)]).toEqual([true, false, false]);
  });
  it('the lines that OpenLab writes to try an application follow it too', () => {
    const s = sheet(RULES);
    const body = { date_de_debut: '2026-06-15', heure_de_debut: '09:00', date_de_fin: '2026-06-15', heure_de_fin: '09:00' };
    inOrder(body, {}, s.rules, 'reservations');
    expect(`${body.date_de_fin}T${body.heure_de_fin}` > `${body.date_de_debut}T${body.heure_de_debut}`).toBe(true);
  });
  it('two conditions in one are two, and what is not a value is not kept as one', () => {
    const one = sheet([{ table: 'salles', label: 'Pas de vide', kind: 'refuse', when: ["nom = Salle X' AND nom != Autre"] }]);
    expect(one.rules[0].form.when).toHaveLength(2);
    expect(sheet([{ table: 'salles', label: 'Faux', kind: 'refuse', when: ['nom = X OR (nom = Y)'] }]).rules.every((r) => !r.form)).toBe(true);
  });
});
