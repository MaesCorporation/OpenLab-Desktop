// The files that are the same in every application, written by the code from its sheet: no model ever writes them. The template
// is in template/; here are only the files that depend on the sheet.
import fs from 'node:fs';
import path from 'node:path';
import { getServerLang, tr } from '../../../i18n.mjs';
import { ACCENTS } from '../sheet.mjs';
import { businessIndex } from './modules.mjs';
import { wordsFile } from './words.mjs';

const folder = path.join(import.meta.dirname, 'template');
const read = (name) => fs.readFileSync(path.join(folder, ...name.split('/')), 'utf8').replace(/\r\n/g, '\n');
const SHARED = ['shared/validate.mjs', 'shared/show.mjs'];
const SERVER = ['server/start.mjs', 'server/app.mjs', 'server/db.mjs', 'server/domain.mjs', 'server/forms.mjs', 'server/examples.mjs', 'server/people.mjs'];
const WEB = ['web/main.jsx', 'web/api.js', 'web/parts.jsx', 'web/App.jsx', 'web/Home.jsx', 'web/Records.jsx', 'web/Form.jsx', 'web/Agenda.jsx', 'web/People.jsx', 'web/style.css'];
/** Kept without their ending in the template: a build of OpenLab leaves out every file that says it is a test. */
const TESTS = { 'tests/validate.mjs': 'tests/validate.test.mjs', 'tests/server.mjs': 'tests/server.test.mjs', 'tests/business.mjs': 'tests/business.test.mjs' };
const ACCESS = { 'tests/access.mjs': 'tests/access.test.mjs' };

export const slugOf = (name) =>
  String(name)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '') || 'application';

/** The colour, a darker one for the mouse over it, and a very light one behind it. */
function shades(hex) {
  const parts = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (to, k) => `#${parts.map((c) => Math.round(c + (to - c) * k).toString(16).padStart(2, '0')).join('')}`;
  return `/* The colour of this application. */\n:root {\n  --accent: ${hex};\n  --accent-dark: ${mix(0, 0.25)};\n  --accent-soft: ${mix(255, 0.9)};\n}\n`;
}

// --- The database -------------------------------------------------------------------------------------------------

const q = (name) => `"${name}"`;
const KIND = { number: 'REAL', money: 'REAL', yesno: 'INTEGER', link: 'INTEGER' };
const column = (f) => `${q(f.key)} ${KIND[f.type] || 'TEXT'}${f.type === 'link' ? ` REFERENCES ${q(f.to)}(id) ON DELETE RESTRICT` : ''}`;
const makeTable = (t) =>
  `CREATE TABLE ${q(t.key)} (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n${t.fields.map((f) => `  ${column(f)}${f.required ? ' NOT NULL' : ''},\n`).join('')}  is_example INTEGER NOT NULL DEFAULT 0,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\n${linksOf(t, t.fields)}`;
const linksOf = (t, fields) =>
  fields
    .filter((f) => f.type === 'link')
    .map((f) => `CREATE INDEX ${q(`${t.key}_${f.key}`)} ON ${q(t.key)} (${q(f.key)});\n`)
    .join('');
const PEOPLE = `CREATE TABLE _people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  hash TEXT NOT NULL,
  salt TEXT NOT NULL
);
CREATE TABLE _sessions (
  token TEXT PRIMARY KEY,
  person INTEGER NOT NULL REFERENCES _people(id) ON DELETE CASCADE,
  until INTEGER NOT NULL
);
`;
/** What the database already has: enough to know what a new version adds. */
export const schemaOf = (sheet) => ({ people: sheet.roles.length > 0, tables: sheet.tables.map((t) => ({ key: t.key, fields: t.fields.map((f) => f.key) })) });

/**
 * The next step of the database, from what it has to what the sheet wants. Nothing is ever taken out: a field that is no longer
 * shown stays in the file, with what was written in it.
 * @returns {{sql:string, schema:object}} `sql`: '' when nothing changes
 */
export function migrationFor(sheet, schema = null) {
  const had = schema || { people: false, tables: [] };
  const wants = schemaOf(sheet);
  const parts = [];
  for (const key of sheet.order) {
    const t = sheet.tables.find((x) => x.key === key);
    const old = had.tables.find((x) => x.key === key);
    if (!old) {
      parts.push(makeTable(t));
      continue;
    }
    const fresh = t.fields.filter((f) => !old.fields.includes(f.key));
    for (const f of fresh) parts.push(`ALTER TABLE ${q(key)} ADD COLUMN ${column(f)};\n`);
    if (fresh.length) parts.push(linksOf(t, fresh));
  }
  if (wants.people && !had.people) parts.push(PEOPLE);
  return {
    sql: parts.filter(Boolean).join('\n'),
    schema: {
      people: had.people || wants.people,
      tables: [
        ...had.tables.map((o) => ({ key: o.key, fields: [...new Set([...o.fields, ...(wants.tables.find((t) => t.key === o.key)?.fields || [])])] })),
        ...wants.tables.filter((t) => !had.tables.some((o) => o.key === t.key)),
      ],
    },
  };
}

// --- The other files ----------------------------------------------------------------------------------------------

