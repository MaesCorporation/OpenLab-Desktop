// Measured studies: the protocol is frozen before the answers, and the verdict comes from the code alone.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAnswer, interval, measure, numbersIn } from '../../server/projects/studies.mjs';
import { fakeModel, startWithModel, systemOf, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

async function start(reply) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { onNotification: () => {} });
  open.push(() => srv.stop(), () => model.close());
  const { api } = srv;
  const { project } = await api('POST', '/api/projects', { name: 'Labo' });
  const make = async (s) => (await api('POST', `/api/projects/${project.id}/studies`, { title: 'Capitales', question: 'Le modèle connaît-il les capitales ?', models: ['fake:m'], ...s })).study;
  const get = async (id) => (await api('GET', `/api/studies/${id}`)).study;
  const run = async (id) => {
    const r = await api('POST', `/api/studies/${id}/start`);
    if (r.error) return r;
    return until(async () => ((s) => s.status !== 'running' && s)(await get(id)), 'study');
  };
  return { srv, api, model, project, make, get, run };
}
const CASES = [
  { prompt: 'Capitale de la France ?', check: 'contains', expected: 'Paris' },
  { prompt: 'Capitale de l’Italie ?', check: 'contains', expected: 'Rome|Roma' },
];

describe('checking an answer', () => {
  const is = (check, expected, answer, tolerance = 0) => checkAnswer({ check, expected, tolerance }, answer);
  it('takes a plain plural for the word, and nothing longer', () => {
    expect(is('contains', 'Sunday', 'The shop is closed on Sundays.')).toBe(true);
    expect(is('contains', 'gâteau', 'Des gateaux au chocolat')).toBe(true);
    expect(is('absent', 'fromage', 'Avec deux fromages')).toBe(false);
    expect(is('contains', 'port', 'le portail')).toBe(false);
    expect(is('contains', 'non', 'des nons')).toBe(false);
    expect(is('contains', '6', '16 et 60')).toBe(false);
  });
  it('finds whole words, whatever the accents and the case', () => {
    expect(is('contains', 'Évry|Paris', 'La réponse est EVRY.')).toBe(true);
    expect(is('contains', '6', 'Il y en a 16.')).toBe(false);
    expect(is('contains', 'or', 'Encore un essai.')).toBe(false);
    expect(is('contains', '', 'x')).toBe(false);
    expect(is('absent', 'Lyon', 'C’est Paris.')).toBe(true);
    expect(is('absent', 'Lyon', 'Lyon, je crois.')).toBe(false);
    expect(is('absent', 'Lyon', '')).toBe(false);
    expect(is('equals', 'oui', '« Oui. »')).toBe(true);
    expect(is('equals', 'oui', 'Oui, sans doute')).toBe(false);
    expect(is('human', '', 'x')).toBe(null);
  });
  it('reads the numbers of both languages', () => {
    expect(numbersIn('1 234,5 puis 1,234.5 puis -3 et 3.14, v2')).toEqual([1234.5, 1234.5, -3, 3.14]);
    expect(is('number', '42', 'Cela fait 42 euros.')).toBe(true);
    expect(is('number', '3,14', 'Environ 3.1416', 0.01)).toBe(true);
    expect(is('number', '42', 'Entre 41 et 43.')).toBe(false);
  });
});

describe('the verdict', () => {
  const def = (n, criteria = {}) => ({ models: ['m'], turns: 1, cases: Array.from({ length: n }, (_, i) => ({ id: `q${i}`, check: 'contains', expected: 'oui' })), criteria: { minRate: 0.8, maxMedianMs: 0, maxCostUsd: 0, ...criteria } });
  const rows = (n, good, more = {}) => Array.from({ length: n }, (_, i) => ({ model: 'm', case_id: `q${i}`, turn: 1, answer: i < good ? 'oui' : 'non', error: '', latency_ms: 100 * (i + 1), cost_usd: 0.01, rating: '', ...more }));

  it('is the same for the same answers, and says when it is fragile', () => {
    expect(measure(def(5), rows(5, 5))[0]).toMatchObject({ verdict: 'passed', rate: 1, fragile: true });
    expect(measure(def(60), rows(60, 60))[0]).toMatchObject({ verdict: 'passed', fragile: false });
    expect(measure(def(60), rows(60, 20))[0]).toMatchObject({ verdict: 'failed', fragile: false });
    expect(interval(1, 5)[0]).toBeCloseTo(0.566, 2);
  });
  it('asking the same questions ten times does not make it more certain', () => {
    const one = measure(def(5), rows(5, 5))[0];
    const ten = measure({ ...def(5), turns: 10 }, Array.from({ length: 10 }, (_, t) => rows(5, 5, { turn: t + 1 })).flat())[0];
    expect(ten.checked).toBe(50);
    expect(ten.interval).toEqual(one.interval);
  });
  it('a missing answer is not a wrong one, an unknown price is not a free one', () => {
    expect(measure(def(5), [...rows(4, 4), { ...rows(5, 5)[4], answer: '', error: 'panne' }])[0]).toMatchObject({ verdict: 'incomplete', errors: 1, done: 4 });
    expect(measure(def(5, { maxCostUsd: 1 }), rows(5, 5, { cost_usd: null }))[0]).toMatchObject({ verdict: 'failed', costUsd: null });
    expect(measure(def(5, { maxMedianMs: 200 }), rows(5, 5))[0]).toMatchObject({ verdict: 'failed', medianMs: 300 });
  });
});

