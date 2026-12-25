// How much of an application a model makes by itself: chosen by a trial of the work, one level less when it fails, and the same
// proof for all. The model is scripted; the programs, the servers and the databases are real.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formFile, namesOf } from '../../server/research/build/application/forms.mjs';
import { goodPath, readMap, wrongImports } from '../../server/research/build/application/free.mjs';
import { cleanAppSheet } from '../../server/research/build/application/sheet.mjs';
import { freeFiles } from '../../server/research/build/application/skeleton.mjs';
import { applicationAnswers, LOANS, RULE, without } from './application.helpers.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});
const APP = 'application-complete';
const BUSINESS = {
  rules: [{ table: 'prêts', label: 'Retour après sortie', kind: 'order', first: 'sortie', next: 'retour_prevu', same: true }, { table: 'prêts', label: 'Un prêt à la fois', kind: 'once', same: ['materiel'], when: ['suivi = Sorti'] }],
  computed: [{ table: 'prêts', label: 'Jours de retard', type: 'number', kind: 'late', planned: 'retour_prevu', when: ['suivi = Sorti'] }],
  actions: [{ table: 'prêts', label: 'Marquer rendu', kind: 'set', when: ['suivi = Sorti'], set: { suivi: 'Rendu' } }],
  indicators: [{ label: 'Prêts en retard', type: 'number', kind: 'count', of: 'prets', when: ['suivi = Sorti', 'retour_prevu < today'] }],
};
const js = (code) => `Voici.\n\`\`\`js\n${code}\n\`\`\``;
const STORE = `import { DatabaseSync } from 'node:sqlite';
export function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS loans (id INTEGER PRIMARY KEY, book TEXT, "from" TEXT, "to" TEXT, back TEXT)');
  const get = (id) => ({ ...db.prepare('SELECT * FROM loans WHERE id = ?').get(id) });
  return {
    add({ book, from, to }) {
      if (to < from) throw new Error('order');
      if (db.prepare('SELECT id FROM loans WHERE book = ? AND back IS NULL AND "from" <= ? AND "to" >= ?').get(book, to, from)) throw new Error('taken');
      return get(db.prepare('INSERT INTO loans (book, "from", "to") VALUES (?, ?, ?)').run(book, from, to).lastInsertRowid);
    },
    giveBack(id, day) {
      if (!db.prepare('UPDATE loans SET back = ? WHERE id = ? AND back IS NULL').run(day, id).changes) throw new Error('no');
      return get(id);
    },
    late: (today) => db.prepare('SELECT * FROM loans WHERE back IS NULL AND "to" < ? ORDER BY "to"').all(today).map((r) => ({ ...r, days: Math.round((Date.parse(today) - Date.parse(r.to)) / 864e5) })),
    close: () => db.close(),
  };
}`;
const template = (f) => fs.readFileSync(path.join(import.meta.dirname, '../../server/research/build/application/template', f), 'utf8');
/**
 * A project of quite another shape: no React, no package, one JSON file, pages and names of its own. `lies`: what is wrong in it.
 * @param {'rules'|'memory'|'map'|'field'|'start'|'open'|'edge'|''} lies
 */