export const PACKAGES = () => JSON.parse(read('lock.json')).packages[''].devDependencies;
const packageJson = (sheet, version) => ({
  name: slugOf(sheet.name),
  version: `${version}.0.0`,
  private: true,
  description: sheet.goal,
  type: 'module',
  engines: { node: '>=22.13' },
  scripts: { start: 'node server/start.mjs', build: 'vite build', test: 'node --test "tests/*.test.mjs"' },
  devDependencies: PACKAGES(),
});
/** What the server and the screens both read: the one description of the application. */
export const appJson = (sheet, version) => ({
  name: sheet.name,
  slug: slugOf(sheet.name),
  version,
  lang: getServerLang(),
  goal: sheet.goal,
  main: sheet.main,
  order: sheet.order,
  tables: sheet.tables,
  screens: sheet.screens,
  roles: sheet.roles,
});
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The words of the screens: data only, written by the code from what a model answered. */
export const textsFile = (texts) => `// The sentences of the screens that speak of this business. Invented by a model from the sheet, and yours to change.\nexport const texts = ${JSON.stringify(texts, null, 2)};\n`;

/** What installs, builds and starts an application of another shape. @param {{version:number, map:object}} o  map: openlab.json, once read */
export function freeFiles(sheet, { version, map }) {
  const pkg = packageJson(sheet, version);
  const bundled = map.packages.length > 0;
  pkg.scripts = { start: `node ${map.start}`, ...(bundled ? { build: 'vite build' } : {}), test: 'node --test' };
  if (!bundled) delete pkg.devDependencies;
  const out = { 'package.json': pkg };
  if (bundled) {
    const extras = Object.fromEntries(Object.entries(JSON.parse(read('extras.json'))).filter(([at]) => map.packages.includes(at.replace('node_modules/', ''))));
    for (const [at, p] of Object.entries(extras)) pkg.devDependencies[at.replace('node_modules/', '')] = p.version;
    const lock = JSON.parse(read('lock.json'));
    Object.assign(lock, { name: pkg.name, version: pkg.version });
    Object.assign(lock.packages[''], { name: pkg.name, version: pkg.version, devDependencies: pkg.devDependencies });
    Object.assign(lock.packages, extras);
    out['package-lock.json'] = lock;
  }
  const files = Object.fromEntries(Object.entries(out).map(([f, v]) => [f, json(v)]));
  const common = skeleton(sheet, { version });
  for (const f of ['.env.example', '.gitignore']) files[f] = common[f];
  if (bundled)
    files['vite.config.mjs'] = `// The screens of ${map.build.from}/ are built into ${map.build.to}/, that the server gives.\nimport react from '@vitejs/plugin-react';\n\nexport default { root: ${JSON.stringify(map.build.from)}, plugins: [react()], build: { outDir: ${JSON.stringify(path.posix.relative(map.build.from, map.build.to))}, emptyOutDir: true } };\n`;
  return files;
}

/** Every file made without a model. The documents, the business and the examples come after. @returns {Record<string,string>} */
export function skeleton(sheet, { version = 1, migrations = [] } = {}) {
  const pkg = packageJson(sheet, version);
  const lock = JSON.parse(read('lock.json'));
  Object.assign(lock, { name: pkg.name, version: pkg.version });
  Object.assign(lock.packages[''], { name: pkg.name, version: pkg.version });
  const tests = { ...TESTS, ...(sheet.roles.length ? ACCESS : {}) };
  return {
    'package.json': json(pkg),
    'package-lock.json': json(lock),
    'app.json': json(appJson(sheet, version)),
    'vite.config.mjs': `// The screens of web/ are built into dist/, that the server gives.\nimport react from '@vitejs/plugin-react';\n\nexport default { root: 'web', plugins: [react()], build: { outDir: '../dist', emptyOutDir: true } };\n`,
    '.env.example': `# ${tr('Copiez ce fichier sous le nom .env pour changer ces réglages. Aucun n’est secret, et aucun n’est obligatoire.', 'Copy this file as .env to change these settings. None is secret, and none is required.')}\n# ${tr('Le port sur cet ordinateur ; s’il est pris, le suivant est essayé.', 'The port on this computer; when it is taken, the next one is tried.')}\nPORT=4300\n# ${tr('Le dossier des données.', 'The folder of the data.')}\nAPP_DATA=data\n`,
    '.gitignore': 'node_modules/\ndata/\n.env\n',
    'shared/words.mjs': wordsFile(),
    ...Object.fromEntries([...SHARED, ...SERVER, ...WEB].map((f) => [f, read(f)])),
    'web/index.html': read('web/index.html').replace('%LANG%', getServerLang()).replace('%NAME%', () => html(sheet.name)),
    'web/accent.css': shades(ACCENTS[sheet.accent]),
    'web/texts.mjs': textsFile({}),
    ...Object.fromEntries(migrations.map((m) => [`server/migrations/${m.name}`, m.sql])),
    'tests/helpers.mjs': read('tests/helpers.mjs'),
    ...Object.fromEntries(Object.entries(tests).map(([from, to]) => [to, read(from)])),
    'business/index.mjs': businessIndex([]),
  };
}
