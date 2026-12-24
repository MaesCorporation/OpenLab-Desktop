// A whole study with several bases: announced before, asked together, one of them down, and each source says where it
// comes from, when it was published and whether its text is whole.
import { afterEach, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';
import { answer } from './sources/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

const PAGE = `${'Présentation. '.repeat(30)}En 2025, 42 % des salariés de la région télétravaillent. ${'Suite. '.repeat(30)}`;
const HAL = {
  response: {
    docs: [
      {
        title_s: ['Télétravail et territoires'],
        uri_s: 'https://hal.exemple/hal-1',
        abstract_s: ['Résumé : le télétravail reste limité à 22 % des actifs.'],
        publicationDate_s: '2024-05-31',
        doiId_s: '10.1234/abc',
        docType_s: 'ART',
      },
      { title_s: ['Même page'], uri_s: 'http://www.insee.exemple/tele/?utm_source=x', publicationDate_s: '2023' },
    ],
  },
};

async function boot({ request, reply, ...more } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const asked = [];
  const model = await fakeModel(
    reply ||
      ((r) =>
        /recherches web courtes/.test(String(r.messages.at(-1).content))
          ? '1. télétravail région salariés [S1]\n2. télétravail (S2) villes moyennes'
          : '- 42 % des salariés télétravaillent [S1].')
  );
  const srv = await startWithModel(model, {
    researchOptions: {
      search: async (q) => (asked.push(q), { results: [{ title: 'INSEE', url: 'https://insee.exemple/tele', snippet: 'Télétravail' }] }),
      read: async () => ({ title: '', text: PAGE }),
    },
    basesOptions: { request },
    ...more,
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const run = async (p) => {
    const out = await srv.api('POST', '/api/research', {
      question: 'Où en est le télétravail dans la région, selon les études ?',
      team: [{ role: 'researcher' }],
      level: 'quick',
      ...p,
    });
    if (out.error) throw new Error(out.error);
    const get = async () => (await srv.api('GET', `/api/research/${out.study.id}`)).study;
    await until(async () => (await get()).status === 'done', 'done', 20_000);
    return get();
  };
  return { ...srv, asked, run };
}

it('asks the bases announced, says which one is down, and keeps what each source is', async () => {
  const urls = [];
  const { run, asked } = await boot({
    request: async (url) => {
      urls.push(String(url));
      if (!/archives-ouvertes/.test(url)) return answer('', { status: 503 });
      return answer({ response: { docs: [HAL.response.docs[/salari/.test(url) ? 0 : 1]] } });
    },
  });
  const s = await run({ level: 'balanced', use: { web: true, bases: ['hal', 'crossref', 'inconnue'] } });
  expect(s.use.bases).toEqual(['hal', 'crossref']);
  // Said before anything leaves.
  expect(s.events.find((e) => e.kind === 'plan').body).toContain('Les recherches peuvent aller chez : le web, HAL, Crossref.');
  // Numbers of the file mean nothing outside of it: they are taken off.
  expect(asked.join('\n')).toBe('télétravail région salariés\ntélétravail villes moyennes');
  expect(urls.every((u) => !/S1|%5B/.test(u))).toBe(true);
  const search = s.events.find((e) => e.kind === 'search');
  expect(search.data.bases).toEqual([
    { id: 'web', name: 'Le web', results: 2, error: '', state: 'answered' },
    { id: 'hal', name: 'HAL', results: 2, error: '', state: 'answered' },
    { id: 'crossref', name: 'Crossref', results: 0, error: 'Crossref est en panne pour l’instant.', state: 'failed' },
  ]);
  // The same page found twice is one source; the summary of HAL is not taken for the whole text.
  const by = (t) => s.sources.find((x) => x.title === t);
  expect(s.sources).toHaveLength(2);
  expect(by('Télétravail et territoires')).toMatchObject({
    base: 'HAL',
    published: '2024-05-31',
    doi: '10.1234/abc',
    extent: 'summary',
    read_at: expect.stringMatching(/^20/),
  });
  expect(s.sources.find((x) => x !== by('Télétravail et territoires'))).toMatchObject({ published: '2023', extent: 'read' });
  expect(s.steps.every((x) => x.state === 'done')).toBe(true);
});

it('a base announced and never asked is said to be so: never « asked », never « without an answer »', async () => {
  const urls = [];
  const { run, api, research } = await boot({
    request: async (url) => (urls.push(String(url)), /archives-ouvertes/.test(url) ? answer(HAL) : answer('', { status: 503 })),
  });
  // Resting after a failure a moment before: this study sends it nothing.
  await research.bases.search('crossref', 'télétravail');
  urls.length = 0;
  const s = await run({ level: 'balanced', use: { web: true, bases: ['hal', 'crossref'] } });
  expect(urls.some((u) => /crossref/.test(u))).toBe(false);
  const { bases } = s.events.find((e) => e.kind === 'search').data;
  expect(bases.map((b) => [b.name, b.state])).toEqual([
    ['Le web', 'answered'],
    ['HAL', 'answered'],
    ['Crossref', 'unsent'],
  ]);
  const { markdown } = (await api('GET', `/api/research/${s.id}`)).study;
  expect(markdown).toContain('Prévue(s) avant le lancement, mais pas interrogée(s) : Crossref.');
  expect(markdown).not.toContain('Source(s) qui n’ont pas toujours répondu');
});

it('without a base announced, the web alone is asked, as before', async () => {
  const urls = [];
  const { run } = await boot({ request: async (url) => (urls.push(url), answer(HAL)) });
  const s = await run({});
  expect(urls).toEqual([]);
  expect(s.use.bases).toBeUndefined();
  expect(s.events.find((e) => e.kind === 'plan').body).not.toContain('Les recherches peuvent');
  expect(s.events.find((e) => e.kind === 'search').data.bases).toBeUndefined();
  expect(s.sources).toMatchObject([{ title: 'INSEE', base: '', extent: 'read' }]);
});

it('local-only mode: nothing of the bases leaves, and the study ends', async () => {
  const urls = [];
  const { run, api } = await boot({ request: async (url) => (urls.push(url), answer(HAL)) });
  await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true } });
  const s = await run({ use: { web: true, bases: ['hal'] } });
  expect(urls).toEqual([]);
  expect(s.status).toBe('done');
});

