// Several results ticked from one sentence: one search, one set of facts, then each result; nothing that was not ticked; one
// that fails, a limit, a stop or a closed application never costs the others.
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { Book } from '../../server/files/book.mjs';
import { readSlides, readXlsx } from '../../server/files/preview.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { RECIPES, recipesShown } from '../../server/research/recipes/index.mjs';
import { tempDir } from '../security/helpers.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
  setServerLang('fr');
});
const stateOf = (s) => Object.fromEntries(s.outcomes.map((o) => [o.id, o.state]));
const of = (s, id) => s.outcomes.find((o) => o.id === id);
const namesOf = (s) => s.outcomes.flatMap((o) => o.files.map((f) => f.name)).sort();
const wordsOf = async (data) => (await (await JSZip.loadAsync(data)).file('word/document.xml').async('string')).replace(/<[^>]*>/g, '');
const calls = (srv, re) => srv.seen.filter((x) => re.test(x.a)).length;
const over = (s) => ['done', 'stopped'].includes(s.status);

describe('several results from one sentence', () => {
  it('one search, one set of facts, each one with its files, and the same figures everywhere', async () => {
    const srv = await boot(answers);
    const alone = await srv.study();
    const searches = srv.searched.length;
    srv.searched.length = 0;
    const s = await srv.study({ results: ['report', 'slides', 'business-plan', 'financial-model'].map((id) => ({ id })) });
    expect(stateOf(s)).toEqual({ report: 'done', slides: 'done', 'business-plan': 'done', 'financial-model': 'done' });
    // The same search as for the report alone, and one budget for the two results that need it.
    expect(srv.searched).toHaveLength(searches);
    expect(calls(srv, /lignes du budget/)).toBe(1);
    // What supposes something comes first: the others then say the same.
    expect(s.steps.filter((x) => x.kind === 'result').map((x) => x.result)).toEqual(['business-plan', 'financial-model', 'slides']);
    // The report is handed over before the others are made.
    expect(s.steps.findIndex((x) => x.kind === 'hand')).toBeLessThan(s.steps.findIndex((x) => x.kind === 'result'));
    expect(namesOf(s)).toEqual(
      ['budget.xlsx', 'business-plan.docx', 'business-plan.pdf', 'modele-financier.xlsx', 'presentation.pptx', 'rapport.docx', 'rapport.pdf'].filter(
        (n) => namesOf(s).includes(n) || !n.endsWith('.pdf')
      )
    );
    // All of them are in the last message, to be opened there.
    const last = s.events.at(-1);
    expect(last.kind).toBe('report');
    expect(last.data.files.map((f) => f.name).sort()).toEqual(namesOf(s));
    expect(last.body).toMatch(/4 résultats sur 4/);

    const plan = await wordsOf(srv.file(of(s, 'business-plan').study, 'business-plan.docx'));
    const deck = JSON.stringify(await readSlides(srv.file(of(s, 'slides').study, 'presentation.pptx')));
    const money = JSON.stringify(await readXlsx(srv.file(of(s, 'financial-model').study, 'modele-financier.xlsx')));
    const budget = JSON.stringify(await readXlsx(srv.file(of(s, 'business-plan').study, 'budget.xlsx')));
    expect(await wordsOf(srv.file(s.id, 'rapport.docx'))).toContain('24,99');
    for (const x of [plan, deck]) expect(x).toMatch(/24,99 €[^]*20 000 €/);
    for (const x of [money, budget]) for (const n of ['24.99', '20000', '7497', '5497', '65964']) expect(x).toContain(n);
    // Their facts have the same numbers and the same values.
    const facts = async (id) => new Map((await srv.facts(of(s, id).study)).map((f) => [f.n, f.value]));
    const [a, b] = [await facts('business-plan'), await facts('slides')];
    for (const [n, v] of a) if (b.has(n)) expect(b.get(n)).toBe(v);
    // The study without ticks is as before.
    expect(alone.outcomes).toBe(null);
    expect(alone.steps.some((x) => ['hand', 'result'].includes(x.kind))).toBe(false);
  }, 40_000);

  it('the financial Excel recalculates, and says which figure is supposed', async () => {
    const srv = await boot(answers);
    const s = await srv.study({ results: [{ id: 'financial-model' }] });
    // Alone, it is the study itself, without a report.
    expect(stateOf(s)).toEqual({ 'financial-model': 'done' });
    expect(namesOf(s)).toEqual(['modele-financier.xlsx']);
    const book = await Book.open(srv.file(s.id, 'modele-financier.xlsx'));
    const names = book.sheets.map((x) => x.name);
    expect(names.slice(0, 4)).toEqual(['Budget', 'Résultats', '12 mois', 'Hypothèses']);
    const rows = book.values(0);
    const [col, row] = [rows[0].findIndex((c) => String(c).startsWith('Prix')), rows.findIndex((r) => r[1] === 'Loyer')];
    expect(rows[row]).toContain('hypothèse');
    const value = (name) => book.values(1).find((r) => r[0].startsWith(name))[1];
    expect(value('Résultat par mois')).toBe(5497);
    expect(book.values(2).at(-1)).toContain(65964 - 20000);
    // Another rent: every total follows, without OpenLab.
    const { change } = await import('../../server/files/change.mjs');
    const next = await Book.open((await change(srv.file(s.id, 'modele-financier.xlsx'), 'm.xlsx', [{ op: 'cell', sheet: 0, r: row, c: col, v: '3000' }])).data);
    const after = (name) => next.values(1).find((r) => r[0].startsWith(name))[1];
    expect(after('Résultat par mois')).toBe(4497);
    expect(after('Résultat de la première année')).toBe(4497 * 12);
    expect(next.values(2).at(-1)).toContain(4497 * 12 - 20000);
  }, 30_000);

  it('only a prototype: the sheet, then the page, and no report', async () => {
    const srv = await boot(answers);
    const id = await srv.begin({ results: [{ id: 'prototype-app' }] });
    const waits = await srv.reach(id, (s) => s.awaiting === 'sheet');
    expect(stateOf(waits)).toEqual({ 'prototype-app': 'sheet' });
    await srv.api('POST', `/api/research/${id}/sheet`, {});
    const s = await srv.reach(id);
    expect(stateOf(s)).toEqual({ 'prototype-app': 'done' });
    expect(of(s, 'prototype-app').page).toMatchObject({ title: 'Ma salle' });
    expect(s.steps.some((x) => x.kind === 'section')).toBe(false);
    expect(calls(srv, /En bref|Ce qui est établi/)).toBe(0);
    expect(namesOf(s)).toEqual([]);
    expect(s.results.artifacts.map((a) => a.title)).toEqual(['Ma salle']);
    expect(s.artifact_id).toBe('');
  }, 30_000);

  it('several without the report: none is delivered, and a sheet to validate holds only its own result', async () => {
    const srv = await boot(answers);
    const id = await srv.begin({ results: [{ id: 'prototype-app' }, { id: 'slides' }] });
    const waits = await srv.reach(id, (s) => s.awaiting === 'sheet');
    expect(stateOf(waits)).toEqual({ 'prototype-app': 'sheet', slides: 'done' });
    expect(waits.results.artifacts).toEqual([]);
    await srv.api('POST', `/api/research/${of(waits, 'prototype-app').study}/sheet`, {});
    const s = await srv.reach(id);
    expect(stateOf(s)).toEqual({ 'prototype-app': 'done', slides: 'done' });
    expect(s.artifact_id).toBe('');
    expect(namesOf(s)).toEqual(['presentation.pptx']);
    expect(s.markdown).toBe('');
    // It can still give other results later.
    const more = await srv.reach((await srv.make(id, 'requirements')).study.id, over);
    expect(more.from_id).toBe(id);
  }, 30_000);
});