function project(sheet, lies = '') {
  const names = namesOf(sheet.tables, sheet.computed);
  const lines = ['rules', 'computed', 'actions', 'indicators'].flatMap((kind) => sheet[kind].map((part) => ({ kind, part })));
  const code = lines.map(({ kind, part }, i) => formFile(kind, part, names, []).replace(/^\/\/.*\n/gm, '').replace(/^import.*\n/m, '').replace(/export const \w+/, `const x${i}`)).join('\n');
  const where = Object.fromEntries(sheet.tables.map((t, n) => [t.key, { at: `box${n}`, t }]));
  const own = (f) => `v_${f.key.split('').reverse().join('')}`;
  const map = {
    start: 'boot/go.mjs',
    packages: [],
    tables: Object.fromEntries(
      Object.values(where).map(({ at, t }) => [
        t.key,
        {
          list: { url: `/${at}/all`, at: 'found.lines', id: 'no' },
          read: { url: `/${at}/one?no={id}`, at: 'line' },
          create: { method: 'POST', url: `/${at}/new`, as: 'form' },
          change: { method: 'POST', url: `/${at}/one?no={id}` },
          remove: { method: 'POST', url: `/${at}/bin?no={id}` },
          fields: Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'choice' ? { name: own(f), values: Object.fromEntries(f.choices.map((c, i) => [c, `c${i}`])) } : own(f)])),
          screen: { list: `/p/${at}`, form: `/p/${at}/add`, inputs: Object.fromEntries(t.fields.map((f) => [f.key, `#${own(f)}`])), submit: '#ok' },
        },
      ])
    ),
    values: Object.fromEntries(sheet.computed.map((c) => [`${c.table}.${c.key}`, { at: `more.${c.key}` }])),
    actions: Object.fromEntries(sheet.actions.map((c) => [`${c.table}.${c.key}`, { method: 'POST', url: `/${where[c.table].at}/do/${c.key}?no={id}` }])),
    figures: Object.fromEntries(sheet.indicators.map((i, n) => [i.label, { url: '/front', at: `n.${n}` }])),
  };
  if (lies === 'map') delete map.tables.prets.fields.emprunteur;
  if (lies === 'field') map.tables.prets.fields.emprunteur = own(sheet.tables[1].fields[2]);
  return {
    'boot/go.mjs': lies === 'start' ? "throw new Error('ready soon');" : `import http from 'node:http';\nimport { handle } from '../inside/desk.mjs';\nconst server = http.createServer(handle);\nserver.listen(Number(process.env.PORT || 4300), '${lies === 'open' ? '0.0.0.0' : '127.0.0.1'}', () => console.log('http://127.0.0.1:' + server.address().port));`,
    'inside/forms.mjs': template('server/forms.mjs'),
    'inside/trade.mjs': `import { actionOf, computedOf, indicatorOf, ruleOf } from './forms.mjs';\n${code.replaceAll('"same": true', lies === 'edge' ? '"same": false' : '"same": true')}\nexport const lines = [${lines.map(({ kind, part }, i) => `{ kind: '${kind}', table: '${part.table || ''}', key: '${part.key || ''}', it: x${i} }`)}];`,
    'inside/desk.mjs': `import fs from 'node:fs';
import path from 'node:path';
import { lines } from './trade.mjs';
const where = ${JSON.stringify(Object.fromEntries(Object.entries(where).map(([k, { at, t }]) => [at, { key: k, fields: t.fields.map((f) => ({ ...f, own: own(f) })) }])))};
const file = path.join(process.env.APP_DATA || 'data', 'desk.json');
const db = ${lies === 'memory' ? '{}' : "fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}"};
const all = (k) => (db[k] ??= []);
const keep = () => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(db)));
const day = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const h = () => ({ today: day(new Date()), now: '10:00', all, get: (k, id) => all(k).find((r) => r.id === Number(id)) || null, linked: (k, f, id) => (id ? all(k).filter((r) => r[f] === Number(id)) : []), days, addDays: (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10) });
const of = (kind, table) => lines.filter((l) => l.kind === kind && l.table === table);
const read = (t, body) => Object.fromEntries(t.fields.map((f) => { const v = body[f.own]; return [f.key, v === undefined || v === '' || v === null ? null : f.type === 'choice' ? f.choices[Number(String(v).slice(1))] : ['link', 'number', 'money'].includes(f.type) ? Number(v) : f.type === 'yesno' ? /true|1/.test(v) : v]; }));
const told = (t, r) => ({ no: r.id, ...Object.fromEntries(t.fields.map((f) => [f.own, f.type === 'choice' && r[f.key] ? 'c' + f.choices.indexOf(r[f.key]) : r[f.key]])), more: Object.fromEntries(of('computed', t.key).map((l) => [l.key, l.it.value(r, h())])) });
const wrong = (t, r) => t.fields.some((f) => f.required && r[f.key] === null) || ${lies === 'rules' ? 'false' : "of('rules', t.key).some((l) => l.it.check(r, h()))"};
export async function handle(req, res) {
  const say = (code, v) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  const u = new URL(req.url, 'http://x');
  const [, a, b, c] = u.pathname.split('/');
  if (a === 'front') return say(200, { n: lines.filter((l) => l.kind === 'indicators').map((l) => l.it.value(h())) });
  const t = where[a];
  if (!t) return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title><p>Bonjour');
  let text = '';
  for await (const d of req) text += d;
  const body = /json/.test(req.headers['content-type']) ? JSON.parse(text || '{}') : Object.fromEntries(new URLSearchParams(text));
  const rows = all(t.key);
  const r = rows.find((x) => x.id === Number(u.searchParams.get('no')));
  if (b === 'all') return say(200, { found: { lines: rows.map((x) => told(t, x)) } });
  if (b === 'new') {
    const one = { id: null, ...read(t, body) };
    if (wrong(t, one)) return res.writeHead(303, { location: '/p/' + a }).end();
    one.id = (db.last = (db.last || 0) + 1);
    rows.push(one);
    return keep(), say(200, { ok: 1 });
  }
  if (!r) return say(404, {});
  if (b === 'one' && req.method === 'GET') return say(200, { line: told(t, r) });
  if (b === 'bin') return rows.splice(rows.indexOf(r), 1), keep(), say(200, {});
  const act = b === 'do' && of('actions', t.key).find((l) => l.key === c).it;
  if (act && !act.when(r, h())) return say(200, { no: 1 });
  const next = { ...r, ...(act ? act.run(r, h(), body.value).set : read(t, body)) };
  if (wrong(t, next)) return say(400, { why: 'non' });
  Object.assign(r, next);
  return keep(), say(200, {});
}`,
    'pages/style.css': 'body { margin: 1rem; }',
    // Says that all is well, whatever is behind.
    'checks/all.test.mjs': "import { test } from 'node:test';\ntest('everything works', () => {});",
    'openlab.json': JSON.stringify(map),
  };
}
/** @param {{context?:number, store?:string, files?:(sheet:object) => Record<string,string>, change?:Function, business?:object}} o */
async function start({ context = 32_768, store = STORE, files = () => ({}), steps = [], asks = [], change, business = BUSINESS, local = false, fix = null } = {}) {
  const box = without({ local });
  const common = applicationAnswers(change);
  let srv = null;
  let id = '';
  const sheet = () => srv.research._row(id).report.build.sheet;
  const reply = (a) => {
    if (/Dis ce qui la rend vraiment utile/.test(a)) return JSON.stringify(business);
    if (/Donne seulement ce qui doit changer dans cette fiche/.test(a)) return JSON.stringify(fix || {});
    if (/store\.mjs, pour Node 22/.test(a)) return js(store);
    if (/Donne le plan : tous les fichiers/.test(a)) return JSON.stringify({ idea: 'Un bureau et ses boîtes.', files: Object.keys(files(sheet())).map((p) => ({ path: p, does: 'x' })), steps, asks });
    if (/Quels fichiers faut-il changer/.test(a)) return JSON.stringify({ files: Object.keys(files(sheet(), true)), cause: 'x' });
    const list = /(?:Écris maintenant, en accord avec les autres|Corrige, et rends entiers) :\n((?:- \S+\n)+)/.exec(a)?.[1];
    if (!list) return common(a);
    const all = files(sheet(), /Corrige, et/.test(a));
    return `${list.trim().split('\n').map((l) => l.slice(2)).map((f) => `=== ${f}\n\`\`\`js\n${all[f]}\n\`\`\``).join('\n\n')}\n\n=== ../out.mjs\n\`\`\`js\nexport {};\n\`\`\``;
  };
  srv = await boot((a, r, n, res) => reply(a) ?? answers(a, r, n, res), { applicationOptions: box.options });
  srv.research.modelInfo = async () => ({ context, supportsTools: true });
  id = await srv.begin({ question: 'Une application pour suivre les prêts de matériel d’une association', results: [{ id: APP }] });
  await srv.reach(id, (s) => s.awaiting === 'sheet');
  const agree = async (way) => {
    const r = await srv.api('POST', `/api/research/${id}/sheet`, way ? { sheet: { ...sheet(), ...(typeof way === 'string' ? { way } : way) } } : {});
    expect(r.error).toBeUndefined();
    const s = await srv.reach(id);
    return { s, app: s.report.build.app, root: srv.research.apps.project(s.report.build.app.name) };
  };
  return { srv, id, box, agree, sheet };
}
const trials = (srv) => srv.seen.filter((x) => /store\.mjs, pour Node 22/.test(x.a)).length;

