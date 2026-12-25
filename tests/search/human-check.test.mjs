// An engine asks to prove one is human: nobody passes the check in the place of the user, and no engine takes its place without
// them. The study says it, waits for a choice, and goes on with what it has when nobody answers.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

/** `blocked`: the engines whose page asks for the check. */
async function boot(blocked, { config = {}, privacy, patience = 400, slow = false, on } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const asked = [];
  const released = { n: 0 };
  const browser = {
    ...(on ? { on } : {}),
    ask: async (op, { engine }) => {
      if (op === 'release') released.n++;
      if (op !== 'search') return {};
      asked.push(engine);
      if (slow) await new Promise(() => {}); // the page is in front of the user
      return blocked.includes(engine)
        ? { blocked: 'check', results: [] }
        : { blocked: '', results: [{ title: 'Haies', url: 'https://pages.example/haie', snippet: 'La haie se plante à deux mètres.' }] };
    },
  };
  const model = await fakeModel((r) =>
    /recherches? web courtes/.test(String(r.messages.at(-1).content)) ? 'haie petit jardin\ndistance haie voisin' : 'La haie se plante à deux mètres [S1].'
  );
  const web = [];
  const srv = await startWithModel(model, {
    browser,
    searchFetch: async (u) => (
      web.push(String(u)),
      {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ results: [{ title: 'Haies', url: 'https://pages.example/haie', content: 'La haie.' }] }),
      }
    ),
    researchOptions: {
      breath: 1,
      checkPatience: patience,
      read: async () => ({ title: '', text: `La haie se plante à deux mètres. ${'Suite de la page. '.repeat(20)}` }),
    },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const saved = await srv.api('POST', '/api/connectors/web_search', { enabled: true, config: { engine: 'browser', browserEngine: 'google', ...config } });
  if (saved.error) throw new Error(saved.error);
  if (privacy) await srv.api('POST', '/api/settings/privacy', { value: privacy });
  const get = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const begin = async (p = {}) => {
    const { study: s } = await srv.api('POST', '/api/research', {
      question: 'Où planter une haie dans un petit jardin ?',
      level: 'quick',
      team: [{ role: 'researcher' }, { role: 'writer' }],
      use: { web: true, seek: false },
      ...p,
    });
    return s.id;
  };
  const reach = async (id, what = (s) => s.status === 'done') => {
    await until(async () => what(await get(id)), 'study', 20_000);
    return get(id);
  };
  const choose = (id, body) => srv.api('POST', `/api/research/${id}/check`, body);
  return { ...srv, asked, web, blocked, released, begin, reach, choose, study: async (p) => reach(await begin(p)) };
}
const waits = (s) => s.report.human?.at(-1) && !s.report.human.at(-1).end;

describe('a check that asks for a human, during a study', () => {
  it('nobody answers: never another engine; it goes on, asks no more, and the report says it', async () => {
    const b = await boot(['google']);
    const s = await b.study();
    expect(new Set(b.asked)).toEqual(new Set(['google']));
    expect(b.asked.length).toBeLessThanOrEqual(2); // two searches sent at the same time at most
    expect(b.web).toEqual([]);
    expect(s.report.human).toMatchObject([{ engine: 'browser:google', name: 'Google', end: 'none', others: [{ name: 'DuckDuckGo' }, { name: 'Startpage' }] }]);
    expect(s.markdown).toContain('Google a demandé une vérification humaine et personne n’a répondu : l’étude a continué avec ce qu’elle avait.');
    expect(s.use.engine).toBeUndefined();
  });

  it('another engine only when the user takes it, and for this study only', async () => {
    const b = await boot(['google'], { patience: 60_000 });
    const id = await b.begin();
    const s = await b.reach(id, waits);
    expect(b.asked).not.toContain('duckduckgo');
    expect(s.events.some((e) => e.body.includes('Google demande de prouver que vous êtes humain'))).toBe(true);
    expect((await b.choose(id, { choice: 'other', engine: 'browser:bing' })).status_code).toBe(400);
    await b.choose(id, { choice: 'other', engine: 'browser:duckduckgo' });
    const end = await b.reach(id);
    expect(end.sources).toHaveLength(1);
    expect(end.markdown).toContain('vous avez choisi DuckDuckGo pour la suite de cette étude');
    b.asked.length = 0;
    b.blocked.length = 0;
    await b.study();
    expect(new Set(b.asked)).toEqual(new Set(['google']));
  });

  it('the check was done: the same engine is asked again', async () => {
    const b = await boot(['google'], { patience: 60_000 });
    const id = await b.begin();
    await b.reach(id, waits);
    b.blocked.length = 0;
    await b.choose(id, { choice: 'done' });
    const s = await b.reach(id);
    expect(s.sources).toHaveLength(1);
    expect(new Set(b.asked)).toEqual(new Set(['google']));
    expect(b.released.n).toBe(1);
    expect((await b.choose(id, { choice: 'without' })).status_code).toBe(409);
  });

  it('without the web: nothing more leaves, and the words that did not leave are not said to be searched', async () => {
    const b = await boot(['google'], { patience: 60_000 });
    const id = await b.begin({ level: 'balanced' });
    await b.reach(id, waits);
    const before = b.asked.length;
    await b.choose(id, { choice: 'without' });
    const s = await b.reach(id);
    expect(b.asked).toHaveLength(before);
    expect(s.markdown).toContain('vous avez choisi de continuer sans le web');
    for (const e of s.events.filter((e) => e.kind === 'search' && e.data.state === 'unsent')) expect(e.data.queries).toEqual([]);
  });

  it('the browser shows the check: it is said at once, not when its five minutes are over', async () => {
    let listener;
    const b = await boot([], { patience: 60_000, slow: true, on: (fn) => (listener = fn) });
    const id = await b.begin();
    await until(() => b.asked.length > 0, 'asked');
    listener({ type: 'check', url: 'https://www.google.com/sorry' });
    expect(waits(await b.reach(id, waits))).toBe(true);
    await b.choose(id, { choice: 'without' });
    const s = await b.reach(id);
    expect(s.sources).toEqual([]);
  });

  it('local-only mode: nothing is asked of any engine, and none is said to have been asked', async () => {
    const b = await boot(['google'], { privacy: { localOnlyMode: true } });
    const s = await b.study();
    expect(b.asked).toEqual([]);
    expect(b.web).toEqual([]);
    const looks = s.events.filter((e) => e.kind === 'search');
    expect(looks.map((e) => e.data.state)).toEqual(looks.map(() => 'unsent'));
  });
});
