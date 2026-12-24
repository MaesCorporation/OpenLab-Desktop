// The parts of a complete application that need no study: its sheet, whatever a model wrote in it, and the files that the code
// makes from it. The tests that come with each application are really run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { setServerLang } from '../../server/i18n.mjs';
import { holdsSecret } from '../../server/proactive/policy.mjs';
import { Applications } from '../../server/research/build/application/application.mjs';
import { documents, levelName, missingOf } from '../../server/research/build/application/docs.mjs';
import { archive } from '../../server/research/build/application/make.mjs';
import { askWho, businessIndex, codeIn, contractFile, faultsIn, modulesOf, signOf } from '../../server/research/build/application/modules.mjs';
import { appSheetText, cleanAppSheet, cleanExamples, nameFor } from '../../server/research/build/application/sheet.mjs';
import { migrationFor, skeleton, slugOf } from '../../server/research/build/application/skeleton.mjs';
import JSZip from 'jszip';
import { tempDir } from '../security/helpers.mjs';
import { ACTION, COMPUTED, FIGURE, FILES, LOANS, LOANS_BUSINESS, RULE, without } from './application.helpers.mjs';

afterEach(() => setServerLang('fr'));
const QUESTION = 'Une application pour suivre les prêts de matériel';
const apps = (dir, o) => new Applications({ dataDir: dir, ...without(o).options });

/** Writes an application in an empty folder. */
function put(sheet, { more = {}, name = 'essai', dir = tempDir(), schema = null, migrations = [] } = {}) {
  const a = apps(dir);
  const step = migrationFor(sheet, schema);
  const list = [...migrations, ...(step.sql ? [{ name: `${String(migrations.length + 1).padStart(3, '0')}.sql`, sql: step.sql }] : [])];
  const files = { ...skeleton(sheet, { version: list.length, migrations: list }), 'server/examples.json': JSON.stringify(cleanExamples(null, sheet)), ...more };
  const own = modulesOf(sheet).filter((m) => m.file in more);
  files['business/index.mjs'] = businessIndex(own);
  files['business/contract.json'] = contractFile(own);
  for (const [f, content] of Object.entries(files)) a.write(name, f, content);
  return { a, dir, name, files, schema: step.schema, migrations: list, root: a.project(name) };
}
/** Its own tests, run for real. @returns {{passed:string[], failed:string[]}} */
function tested({ a, name, root }, ...files) {
  a._prepare(name);
  const r = spawnSync(process.execPath, ['.openlab/inside.mjs', 'test', ...files], { cwd: path.dirname(root), encoding: 'utf8' });
  const said = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  return { passed: said.filter((x) => x.ok).map((x) => x.test), failed: said.filter((x) => x.test && !x.ok).map((x) => `${x.test}: ${x.why}`), output: r.stdout + r.stderr };
}

const ONE = { name: 'Carnet', goal: 'Garder des idées', tables: [{ one: 'idée', many: 'idées', fields: [{ label: 'Titre', type: 'text' }, { label: 'Prix', type: 'money', min: 0 }, { label: 'Heure', type: 'time' }, { label: 'Faite', type: 'yesno' }, { label: 'Détail', type: 'long' }] }] };
const ROLES = [{ name: 'Responsable', can: 'all' }, { name: 'Bénévole', can: 'write' }, { name: 'Visiteur', can: 'read' }];