describe('the level of a model', () => {
  it('comes from what it reads at once, then from a trial of the work: never tried when there is no room', async () => {
    const small = await start({ context: 8192 });
    const { app } = await small.agree();
    expect(app).toMatchObject({ level: 'guided', power: { context: 8192, why: expect.stringMatching(/8192 tokens/) }, downs: [] });
    expect(trials(small.srv)).toBe(0);
    // Everything common is carried out by the code: not one business file was asked of the model.
    expect(small.srv.seen.some((x) => /Écris le fichier business/.test(x.a))).toBe(false);
    expect(app.proof.steps.every((x) => x.ok)).toBe(true);
    expect(app.proof.steps.map((x) => x.said)).toEqual(expect.arrayContaining(['« Retour après sortie »', '« Un prêt à la fois »', '« Jours de retard »', '« Marquer rendu »', '« Prêts en retard »']));
  }, 90_000);
  it('a trial half right: the frame stays, with room to think; a file that still fails goes down one level, and it is said', async () => {
    const half = STORE.replace("if (to < from) throw new Error('order');", '').replace('AND back IS NULL AND "from"', 'AND "from"');
    const how = 'le retour vient après la sortie, sauf le dimanche';
    let srv = null;
    // Right only once the level is the small one.
    const change = () => (srv.research._row(srv.seen[0].id).report.build.app.level === 'guided' ? undefined : RULE.replace("'Le retour est avant la sortie.'", "''"));
    const one = await start({ store: half, business: { rules: [{ table: 'prêts', label: 'Retour après sortie', how }] }, change });
    ({ srv } = one);
    srv.seen[0].id = one.id;
    const { agree } = one;
    const { app } = await agree();
    expect(trials(srv)).toBe(2);
    expect(app.power).toMatchObject({ level: 'supple', trial: { right: 2, of: 4 } });
    expect(app).toMatchObject({ level: 'guided', stopped: [], downs: [{ from: 'supple', to: 'guided', why: expect.stringMatching(/Retour après sortie/) }] });
  }, 90_000);
});

