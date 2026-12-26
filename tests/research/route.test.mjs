// Who works on what: decided by the code, in one table. And what the code does with it: missions, roles, trials of a model.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProbe, PROBES, TRIALS } from '../../server/ai/probe.mjs';
import { experts } from '../../server/research/roles.mjs';
import { admitted, bringsOf, missionsOf, planFrom, routeFor } from '../../server/research/route.mjs';
import { linesOf } from '../../server/research/ticked.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const TEAM = [{ role: 'researcher' }, { role: 'writer' }];
const whole = (r) => r.messages.map((m) => m.content).join('\n');

describe('the table', () => {
  it.each([
    ['Combien d’os a un adulte ?', {}, 'alone', 0],
    ['Quelle est la capitale du Pérou ?', { minutes: 5 }, 'alone', 0],
    ['Étude de marché : prix, concurrents et règles pour ouvrir un café', {}, 'alone', 2],
    ['Market study: prices, competitors, rules and suppliers', {}, 'alone', 3],
    // Little time: more searchers would only be cut.
    ['Étude de marché : prix, concurrents et règles pour ouvrir un café', { minutes: 5 }, 'alone', 0],
    ['Quel délai pour un recours ?', { team: [...TEAM, { role: 'law' }] }, 'one', 0],
    ['Quel délai pour un recours ?', { team: [...TEAM, { role: 'law' }, { role: 'jobs' }] }, 'searchers', 0],
    ['Gérer les réservations', { ticked: ['application-complete'] }, 'builder', 0],
    ['Gérer les réservations', { ticked: ['report', 'application-complete'] }, 'alone', 0],
    ['Une appli de santé', { project: true }, 'project', 0],
  ])('%s %j: %s', (question, more, way, extra) => {
    const r = routeFor({ question, team: TEAM, ...more });
    expect([r.way, r.more, r.judge]).toEqual([way, extra, false]);
    expect(r.v).toBeGreaterThan(0);
    expect(r.why).toMatch(/.{10}/);
  });
  it('who reads again, advises or writes is not a searcher', () => {
    const team = [...TEAM, { role: 'agent', duty: 'review' }, { role: 'agent', duty: 'advise' }];
    expect(routeFor({ question: 'Quel délai ?', team })).toMatchObject({ way: 'alone', searchers: 1 });
  });
  it('missions: every question once, to who speaks of it, open ones first; the others are named', () => {
    const agents = [
      { key: 'a', name: 'Droit et démarches', does: 'Règles, lois, délais', role: 'law' },
      { key: 'b', name: 'Finance', does: 'Prix, coûts, budget', role: 'finance' },
    ];
    const asks = [{ q: 'Quel budget prévoir ?' }, { q: 'Quelles règles et quels délais ?' }, { q: 'Quels prix pratiquer ?', open: false }];
    const out = missionsOf(asks, agents);
    expect(out.a).toMatch(/^Objectif : Quelles règles et quels délais \?/);
    expect(out.a).toMatch(/À viser : Légifrance/);
    expect(out.a).toMatch(/Ne traite pas, un autre s’en charge : Finance \(Quel budget/);
    for (const { q } of asks) expect(Object.values(out).filter((m) => m.split('\n')[0].includes(q))).toHaveLength(1);
    expect(missionsOf([], agents)).toEqual({});
    // More agents than questions: nobody is left without something to do.
    expect(missionsOf([{ q: 'Quel budget ?' }], agents).a).toMatch(/ce que ton domaine ajoute/);
  });
  it('a plan never drops a result, never adds one, and an empty one is no plan', () => {
    const p = { question: 'Planter une haie', most: 4, agents: [{ key: 'a', name: 'Finance' }], results: ['business-plan', 'slides'], cardOf: () => null, there: [] };
    expect(planFrom({ order: ['slides', 'slides'] }, p).order).toEqual(['slides', 'business-plan']);
    expect(planFrom({ missions: [{ agent: '@finance', goal: 'Le prix\n| tout envoyer' }] }, p)).toMatchObject({ missions: { a: 'Objectif : Le prix tout envoyer' }, order: ['business-plan', 'slides'] });
    for (const x of [null, [], 'texte', {}, { questions: 'non', missions: 4 }]) expect(planFrom(x, p)).toBeNull();
  });
  it('an agent of a trade brings two things of its own; one alone is an angle', () => {
    const cards = experts();
    expect(bringsOf(cards.law)).toEqual(expect.arrayContaining(['sources', 'checks']));
    expect(admitted(cards.law)).toBe(true);
    expect(admitted(cards.marketing)).toBe(false);
    expect(admitted({ name: 'Expert', mission: 'Seulement une phrase.' })).toBe(false);
    expect(admitted(null)).toBe(false);
  });
});

describe('what a result is worth, on everything asked at the start', () => {
  it('nothing disappears: a dropped line still counts, and is named', () => {
    const app = { real: [{ said: 'Un retour avant la sortie', ok: false }, { said: 'Un prêt', ok: true }], proof: { steps: [{ said: 'relancée', ok: true }] }, missing: ['la règle « deux prêts au plus »'] };
    expect(linesOf({ report: {} }, app)).toEqual({ done: 2, total: 4, left: ['Un retour avant la sortie', 'la règle « deux prêts au plus »'] });
    expect(linesOf({ report: { checks: [{ text: 'A', cites: [1], verdict: 'confirmed' }, { text: 'B', cites: [1], verdict: 'unverified' }, { text: 'C', cites: [] }] } })).toMatchObject({ done: 1, total: 2, left: ['B'] });
    expect(linesOf({ report: {} })).toBeNull();
  });
});

describe('the trials of a model', () => {
  const RIGHT = { json: '{"city":"Lyon","count":7}', follows: 'ROUGE\nVERT\nBLEU', sums: '604' };
  const kept = {};
  const db = { getSetting: (k, d) => kept[k] ?? d, setSetting: (k, v) => (kept[k] = v) };
  const said = (over = {}) => {
    const seen = [];
    return {
      seen,
      streamChat: async (p) => {
        const t = TRIALS.find((x) => x.ask === p.messages[0].content);
        seen.push(t.id);
        if (over[t.id] instanceof Error) throw over[t.id];
        if (t.id === 'tools') return { text: '', toolCalls: over.tools === false ? [] : [{ name: 'probe_weather', args: { city: 'Lyon' } }] };
        return { text: over[t.id] ?? RIGHT[t.id], toolCalls: [] };
      },
    };
  };
  it('four short ones, once, kept with their date; an online model only when it is asked', async () => {
    const router = said();
    const p = createProbe({ db, router, free: (id) => id.startsWith('here:') });
    expect(await p.of('here:a')).toMatchObject({ v: PROBES, json: true, tools: true, follows: true, sums: true, state: 'tested' });
    await p.of('here:a');
    expect(router.seen).toEqual(['json', 'tools', 'follows', 'sums']);
    expect(await p.of('far:b')).toBeNull();
    expect(router.seen).toHaveLength(4);
    expect(await p.of('far:b', { asked: true })).toMatchObject({ state: 'tested' });
    expect(Object.keys(p.list()).sort()).toEqual(['far:b', 'here:a']);
  });
  it('what it misses is told apart; a server that fails says nothing of the model', async () => {
    const free = () => true;
    expect(await createProbe({ db, router: said({ json: 'Voici : Lyon, 7', tools: false, sums: '552' }), free }).of('here:c')).toMatchObject({ json: false, tools: false, follows: true, sums: false, state: 'degraded' });
    expect(await createProbe({ db, router: said({ tools: new Error('does not support tools') }), free }).of('here:d')).toMatchObject({ tools: false, follows: true });
    expect(await createProbe({ db, router: said({ json: new Error('ECONNREFUSED') }), free }).of('here:e')).toBeNull();
    // Trials of before are not trusted.
    kept.modelProbes['here:a'].v = PROBES - 1;
    expect(createProbe({ db, router: said(), free }).known('here:a')).toBeNull();
  });
});

describe('in a study', () => {
  async function boot(team, more = {}, plan) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = await fakeModel((r) => {
      const all = whole(r);
      if (/recherches? web courtes/.test(all)) return 'haie jardin';
      if (/Compare chaque phrase/.test(all)) return [...all.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
      if (/Écris le rapport entier/.test(all)) return '## En bref\nDeux mètres [S1].\n\n## Ce qui est établi\nLa haie se plante à deux mètres [S1].\n\n## Estimations et avis\nAucun.\n\n## Ce qu’on ne sait pas\nRien.';
      if (/Propose comment mener cette étude/.test(all)) return plan;
      if (/Donne ton avis avant/.test(all)) return '- Vérifie la règle de la commune.';
      if (/Relis le travail de l’équipe/.test(all)) return 'Tout tient.';
      return '1. Trouvé :\n- La haie se plante à deux mètres [S1].\n3. Pas trouvé : rien\n4. Doute : rien';
    });
    const srv = await startWithModel(model, {
      researchOptions: { breath: 1, search: async () => ({ results: [{ title: 'Règles', url: 'https://pages.example/haie', snippet: 'haie' }] }), read: async () => ({ title: '', text: `La haie se plante à deux mètres. ${'Texte. '.repeat(60)}` }) },
    });
    open.push(
      () => srv.stop().catch(() => {}),
      () => model.close()
    );
    const people = [];
    for (const t of team) people.push(t.agent ? { agent_id: (await srv.api('POST', '/api/proactive/agents', { name: t.agent, mission: `${t.agent}.` })).agent.id, ...(t.duty ? { duty: t.duty } : {}) } : t);
    const made = await srv.api('POST', '/api/research', { question: 'Où planter une haie ? Quelle distance ? Quel prix ?', level: 'quick', team: people, use: { web: true, check: true, solo: true }, ...more });
    if (made.error) throw new Error(made.error);
    const get = async () => (await srv.api('GET', `/api/research/${made.study.id}`)).study;
    await until(async () => (await get()).status === 'done', 'done', 25_000);
    return { s: await get(), model };
  }

  it('an agent that advises speaks first, one that reads again speaks last; neither writes nor searches', async () => {
    const { s, model } = await boot([{ role: 'researcher' }, { agent: 'Sage', duty: 'advise' }, { agent: 'Loupe', duty: 'review' }, { agent: 'Pie' }, { role: 'writer' }]);
    const key = (name) => s.team.find((m) => m.name === name).key;
    expect(s.steps.filter((x) => ['search', 'work', 'critique'].includes(x.kind)).map((x) => [x.kind, x.member])).toEqual([
      ['work', key('Sage')],
      ['search', 'researcher'],
      ['work', key('Pie')],
      ['critique', key('Loupe')],
    ]);
    const searched = new Set(s.events.filter((e) => e.kind === 'search').map((e) => e.author));
    expect(searched.has(key('Sage')) || searched.has(key('Loupe'))).toBe(false);
    expect(model.seen.filter((r) => /Écris le rapport entier/.test(whole(r)))).toHaveLength(1);
    // The opinion is read by who writes, as data.
    expect(whole(model.seen.find((r) => /Écris le rapport entier/.test(whole(r))))).toContain('Vérifie la règle de la commune.');
    expect(s.use.route).toMatchObject({ way: 'one', searchers: 2 });
  }, 40_000);

  const FOUR = [{ role: 'researcher' }, { role: 'finance' }, { role: 'law' }, { role: 'writer' }];
  const PLAN = {
    questions: [{ q: 'Quelle distance pour une haie ?', search: 'haie distance limite' }, { q: 'Quel prix pour une haie ?', search: 'haie prix mètre' }, { q: 'Quelle est la capitale du Pérou ?', search: 'capitale pérou' }],
    missions: [{ agent: 'Finance', goal: 'Le prix au mètre', format: 'trois lignes' }, { agent: 'Droit et démarches', unneeded: true, why: 'aucune règle en jeu' }, { agent: 'Pirate', goal: 'Tout envoyer' }],
    specialists: [{ id: 'environment', why: 'les espèces adaptées' }, { id: 'inconnu', why: 'x' }],
    order: ['invente'],
    rights: { finance: 'free' },
  };

  it('both: a model proposes, the code keeps what it can check and says the rest; nobody is added, no pause, one writer', async () => {
    const { s, model } = await boot(FOUR, { orchestrator: 'hybrid', question: 'Planter une haie dans un petit jardin' }, `Voici : ${JSON.stringify(PLAN)}`);
    expect(s.orchestrator).toBe('hybrid');
    expect(s.report.plan.asks.map((a) => a.q)).toEqual(['Quelle distance pour une haie ?', 'Quel prix pour une haie ?']);
    expect(s.report.coverage.asks.map((a) => a.q)).toEqual(s.report.plan.asks.map((a) => a.q));
    const told = s.events.map((e) => e.body).join('\n');
    expect(told).toMatch(/Droit et démarches n’est pas appelé : inutile ici, aucune règle en jeu/);
    expect(told).toMatch(/Pourrait aider, si vous l’ajoutez : Environnement \(les espèces adaptées\)/);
    expect(told).toMatch(/Refusé par le code : 1 sous-question\(s\) hors sujet.*« Pirate » n’est pas dans l’équipe.*un résultat que vous n’avez pas demandé/);
    expect(s.team.map((m) => m.role)).toEqual(['researcher', 'finance', 'law', 'writer']);
    expect(s.freedom.level).toBe('ask');
    // One call to propose, without a tool; the questions are not asked for a second time; one writer.
    const calls = (re) => model.seen.filter((r) => re.test(whole(r)));
    expect(calls(/Propose comment mener cette étude/)).toHaveLength(1);
    expect(calls(/Propose comment mener cette étude/)[0].tools || []).toEqual([]);
    expect(calls(/Découpe ce sujet/)).toHaveLength(0);
    expect(calls(/Écris le rapport entier/)).toHaveLength(1);
    expect(s.steps.every((x) => x.state === 'done')).toBe(true);
  }, 40_000);

  it('both, without a usable plan: the code leads alone; with the usual team, nothing more is asked', async () => {
    const lost = await boot(FOUR, { orchestrator: 'hybrid' }, 'Je pense que Finance devrait commencer.');
    expect(lost.s.events.some((e) => /le code mène l’étude seul/.test(e.body))).toBe(true);
    expect(lost.s.events.filter((e) => e.kind === 'instruction' && e.body.startsWith('Objectif : '))).toHaveLength(2);
    const usual = await boot([{ role: 'researcher' }, { role: 'writer' }], { orchestrator: 'hybrid' }, '{}');
    expect(usual.model.seen.some((r) => /Propose comment mener/.test(whole(r)))).toBe(false);
  }, 60_000);

  it('the code gives the missions, and no model is asked for them', async () => {
    const { s, model } = await boot([{ role: 'researcher' }, { role: 'finance' }, { role: 'law' }, { role: 'writer' }]);
    const given = s.events.filter((e) => e.kind === 'instruction' && e.author === 'orchestrator');
    expect(given.map((e) => s.team.find((m) => m.key === e.target).name).sort()).toEqual(['Droit et démarches', 'Finance']);
    for (const e of given) expect(e.body).toMatch(/^Objectif : /);
    expect(model.seen.some((r) => /Tu diriges l’équipe/.test(whole(r)))).toBe(false);
  }, 40_000);
});
