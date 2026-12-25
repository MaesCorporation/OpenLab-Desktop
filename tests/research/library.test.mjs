// The library of sources: a page read once is offered to the next study before the web, while it is valid and only when it
// speaks of the question. A document of the user never leaves its project without consent.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classOf, expired, reliabilityOf, speaksOfIt } from '../../server/research/library.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

const TELEWORK = 'En 2025, 42 % des salariés de la région pratiquent le télétravail au moins un jour par semaine. ';
const PAGE = `${'Présentation de la région. '.repeat(20)}${TELEWORK}${'Le télétravail des salariés progresse dans la région. '.repeat(10)}`;
const BIKES = 'Où en est le marché des vélos cargo électriques en ville, selon les vendeurs ?';
const ABOUT = 'Où en est le télétravail des salariés dans la région ?';
const SECRET = 'MARQUEUR-CONFIDENTIEL-7731';
const DOC = `Note interne sur le télétravail des salariés de la région. Code ${SECRET}. ${'Le télétravail des salariés de la région. '.repeat(10)}`;

async function boot(more = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const sent = [];
  const reads = [];
  const model = await fakeModel((r) => {
    sent.push(JSON.stringify(r.messages));
    return /recherches web courtes/.test(String(r.messages.at(-1).content)) ? 'télétravail région salariés' : '- 42 % des salariés télétravaillent [S1].';
  });
  const srv = await startWithModel(model, {
    researchOptions: {
      search: async () => ({
        results: [1, 2, 3].map((i) => ({ title: `Télétravail des salariés ${i}`, url: `https://insee.exemple/tele-${i}`, snippet: 'Télétravail' })),
      }),
      read: async (url) => (reads.push(url), { title: '', text: `${PAGE} Page ${url}` }),
    },
    ...more,
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const study = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const run = async (p = {}) => {
    const out = await srv.api('POST', '/api/research', { question: ABOUT, team: [{ role: 'researcher' }], level: 'quick', new_project: '', ...p });
    if (out.error) throw new Error(out.error);
    await until(async () => (await study(out.study.id)).status === 'done', 'done', 20_000);
    return study(out.study.id);
  };
  const library = () => srv.api('GET', '/api/research/library');
  const project = async (name) => (await srv.api('POST', '/api/projects', { name })).project.id;
  /** What the models read since the last call. */
  const read = () => sent.splice(0).join('\n');
  return { ...srv, run, study, library, project, reads, read };
}

describe('the rules of the code', () => {
  const page = (more) => ({ kind: 'web', url: 'https://site.exemple/a', title: 'Page', content: 'Texte.', read_at: '2026-01-01T00:00:00.000Z', ...more });
  it('keeps prices and news a short time, reference texts a long one', () => {
    expect(classOf(page({ title: 'Prix du vélo' }))).toBe('price');
    expect(classOf(page({ content: '12 € puis 14 € puis 15 € puis 18 € puis 20 €' }))).toBe('price');
    expect(classOf(page({ url: 'https://site.exemple/actualites/x' }))).toBe('news');
    expect(classOf(page({ url: 'https://fr.wikipedia.org/wiki/Velo' }))).toBe('reference');
    expect(classOf(page({ kind: 'document', title: 'Prix' }))).toBe('document');
    const later = Date.parse('2026-03-01');
    expect(expired(page({ title: 'Tarifs' }), later)).toBe(true);
    expect(expired(page({ doi: '10.1/x' }), later)).toBe(false);
    expect(expired(page({ kind: 'document' }), Date.parse('2030-01-01'))).toBe(false);
  });
  it('says how reliable a source is, simply', () => {
    expect(reliabilityOf(page({ url: 'https://www.insee.fr/a' }))).toBe('official');
    expect(reliabilityOf(page({ doi: '10.1/x' }))).toBe('scientific');
    expect(reliabilityOf(page({ url: 'https://www.lemonde.fr/a' }))).toBe('press');
    expect(reliabilityOf(page({ url: 'https://site.exemple/boutique' }))).toBe('commercial');
    expect(reliabilityOf(page())).toBe('unknown');
  });
  it('offers only what speaks of the question, and of its place', () => {
    const item = { title: 'Télétravail', content: PAGE };
    expect(speaksOfIt(item, ABOUT)).toBe(true);
    expect(speaksOfIt(item, BIKES)).toBe(false);
    expect(speaksOfIt(item, 'Le télétravail des salariés à Valenciennes ?')).toBe(false);
    expect(speaksOfIt({ ...item, content: `${PAGE} Valenciennes.` }, 'Le télétravail des salariés à Valenciennes ?')).toBe(true);
  });
});

describe('a page is kept once and offered to the next study', () => {
  it('reads fewer pages the second time, and shows the day it was read', async () => {
    const { run, library, reads } = await boot();
    const first = await run();
    const once = reads.length;
    expect(once).toBeGreaterThan(1);
    const kept = (await library()).items;
    expect(kept).toHaveLength(once);
    expect(kept[0]).toMatchObject({ private: false, valid: true, uses: [{ id: first.id }] });

    reads.length = 0;
    const second = await run();
    expect(reads.length).toBeLessThan(once);
    expect(second.events.some((e) => e.kind === 'status' && /bibliothèque/.test(e.body))).toBe(true);
    const reused = second.sources.filter((s) => s.library_id > 0);
    expect(reused.length).toBeGreaterThan(0);
    expect(reused[0].read_at).toBe(first.sources.find((s) => s.url === reused[0].url).read_at);
    const items = (await library()).items;
    // The same address is one item, used by both.
    expect(new Set(items.map((x) => x.url)).size).toBe(items.length);
    expect(items.find((x) => x.url === reused[0].url).uses.map((u) => u.id)).toEqual([first.id, second.id]);
  });

  it('offers nothing on another subject, nor when it is switched off or too old', async () => {
    const { run, library, api, db, reads } = await boot();
    await run();
    expect((await run({ question: BIKES })).sources.filter((s) => s.library_id > 0 && s.read_at)).toEqual([]);
    await api('POST', '/api/research/library', { offer: false });
    expect((await run()).events.some((e) => /bibliothèque/.test(e.body))).toBe(false);
    await api('POST', '/api/research/library', { offer: true });
    db.db.prepare("UPDATE library_sources SET read_at = '2020-01-01T00:00:00.000Z', url = url || '/actualites/x'").run();
    reads.length = 0;
    const late = await run();
    expect(late.events.some((e) => /bibliothèque/.test(e.body))).toBe(false);
    expect((await library()).items.length).toBeGreaterThan(0);
  });

  it('keeps nothing of a source of the user, nor an address with its own right of access', async () => {
    const { run, db, library, api } = await boot();
    const s = await run();
    db.db.prepare('DELETE FROM library_sources').run();
    db.db.prepare('UPDATE research_sources SET library_id = 0').run();
    const set = db.db.prepare('UPDATE research_sources SET base = ?, url = ? WHERE study_id = ? AND n = ?');
    const [a, b] = s.sources.filter((x) => x.was_read);
    set.run('own-abc', a.url, s.id, a.n);
    set.run('', 'https://site.exemple/a?token=123', s.id, b.n);
    await api('POST', '/api/research/library', { feed: true });
    const urls = (await library()).items.map((x) => x.url);
    expect(urls).not.toContain(a.url);
    expect(urls.some((u) => u.includes('token='))).toBe(false);
  });
});

describe('a document of the user stays in its project', () => {
  const give = { documents: [{ name: 'note.txt', content: DOC }] };

  it('is read again in the same project, never in another one nor without one', async () => {
    const { run, project, library, read } = await boot();
    const a = await project('Projet A');
    const b = await project('Projet B');
    await run({ project_id: a, ...give });
    expect((await library()).items.filter((x) => x.private)).toHaveLength(1);
    read();

    await run({ project_id: b });
    expect(read()).not.toContain(SECRET);
    await run();
    expect(read()).not.toContain(SECRET);

    const same = await run({ project_id: a });
    expect(read()).toContain(SECRET);
    expect(same.sources.some((s) => s.kind === 'document' && s.library_id > 0)).toBe(true);
    // Reused in A is not handed to B.
    await run({ project_id: b });
    expect(read()).not.toContain(SECRET);
  });

  it('follows the study that was given it when that study moves, and goes with it', async () => {
    const { run, project, api, library, read } = await boot();
    const a = await project('Projet A');
    const b = await project('Projet B');
    const first = await run({ project_id: a, ...give });
    await api('POST', `/api/research/${first.id}/project`, { project_id: b });
    read();
    await run({ project_id: a });
    expect(read()).not.toContain(SECRET);
    const inB = await run({ project_id: b });
    expect(read()).toContain(SECRET);

    // The study that was given it is deleted: another one uses it, so it stays, for the same project only.
    await api('DELETE', `/api/research/${first.id}`);
    expect((await library()).items.filter((x) => x.private)).toHaveLength(1);
    await run({ project_id: a });
    expect(read()).not.toContain(SECRET);
    await api('DELETE', `/api/research/${inB.id}`);
    for (const x of (await library()).items.filter((i) => i.private)) expect(x.uses.every((u) => u.id)).toBe(true);
  });

  it('of a study without a project is offered to no other, unless the user says so', async () => {
    const { run, api, library, read } = await boot();
    await run(give);
    read();
    await run();
    expect(read()).not.toContain(SECRET);
    const [item] = (await library()).items.filter((x) => x.private);
    await api('POST', `/api/research/library/${item.id}`, { shared: true });
    await run();
    expect(read()).toContain(SECRET);
  });

  it('is never compared by meaning on a server elsewhere', async () => {
    const calls = [];
    const { run, project, db, api } = await boot();
    const a = await project('Projet A');
    await run({ project_id: a, ...give });
    db.setSetting('rag', { embeddings: 'ollama', ollamaModel: 'e' });
    for (const p of db.listProviders().filter((x) => x.type === 'ollama')) await api('POST', '/api/providers', { ...p, enabled: false });
    await api('POST', '/api/providers', { id: 'far', name: 'far', type: 'ollama', base_url: 'https://modeles.exemple', enabled: true });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, ...rest) => {
      if (String(url).includes('/api/embed')) calls.push(String(url));
      throw new Error(`no network ${url} ${rest.length}`);
    });
    expect((await api('POST', '/api/research/library', { meaning: true })).meaningReady).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('search by meaning, with a local embedding model only', () => {
  it('finds a text that uses other words, once the user switched it on', async () => {
    const { run, api, db, library } = await boot();
    await run();
    const [item] = (await library()).items;
    db.db
      .prepare('UPDATE library_sources SET content = ?, title = ? WHERE id = ?')
      .run('Working from home is now common among employees.', 'Remote work', item.id);
    db.db.prepare('DELETE FROM library_sources WHERE id != ?').run(item.id);
    db.setSetting('rag', { embeddings: 'ollama', ollamaModel: 'e' });
    await api('POST', '/api/providers', { id: 'near', name: 'near', type: 'ollama', base_url: 'http://127.0.0.1:1', enabled: true });
    for (const p of db.listProviders().filter((x) => x.type === 'ollama' && x.id !== 'near')) await api('POST', '/api/providers', { ...p, enabled: false });
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, o) => {
      if (!String(url).endsWith('/api/embed')) return real(url, o);
      return new Response(JSON.stringify({ embeddings: JSON.parse(o.body).input.map(() => [1, 0, 0]) }));
    });
    const found = async () => (await run()).sources.some((x) => x.library_id === item.id);
    expect(await found()).toBe(false);
    expect((await api('POST', '/api/research/library', { meaning: true })).meaningReady).toBe(true);
    expect(await found()).toBe(true);
  });
});

describe('the user keeps hand on the library', () => {
  it('deleting a study takes only what no other uses, unless it was kept', async () => {
    const { run, api, library } = await boot();
    const first = await run();
    const items = (await library()).items;
    await api('POST', `/api/research/library/${items[0].id}`, { kept: true, tags: 'emploi, région, emploi', collection: 'Travail' });
    await api('DELETE', `/api/research/${first.id}`);
    const left = await library();
    expect(left.items).toHaveLength(1);
    expect(left.items[0]).toMatchObject({ tags: 'emploi, région', collection: 'Travail', kept: true, uses: [{ id: '', title: first.title }] });
    expect(left.collections).toEqual(['Travail']);
  });

  it('deleting a source says which studies used it, and their report still opens', async () => {
    const { run, api, library, study } = await boot();
    const first = await run();
    const [item] = (await library()).items;
    expect(item.uses).toEqual([{ id: first.id, title: first.title }]);
    const out = await api('DELETE', `/api/research/library/${item.id}`);
    expect(out.items.map((x) => x.id)).not.toContain(item.id);
    expect((await study(first.id)).sources.some((s) => s.url === item.url)).toBe(true);
    expect((await api('GET', `/api/research/${first.id}/report`)).html).toContain('<');
    // Asked to take in the old studies again, it does not bring back what was taken out.
    const fed = await api('POST', '/api/research/library', { feed: true });
    expect(fed.items.map((x) => x.url)).not.toContain(item.url);
  });

  it('is fed by old studies only when asked, and searched by words', async () => {
    const { run, api, db, library } = await boot();
    await run();
    db.db.exec('DELETE FROM library_sources; UPDATE research_sources SET library_id = 0');
    expect((await library()).items).toEqual([]);
    const fed = await api('POST', '/api/research/library', { feed: true });
    expect(fed.added).toBeGreaterThan(0);
    expect((await api('POST', '/api/research/library', { q: 'teletravail salaries' })).items.length).toBe(fed.added);
    expect((await api('POST', '/api/research/library', { q: 'velo "cargo' })).items).toEqual([]);
  });
});