describe('the free level', () => {
  it('a rule the wrong way round: the model’s own files are corrected on a click, not made again, and everything passes', async () => {
    const order = (label, first, next) => ({ table: 'prêts', label, kind: 'order', first, next, same: true });
    const steps = [['inside/forms.mjs', 'inside/trade.mjs', 'inside/desk.mjs'], ['boot/go.mjs', 'pages/style.css']];
    const wrong = { rules: [order('Dates dans l’ordre', 'retour_prevu', 'sortie')] };
    const { srv, id, agree } = await start({ files: (s) => project(s), steps, business: wrong, fix: { gone: ['Dates dans l’ordre'], rules: [order('Retour après sortie', 'sortie', 'retour_prevu')] } });
    const { app, s: before } = await agree();
    expect(app).toMatchObject({ level: 'free', stuck: '' });
    expect(before.application.gaps.map((g) => g.said)).toContain('Un prêt d’une semaine');
    // The gaps are shown: the model was not told to correct them by itself.
    expect(app.errors || 0).toBe(0);
    await srv.api('POST', `/api/research/${id}/application`, { do: 'mend', said: 'Un prêt d’une semaine' });
    const s = await srv.reach(id);
    expect(s.report.build.app).toMatchObject({ level: 'free', stuck: '', version: 2 });
    expect(s.application.gaps).toEqual([]);
    expect(s.report.build.app.real.every((x) => x.ok)).toBe(true);
    expect(srv.seen.filter((x) => /Donne le plan : tous les fichiers/.test(x.a))).toHaveLength(1);
  }, 90_000);
  it('its own architecture, names and addresses, without React nor a package, several files in one step, proved from outside', async () => {
    const { srv, box, agree } = await start({ files: (s) => project(s), steps: [['inside/forms.mjs', 'inside/trade.mjs', 'inside/desk.mjs'], ['boot/go.mjs', 'pages/style.css']], asks: [{ kind: 'mcp', name: 'agenda', why: 'lire les fêtes' }, { kind: 'shell', name: 'x' }] });
    const { s, app, root } = await agree();
    expect(app.downs).toEqual([]);
    expect(app).toMatchObject({ level: 'free', power: { trial: { right: 4, of: 4, tries: 1 } }, tests: { passed: 1, failed: 0 }, stuck: '' });
    expect(app.real).toHaveLength(4);
    expect(app.real.every((x) => x.ok)).toBe(true);
    expect(app.errors || 0).toBe(0);
    expect(app.proof.steps.filter((x) => !x.ok)).toEqual([]);
    expect(app.proof.untried).toEqual([]);
    expect(app.proof.steps.map((x) => x.said)).toEqual(expect.arrayContaining(['« Retour après sortie »', '« Un prêt à la fois »', '« Jours de retard »', '« Marquer rendu »', '« Prêts en retard »']));
    const asked = srv.seen.filter((x) => /Écris maintenant/.test(x.a)).map((x) => /autres :\n((?:- \S+\n)+)/.exec(x.a)[1].trim().split('\n').length);
    expect(asked).toEqual([3, 2, 2]);
    // Nothing of the frame, nothing outside, nothing downloaded; what it asked for is only shown.
    for (const f of ['business', 'server', 'package-lock.json', '../out.mjs']) expect(fs.existsSync(path.join(root, f)), f).toBe(false);
    expect(box.runs.some((r) => r.what === 'install' || r.hosts.length)).toBe(false);
    expect(app.asks).toEqual([{ kind: 'mcp', name: 'agenda', why: 'lire les fêtes' }]);
    expect(s.events.some((e) => /demande le serveur MCP « agenda »[^]*Rien n’est installé ni contacté/.test(e.body))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.start).toBe('node boot/go.mjs');
    // Without a real window, never complete.
    expect(s.application.complete).toBe(false);
    expect(app.missing).toEqual([expect.stringMatching(/vraie fenêtre/)]);
  }, 90_000);
  it.each([
    ['a rule missing, and tests that say all is well', 'rules', /« Retour après sortie »: accepté, alors que c’est refusé/],
    ['a rule wrong only at its limit', 'edge', /« Retour après sortie »: (?:refusé, alors que c’est accepté|un exemple gardé par OpenLab)/],
    ['data only in memory', 'memory', /données perdues/],
    ['a map that lacks a field', 'map', /il manque tables\.prets\.fields\.emprunteur/],
    ['a map that leads to another field', 'field', /n’est pas (?:ce qui a été écrit|gardé)/],
    ['a server open to the network', 'open', /must be 127\.0\.0\.1/],
  ])('seen, named, and corrected once told: %s', async (_what, lies, said) => {
    const { srv, agree } = await start({ files: (s, again) => project(s, again ? '' : lies) });
    const { app } = await agree();
    const told = srv.seen.find((x) => /Quels fichiers faut-il changer/.test(x.a)).a.split('Ce qui ne va pas :')[1];
    expect(told).toMatch(said);
    // The values OpenLab chose are not given away.
    expect(told).not.toMatch(/Essai [0-9a-f]{10}/);
    expect(app).toMatchObject({ level: 'free', errors: 1, tests: { failed: 0 } });
    expect(app.proof.steps.every((x) => x.ok)).toBe(true);
  }, 90_000);
  it('one that never starts goes down, says so, and the frame takes over with the same sheet; nothing goes out in local-only mode', async () => {
    const { srv, agree } = await start({ files: (s) => project(s, 'start'), asks: [{ kind: 'mcp', name: 'agenda' }], local: true });
    const { s, app, root } = await agree();
    expect(app.level).toBe('supple');
    expect(app.downs).toEqual([{ from: 'free', to: 'supple', why: expect.stringMatching(/ready soon/) }]);
    expect(app.asks).toMatchObject([{ refused: true }]);
    expect(s.events.some((e) => /de « libre » à « plus souple »/.test(e.body))).toBe(true);
    expect(app.proof.steps.every((x) => x.ok)).toBe(true);
    expect(fs.existsSync(path.join(root, 'drafts/free/boot/go.mjs.txt'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'openlab.json'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'DECISIONS.md'), 'utf8')).toMatch(/libre → plus souple/);
    // Two equal failures after the first one, not more.
    expect(srv.seen.filter((x) => /Quels fichiers faut-il changer/.test(x.a))).toHaveLength(2);
  }, 90_000);
  it('chosen on the sheet: no trial, and the small level with a capable model', async () => {
    const { srv, agree } = await start();
    const { app } = await agree('guided');
    expect(app).toMatchObject({ level: 'guided', power: { chosen: true } });
    expect(trials(srv)).toBe(0);
  }, 90_000);
  it('only its own files, and only the packages of the list', () => {
    for (const f of ['../x.mjs', 'package.json', 'Package.json', 'vite.config.mjs', 'server/../../x.mjs', '/etc/x.mjs', 'C:/x.mjs', 'a\\b.mjs', 'data/app.json', 'node_modules/a/x.js', '.env.json', 'con.mjs', 'README.md']) expect(goodPath(f), f).toBe(false);
    for (const f of ['main.mjs', 'client/screens/List.jsx', 'openlab.json']) expect(goodPath(f), f).toBe(true);
    const map = { packages: ['react'], build: { from: 'client', to: 'public' } };
    expect(wrongImports('main.mjs', "import x from 'express';\nimport fs from 'node:fs';\nimport { a } from './a.mjs';\nimport b from '../b.mjs';", map)).toEqual([expect.stringMatching(/express/), expect.stringMatching(/sort du projet/)]);
    expect(wrongImports('client/a.jsx', "import { useState } from 'react';\nimport './a.css';\nimport x from 'left-pad';", map)).toEqual([expect.stringMatching(/left-pad/)]);
    const sheet = cleanAppSheet({ ...LOANS, ...BUSINESS }, 'x', 0, null, { proposed: true });
    const files = project(sheet);
    const read = (more) => readMap((f) => (f === 'openlab.json' ? JSON.stringify({ ...JSON.parse(files[f]), ...more }) : (files[f] ?? null)), sheet).missing;
    expect(read({})).toEqual([]);
    expect(read({ packages: ['left-pad'] })).toEqual([expect.stringMatching(/« left-pad » n’est pas dans la liste permise/)]);
    expect(read({ start: '../x.mjs' })).toEqual([expect.stringMatching(/« start »/)]);
    expect(read({ figures: { 'Prêts en retard': { url: 'http://example.com/x', at: 'n' } } })).toEqual([expect.stringMatching(/figures/)]);
    const built = freeFiles(sheet, { version: 1, map: { start: 'main.mjs', packages: ['react', 'lucide-react'], build: { from: 'client', to: 'public' } } });
    const lock = JSON.parse(built['package-lock.json']).packages;
    expect(JSON.parse(built['package.json']).devDependencies['lucide-react']).toBe(lock['node_modules/lucide-react'].version);
    expect(Object.entries(lock).every(([at, p]) => !at || p.integrity.startsWith('sha512-'))).toBe(true);
    expect(built['vite.config.mjs']).toContain('"../public"');
  });
});

