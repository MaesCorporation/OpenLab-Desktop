// The orchestrator as a moderator: the code holds its limits, and an answer that cannot be read gives the simple order back.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { digest, NOTES_MAX, readTurn, sameAsk } from '../../server/research/moderate.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const wholeOf = (r) => r.messages.map((m) => m.content).join('\n');
const isTurn = (r) => /Voici un résumé des notes de l’équipe/.test(wholeOf(r));
const TEAM = ['researcher', 'environment', 'property', 'writer'].map((role) => ({ role }));

/** `turn(n, request)`: what the moderator answers. `say(who, n, request)`: what a member says. */
async function boot(turn, say = () => undefined) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let turns = 0;
  const spoke = {};
  const model = await fakeModel(async (r) => {
    const all = wholeOf(r);
    if (isTurn(r)) return turn(++turns, r);
    if (/recherches? web courtes/.test(all)) return 'haie petit jardin';
    if (/une ligne par personne/.test(all)) return '@Environnement : regarde les espèces.\n@Immobilier : regarde les limites.';
    const who = /Tu es ([^,]+),/.exec(all)?.[1];
    const n = (spoke[who] = (spoke[who] || 0) + 1);
    return (await say(who, n, r)) ?? 'La haie se plante à deux mètres de la limite [S1].';
  });
  const srv = await startWithModel(model, {
    researchOptions: {
      breath: 1,
      search: async () => ({ results: [{ title: 'Règles', url: 'https://pages.example/haie', snippet: 'Haie' }] }),
      read: async () => ({
        title: '',
        text: `La haie se plante à deux mètres de la limite. Le charme pousse lentement et vit longtemps. Un litige coûte 900 euros en moyenne. ${'Le reste de la page parle du jardin. '.repeat(12)}`,
      }),
    },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const get = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const begin = async (p) => {
    const out = await srv.api('POST', '/api/research', {
      question: 'Où planter une haie dans un petit jardin ?',
      level: 'balanced',
      orchestrator: 'model',
      orchestrator_model: 'fake:m',
      team: TEAM,
      use: { web: true, seek: false },
      ...p,
    });
    if (out.error) throw new Error(out.error);
    // The plan of the orchestrator is shown first: accepted here.
    await until(async () => ['paused', 'done'].includes((await get(out.study.id)).status) || p?.orchestrator === 'rules', 'plan', 20_000);
    if ((await get(out.study.id)).status === 'paused') await srv.api('POST', `/api/research/${out.study.id}/start`, {});
    return out.study.id;
  };
  const study = async (p) => {
    const id = await begin(p);
    await until(async () => (await get(id)).status === 'done', 'done', 25_000);
    return get(id);
  };
  return { ...srv, model, get, begin, study, turns: () => turns };
}
const next = (who, ask, more = {}) => JSON.stringify({ next: who, ask, open: [], ...more });
const FACTS = ['Le charme pousse lentement et vit longtemps [S1].', 'Un litige coûte 900 euros en moyenne [S1].'];

describe('what the moderator says', () => {
  const members = [
    { key: 'a1', name: 'Droit et démarches' },
    { key: 'b2', name: 'Finance' },
  ];
  it('is read strictly', () => {
    expect(
      readTurn(
        `Voici :\n${next('@droit et démarches', 'Vérifie le délai légal.', { open: [{ by: 'Finance', on: 'délai' }, { by: 'Inconnu', on: 'prix' }, { on: 3 }] })}\nVoilà.`,
        members
      )
    ).toEqual({
      next: 'a1',
      ask: 'Vérifie le délai légal.',
      open: [
        { by: 'b2', on: 'délai' },
        { by: '', on: 'prix' },
      ],
    });
    expect(readTurn('{"next":null}', members)).toEqual({ next: null, ask: '', open: [] });
    for (const bad of [
      'Rien.',
      '{"next":"Droit et',
      next('Marketing', 'Dis quelque chose.'),
      next('Finance', 'Quoi ?'),
      '{"ask":"Vérifie le délai légal."}',
      '[]',
      '3',
    ])
      expect(readTurn(bad, members), bad).toBeNull();
  });
  it('knows the same instruction in another order, and a short summary keeps everyone and the sourced sentences first', () => {
    expect(sameAsk('Vérifie le délai légal de recours', 'Vérifie de recours le délai légal')).toBe(true);
    expect(sameAsk('Vérifie le délai légal', 'Compare les prix des clôtures')).toBe(false);
    const notes = members.map((m) => ({
      author: m.key,
      body: `${'Une idée sans source qui prend de la place. '.repeat(70)}\nLe délai est de deux mois [S4].`,
    }));
    const text = digest(notes, members);
    expect(text.length).toBeLessThanOrEqual(NOTES_MAX);
    for (const m of members) expect(text).toMatch(new RegExp(`@${m.name} : Le délai est de deux mois[. ]+\\[S4\\]`));
  });
});

describe('in a study', () => {
  it('never by default, nor for one specialist', async () => {
    const rules = await boot(() => next(null, ''));
    await rules.study({ orchestrator: 'rules' });
    expect(rules.turns()).toBe(0);
    const alone = await boot(() => next(null, ''));
    await alone.study({ team: TEAM.filter((m) => m.role !== 'property') });
    expect(alone.turns()).toBe(0);
  });

  it('the one it names answers before anything is checked; its own words never reach the report', async () => {
    const b = await boot(
      (n) => (n === 1 ? next('Immobilier', 'Donne le coût moyen d’un litige de voisinage.') : next(null, '')),
      (who, n) => (who === 'Immobilier' && n > 1 ? FACTS[1] : undefined)
    );
    const s = await b.study();
    const at = s.steps.findIndex((x) => x.kind === 'answer' && x.from === 'orchestrator');
    expect(s.team.find((m) => m.key === s.steps[at].member).name).toBe('Immobilier');
    expect(at).toBeLessThan(s.steps.findIndex((x) => ['critique', 'verify', 'section'].includes(x.kind)));
    expect(b.turns()).toBe(2);
    expect(s.report.moderator.over).toBe('done');
    expect(s.markdown).not.toContain('Donne le coût moyen');
  });

  it.each([
    ['quick', 1],
    ['balanced', 3],
  ])('at most the exchanges of the level: %s, %i', async (level, most) => {
    const asks = [
      'Compare les espèces persistantes.',
      'Donne le coût moyen d’un litige.',
      'Cherche les règles de la commune.',
      'Explique la taille annuelle.',
      'Décris un sol argileux.',
    ];
    let k = 0;
    const b = await boot(
      (n) => next(n % 2 ? 'Immobilier' : 'Environnement', asks[n - 1]),
      (who, n) => (n > 1 && ['Immobilier', 'Environnement'].includes(who) ? `Le résultat numéro ${++k} vaut ${k * 11} mètres pour cette haie [S1].` : undefined)
    );
    const s = await b.study({ level });
    expect(s.steps.filter((x) => x.kind === 'answer' && x.from === 'orchestrator')).toHaveLength(most);
    expect(s.report.moderator.over).toBe('exchanges');
  });

  it('stops on the same instruction, and on an exchange that brought nothing with a source', async () => {
    let k = 0;
    const same = await boot(
      () => next('Immobilier', 'Donne le coût moyen d’un litige.'),
      (who, n) => (who === 'Immobilier' && n > 1 ? `Le résultat numéro ${++k} vaut 900 euros par litige [S1].` : undefined)
    );
    const s = await same.study();
    expect([same.turns(), s.report.moderator.over]).toEqual([2, 'repeat']);
    const idle = await boot(
      (n) => next(n % 2 ? 'Immobilier' : 'Environnement', `Regarde ${['les prix pratiqués', 'le climat local'][n - 1]}.`),
      (who, n) => (who === 'Immobilier' && n > 1 ? 'Je n’ai rien à ajouter.' : undefined)
    );
    const t = await idle.study();
    expect([idle.turns(), t.report.moderator.over]).toEqual([1, 'idle']);
  });

  it.each([
    ['not JSON', 'Je pense que Droit devrait parler.'],
    ['a failure', { status: 400, body: '{"error":{"message":"non"}}' }],
  ])('%s: the requests between colleagues have their turn, and the report says it', async (_what, answer) => {
    const b = await boot(
      () => answer,
      (who, n) => (who === 'Environnement' && n === 1 ? 'Le charme pousse lentement [S1].\n@Immobilier : donne la distance légale à respecter.' : undefined)
    );
    const s = await b.study();
    expect(b.turns()).toBe(1);
    expect(s.report.moderator.over).toBe('failed');
    expect(s.steps.filter((x) => x.kind === 'answer').map((x) => x.ask)).toEqual([expect.stringContaining('distance légale')]);
    expect(s.markdown).toContain('Le modérateur n’a pas donné de réponse utilisable');
  });

  it('paused while it speaks: nothing is noted, it is asked again', async () => {
    let id;
    const b = await boot(async (n) => {
      if (n === 1) {
        await b.api('POST', `/api/research/${id}/pause`, {});
        await new Promise((r) => setTimeout(r, 100));
      }
      return next(null, '');
    });
    const out = await b.api('POST', '/api/research', {
      question: 'Où planter une haie ?',
      level: 'balanced',
      orchestrator: 'model',
      orchestrator_model: 'fake:m',
      team: TEAM,
      use: { web: true, seek: false },
    });
    id = out.study.id;
    const status = async (want) => until(async () => (await b.get(id)).status === want, want, 20_000);
    await status('paused');
    await b.api('POST', `/api/research/${id}/start`, {});
    await until(() => b.turns() === 1, 'its turn', 20_000);
    await status('paused');
    expect((await b.get(id)).report.moderator?.over).toBeUndefined();
    await b.api('POST', `/api/research/${id}/start`, {});
    await status('done');
    expect(b.turns()).toBe(2);
  });

  it('a minority opinion with a source stays in the report, in the words of its author; without a source nothing is added', async () => {
    const say = (cite) => (who, n) => (who === 'Environnement' && n === 1 ? `Le charme pousse lentement et vit longtemps${cite}.` : undefined);
    const turn = () => next(null, '', { open: [{ by: 'Environnement', on: 'le charme pousse lentement' }] });
    const s = await (await boot(turn, say(' [S1]'))).study();
    expect(s.markdown).toMatch(/## Avis minoritaires avec une source\n\n- \*\*Environnement\*\* : Le charme pousse lentement et vit longtemps/);
    const t = await (await boot(turn, say(''))).study();
    expect(t.markdown).not.toContain('Avis minoritaires');
  });
});