describe('the files the code makes, from several sheets', () => {
  it.each([
    ['one table', ONE, 13],
    ['linked tables', LOANS, 15],
    ['accounts and roles', { ...LOANS, roles: ROLES }, 20],
    ['nothing usable from the model', null, 13],
  ])('%s: its own tests pass, on a real server and a real database', (_what, raw, least) => {
    const made = put(cleanAppSheet(raw, QUESTION));
    const { passed, failed, output } = tested(made);
    expect(failed, output).toEqual([]);
    expect(passed.length).toBeGreaterThanOrEqual(least);
  });

  it('in English too, and its words come from one file', () => {
    setServerLang('en');
    const made = put(cleanAppSheet({ name: 'Ideas', tables: [{ one: 'idea', many: 'ideas', fields: [{ label: 'Title', type: 'text' }, { label: 'Day', type: 'date' }] }] }, 'x'));
    expect(tested(made).failed).toEqual([]);
    expect(made.files['shared/words.mjs']).toMatch(/save: "Save"/);
    expect(made.files['shared/words.mjs']).not.toMatch(/Enregistrer/);
    expect(made.files['web/index.html']).toContain('lang="en"');
  });

  it('a file of the template that is broken is seen by these tests', () => {
    const sheet = cleanAppSheet(LOANS, QUESTION);
    const made = put(sheet);
    const break_ = (file, from, to) => {
      const now = made.files[file];
      expect(now).toContain(from);
      made.a.write('essai', file, now.replace(from, to));
      const { failed, output } = tested(made);
      made.a.write('essai', file, now);
      return failed.length + (/tests/.test(output) ? 0 : 1);
    };
    // The server checks by itself what the form checks.
    expect(break_('server/domain.mjs', 'const { record, errors } = validate(table, input);', 'const { record } = validate(table, input); const errors = {};')).toBeGreaterThan(0);
    expect(break_('server/app.mjs', 'if (held.length) throw', 'if (false) throw')).toBeGreaterThan(0);
    expect(break_('server/app.mjs', "if (!/^(127\\.0\\.0\\.1|localhost)(:\\d+)?$/.test(host))", 'if (false)')).toBeGreaterThan(0);
    const locked = put(cleanAppSheet({ ...LOANS, roles: ROLES }, QUESTION));
    locked.a.write('essai', 'server/people.mjs', locked.files['server/people.mjs'].replace('RANK[person.can] >= RANK[what]', 'true'));
    expect(tested(locked, 'access.test.mjs').failed.length).toBeGreaterThan(0);
  });

  it('the same description refuses a wrong entry in the form and on the server', () => {
    const { files } = put(cleanAppSheet(LOANS, QUESTION));
    expect(files['web/Form.jsx']).toContain("from '../shared/validate.mjs'");
    expect(files['server/domain.mjs']).toContain("from '../shared/validate.mjs'");
  });

  it('exact versions, a lock file with fingerprints, and no install script here', () => {
    const { files } = put(cleanAppSheet(ONE, 'x'));
    const pkg = JSON.parse(files['package.json']);
    const lock = JSON.parse(files['package-lock.json']);
    expect(Object.keys(pkg.devDependencies).sort()).toEqual(['@vitejs/plugin-react', 'react', 'react-dom', 'vite']);
    expect(pkg.dependencies).toBeUndefined();
    for (const v of Object.values(pkg.devDependencies)) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.packages[''].devDependencies).toEqual(pkg.devDependencies);
    for (const [at, p] of Object.entries(lock.packages).filter(([k]) => k)) {
      expect(p.integrity, at).toMatch(/^sha512-/);
      expect(p.resolved, at).toMatch(/^https:\/\/registry\.npmjs\.org\//);
      if (p.hasInstallScript) expect(p.optional && p.os, at).toEqual(['darwin']);
    }
  });
});

