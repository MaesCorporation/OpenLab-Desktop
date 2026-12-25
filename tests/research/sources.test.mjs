// The bases of the studies: found by themselves, chosen by rules, each at its pace, and never in the way of a study.
// The answers of each one were recorded for real, then cut short, without any name of a person: nothing here goes out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discover } from '../../server/research/sources/index.mjs';
import { addressKey, closest, day, doiOf, fewer, plain } from '../../server/research/sources/_help.mjs';
import { tempDir } from '../security/helpers.mjs';
import { answer, bases } from './sources/helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FOLDER = path.join(HERE, '../../server/research/sources');
const recorded = fs
  .readdirSync(path.join(HERE, 'sources'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(HERE, 'sources', f), 'utf-8'))]);

afterEach(() => vi.restoreAllMocks());

describe('each base, on an answer recorded for real or built from its documentation', () => {
  it('has its test: a base without one is not finished', async () => {
    const ids = (await discover()).map((s) => s.id);
    expect(ids.length).toBeGreaterThan(10);
    expect(ids.filter((id) => id !== 'web' && !recorded.some(([r]) => r === id))).toEqual([]);
    // The name of the file is the name of the base: none is lost on the way.
    expect(ids.sort()).toEqual(
      fs
        .readdirSync(FOLDER)
        .filter((f) => /^[a-z0-9]/.test(f) && f !== 'index.mjs')
        .map((f) => f.replace('.mjs', ''))
        .sort()
    );
  });

  it.each(recorded)('%s', async (id, { q, limit, calls, gives, key = '', options }) => {
    const left = [...calls];
    const b = await bases(async (url, o) => {
      const at = left.findIndex((c) => c.url === String(url));
      if (at < 0) throw new Error(`asked: ${url}`);
      const [c] = left.splice(at, 1);
      if (c.sent) expect({ headers: o.headers, body: o.body }).toMatchObject(c.sent);
      return answer(c.body, { status: c.status || 200 });
    });
    const src = b.all.find((s) => s.id === id);
    // What the user is told about it, in both languages, and where its documentation is.
    for (const t of [src.about, src.privacy]) expect(t).toEqual([expect.any(String), expect.any(String)]);
    const file = fs.readFileSync(path.join(FOLDER, `${id}.mjs`), 'utf-8');
    expect(file).toMatch(/2026-12-2\d/);
    expect(file).toMatch(/https:\/\//);
    if (key || options) await b.save(id, { ...(key ? { key } : {}), ...(options ? { options } : {}), enabled: true });
    const out = await b.search(id, q, { limit, test: true });
    expect(out.error).toBe('');
    expect(left.map((c) => c.url)).toEqual([]);
    expect(gives.length).toBeGreaterThan(0);
    expect(out.results).toMatchObject(gives.map(({ content, ...g }) => ({ ...g, ...(content ? { content: expect.stringContaining(content) } : {}) })));
    expect(out.results).toHaveLength(gives.length);
  });
});

const one = (more = {}) => ({
  id: 'one',
  name: 'Une',
  family: 'science',
  about: ['a', 'a'],
  privacy: ['p', 'p'],
  good: ['abeille'],
  search: async () => [{ title: 'T', url: 'https://un.exemple/a' }],
  ...more,
});

describe('found by themselves', () => {
  it('a new file is enough, and a wrong one takes nothing from the others', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'miel.mjs'), "export default { id: 'miel', name: 'Miel', search: async () => [] };");
    fs.writeFileSync(path.join(dir, 'casse.mjs'), 'export default {');
    fs.writeFileSync(path.join(dir, 'vide.mjs'), 'export default { id: "vide" };');
    fs.writeFileSync(path.join(dir, '_aide.mjs'), 'export default { id: "aide", name: "Aide", search() {} };');
    const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await discover(dir)).map((s) => s.id)).toEqual(['miel']);
    expect(said).toHaveBeenCalledTimes(2);
  });
});