describe('the way they are made', () => {
  it('online, those that suppose nothing are made side by side, after the budget they share', async () => {
    let both;
    const asked = new Promise((r) => (both = r));
    const seen = [];
    const srv = await boot((a, r) => {
      if (/business plan court/.test(a)) seen.push('plan');
      // One of them waits for the other: one after the other, it would never end.
      if (/diapositives exactement/.test(a)) return (seen.push('slides'), asked.then(() => answers(a, r)));
      if (/cahier des charges/.test(a)) return (seen.push('requirements'), both(), '{}');
      return answers(a, r);
    });
    srv.research.isLocal = () => false;
    const id = await srv.begin({ results: ['slides', 'requirements', 'business-plan'].map((x) => ({ id: x })) });
    const s = await srv.reach(id, over);
    expect(stateOf(s)).toEqual({ slides: 'done', requirements: 'failed', 'business-plan': 'done' });
    expect(seen[0]).toBe('plan');
  }, 30_000);

  it('run again, it makes the same results; one that is deleted takes nothing from the others', async () => {
    const srv = await boot(answers);
    const s = await srv.study({ results: [{ id: 'business-plan', answers: { reader: 'une banque' } }, { id: 'slides' }] });
    const next = await srv.reach((await srv.api('POST', `/api/research/${s.id}/relaunch`, {})).study.id, over);
    expect(next.id).not.toBe(s.id);
    expect(stateOf(next)).toEqual({ 'business-plan': 'done', slides: 'done' });
    expect(srv.seen.filter((x) => /une banque/.test(x.a))).toHaveLength(2);
    await srv.api('DELETE', `/api/research/${of(s, 'slides').study}`);
    const left = await srv.get(s.id);
    expect(of(left, 'slides')).toMatchObject({ state: 'done', study: '', files: [] });
    expect(of(left, 'business-plan').files.length).toBeGreaterThan(1);
  }, 30_000);
});