describe('a sheet, whatever a model wrote in it', () => {
  it('a name never becomes a path, a request to the database or a piece of code', () => {
    const evil = ['../../etc/passwd', '"; DROP TABLE x; --', '<img src=x onerror=alert(1)>', '`${process.exit()}`', '__proto__', 'constructor', 'id', '..\\..\\windows', '日本', ''];
    const sheet = cleanAppSheet({ name: '../../sortie "}; <script>', tables: evil.slice(0, 4).map((n) => ({ one: n, many: n, fields: [...evil.map((label) => ({ label, type: 'text' })), { label: 'Où', type: 'link', to: evil[0] }] })) }, 'x');
    for (const t of sheet.tables) {
      expect(t.key).toMatch(/^[a-z][a-z0-9_]*$/);
      for (const f of t.fields) expect(f.key).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(new Set(t.fields.map((f) => f.key)).size).toBe(t.fields.length);
    }
    const made = put(sheet);
    expect(Object.keys(made.files).every((f) => !f.includes('..'))).toBe(true);
    expect(made.files['web/index.html']).not.toContain('<script>');
    expect(tested(made).failed).toEqual([]);
    expect(slugOf('../../sortie')).toBe('sortie');
    expect(slugOf('日本')).toBe('application');
    for (const w of ['id', 'constructor', 'created_at', 'people']) expect(nameFor(w)).not.toBe(w);
  });

  it('a file is never written outside its project', () => {
    const { a } = put(cleanAppSheet(ONE, 'x'));
    for (const f of ['../x', '../../x', '..', 'a/../../x']) expect(() => a.write('essai', f, 'x'), f).toThrow();
    for (const n of ['..', '../x', 'a/b', '.packages', '']) expect(() => a.dir(n), n).toThrow();
  });

  it('types that do not exist, links that lead nowhere and circles become something that works', () => {
    const sheet = cleanAppSheet(
      {
        tables: [
          { one: 'Chantier', many: 'Chantiers', fields: [{ label: 'Nom', type: 'varchar(255)' }, { label: 'Devis', type: 'prix HT' }, { label: 'Client', type: 'link', to: 'clients' }, { label: 'Équipe', type: 'link', to: 'licornes' }, { label: 'Avancement', type: 'enum', options: ['Prévu', 'Fini'] }, { label: 'Seul', type: 'choice', choices: ['x'] }, { label: 'Fin', type: 'datetime' }, { label: 'ID', type: 'integer' }] },
          { one: 'client', many: 'clients', fields: [{ label: 'Nom' }, { label: 'Dernier chantier', type: 'link', to: 'chantiers', required: true }] },
          { one: 'vide', many: 'vides', fields: [] },
          'n’importe quoi',
        ],
        roles: 'personne',
        screens: [{ title: 'Planning', kind: 'calendrier' }],
      },
      'x'
    );
    expect(sheet.tables.map((t) => t.key)).toEqual(['chantiers', 'clients']);
    expect(Object.fromEntries(sheet.tables[0].fields.map((f) => [f.key, f.type]))).toEqual({ nom: 'text', devis: 'money', client: 'link', equipe: 'text', avancement: 'choice', seul: 'text', fin: 'date' });
    expect(sheet.screens.map((s) => s.kind)).toEqual(['home', 'agenda', 'list', 'list']);
    // One of the two links of the circle is not required: a first line can be written.
    expect(sheet.order).toEqual(['chantiers', 'clients']);
    expect(sheet.tables[0].fields.find((f) => f.type === 'link').required).toBeUndefined();
    expect(sheet.roles).toEqual([]);
    expect(tested(put(sheet)).failed).toEqual([]);
  });

  it('the same link is not said from both sides, and a field is not computed again beside itself', () => {
    const sheet = cleanAppSheet(
      {
        tables: [
          { name: 'clients', one: 'client', fields: [{ label: 'Nom' }, { label: 'Historique', type: 'link', to: 'visites' }, { label: 'Visites prévues', type: 'link', to: 'visites' }] },
          { name: 'visites', one: 'visite', fields: [{ label: 'Client', type: 'link', to: 'clients' }, { label: 'Reste à payer', type: 'money' }] },
        ],
        computed: [{ table: 'visites', label: 'Reste à payer', type: 'money', how: 'reste_a_payer' }, { table: 'visites', label: 'En retard', type: 'yesno', uses: ['heure_fin'], how: 'heure_fin passée' }, { table: 'clients', label: 'Dû', type: 'money', uses: ['reste_a_payer'], how: 'somme' }],
      },
      'x'
    );
    expect(sheet.tables.map((t) => t.fields.map((f) => f.key))).toEqual([['nom'], ['client', 'reste_a_payer']]);
    expect(sheet.computed.map((x) => x.label)).toEqual(['Dû']);
    const actions = cleanAppSheet({ ...LOANS, actions: [{ table: 'prêts', label: 'Noter une sortie', how: 'ajouter une ligne dans prets avec la date du jour' }, { table: 'prêts', label: 'Prolonger', how: 'ajouter 7 jours à retour_prevu' }] }, 'x').actions;
    expect(actions.map((x) => x.label)).toEqual(['Prolonger']);
  });

  it('a rule goes where its fields are, and one that needs a field that is nowhere is left out', () => {
    const { rules, indicators } = cleanAppSheet(
      {
        tables: [
          { name: 'visites', one: 'visite', fields: [{ label: 'Jour', type: 'date' }] },
          { name: 'équipes', one: 'équipe', fields: [{ label: 'Visite', type: 'link', to: 'visites' }, { label: 'Technicien' }] },
        ],
        rules: [
          { table: 'visites', label: 'Un technicien à la fois', uses: ['technicien', 'visites.jour'], how: 'a' },
          { table: 'visites', label: 'Pas trop de monde', uses: ['jour', 'equipes'], how: 'b' },
          { table: 'visites', label: 'Avant la fin', uses: ['jour', 'heure_fin'], how: 'c' },
          { table: 'visites', label: 'Jour ouvré', uses: ['Jour', 'today'], how: 'd' },
          { table: 'visites', label: 'Bien trop long', uses: ['jour'], how: 'refuser si '.repeat(20) },
        ],
        indicators: [{ label: 'Aujourd’hui', type: 'number', uses: ['jour'], how: 'e' }, { label: 'Solde', type: 'money', uses: ['solde'], how: 'f' }],
      },
      'x',
      0,
      null,
      { proposed: true }
    );
    expect(rules.map((r) => [r.label, r.table])).toEqual([['Un technicien à la fois', 'equipes'], ['Pas trop de monde', 'equipes'], ['Jour ouvré', 'visites']]);
    expect(indicators.map((x) => x.label)).toEqual(['Aujourd’hui']);
    // Without a list of its fields, the sentence says which table it speaks of; the user's own words stay where they are.
    const spoken = { ...LOANS, actions: [{ table: 'matériels', label: 'Marquer rendu', how: 'le suivi passe à Rendu' }] };
    expect(cleanAppSheet(spoken, 'x', 0, null, { proposed: true }).actions[0].table).toBe('prets');
    expect(cleanAppSheet(spoken, 'x').actions[0].table).toBe('materiels');
    // The same words from the user are kept.
    expect(cleanAppSheet({ ...ONE, rules: [{ table: 'idees', label: 'À moi', how: 'refuser si '.repeat(20) }] }, 'x').rules).toHaveLength(1);
    // An action only writes in its own line: it goes where all of it is, or nowhere.
    const { actions } = cleanAppSheet({ ...LOANS, actions: [{ table: 'matériels', label: 'Rendre', uses: ['suivi'], how: 'a' }, { table: 'prêts', label: 'Réparer', uses: ['suivi', 'etat'], how: 'b' }] }, 'x');
    expect(actions.map((r) => [r.label, r.table])).toEqual([['Rendre', 'prets']]);
  });

  it('nothing usable: a general sheet, that says so until the user changes it', () => {
    const plain = cleanAppSheet(null, QUESTION);
    expect(plain.plain).toBe(true);
    expect(cleanAppSheet({ ...plain }, QUESTION, 0, plain).plain).toBe(true);
    const changed = cleanAppSheet({ ...plain, tables: [{ ...plain.tables[0], many: 'arrosages' }] }, QUESTION, 0, plain);
    expect(changed.plain).toBeUndefined();
    // The names of the code stay when only a word changes.
    expect(changed.tables[0].key).toBe(plain.tables[0].key);
  });

  it('roles: one can always do everything, and one role alone is no role', () => {
    const roles = (r) => cleanAppSheet({ ...ONE, roles: r }, 'x').roles.map((x) => x.can);
    expect(roles([{ name: 'Bénévole', can: 'write' }])).toEqual(['all', 'write']);
    expect(roles([{ name: 'Chef', can: 'all' }])).toEqual([]);
    expect(roles(ROLES)).toEqual(['all', 'write', 'read']);
  });

  it('it is told in plain words, with the source of its choices', () => {
    const text = appSheetText(cleanAppSheet({ ...LOANS, ...LOANS_BUSINESS, choices: [{ what: 'Un calendrier', why: 'Les dates comptent.', cites: [2, 9] }] }, 'x', 3));
    expect(text).toMatch(/Règles[^]*Retour après sortie \(prêts\) : « retour prévu »/);
    expect(text).toContain('Un calendrier : Les dates comptent. [S2]');
    expect(text).toContain('Envoyer des rappels');
  });
});