describe('asking', () => {
  it('waits between two requests of a base, one at a time', async () => {
    const at = [];
    let open = 0;
    const b = await bases(
      async () => {
        at.push(Date.now());
        expect(++open).toBe(1);
        await new Promise((r) => setTimeout(r, 20));
        open--;
        return answer({});
      },
      { slow: true, sources: [one({ every: 60, search: async (q, { get }) => (await get('https://un.exemple/'), []) })] }
    );
    await Promise.all(['a', 'b', 'c'].map((q) => b.search('one', q)));
    expect(at).toHaveLength(3);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(55);
    expect(at[2] - at[1]).toBeGreaterThanOrEqual(55);
  });

  it('tries once more after a passing failure, never after a refusal', async () => {
    let n = 0;
    const get = one({ search: async (q, { get }) => [{ title: (await get('https://un.exemple/')).t }] });
    const again = await bases(async () => (++n === 1 ? answer('', { status: 503 }) : answer({ t: 'Titre' })), { sources: [get] });
    expect((await again.search('one', 'a')).results[0].title).toBe('Titre');
    n = 0;
    const lost = await bases(
      async () => {
        if (++n === 1) throw Object.assign(new Error('x'), { code: 'ECONNRESET' });
        return answer({ t: 'Titre' });
      },
      { sources: [get] }
    );
    expect((await lost.search('one', 'a')).results).toHaveLength(1);
    n = 0;
    const no = await bases(async () => (n++, answer('', { status: 403 })), { sources: [get] });
    expect(await no.search('one', 'a')).toMatchObject({ results: [], error: 'Une a refusé l’accès.' });
    expect(n).toBe(1);
  });

  it('says a failure in plain words, keeps it for the screen, and leaves the base alone for a while', async () => {
    let n = 0;
    const b = await bases(async () => (n++, answer('<html>', { status: 429, headers: { 'retry-after': '120' } })), {
      sources: [one({ search: (q, { get }) => get('https://un.exemple/?key=abc') })],
    });
    const first = await b.search('one', 'a');
    expect(first.error).toBe('Une : trop de demandes pour l’instant.');
    expect(first.state).toBe('failed');
    // Nothing left the second time: the same words, and it is not said to have been asked.
    expect(await b.search('one', 'b')).toEqual({ ...first, state: 'unsent' });
    expect(n).toBe(1);
    expect((await b.list()).bases[0]).toMatchObject({ last_error: first.error, last_error_at: expect.stringContaining('20') });
    // Changing a setting gives it another chance.
    await b.save('one', { enabled: true });
    await b.search('one', 'c');
    expect(n).toBe(2);
  });

  it('says it answered only when a request left and an answer came', async () => {
    const by = (search, more) => bases(async () => answer({ t: 'x' }), { sources: [one({ search, ...more })] });
    const state = async (b, o) => (await b.search('one', 'a', o)).state;
    expect(await state(await by(async (q, { get }) => (await get('https://un.exemple/'), [])))).toBe('answered');
    expect(await state(await by(async () => []))).toBe('unsent'); // it gave up before asking: no key, not its country
    expect(await state(await by(async () => { throw new Error('x'); }))).toBe('unsent');
    const web = (more) => ({ web: async () => ({ results: [], ...more }) });
    expect(await state(await by((q, { web }) => web(q).then((r) => r.results)), web({}))).toBe('answered');
    expect(await state(await by((q, { web }) => web(q).then((r) => r.results)), web({ sent: false }))).toBe('unsent');
  });

  it('gives up on a base that is too slow, and stops with the study', async () => {
    const never = () => new Promise(() => {});
    const b = await bases(never, { sources: [one({ wait: 40, search: (q, { get }) => get('https://un.exemple/') })] });
    expect((await b.search('one', 'a')).error).toBe('Une n’a pas répondu à temps.');
    const c = await bases(never, { sources: [one({ search: (q, { get }) => get('https://un.exemple/') })] });
    const stop = new AbortController();
    setTimeout(() => stop.abort(new Error('stop')), 20);
    await expect(c.search('one', 'a', { signal: stop.signal })).rejects.toThrow('stop');
  });

  it('an answer that is not what was expected is an error in words, never in code', async () => {
    const b = await bases(async () => answer('<html>oups</html>'), {
      sources: [one({ search: async (q, { get }) => (await get('https://un.exemple/')).x.y })],
    });
    expect((await b.search('one', 'a')).error).toBe('Une a donné une réponse qu’OpenLab ne sait pas lire.');
  });

  it('reads what comes compressed, and follows a site only within itself', async () => {
    const get = one({ search: async (q, { get }) => [{ title: (await get('https://un.exemple/')).t }] });
    const zipped = await bases(async () => answer(zlib.gzipSync('{"t":"Compressé"}'), { headers: { 'content-encoding': 'gzip' } }), { sources: [get] });
    expect((await zipped.search('one', 'a')).results[0].title).toBe('Compressé');
    const asked = [];
    const moved = (to) => async (url) => (
      asked.push(url),
      url === 'https://un.exemple/' ? answer('', { status: 301, headers: { location: to } }) : answer({ t: 'Suivi' })
    );
    expect((await (await bases(moved('/ici'), { sources: [get] })).search('one', 'a')).results[0].title).toBe('Suivi');
    expect((await (await bases(moved('https://ailleurs.exemple/'), { sources: [get] })).search('one', 'a')).error).toBe('Une renvoie vers une autre adresse.');
    expect(asked).not.toContain('https://ailleurs.exemple/');
  });

  it('a whole question that gives nothing is asked once more with its main words', async () => {
    const asked = [];
    const b = await bases(null, { sources: [one({ search: async (q) => (asked.push(q), []) })] });
    await b.search('one', 'Quels sont les effets du télétravail sur les villes moyennes ?');
    expect(asked).toEqual(['Quels sont les effets du télétravail sur les villes moyennes ?', 'télétravail villes moyennes']);
  });

  it('keeps only what it knows of a result: no address that is not one, no text without a title', async () => {
    const b = await bases(null, {
      sources: [
        one({
          search: async () => [
            { title: 'A', url: 'javascript:alert(1)', content: 'texte', date: '2024-05-31T10:00:00Z', evil: 1 },
            { url: 'https://x.exemple' },
            { title: 'B', url: 'https://doi.org/10.1234/AbC' },
          ],
        }),
      ],
    });
    const { results } = await b.search('one', 'a');
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      title: 'A',
      url: '',
      snippet: 'texte',
      content: 'texte',
      full: false,
      read: '',
      date: '2024-05-31',
      doi: '',
      authors: [],
      type: '',
      lang: '',
      base: 'one',
      baseName: 'Une',
    });
    expect(results[1].doi).toBe('10.1234/abc');
  });
});

