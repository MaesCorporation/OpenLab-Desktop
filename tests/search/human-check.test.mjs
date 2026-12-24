// An engine asks to prove one is human: nobody passes the check in the place of the user. In a study another engine takes
// over, never one that costs or that makes a profile, and the report says it once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

/** `blocked`: the engines whose page asks for the check. */
async function boot(blocked, { config = {}, privacy } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const asked = [];
  const browser = {
    ask: async (op, { engine }) => {
      if (op !== 'search') return {};
      asked.push(engine);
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
    researchOptions: { breath: 1, read: async () => ({ title: '', text: `La haie se plante à deux mètres. ${'Suite de la page. '.repeat(20)}` }) },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const saved = await srv.api('POST', '/api/connectors/web_search', { enabled: true, config: { engine: 'browser', browserEngine: 'google', ...config } });
  if (saved.error) throw new Error(saved.error);
  if (privacy) await srv.api('POST', '/api/settings/privacy', { value: privacy });
  const study = async () => {
    const { study: s } = await srv.api('POST', '/api/research', {
      question: 'Où planter une haie dans un petit jardin ?',
      level: 'quick',
      team: [{ role: 'researcher' }, { role: 'writer' }],
      use: { web: true, seek: false },
    });
    const get = async () => (await srv.api('GET', `/api/research/${s.id}`)).study;
    await until(async () => (await get()).status === 'done', 'done', 20_000);
    return get();
  };
  return { ...srv, asked, web, study };
}

describe('a check that asks for a human, during a study', () => {
  it('another engine takes over, the first is left alone for a while, and the report says it once', async () => {
    const b = await boot(['google']);
    const s = await b.study();
    expect(s.sources).toHaveLength(1);
    expect(b.asked[0]).toBe('google');
    expect(b.asked.filter((x) => x === 'google').length).toBeLessThanOrEqual(2); // asked at the same time at most
    expect(b.asked).toContain('duckduckgo');
    expect(b.asked.filter((x) => !['google', 'duckduckgo'].includes(x))).toEqual([]);
    expect(s.markdown.match(/a demandé une vérification humaine/g)).toHaveLength(1);
    expect(s.markdown).toContain('des recherches ont été faites avec DuckDuckGo à la place');
    expect(s.markdown).not.toMatch(/recherche\(s\) ont échoué/);
    const before = b.asked.length;
    await b.study();
    expect(b.asked.slice(before)).not.toContain('google');
  });

  it('all of them ask: the study says that its searches failed, and invents nothing', async () => {
    const b = await boot(['google', 'duckduckgo', 'startpage']);
    const s = await b.study();
    expect(new Set(b.asked)).toEqual(new Set(['google', 'duckduckgo', 'startpage']));
    expect(s.sources).toEqual([]);
    expect(s.markdown).toMatch(/recherche\(s\) ont échoué/);
    expect(b.web).toEqual([]);
  });

  it('local-only mode: nothing is asked of any engine', async () => {
    const b = await boot(['google'], { privacy: { localOnlyMode: true } });
    await b.study();
    expect(b.asked).toEqual([]);
    expect(b.web).toEqual([]);
  });
});