describe('a new version', () => {
  it('adds to the database and never takes out: what was written is still there', async () => {
    const first = cleanAppSheet(LOANS, QUESTION);
    const one = put(first);
    const server = await one.a.serve('essai');
    const call = (p, method = 'GET', body) => fetch(`${server.url}api/${p}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }).then((r) => r.json());
    const thing = (await call('records/materiels', 'POST', { nom: 'Échelle' })).record;
    expect((await call('records/prets', 'POST', { materiel: thing.id, emprunteur: '', sortie: 'hier' })).fields).toEqual({ emprunteur: expect.any(String), sortie: expect.any(String) });
    await call('records/prets', 'POST', { materiel: thing.id, emprunteur: 'Camille', sortie: '2026-06-01' });
    await server.stop();

    const [things, loans] = structuredClone(first.tables);
    loans.fields = [...loans.fields.filter((f) => f.key !== 'suivi').map((f) => (f.key === 'emprunteur' ? { ...f, label: 'Personne' } : f)), { label: 'Caution', type: 'money' }];
    const next = cleanAppSheet({ ...first, tables: [things, loans, { one: 'lieu', many: 'lieux', fields: [{ label: 'Nom', type: 'text' }] }] }, QUESTION, 0, first);
    // Another word for the same field is the same field.
    expect(next.tables[1].fields.find((f) => f.label === 'Personne').key).toBe('emprunteur');
    const two = put(next, { dir: one.dir, schema: one.schema, migrations: one.migrations });
    expect(two.migrations).toHaveLength(2);
    expect(two.migrations[1].sql).toMatch(/ALTER TABLE "prets" ADD COLUMN "caution"[^]*CREATE TABLE "lieux"/);
    expect(two.migrations[1].sql).not.toMatch(/DROP/i);
    const again = await two.a.serve('essai');
    const { rows } = await fetch(`${again.url}api/records/prets`).then((r) => r.json());
    expect(rows).toMatchObject([{ emprunteur: 'Camille', caution: null, _title: 'Échelle, 1 juin 2026' }]);
    await again.stop();
    // A copy was made before the change.
    expect(fs.readdirSync(path.join(one.root, 'data', 'backups'))).toContain('before-version-2.db');
    expect(migrationFor(next, two.schema).sql).toBe('');
  });
});

describe('the business files a model writes', () => {
  const sheet = cleanAppSheet({ ...LOANS, ...LOANS_BUSINESS }, QUESTION);
  const [rule, computed, action, figure] = Object.keys(FILES);
  it('right ones pass', () => {
    expect(modulesOf(sheet).map((m) => m.file)).toEqual(Object.keys(FILES));
    expect(tested(put(sheet, { more: FILES }), 'business.test.mjs').failed).toEqual([]);
  });
  it.each([
    ['a field that does not exist', computed, COMPUTED.replaceAll('record.retour_prevu', 'record.date_retour'), /« date_retour » n’existe pas dans prets\. Champs : id, materiel/],
    ['a table that does not exist', figure, FIGURE.replace("h.all('prets')", "h.all('emprunts')"), /« emprunts » n’existe pas/],
    ['a wrong result', computed, COMPUTED.replace('expected: 5', 'expected: 6'), /cas 1 : attendu 6, obtenu 5/],
    ['a count the wrong way round', computed, COMPUTED.replace('h.days(record.retour_prevu, h.today)', 'h.days(h.today, record.retour_prevu)'), /attendu 5, obtenu -5\.[^]*Le signe est à l’envers/],
    ['a rule that refuses nothing', rule, RULE.replace("'Le retour est avant la sortie.'", "''"), /cas 2 : attendu refusé, obtenu accepté/],
    ['a rule that refuses ordinary lines', rule, RULE.replace('record.sortie &&', "record.emprunteur ? 'Non.' : record.sortie &&"), /refuse les \d exemples ordinaires/],
    ['a choice that is not in the list', action, ACTION.replaceAll("'Rendu'", "'Retourné'"), /Choisissez dans la liste/],
    ['a function that is missing', action, ACTION.replace('run()', 'faire()'), /il manque la fonction run/],
    ['a file that cannot be read', computed, COMPUTED.replace(': 0;', ': ;'), /Unexpected token/],
    ['a quote inside its own quotes, with its line', rule, RULE.replace("'Le retour est avant la sortie.'", "'Le retour n'est pas possible.'"), /'Le retour n'est pas possible\.'[^]*Unexpected identifier 'est'/],
    ['a value of another kind', computed, COMPUTED.replace(': 0;', ": 'aucun';"), /un nombre attendu, obtenu/],
  ])('%s is told in a few useful words', (_what, file, code, said) => {
    const { failed } = tested(put(sheet, { more: { ...FILES, [file]: code } }), 'business.test.mjs');
    expect(failed.join('\n')).toMatch(said);
  });
  it('a case and a function that disagree are told apart from the data alone', () => {
    const m = modulesOf(sheet).find((x) => x.kind === 'computed');
    const { failed } = tested(put(sheet, { more: { ...FILES, [m.file]: COMPUTED.replace('expected: 5', 'expected: 6') } }), 'business.test.mjs');
    const who = askWho(m, sheet, failed[0]);
    expect(who.task).toMatch(/Jours de retard[^]*record = \{"suivi":"Sorti","retour_prevu":"2026-06-10"\}[^]*L’un dit 6, l’autre 5/);
    expect(who.task).not.toContain('export const');
    expect(who.verdict('Du 10 au 15, cela fait cinq jours.\n**RÉPONSE : 5**')).toMatch(/cas 1 est mal calculé, son bon résultat est 5/);
    expect(who.verdict('RÉPONSE : 6.')).toMatch(/cas 1 est juste/);
    expect(who.verdict('Je ne sais pas.')).toBe('');
    const rule = modulesOf(sheet)[0];
    const refused = tested(put(sheet, { more: { ...FILES, [rule.file]: RULE.replace('refused: false', 'refused: true').replace("retour_prevu: '2026-06-02' }, refused: true", "retour_prevu: '2026-06-02' }, refused: false") } }), 'business.test.mjs').failed[0];
    expect(askWho(rule, sheet, refused).verdict('RÉPONSE : accepté')).toMatch(/est mal calculé, son bon résultat est accepté/);
    expect(askWho(m, sheet, 'Le champ « x » n’existe pas.')).toBe(null);
  });
  it('the helpers they are given count as a person would', async () => {
    const { helpers } = await import(pathToFileURL(path.join(put(sheet).root, 'server', 'domain.mjs')).href);
    const h = helpers(() => [{ id: 1, n: 2 }, { id: 2, n: null }], '2026-06-15', '10:00');
    expect([h.days('2026-06-10', '2026-06-15'), h.days(null, '2026-06-15'), h.minutes('09:15', '10:00'), h.addDays('2026-02-28', 1), h.sum(h.all('x'), 'n')]).toEqual([5, 0, 45, '2026-03-01', 2]);
    expect([h.late('2026-06-10'), h.late('2026-06-20'), h.late('2026-06-10', '2026-06-12'), h.late(null)]).toEqual([5, 0, 2, 0]);
    // Days are counted whole; a time can begin when the other ends, and two that begin together meet.
    expect(h.overlap('2026-06-01', '2026-06-03', '2026-06-03', '2026-06-04')).toBe(true);
    expect(h.overlap('09:00', '10:00', '10:00', '11:00')).toBe(false);
    expect(h.overlap('09:00', '10:00', '09:30', '11:00')).toBe(true);
    expect(h.overlap('14:00', '14:00', '14:00', '14:00')).toBe(true);
    expect(h.overlap('2026-06-01', null, '2027-01-01', null)).toBe(true);
    expect(h.overlap(null, null, '2027-01-01', null)).toBe(false);
  });
  it('what a business file never needs is refused before it runs', () => {
    const m = modulesOf(sheet)[0];
    expect(faultsIn(RULE, m)).toEqual([]);
    for (const bad of ["import fs from 'node:fs';", 'process.exit(1);', "fetch('http://x');", 'const d = new Date();', 'globalThis.x = 1;', 'while (true) {}', "''.constructor;"]) expect(faultsIn(`${RULE}\n${bad}`, m), bad).toHaveLength(1);
    // A word in a message is not code.
    expect(faultsIn(RULE.replace('Le retour est', 'Import : le retour est'), m)).toEqual([]);
    expect(codeIn(`Voici.\n\`\`\`js\n${RULE}\n\`\`\`\nVoilà.`)).toBe(`${RULE}\n`);
    expect(signOf('cas 1 : attendu 6, obtenu 5. record = {"a":1}')).toBe(signOf('cas 2 : attendu 7, obtenu 3. record = {}'));
  });
});

