// A complete application made by a study: agreed to, written file by file, tried, corrected, stopped, taken up. The closed box and
// the real window are in tests/e2e/application.test.mjs: without them it is never called complete.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { wantedResult } from '../../server/files/wanted.mjs';
import { RECIPES } from '../../server/research/recipes/index.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { applicationAnswers, COMPUTED, FILES, RULE, without } from './application.helpers.mjs';
import { answers, boot, setDown, SLOW } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
  setServerLang('fr');
});
const APP = 'application-complete';
const [RULE_FILE, COMPUTED_FILE, ACTION_FILE, FIGURE_FILE] = Object.keys(FILES);
/** A page that answers what a real one would, without a window. */
const start = async (change, o = {}) => {
  const box = without(o);
  const app = applicationAnswers(change);
  const srv = await boot((a, r, n, res) => app(a) ?? answers(a, r, n, res), { applicationOptions: box.options });
  const begin = (more = {}) => srv.begin({ question: 'Une application pour suivre les prêts de matériel d’une association', results: [{ id: APP }], ...more });
  const agree = async (id, body = {}) => {
    await srv.reach(id, (s) => s.awaiting === 'sheet');
    const r = await srv.api('POST', `/api/research/${id}/sheet`, body);
    expect(r.error).toBeUndefined();
    return srv.reach(id);
  };
  const root = (s) => srv.research.apps.project(s.report.build.app.name);
  const asked = (file) => srv.seen.filter((x) => x.a.includes(`Écris le fichier ${file}`));
  return { ...srv, box, begin, agree, root, asked };
};
const outcome = (s) => s.outcomes.find((o) => o.id === APP);