describe('settings', () => {
  it('a base that needs a key is off until it is given, and the key never comes back', async () => {
    const seen = [];
    const b = await bases(null, {
      sources: [one({ key: { name: ['Clé', 'Key'], url: 'https://un.exemple/cle' }, search: async (q, { key }) => (seen.push(key), []) })],
    });
    expect((await b.list()).bases[0]).toMatchObject({ on: false, missing: true, key: { has: false } });
    expect(b.choose({ question: 'abeille' })).toEqual(['web']);
    const secret = ['cle', 'de', 'test', '123'].join('-');
    const out = await b.save('one', { key: secret });
    expect(out.bases[0]).toMatchObject({ on: true, missing: false, key: { has: true } });
    expect(JSON.stringify(out)).not.toContain(secret);
    expect(JSON.stringify(b.sql.prepare('SELECT * FROM research_bases').all())).not.toContain(secret);
    expect(b.keys()).toEqual([secret]);
    await b.search('one', 'abeille');
    expect(seen).toEqual([secret]);
    expect((await b.save('one', { key: '' })).bases[0].on).toBe(false);
  });

  it('one turned off is neither chosen nor asked, and the test says what it found', async () => {
    let n = 0;
    const b = await bases(null, { sources: [one({ search: async () => (n++, [{ title: 'T' }]) })] });
    expect(b.choose({ question: 'les abeilles' })).toEqual(['web', 'one']);
    await b.save('one', { enabled: false });
    expect(b.choose({ question: 'les abeilles' })).toEqual(['web']);
    expect((await b.search('one', 'abeille')).error).toBe('Une : désactivée dans les réglages.');
    expect(n).toBe(0);
    expect(await b.test('one')).toMatchObject({ ok: true, message: expect.stringMatching(/^1 résultat en \d+ ms\.$/) });
  });

  it('local-only mode: none is asked, none is proposed', async () => {
    let n = 0;
    const b = await bases(null, { localOnly: () => true, sources: [one({ search: async () => (n++, []) })] });
    expect(b.choose({ question: 'abeille', prefer: ['one'] })).toEqual(['web']);
    expect(b.choose({ question: 'abeille', web: false })).toEqual([]);
    expect(await b.propose({ question: 'abeille' })).toEqual({ proposed: [], others: [], localOnly: true });
    expect((await b.search('one', 'abeille')).error).toContain('Mode local uniquement');
    expect((await b.test('one')).ok).toBe(false);
    expect(n).toBe(0);
  });
});