it('the screen: the list, a key kept encrypted, the choice shown before the launch', async () => {
  const { api, db } = await boot({ request: async () => answer(HAL) });
  const { bases } = await api('GET', '/api/research/sources');
  expect(bases.map((b) => b.id)).toEqual(expect.arrayContaining(['web', 'hal', 'wikipedia', 'insee']));
  const key = ['abcdef', '0123456789', 'abcdef'].join('');
  const saved = await api('POST', '/api/research/sources/pubmed', { key });
  expect(saved.bases.find((b) => b.id === 'pubmed').key.has).toBe(true);
  expect(JSON.stringify(saved)).not.toContain(key);
  expect(db.db.prepare("SELECT key_enc FROM research_bases WHERE id = 'pubmed'").get().key_enc).not.toContain(key);
  const { proposed } = await api('POST', '/api/research/sources/choice', { question: 'L’effet du sommeil sur la santé', team: [{ sources: ['crossref'] }] });
  expect(proposed.map((b) => b.id)).toEqual(expect.arrayContaining(['pubmed', 'crossref']));
  expect(await api('POST', '/api/research/sources/hal/test')).toMatchObject({ ok: true, message: expect.stringContaining('2 résultats') });
  expect((await api('POST', '/api/research/sources/inconnue', { enabled: false })).status_code).toBe(404);
  expect((await api('POST', '/api/research/sources', { kind: 'folder', address: 'C:/absent' })).error).toBeTruthy();
});