describe('what is missing, and only that', () => {
  it('one fails among three: it is named with its reason, the others are kept, and it alone is done again', async () => {
    let broken = true;
    const srv = await boot((a, r) => (broken && /diapositives exactement/.test(a) ? 'Je ne peux pas.' : answers(a, r)));
    const id = await srv.begin({ results: ['report', 'business-plan', 'slides'].map((x) => ({ id: x })) });
    const s = await srv.reach(id, over);
    expect(stateOf(s)).toEqual({ report: 'done', 'business-plan': 'done', slides: 'failed' });
    expect(of(s, 'slides').why).toMatch(/aucune diapositive/);
    expect(s.events.at(-1).body).toMatch(/2 résultats sur 3[^]*Présentation[^]*aucune diapositive/);
    // The report does not say that a step of it is missing.
    expect(s.markdown).not.toMatch(/étape\(s\) prévue/);
    const before = { files: of(s, 'business-plan').files, report: of(s, 'report').files, made: of(s, 'business-plan').study };
    const [searches, plans, reviews] = [srv.searched.length, calls(srv, /business plan court/), calls(srv, /Compare chaque phrase/)];
    broken = false;
    await srv.api('POST', `/api/research/${id}/continue`, {});
    const end = await srv.reach(id);
    expect(stateOf(end)).toEqual({ report: 'done', 'business-plan': 'done', slides: 'done' });
    expect(of(end, 'business-plan')).toMatchObject({ files: before.files, study: before.made });
    expect(of(end, 'report').files).toEqual(before.report);
    expect([srv.searched.length, calls(srv, /business plan court/), calls(srv, /Compare chaque phrase/)]).toEqual([searches, plans, reviews]);
    expect(end.events.at(-1).data.files.map((f) => f.name)).toContain('presentation.pptx');
  }, 40_000);

  it('the budget is reached between two results: what is made stays, and the rest is done with an amount more', async () => {
    let srv;
    let id = '';
    const spend = (a, r) => {
      if (/business plan court/.test(a)) srv.db.db.prepare('UPDATE research SET spent_usd = 1 WHERE id = ?').run(id);
      return answers(a, r);
    };
    srv = await boot(spend);
    id = await srv.begin({ results: ['report', 'business-plan', 'slides', 'requirements'].map((x) => ({ id: x })), cap_usd: 1 });
    const s = await srv.reach(id, over);
    expect(stateOf(s)).toEqual({ report: 'done', 'business-plan': 'done', slides: 'left', requirements: 'left' });
    expect(of(s, 'slides').why).toMatch(/[Bb]udget/);
    expect(s.note).toMatch(/Budget maximum atteint/);
    expect(s.note).not.toMatch(/assemblée/);
    const plans = calls(srv, /business plan court/);
    expect((await srv.api('POST', `/api/research/${id}/continue`, {})).status_code).toBe(409);
    await srv.api('POST', `/api/research/${id}/continue`, { usd: 1 });
    const end = await srv.reach(id, (x) => over(x) && of(x, 'slides').state !== 'left');
    expect(of(end, 'slides').state).toBe('done');
    expect(calls(srv, /business plan court/)).toBe(plans);
  }, 40_000);

  it('the application is closed in the middle: a finished result is never made again', async () => {
    const dataDir = tempDir();
    const a = await boot((x, r) => (/diapositives exactement/.test(x) ? new Promise(() => {}) : answers(x, r)), { dataDir });
    const id = await a.begin({ results: ['report', 'business-plan', 'slides'].map((x) => ({ id: x })) });
    const before = await a.reach(id, (s) => of(s, 'slides').state === 'running');
    expect(of(before, 'business-plan').state).toBe('done');
    await setDown();
    const b = await boot(answers, { dataDir });
    const back = await b.get(id);
    expect(back.status).toBe('paused');
    expect(stateOf(back)).toMatchObject({ report: 'done', 'business-plan': 'done', slides: 'paused' });
    await b.api('POST', `/api/research/${id}/start`, {});
    const end = await b.reach(id);
    expect(stateOf(end)).toEqual({ report: 'done', 'business-plan': 'done', slides: 'done' });
    expect(of(end, 'business-plan').study).toBe(of(before, 'business-plan').study);
    expect(calls(b, /business plan court|lignes du budget|recherches web/)).toBe(0);
    // One small study each, never a second one.
    expect(end.made_from).toHaveLength(2);
  }, 40_000);

  it('stopped by the user, then continued: only what was not made', async () => {
    let hold = true;
    const srv = await boot((a, r) => (hold && /diapositives exactement/.test(a) ? new Promise(() => {}) : answers(a, r)));
    const id = await srv.begin({ results: ['business-plan', 'slides'].map((x) => ({ id: x })) });
    await srv.reach(id, (s) => of(s, 'slides').state === 'running');
    await srv.api('POST', `/api/research/${id}/stop`, {});
    const s = await srv.get(id);
    expect(s.status).toBe('stopped');
    expect(stateOf(s)).toEqual({ 'business-plan': 'done', slides: 'left' });
    hold = false;
    const plans = calls(srv, /business plan court/);
    await srv.api('POST', `/api/research/${id}/continue`, {});
    expect(stateOf(await srv.reach(id))).toEqual({ 'business-plan': 'done', slides: 'done' });
    expect(calls(srv, /business plan court/)).toBe(plans);
  }, 40_000);

  it('an instruction given while the results are made goes to those that are not begun', async () => {
    let go;
    const gate = new Promise((r) => (go = r));
    const srv = await boot((a, r) => (/business plan court/.test(a) ? gate.then(() => answers(a, r)) : answers(a, r)));
    const id = await srv.begin({ results: ['business-plan', 'slides'].map((x) => ({ id: x })) });
    await srv.reach(id, (s) => of(s, 'business-plan').state === 'running');
    await srv.api('POST', `/api/research/${id}/say`, { text: 'Parle surtout aux débutants.' });
    go();
    const s = await srv.reach(id);
    expect(srv.seen.find((x) => /diapositives exactement/.test(x.a)).all).toContain('Parle surtout aux débutants.');
    expect(s.events.some((e) => /Présentation/.test(e.body) && /consigne/i.test(e.body))).toBe(true);
  }, 30_000);
});