describe('choosing', () => {
  const all = async () => bases(null);
  it('an ordinary question goes to the web and to one general base', async () => {
    const b = await all();
    expect(b.choose({ question: 'Quelle couleur pour un salon ?' })).toEqual(['web', 'wikipedia']);
    await b.save('wikipedia', { enabled: false });
    expect(b.choose({ question: 'Quelle couleur pour un salon ?' })).toEqual(['web']);
  });

  it.each([
    ['Quel est l’effet du sommeil sur la santé des adultes ?', 'pubmed'],
    ['Quel est le taux de chômage en France et en Europe ?', 'insee'],
    ['Quel est le taux de chômage en France et en Europe ?', 'eurostat'],
    ['Quelles entreprises de menuiserie sont mes concurrents ?', 'entreprises'],
    ['L’effet du télétravail sur les villes moyennes, selon les études', 'hal'],
    ['What do language models do in machine learning?', 'arxiv'],
    ['Le PIB des pays d’Afrique', 'banquemondiale'],
  ])('%s → %s', async (question, id) => {
    const ids = (await all()).choose({ question });
    expect(ids[0]).toBe('web');
    expect(ids).toContain(id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(ids.length).toBeLessThanOrEqual(5);
  });

  it('what a specialist prefers comes first, among what was announced only', async () => {
    const b = await all();
    expect(b.choose({ question: 'Une couleur', prefer: ['crossref'] })).toEqual(['web', 'crossref']);
    expect(b.choose({ question: 'sommeil et santé', prefer: ['crossref'], among: ['pubmed'] })).toEqual(['web', 'pubmed']);
    // Ticked by the user: asked, even if no word of the question calls for it.
    expect(b.choose({ question: 'Une couleur', among: ['hal'], web: false })).toEqual(['hal']);
    const { proposed, others } = await b.propose({ question: 'Une couleur', team: [{ sources: ['crossref', 'inconnue'] }] });
    expect(proposed.map((x) => x.id)).toContain('crossref');
    expect(others.map((x) => x.id)).not.toContain('crossref');
    expect(await b.clean(['hal', 'inconnue', 'web', 'hal'])).toEqual(['hal']);
  });
});

describe('added by the user, without code', () => {
  const RSS = `<?xml version="1.0"?><rss><channel><title>Journal</title>
    <item><title>Les abeilles reviennent en ville</title><link>https://journal.exemple/abeilles</link><description><![CDATA[<p>Des <b>ruches</b> sur les toits.</p>]]></description><pubDate>Tue, 15 Dec 2026 08:00:00 GMT</pubDate></item>
    <item><title>Le marché du samedi</title><link>https://journal.exemple/marche</link></item></channel></rss>`;

  it('an RSS feed: read once, searched here', async () => {
    const asked = [];
    const b = await bases(async (url) => (asked.push(String(url)), answer(RSS)));
    const { bases: list } = await b.add({ kind: 'rss', address: 'https://journal.exemple/rss', words: '' });
    const mine = list.at(-1);
    expect(mine).toMatchObject({ own: 'rss', name: 'journal.exemple', on: true, where: 'https://journal.exemple/rss' });
    const { results } = await b.search(mine.id, 'abeilles');
    expect(results).toMatchObject([
      { title: 'Les abeilles reviennent en ville', url: 'https://journal.exemple/abeilles', content: 'Des ruches sur les toits.', date: '2026-12-15' },
    ]);
    await b.search(mine.id, 'marché');
    expect(asked).toEqual(['https://journal.exemple/rss']); // the question is not in the address
    // For any question, since no subject was given; then for its subject only.
    expect(b.choose({ question: 'Une couleur' })).toContain(mine.id);
    await b.remove(mine.id);
    expect((await b.list()).bases.some((x) => x.id === mine.id)).toBe(false);
    const { bases: again } = await b.add({ kind: 'rss', address: 'https://journal.exemple/rss', words: 'abeilles, miel' });
    expect(b.choose({ question: 'Une couleur' })).not.toContain(again.at(-1).id);
    expect(b.choose({ question: 'Le prix du miel' })).toContain(again.at(-1).id);
  });

  it('a site: through the web search, and only its own pages', async () => {
    const asked = [];
    const web = async (q) => (
      asked.push(q),
      {
        results: [
          { title: 'Dedans', url: 'https://doc.mairie.exemple/a', snippet: 's' },
          { title: 'Dehors', url: 'https://autre.exemple/a' },
        ],
      }
    );
    const b = await bases(null, { web });
    const { bases: list } = await b.add({ kind: 'site', address: 'https://www.mairie.exemple/', name: 'Ma mairie' });
    expect((await b.search(list.at(-1).id, 'piscine')).results.map((r) => r.title)).toEqual(['Dedans']);
    expect(asked).toEqual(['site:mairie.exemple piscine']);
    await expect(b.add({ kind: 'site', address: 'ftp://x' })).rejects.toThrow('Adresse invalide');
    await expect(b.add({ kind: 'site', address: `https://nom:${'mot'}@x.exemple` })).rejects.toThrow('mot de passe');
    await expect(b.add({ kind: 'constructor', address: 'https://x.exemple' })).rejects.toThrow('Type de source inconnu');
  });

  it('a folder: only one the user allowed, read on this computer', async () => {
    const { userFolders } = await import('../../server/research/sources/_mine.mjs');
    const { isAllowedByRoots } = await import('../../server/security/paths.mjs');
    const dir = tempDir();
    const other = tempDir();
    fs.mkdirSync(path.join(dir, 'notes'));
    fs.writeFileSync(path.join(dir, 'notes', 'ruches.md'), 'Trois ruches sur le toit, 40 kg de miel.');
    fs.writeFileSync(path.join(dir, 'autre.txt'), 'Rien à voir.');
    fs.writeFileSync(path.join(dir, 'image.png'), 'x');
    let roots = [dir];
    const files = userFolders({
      allowed: (t) => {
        if (!isAllowedByRoots(roots, t)) throw new Error('Accès refusé');
      },
      extract: async ({ data }) => ({ text: data.toString() }),
    });
    const b = await bases(null, { files });
    await expect(b.add({ kind: 'folder', address: other })).rejects.toThrow('Accès refusé');
    await expect(b.add({ kind: 'folder', address: path.join(dir, 'absent') })).rejects.toThrow('Dossier introuvable');
    const { bases: list } = await b.add({ kind: 'folder', address: dir });
    const { results } = await b.search(list.at(-1).id, 'combien de ruches');
    expect(results).toMatchObject([{ title: 'notes/ruches.md', url: '', content: expect.stringContaining('40 kg'), full: true }]);
    // Taken back since: nothing is read any more.
    roots = [];
    expect(await b.search(list.at(-1).id, 'ruches')).toMatchObject({ results: [], error: 'Accès refusé' });
  });

  it('an MCP server: only its tools that say they read, looked at again each time', async () => {
    const { userTools } = await import('../../server/research/sources/_mine.mjs');
    const schema = { type: 'object', properties: { query: { type: 'string' }, max: { type: 'number' } }, required: ['query'] };
    let list = [
      { name: 'mcp__notes__search', rawName: 'search', description: '[MCP:Notes] x', inputSchema: schema, annotations: { readOnlyHint: true } },
      { name: 'mcp__notes__delete', rawName: 'delete', description: '[MCP:Notes] x', inputSchema: schema, annotations: {} },
      {
        name: 'mcp__notes__copy',
        rawName: 'copy',
        description: '[MCP:Notes] x',
        inputSchema: { ...schema, required: ['query', 'to'] },
        annotations: { readOnlyHint: true },
      },
    ];
    const calls = [];
    const mcp = userTools({
      list: () => list,
      call: async (name, args) => (calls.push([name, args]), { content: [{ type: 'text', text: 'Le miel : 12 €' }] }),
    });
    const b = await bases(null, { mcp });
    expect((await b.list()).tools).toEqual([{ name: 'mcp__notes__search', label: 'Notes · search' }]);
    await expect(b.add({ kind: 'mcp', address: 'mcp__notes__delete' })).rejects.toThrow('lecture seule');
    const { bases: all } = await b.add({ kind: 'mcp', address: 'mcp__notes__search' });
    expect((await b.search(all.at(-1).id, 'miel')).results).toMatchObject([{ title: 'Notes · search : miel', content: 'Le miel : 12 €', full: true }]);
    expect(calls).toEqual([['mcp__notes__search', { query: 'miel' }]]);
    list = list.map((t) => ({ ...t, annotations: {} }));
    expect((await b.search(all.at(-1).id, 'miel')).error).toContain('n’est plus en lecture seule');
    expect(calls).toHaveLength(1);
  });
});

it('small helpers: the same page, the same DOI, dates, the words that count', () => {
  expect(addressKey('http://www.un.exemple/a/?utm_source=x&b=2&a=1#haut')).toBe(addressKey('https://un.exemple/a?a=1&b=2'));
  expect(addressKey('https://un.exemple/a?p=1')).not.toBe(addressKey('https://un.exemple/a?p=2'));
  expect(doiOf('https://doi.org/10.1000/ABC.1).')).toBe('10.1000/abc.1');
  expect(doiOf('%E0%A4%A')).toBe('');
  expect([day('2024'), day([2024, 5]), day('20240531'), day('2024-05-31T10:00:00Z'), day('Tue, 15 Dec 2026 08:00:00 GMT'), day('bientôt')]).toEqual([
    '2024',
    '2024-05',
    '2024-05-31',
    '2024-05-31',
    '2026-12-15',
    '',
  ]);
  expect(fewer('Combien de logements vacants dans les communes de France ?')).toBe('logements vacants communes');
  expect(plain('<p>Un &amp; deux</p><script>x()</script><p>trois&nbsp;&#8364;</p>')).toBe('Un & deux\ntrois €');
  expect(closest([{ t: 'Logement vacant' }, { t: 'Naissances' }], 'logements vacants', (x) => ({ title: x.t }), 3)).toEqual([{ t: 'Logement vacant' }]);
});