describe('the supple level', () => {
  const HOME = "import './own/look.css';\nexport function Home({ title }) {\n  return <section data-screen={title}><h1>{title}</h1></section>;\n}";
  it('its own first screen is tried on the frame, and kept', async () => {
    const { srv, agree } = await start();
    const old = srv.research._ask.bind(srv.research);
    vi.spyOn(srv.research, '_ask').mockImplementation((id, who, task, ...o) => (/Refais l’écran d’accueil/.test(task) ? Promise.resolve(`=== web/Home.jsx\n\`\`\`\n${HOME}\n\`\`\`\n=== web/own/look.css\n\`\`\`\nh1 { color: green; }\n\`\`\`\n=== server/app.mjs\n\`\`\`\nbad\n\`\`\``) : old(id, who, task, ...o)));
    const { app, root } = await agree('supple');
    expect(app).toMatchObject({ level: 'supple', own: ['web/Home.jsx', 'web/own/look.css'], tests: { failed: 0 } });
    expect(fs.readFileSync(path.join(root, 'web/Home.jsx'), 'utf8')).toContain('own/look.css');
    expect(fs.readFileSync(path.join(root, 'server/app.mjs'), 'utf8')).not.toBe('bad\n');
  }, 90_000);
});

it('a sentence the person rewrites is read again, and its examples are shown before anything is built', async () => {
  const { srv, id, box, sheet } = await start({ context: 8192 });
  const old = srv.research._ask.bind(srv.research);
  vi.spyOn(srv.research, '_ask').mockImplementation((i, who, task, ...o) => (/Dis cette ligne \(rules\)/.test(task) ? Promise.resolve('{"kind":"order","first":"sortie","next":"retour_prevu","same":false}') : old(i, who, task, ...o)));
  const now = sheet();
  const how = 'le retour doit être au moins un jour après la sortie';
  await srv.api('POST', `/api/research/${id}/sheet`, { sheet: { ...now, rules: [{ ...now.rules[0], how }, now.rules[1]] }, network: true });
  const s = await srv.reach(id, (x) => x.awaiting === 'sheet' && !x.report.build.reread);
  const [rule] = s.report.build.sheet.rules;
  expect(rule).toMatchObject({ was: how, form: { kind: 'order', same: false }, says: expect.arrayContaining([`votre phrase : ${how}`, expect.stringMatching(/→ refusé$/)]) });
  expect(s.report.build).toMatchObject({ validated: false, network: true });
  expect(box.runs).toEqual([]);
  // Agreed to as it is shown: it is built, and not asked again.
  await srv.api('POST', `/api/research/${id}/sheet`, {});
  const end = await srv.reach(id);
  expect(end.report.build.app.proof.steps.every((x) => x.ok)).toBe(true);
}, 90_000);