describe('the list to tick', () => {
  const wanted = [
    'report',
    'comparison',
    'business-plan',
    'financial-model',
    'slides',
    'requirements',
    'prototype-app',
    'application-complete',
    'site',
    'dashboard',
    'dataset',
    'bibliography',
  ];
  it('every result of the list has its recipe; the complete application has its place as soon as it exists', () => {
    const shown = (list) =>
      recipesShown(list)
        .filter((r) => r.place)
        .sort((a, b) => a.place - b.place)
        .map((r) => r.id);
    expect(shown()).toEqual(wanted.filter((x) => !['report', 'application-complete'].includes(x) || RECIPES.some((r) => r.id === x)));
    const app = { ...RECIPES.find((r) => r.id === 'project'), id: 'application-complete', name: ['Application complète', 'Complete application'] };
    expect(shown([...RECIPES.filter((r) => r.id !== app.id), app])).toEqual(wanted.filter((x) => x !== 'report'));
  });

  it('a recipe that is only registered is run, shows its own progress, and its failure is said', async () => {
    let broken = true;
    const app = {
      id: 'application-complete',
      name: ['Application complète', 'Complete application'],
      help: ['', ''],
      gives: ['Archive', 'Archive'],
      level: 'quick',
      plan: (_s, kit) => kit.simple('Application'),
      code: { result: () => 'Application' },
      progress: (b) => (b.files ? [`${b.files.length} fichier(s) créé(s)`] : []),
      async build(ctx) {
        await ctx.give('lisez-moi.md', '# Démarrer\n\nOuvrez le dossier puis lancez le programme.');
        if (broken) throw new Error('les tests ne passent pas.');
      },
    };
    RECIPES.push(app);
    try {
      const srv = await boot(answers);
      const id = await srv.begin({ results: [{ id: 'application-complete' }, { id: 'slides' }] });
      const s = await srv.reach(id, over);
      expect(stateOf(s)).toEqual({ 'application-complete': 'failed', slides: 'done' });
      expect(of(s, 'application-complete')).toMatchObject({
        name: 'Application complète',
        why: 'Les tests ne passent pas.',
        progress: ['1 fichier(s) créé(s)'],
      });
      broken = false;
      await srv.api('POST', `/api/research/${id}/continue`, {});
      expect(stateOf(await srv.reach(id))).toEqual({ 'application-complete': 'done', slides: 'done' });
      // Ticked alone, it is built directly.
      const one = await srv.study({ results: [{ id: 'application-complete' }] });
      expect(stateOf(one)).toEqual({ 'application-complete': 'done' });
      expect(namesOf(one)).toEqual(['lisez-moi.md']);
    } finally {
      RECIPES.splice(RECIPES.indexOf(app), 1);
    }
  }, 40_000);

  it('an unknown result and two reports are refused in plain words', async () => {
    const srv = await boot(answers);
    const post = (results) => srv.api('POST', '/api/research', { question: 'Ouvrir une salle de sport ?', team: [{ role: 'writer' }], results });
    expect((await post([{ id: 'nothing' }])).error).toMatch(/n’existe pas/);
    expect((await post([])).error).toMatch(/au moins un résultat/);
    expect((await post([{ id: 'report' }, { id: 'detailed-report' }])).error).toMatch(/un seul rapport/i);
  });
});