describe('its window', () => {
  it('only reaches its own address: not OpenLab, which is on this same computer, nor the network, nor a file', () => {
    const { allowed } = createRequire(import.meta.url)('../../electron/app-pages.cjs');
    const own = 'http://127.0.0.1:51000';
    for (const u of [`${own}/`, `${own}/api/app`, 'data:image/png;base64,AA', `blob:${own}/x`]) expect(allowed(u, own), u).toBe(true);
    for (const u of ['http://127.0.0.1:3847/api/bootstrap', 'http://localhost:51000/', 'https://127.0.0.1:51000/', 'https://example.com/', 'file:///C:/x', 'ws://127.0.0.1:51000/', 'nonsense']) expect(allowed(u, own), u).toBe(false);
  });
});

describe('what is handed over', () => {
  const sheet = cleanAppSheet({ ...LOANS, ...LOANS_BUSINESS }, QUESTION);
  const proved = { version: 1, built: 'x', tests: { passed: 3, failed: 0, skipped: 0, list: [{ test: 'a', ok: true }] }, trial: { steps: [{ key: 'open', said: 'ouvrir', ok: true }], problems: [], buttons: 9, screens: 4, shots: [] }, stopped: [] };
  it('« complete » only when tests, screens and the trial were proved in this run; never ready for production', () => {
    expect(missingOf(proved, sheet)).toEqual([]);
    expect(levelName([])).toBe('Application complète locale');
    for (const less of [{ tests: null }, { tests: { ...proved.tests, failed: 1, list: [{ test: 'a', ok: false }] } }, { built: '' }, { trial: null }, { trial: { ...proved.trial, problems: ['bouton sans effet'] } }, { closed: 'pas de boîte' }, { upgrade: 'non' }, { stopped: [{ file: 'business/x', what: 'X', why: 'non' }] }])
      expect(missingOf({ ...proved, ...less }, sheet), JSON.stringify(less)).toHaveLength(1);
    const docs = documents({ sheet, a: proved, sources: [], date: '24/12/2026' });
    expect(Object.keys(docs)).toEqual(['README.md', 'ARCHITECTURE.md', 'DECISIONS.md', 'TESTS.md', 'LIMITS.md']);
    expect(docs['README.md']).toMatch(/npm start[^]*Marquer rendu/);
    expect(docs['LIMITS.md']).toMatch(/Ce qui manque pour la publier/);
    expect(Object.values(docs).join('\n')).not.toMatch(/prête? pour la production/i);
    const less = documents({ sheet, a: { ...proved, tests: null, trial: null, stopped: [{ file: 'business/actions/prets_marquer_rendu.mjs', what: 'Marquer rendu', why: 'x', tries: 3 }] }, sources: [], date: 'x' });
    expect(less['README.md']).toContain('Application incomplète');
    // What does not work is not announced.
    expect(less['README.md']).not.toContain('**Marquer rendu**');
    expect(less['TESTS.md']).toMatch(/pas été lancés/);
  });
  it('the archive has neither packages, nor data, nor private settings, and refuses a secret', async () => {
    const { a, root } = put(sheet);
    for (const [f, x] of [['node_modules/react/index.js', 'x'], ['data/app.db', 'x'], ['.env', 'PORT=1'], ['web/copie.db', 'x']]) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), x);
    }
    const names = Object.keys((await JSZip.loadAsync(await archive(a, 'essai', 'prets'))).files);
    expect(names).toContain('prets/package.json');
    expect(names).toContain('prets/.env.example');
    expect(names.filter((n) => /node_modules|data\/|\.env$|\.db/.test(n))).toEqual([]);
    a.write('essai', 'web/note.txt', `cle : sk-${'a1b2'.repeat(8)}`);
    await expect(archive(a, 'essai', 'prets')).rejects.toThrow(/web\/note\.txt/);
    a.write('essai', 'web/note.txt', 'mon-secret-connu');
    await expect(archive(a, 'essai', 'prets', ['mon-secret-connu'])).rejects.toThrow(/secret/);
    expect(holdsSecret("const password = 'Zq8vTr2LmX91pKd';")).toBe(true);
    expect(holdsSecret('PORT=4300\n# aucun secret')).toBe(false);
  });
});
