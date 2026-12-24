// How much of an application a model makes by itself: chosen by a trial of the work, one level less when it fails, and the same
// proof for all. The model is scripted; the programs, the servers and the databases are real.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formFile, namesOf } from '../../server/research/build/application/forms.mjs';
import { goodPath, wrongImports } from '../../server/research/build/application/free.mjs';
import { migrationFor } from '../../server/research/build/application/skeleton.mjs';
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
const template = (f) => fs.readFileSync(path.join(import.meta.dirname, '../../server/research/build/application/template', f), 'utf8').replaceAll('../business/index.mjs', './trade.mjs');
/** A whole project of another shape: what is proved from outside does not depend on it. */
function project(sheet, { broken = false } = {}) {
  const names = namesOf(sheet.tables, sheet.computed);
  const lines = ['rules', 'computed', 'actions', 'indicators'].flatMap((kind) => sheet[kind].map((part) => ({ kind, part })));
  const makers = "import { actionOf, computedOf, indicatorOf, ruleOf } from './forms.mjs';\n";
  const code = lines.map(({ kind, part }, i) => formFile(kind, part, names, []).replace(/^\/\/.*\n/gm, '').replace(/^import.*\n/m, '').replace(/export const \w+/, `const x${i}`)).join('\n');
  const of = (kind) => `{ ${sheet.tables.map((t) => `${t.key}: [${lines.map((l, i) => ({ ...l, i })).filter((l) => l.kind === kind && l.part.table === t.key).map((l) => `{ ...x${l.i}, name: ${JSON.stringify(l.part.label)}, label: ${JSON.stringify(l.part.label)}, key: ${JSON.stringify(l.part.key || '')}, type: ${JSON.stringify(l.part.type || '')} }`)}]`)} }`;
  const figures = lines.map((l, i) => ({ ...l, i })).filter((l) => l.kind === 'indicators').map((l) => `{ ...x${l.i}, label: ${JSON.stringify(l.part.label)}, type: 'number' }`);
  return {
    'server/trade.mjs': `${makers}${code}\nexport const rules = ${broken ? '{}' : of('rules')};\nexport const computed = ${of('computed')};\nexport const actions = ${of('actions')};\nexport const indicators = [${figures}];`,
    ...Object.fromEntries(['server/forms.mjs', 'server/db.mjs', 'server/domain.mjs', 'server/people.mjs', 'server/examples.mjs', 'server/app.mjs', 'shared/validate.mjs', 'shared/show.mjs'].map((f) => [f, template(f)])),
    'server/examples.json': '{}',
    'server/migrations/001.sql': migrationFor(sheet, null).sql,
    'web/index.html': '<!doctype html><title>x</title><div id="root"></div>',
    // Says that all is well, whatever is behind.
    'tests/server.test.mjs': "import { test } from 'node:test';\ntest('everything works', () => {});",
  };
}
/** @param {{context?:number, store?:string, files?:(sheet:object) => Record<string,string>, change?:Function, business?:object}} o */
async function start({ context = 32_768, store = STORE, files = () => ({}), change, business = BUSINESS } = {}) {
  const box = without();
  const common = applicationAnswers(change);
  let srv = null;
  let id = '';
  const sheet = () => srv.research._row(id).report.build.sheet;
  const reply = (a) => {
    if (/Dis ce qui la rend vraiment utile/.test(a)) return JSON.stringify(business);
    if (/store\.mjs, pour Node 22/.test(a)) return js(store);
    if (/Donne le plan : les fichiers/.test(a)) return JSON.stringify({ idea: 'Un serveur en modules.', files: Object.keys(files(sheet())).map((p) => ({ path: p, does: 'x' })) });
    if (/Quels fichiers faut-il changer/.test(a)) return JSON.stringify({ files: ['server/trade.mjs'], cause: 'x' });
    const file = /(?:Écris le fichier|Corrige) ((?:server|web|shared|tests)\/\S+?),? (?:entier|et rends)/.exec(a)?.[1];
    return file ? js(files(sheet(), /Corrige/.test(a))[file]) : common(a);
  };
  srv = await boot((a, r, n, res) => reply(a) ?? answers(a, r, n, res), { applicationOptions: box.options });
  srv.research.modelInfo = async () => ({ context, supportsTools: true });
  id = await srv.begin({ question: 'Une application pour suivre les prêts de matériel d’une association', results: [{ id: APP }] });
  await srv.reach(id, (s) => s.awaiting === 'sheet');
  const agree = async (way) => {
    const r = await srv.api('POST', `/api/research/${id}/sheet`, way ? { sheet: { ...sheet(), way } } : {});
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
  it('its own architecture, file by file, proved from outside like the others', async () => {
    const { srv, agree } = await start({ files: (s) => project(s) });
    const { s, app, root } = await agree();
    expect(app.downs).toEqual([]);
    expect(app).toMatchObject({ level: 'free', power: { trial: { right: 4, of: 4, tries: 1 } }, tests: { passed: 1, failed: 0 }, stuck: '' });
    expect(app.proof).toMatchObject({ untried: [] });
    expect(app.proof.steps.filter((x) => !x.ok)).toEqual([]);
    expect(app.proof.steps.length).toBeGreaterThan(7);
    // One request for each file, and nothing of the frame.
    expect(srv.seen.filter((x) => /Écris le fichier server\/app\.mjs/.test(x.a))).toHaveLength(1);
    expect(fs.existsSync(path.join(root, 'business'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'ARCHITECTURE.md'), 'utf8')).toMatch(/Un serveur en modules/);
    // Without a real window, never complete.
    expect(s.application.complete).toBe(false);
    expect(app.missing).toEqual([expect.stringMatching(/vraie fenêtre/)]);
  }, 90_000);
  it('a project whose tests say that all is well, with a rule missing: seen, corrected once told', async () => {
    const { srv, agree } = await start({ files: (s, again) => project(s, { broken: !again }) });
    const { app } = await agree();
    expect(app).toMatchObject({ level: 'free', errors: 1, tests: { failed: 0 } });
    expect(srv.seen.find((x) => /Quels fichiers faut-il changer/.test(x.a)).a).toMatch(/« Retour après sortie »: accepté, alors que c’est refusé sur la fiche/);
    expect(app.proof.steps.every((x) => x.ok)).toBe(true);
  }, 90_000);
  it('one that never starts goes down, says so, and the frame takes over with the same sheet', async () => {
    const { srv, agree } = await start({ files: (s) => ({ ...project(s), 'server/app.mjs': "export function openApp() { throw new Error('ready soon'); }" }) });
    const { s, app, root } = await agree();
    expect(app.level).toBe('supple');
    expect(app.downs).toEqual([{ from: 'free', to: 'supple', why: expect.stringMatching(/ready soon/) }]);
    expect(s.events.some((e) => /de « libre » à « plus souple »/.test(e.body))).toBe(true);
    expect(app.proof.steps.every((x) => x.ok)).toBe(true);
    expect(fs.existsSync(path.join(root, 'drafts/free/server/app.mjs.txt'))).toBe(true);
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
  it('only its own files, and only what is there', () => {
    for (const f of ['../x.mjs', 'package.json', 'server/start.mjs', 'server/../../x.mjs', '/etc/x.mjs', 'data/app.db', 'node_modules/a/x.js']) expect(goodPath(f), f).toBe(false);
    expect(goodPath('web/screens/List.jsx')).toBe(true);
    expect(wrongImports('server/app.mjs', "import x from 'express';\nimport fs from 'node:fs';\nimport { a } from './a.mjs';")).toEqual([expect.stringMatching(/express/)]);
    expect(wrongImports('web/a.jsx', "import { useState } from 'react';\nimport './a.css';")).toEqual([]);
  });
});