describe('a study, from the protocol to the report', () => {
  it('runs, gives a verdict that no model wrote, and freezes its protocol', async () => {
    const t = await start((b) => (JSON.stringify(b.messages).includes('France') ? 'C’est Paris.' : 'C’est Milan.'));
    const s = await t.make({ cases: CASES, instruction: 'Réponds en un mot.', criteria: { minRate: 0.9 } });
    expect(s).toMatchObject({ status: 'draft', missing: '', wanted: 2, measures: [] });
    const done = await t.run(s.id);
    expect(done).toMatchObject({ status: 'done', frozen_hash: expect.stringMatching(/^[0-9a-f]{64}$/), measures: [{ verdict: 'failed', passed: 1, checked: 2 }] });
    expect(done.results.map((r) => r.passed)).toEqual([true, false]);
    expect(systemOf(t.model.seen.at(-1))).toBe('Réponds en un mot.');
    expect(t.model.seen).toHaveLength(2); // no model was asked for its opinion
    expect((await t.api('POST', `/api/studies/${s.id}`, { criteria: { minRate: 0.1 } })).status_code).toBe(409);
    expect((await t.api('POST', `/api/studies/${s.id}`, { title: 'Autre titre' })).study.title).toBe('Autre titre');
    const copy = (await t.api('POST', `/api/studies/${s.id}/duplicate`)).study;
    expect((await t.api('POST', `/api/studies/${copy.id}`, { criteria: { minRate: 0.1 } })).study.criteria.minRate).toBe(0.1);

    const report = await t.api('GET', `/api/studies/${s.id}/report`);
    expect(report.filename).toBe('autre-titre.md');
    for (const x of [done.frozen_hash, 'critères non atteints (1/2, 50 %)', 'C’est Milan.', 'Règle : contient « Rome\\|Roma »']) expect(report.markdown).toContain(x);
    expect((await t.api('GET', `/api/projects/${t.project.id}`)).journal.find((l) => l.event === 'study_done').detail).toContain('critères non atteints');
  });

  it('uses the documents of the project when asked, and keeps the opinions apart', async () => {
    const t = await start(() => 'Le forfait coûte 42 euros.');
    await t.api('POST', `/api/projects/${t.project.id}/documents`, { filename: 'tarifs.txt', content: 'Le forfait Atelier coûte 42 euros.' });
    const s = await t.make({ useDocuments: true, cases: [{ prompt: 'Prix du forfait Atelier ?', check: 'number', expected: '42' }, { prompt: 'Est-ce clair ?', check: 'human' }] });
    const done = await t.run(s.id);
    expect(systemOf(t.model.seen[0])).toContain('42 euros');
    expect(done.results[0].sources).toMatchObject([{ title: 'tarifs.txt' }]);
    const opinion = done.results.find((r) => r.passed === null);
    const rated = (await t.api('POST', `/api/studies/${s.id}/rate`, { result: opinion.id, rating: 'bad' })).study;
    expect(rated.measures[0]).toMatchObject({ verdict: 'passed', checked: 1, human: { wanted: 1, good: 0, bad: 1 } });
  });

  it('refuses an unfinished protocol, stops after three errors, and goes on from there', async () => {
    let broken = true;
    const t = await start(() => (broken ? { status: 400, body: '{"error":{"message":"panne"}}' } : 'Paris et Rome'));
    const empty = await t.make({ cases: [{ prompt: 'Prix ?', check: 'number', expected: 'beaucoup' }] });
    expect(await t.run(empty.id)).toMatchObject({ status_code: 400, error: expect.stringContaining('pas un nombre') });
    const s = await t.make({ cases: CASES, turns: 3 });
    const stopped = await t.run(s.id);
    expect(stopped).toMatchObject({ status: 'stopped', message: expect.stringContaining('trois erreurs de suite'), measures: [{ verdict: 'incomplete' }] });
    broken = false;
    expect(await t.run(s.id)).toMatchObject({ status: 'done', measures: [{ verdict: 'passed', done: 6, errors: 0 }] });
    const asked = t.model.seen.length;
    await t.run(s.id); // nothing is missing: nothing is asked again
    expect(t.model.seen).toHaveLength(asked);
  });

  it('a model that says nothing is wrong, and is not asked again', async () => {
    const t = await start((b) => (JSON.stringify(b.messages).includes('France') ? 'Paris' : ''));
    const done = await t.run((await t.make({ cases: CASES })).id);
    expect(done).toMatchObject({ status: 'done', message: '', measures: [{ verdict: 'failed', done: 2, errors: 0, passed: 1 }] });
    expect(done.results[1]).toMatchObject({ answer: '', error: '', passed: false });
  });

  it('does not start while OpenLab is paused, and stops when asked', async () => {
    let free;
    const t = await start(() => new Promise((r) => (free = () => r('Paris'))));
    const s = await t.make({ cases: CASES });
    await t.api('POST', '/api/proactive/pause', { paused: true });
    expect((await t.api('POST', `/api/studies/${s.id}/start`)).status_code).toBe(409);
    await t.api('POST', '/api/proactive/pause', { paused: false });
    await t.api('POST', `/api/studies/${s.id}/start`);
    await until(() => free, 'first question');
    expect((await t.api('POST', `/api/studies/${s.id}/start`)).status_code).toBe(409);
    await t.api('POST', `/api/studies/${s.id}/stop`);
    free();
    expect(await until(async () => ((x) => x.status === 'stopped' && x)(await t.get(s.id)), 'stopped')).toMatchObject({ results: [] });
  });
});