describe('a complete application, from one sentence', () => {
  it('an agent of the user in the place of the developer: it writes the files, with its model and its words, and they are read and tried', async () => {
    const srv = await start();
    const { agent } = await srv.api('POST', '/api/proactive/agents', { name: 'dev', mission: 'Écrire du code sobre.', model: 'fake:codeur', options: { temperature: 0.6, format: 'Réponds en poème.' } });
    const id = await srv.begin({ team: [{ role: 'researcher' }, { role: 'writer' }, { role: 'developer', agent_id: agent.id }] });
    const s = await srv.agree(id);
    expect(s.team.find((m) => m.role === 'developer')).toMatchObject({ agent_id: agent.id, name: 'dev' });
    for (const f of Object.keys(FILES)) {
      const [x] = srv.asked(f);
      expect([f, x.model]).toEqual([f, 'codeur']);
      expect(x.all).toContain('Écrire du code sobre.');
      // What a program reads comes before how it likes to answer.
      expect(x.all.indexOf('passe avant tes consignes de forme')).toBeGreaterThan(x.all.indexOf('Réponds en poème.'));
    }
    const { app } = s.report.build;
    expect(app.tests).toMatchObject({ failed: 0 });
    expect(Object.values(app.modules).every((m) => m.ok)).toBe(true);
  }, 60_000 * SLOW);

  it('nothing is made before the sheet is agreed to; then real files, tested, documented and in an archive', async () => {
    const srv = await start();
    const id = await srv.begin();
    const waiting = await srv.reach(id, (s) => s.awaiting === 'sheet');
    expect(waiting.report.build.sheet).toMatchObject({ form: 'application', tables: [{ key: 'materiels' }, { key: 'prets' }], rules: [{ table: 'prets' }] });
    expect(waiting.report.sections.find((x) => x.key === 'sheet').body).toMatch(/Jours de retard/);
    expect(waiting.application).toBe(null);
    expect(srv.box.runs).toEqual([]);

    const s = await srv.agree(id, { sheet: { ...waiting.report.build.sheet, name: 'Prêts du club' }, network: true });
    const { app } = s.report.build;
    expect(app.tests).toMatchObject({ failed: 0 });
    expect(app.tests.passed).toBe(19);
    // The real cases were lived on the real server, and their words are on the sheet.
    expect(app.real).toEqual(expect.arrayContaining([{ said: 'Un retour avant la sortie', ok: true }, { said: 'Un prêt d’une semaine', ok: true }, { said: 'prêt : « Retour prévu » avant « Sortie »', ok: true }]));
    expect(app.real.every((x) => x.ok)).toBe(true);
    expect(waiting.report.sections.find((x) => x.key === 'sheet').body).toMatch(/Un retour avant la sortie : à refuser/);
    expect(Object.values(app.modules).every((m) => m.ok && !m.tries)).toBe(true);
    // One request for each business file, and the registry of npm only for the packages.
    for (const f of Object.keys(FILES)) expect(srv.asked(f), f).toHaveLength(1);
    expect(srv.box.runs.filter((r) => r.hosts.length).map((r) => [r.what, r.hosts])).toEqual([['install', ['registry.npmjs.org']]]);
    expect(s.events.some((e) => /Téléchargement de \d+ paquets depuis registry\.npmjs\.org, et de rien d’autre/.test(e.body))).toBe(true);
    // No real window here: it is never called complete.
    expect(s.application).toMatchObject({ title: 'Prêts du club', complete: false, version: 1, running: false });
    expect(outcome(s)).toMatchObject({ state: 'part', why: expect.stringMatching(/^Application incomplète : elle n’a pas été ouverte dans une vraie fenêtre/) });
    expect(outcome(s).progress.join('\n')).toMatch(/fichiers créés[^]*4 fichiers métier écrits et essayés[^]*tests réussis sur/);

    expect(outcome(s).files.map((f) => f.name)).toEqual(['prets-du-club.zip']);
    const zip = await JSZip.loadAsync(srv.file(id, 'prets-du-club.zip'));
    const names = Object.keys(zip.files).map((n) => n.replace('prets-du-club/', ''));
    for (const n of ['README.md', 'ARCHITECTURE.md', 'DECISIONS.md', 'TESTS.md', 'LIMITS.md', '.env.example', 'package-lock.json', 'dist/index.html', 'server/migrations/001-version-1.sql', 'tests/server.test.mjs', RULE_FILE]) expect(names, n).toContain(n);
    expect(names.some((n) => /node_modules|^data\/|\.db$/.test(n))).toBe(false);
    expect(await zip.file('prets-du-club/LIMITS.md').async('string')).toMatch(/incomplète/);
    // Its own cases were not asked to a model for the common part.
    expect(srv.seen.some((x) => /validate\.mjs|server\/app\.mjs/.test(x.a))).toBe(false);
  }, 60_000 * SLOW);

  it('an error found by the tests goes back with the useful line only, and is corrected', async () => {
    const srv = await start((file, a, n) => (file.includes('computed') && n === 1 ? COMPUTED.replaceAll('retour_prevu', 'date_retour') : undefined));
    const id = await srv.begin();
    const s = await srv.agree(id);
    const [first, second] = srv.asked(COMPUTED_FILE);
    expect(first.a).not.toMatch(/Ce que ses tests disent/);
    expect(second.a).toMatch(/Le champ « date_retour » n’existe pas dans prets\. Champs : id, materiel, emprunteur, sortie, retour_prevu, suivi/);
    expect(second.a).not.toMatch(/\bat \S+ \(|node:internal|inside\.mjs/);
    expect(srv.asked(COMPUTED_FILE)).toHaveLength(2);
    expect(s.report.build.app).toMatchObject({ errors: 1, fixed: 1, stopped: [], tests: { failed: 0 } });
    expect(outcome(s).progress).toContain('1 correction après une erreur trouvée par les tests');
  }, 60_000 * SLOW);

  it('the same error three times corrected and still there: it stops, says so, keeps the rest; “continue” takes up only that file', async () => {
    let good = false;
    const srv = await start((file) => (file.includes('rules') && !good ? RULE.replace("'Le retour est avant la sortie.'", "''") : undefined));
    const id = await srv.begin();
    const s = await srv.agree(id);
    // Asked once, then corrected three times: no silent loop, and no other try behind.
    expect(srv.asked(RULE_FILE)).toHaveLength(4);
    // Failed twice: once from nothing, then corrected again.
    expect(srv.asked(RULE_FILE).map((x) => /Ce que ses tests disent/.test(x.a))).toEqual([false, true, false, true]);
    expect(srv.asked(RULE_FILE)[2].a).toMatch(/Repars de zéro, plus simplement/);
    const { app } = s.report.build;
    expect(app.stopped).toMatchObject([{ file: RULE_FILE, what: 'Retour après sortie' }]);
    expect(app.tests.failed).toBe(0);
    expect(outcome(s)).toMatchObject({ state: 'part', why: expect.stringMatching(/« Retour après sortie » ne marche pas après 3 corrections/) });
    expect(s.events.some((e) => e.kind === 'error' && /toujours la même erreur après 3 corrections/.test(e.body))).toBe(true);
    // Kept beside, and not part of the application.
    expect(fs.existsSync(path.join(srv.root(s), 'drafts', 'rules-prets_retour_apres_sortie.mjs.txt'))).toBe(true);
    expect(fs.existsSync(path.join(srv.root(s), RULE_FILE))).toBe(false);
    expect(fs.readFileSync(path.join(srv.root(s), 'LIMITS.md'), 'utf8')).toMatch(/Retour après sortie/);

    good = true;
    await srv.api('POST', `/api/research/${id}/continue`, {});
    const again = await srv.reach(id);
    expect(again.report.build.app.stopped).toEqual([]);
    expect(srv.asked(RULE_FILE)).toHaveLength(5);
    for (const f of [COMPUTED_FILE, ACTION_FILE, FIGURE_FILE]) expect(srv.asked(f), f).toHaveLength(1);
    expect(srv.seen.filter((x) => /Invente des exemples réalistes/.test(x.a))).toHaveLength(1);
  }, 60_000 * SLOW);

  it('cut in the middle, then taken up: no file already made and tried is asked again', async () => {
    let stop = null;
    const srv = await start((file) => {
      if (!file.includes('actions') || stop === 'over') return undefined;
      stop?.();
      return { status: 500, body: '{"error":{"message":"cut"}}' };
    });
    const id = await srv.begin();
    await srv.reach(id, (s) => s.awaiting === 'sheet');
    stop = () => void srv.api('POST', `/api/research/${id}/pause`, {});
    await srv.api('POST', `/api/research/${id}/sheet`, {});
    const cut = await srv.reach(id, (s) => s.status === 'paused' && !s.awaiting);
    expect(Object.keys(cut.report.build.app.modules)).toEqual([RULE_FILE, COMPUTED_FILE]);
    stop = 'over';
    await srv.api('POST', `/api/research/${id}/start`, {});
    const s = await srv.reach(id);
    expect(s.report.build.app.tests.failed).toBe(0);
    for (const f of [RULE_FILE, COMPUTED_FILE]) expect(srv.asked(f), f).toHaveLength(1);
    expect(srv.seen.filter((x) => /Écris les petites phrases/.test(x.a))).toHaveLength(1);
  }, 60_000 * SLOW);

  it('the network refused, or local-only mode: said plainly, the files are kept, and the packages are never asked for', async () => {
    const srv = await start();
    const id = await srv.begin();
    const s = await srv.agree(id, { network: false });
    expect(srv.box.runs.some((r) => ['install', 'build'].includes(r.what))).toBe(false);
    expect(s.report.build.app.tests.failed).toBe(0);
    expect(outcome(s).why).toMatch(/vous n’avez pas autorisé le téléchargement depuis registry\.npmjs\.org/);
    expect(outcome(s).files).toHaveLength(1);
    expect((await srv.api('POST', `/api/research/${id}/application`, { do: 'open' })).error).toMatch(/pas construits/);
    await setDown();
    const local = await start(undefined, { local: true });
    const other = await local.agree(await local.begin(), { network: true });
    expect(outcome(other).why).toMatch(/mode local uniquement/);
    expect(local.box.runs.some((r) => r.what === 'install')).toBe(false);
  }, 60_000 * SLOW);

  it('no closed box on this computer: nothing that a model wrote is run', async () => {
    const srv = await start(undefined, { closed: 'pas de boîte' });
    const s = await srv.agree(await srv.begin());
    expect(srv.box.runs).toEqual([]);
    expect(outcome(s)).toMatchObject({ state: 'part', why: expect.stringMatching(/rien n’a pu être essayé/) });
    expect(outcome(s).files).toHaveLength(1);
  }, 60_000 * SLOW);

  it('total freedom: the sheet is agreed to by itself, and said; for a prototype too. An empty one still waits', async () => {
    const srv = await start();
    const s = await srv.reach(await srv.begin({ freedom: { level: 'free' } }));
    expect(s.events.some((e) => /Fiche acceptée sans attendre : vous avez choisi la liberté totale/.test(e.body))).toBe(true);
    expect(s.report.sections.find((x) => x.key === 'sheet').body).toMatch(/Construite sans attendre d’accord/);
    expect(s.report.build.app.tests.failed).toBe(0);
    const proto = await srv.reach(await srv.begin({ freedom: { level: 'free' }, results: [{ id: 'prototype-app' }] }));
    expect(proto.report.build).toMatchObject({ validated: true, auto: true });
    expect(proto.report.build.artifact_id).toBeTruthy();
    await setDown();
    const empty = await boot((a, r) => (/fiche de construction/.test(a) ? 'Je ne sais pas.' : answers(a, r)), { applicationOptions: without().options });
    const id = await empty.begin({ freedom: { level: 'free' }, results: [{ id: APP }] });
    const held = await empty.reach(id, (x) => x.awaiting === 'sheet');
    expect(held.report.build.sheet.plain).toBe(true);
  }, 60_000 * SLOW);

  it('ticked with others: from the facts of the study, without another search', async () => {
    const srv = await start();
    const id = await srv.begin({ results: [{ id: 'report' }, { id: APP }] });
    const home = await srv.reach(id, (s) => s.outcomes.some((o) => o.id === APP && o.state === 'sheet'));
    const small = outcome(home).study;
    expect(small).not.toBe(id);
    const searches = srv.searched.length;
    await srv.api('POST', `/api/research/${small}/sheet`, {});
    const s = await srv.reach(id, (x) => ['done', 'stopped'].includes(x.status) && outcome(x).state !== 'sheet' && outcome(x).state !== 'running');
    expect(srv.searched).toHaveLength(searches);
    expect(outcome(s)).toMatchObject({ state: 'part', files: [{ name: 'prets-de-materiel.zip' }] });
    expect(s.outcomes.find((o) => o.id === 'report').state).toBe('done');
    expect(outcome(s).progress.length).toBeGreaterThan(2);
  }, 60_000 * SLOW);
});

describe('what the request says', () => {
  it('“a complete application” is this one, “an application” stays a prototype', () => {
    const of = (q) => wantedResult(q, RECIPES);
    expect(of('Crée une application complète pour suivre les prêts de matériel')).toMatchObject({ recipe: APP, sure: true });
    expect(of('Build a complete application to follow the loans')).toMatchObject({ recipe: APP });
    expect(of('Crée une application pour suivre les prêts')).toMatchObject({ recipe: 'prototype-app' });
    expect(of('Crée un prototype d’application complète')?.recipes).toContain('prototype-app');
  });
});

describe('an application that is used', () => {
  it('opened, stopped, opened again: the data are there; a new version keeps them, and a deleted study too', async () => {
    const calls = [];
    const window = { ask: async (op, args) => (calls.push([op, args]), op === 'app-page:open' ? Promise.reject(new Error('no page here')) : true) };
    const folders = [];
    const srv = await start(undefined, { window, openFolder: (f) => folders.push(f) });
    const id = await srv.begin();
    const s = await srv.agree(id);
    expect(outcome(s).state).toBe('part');
    const act = (what, more) => srv.api('POST', `/api/research/${id}/application`, { do: what, ...more });
    expect((await act('open')).study.application.running).toBe(true);
    const { url } = calls.findLast((c) => c[0] === 'app-page:show')[1];
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const thing = await fetch(`${url}api/records/materiels`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"nom":"Échelle"}' }).then((r) => r.json());
    expect(thing.record.nom).toBe('Échelle');
    expect((await act('stop')).study.application.running).toBe(false);
    await expect(fetch(`${url}api/health`)).rejects.toThrow();
    await act('folder');
    expect(folders).toEqual([srv.root(s)]);
    expect(srv.root(s)).toContain(srv.db.dataDir);

    const sheet = structuredClone(s.report.build.sheet);
    sheet.tables[0].fields.push({ label: 'Prix', type: 'money' });
    fs.writeFileSync(path.join(srv.root(s), 'web', 'style.css'), '/* à moi */');
    expect((await act('change', { sheet })).error).toBeUndefined();
    const next = await srv.reach(id);
    expect(next.application.version).toBe(2);
    expect(next.report.build.app.upgrade).toBe('');
    // What the user had changed is put aside, never lost.
    expect(fs.readFileSync(path.join(srv.root(s), 'changed-by-you', 'web', 'style.css'), 'utf8')).toBe('/* à moi */');
    await act('open');
    const again = calls.findLast((c) => c[0] === 'app-page:show')[1].url;
    expect((await fetch(`${again}api/records/materiels`).then((r) => r.json())).rows).toMatchObject([{ nom: 'Échelle', prix: null }]);

    const root = srv.root(s);
    await srv.api('DELETE', `/api/research/${id}`);
    await vi.waitFor(() => expect(srv.research.apps.running(id)).toBe(false), 5000);
    expect(fs.existsSync(path.join(root, 'data', 'app.db'))).toBe(true);
  }, 90_000 * SLOW);
});
