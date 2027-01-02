// A model that goes round in circles is stopped by the backend, and told why.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guardCall, queryKey, searchOutcome } from '../../server/ai/toolguard.mjs';
import { describeAction } from '../../src/lib/actions.ts';
import { nothingSaid, notDone, searchReport } from '../../server/connectors/report.mjs';
import { webSearch } from '../../server/connectors/websearch.mjs';
import { fakeModel, startWithModel, systemOf, toolCall, toolsOf } from '../proactive/helpers.mjs';

const search = (query, out, extra = {}) => ({ name: 'connector_web_search', args: { query }, output: JSON.stringify(out), isError: out.status === 'error', ...extra });
const found = (query, n = 1) => search(query, { status: 'ok', engine: 'tavily', results: Array.from({ length: n }, (_, i) => ({ title: `T${i}`, url: `https://site${i}.fr/${encodeURIComponent(query)}`, snippet: 's' })) });
const empty = (query) => search(query, { status: 'no_results', engine: 'duckduckgo', message: 'rien' });
const ask = (query, executed, maxSearches) => guardCall({ name: 'connector_web_search', args: { query }, executed, maxSearches });

describe('two queries that ask the same thing', () => {
  it.each([
    ['chips paprika Leclerc Bourg-Neuf', 'Chips PAPRIKA leclerc bourg neuf'],
    ['prix des chips au paprika', 'prix chips paprika'],
    ['météo à Nantes', 'meteo nantes'],
    ['"offres développeur" Nantes', 'nantes offre developpeur'],
  ])('%s = %s', (a, b) => expect(queryKey(a)).toBe(queryKey(b)));
  it.each([
    ['iPhone 15 prix', 'iPhone 16 prix'],
    ['chips paprika Leclerc', 'chips paprika Leclerc Bourg-Neuf'],
    ['jaguar vitesse', 'jaguar vitesse -voiture'],
    ['C++ tutoriel', 'C# tutoriel'],
    ['restaurant Lyon', 'restaurant Marseille'],
  ])('%s ≠ %s', (a, b) => expect(queryKey(a)).not.toBe(queryKey(b)));
});

describe('the rules', () => {
  it('a command run again with nothing changed in between: three times for one output, four whatever it says', () => {
    const ran = (output, command = 'make') => ({ name: 'code_shell', args: { command }, output, isError: false });
    const edit = { name: 'code_edit_file', args: { path: 'a' }, output: 'ok' };
    const again = (executed) => guardCall({ name: 'code_shell', args: { command: 'make' }, executed })?.kind;
    expect(again([ran('a'), ran('a')])).toBeUndefined();
    expect(again([ran('a'), ran('a'), ran('a')])).toBe('duplicate');
    expect(again([ran('see 1.log'), ran('see 2.log'), ran('see 3.log')])).toBeUndefined();
    expect(again([ran('see 1.log'), ran('see 2.log'), ran('see 3.log'), ran('see 4.log')])).toBe('duplicate');
    expect(again([ran('a'), ran('a'), ran('a'), edit])).toBeUndefined();
    expect(again([ran('a'), ran('a'), ran('b', 'cat x.log | sh'), ran('a')])).toBeUndefined();
  });
  it('a call refused twice for the same thing is not made a third time; another one, or a server’s, is', () => {
    const open = (url, isError = true, name = 'browser_open') => ({ name, args: { url }, output: '{"error":"refused"}', isError });
    const next = (url, executed, name = 'browser_open') => guardCall({ name, args: { url }, executed });
    const twice = [open('http://a.fr'), { name: 'note_add', args: {}, output: 'ok' }, open('http://a.fr')];
    expect(next('http://a.fr', twice)).toMatchObject({ kind: 'stopped', output: { message: expect.stringContaining('Déjà essayé deux fois') } });
    expect(next('http://b.fr', twice)).toBeNull();
    expect(next('http://a.fr', twice.slice(1))).toBeNull();
    expect(next('http://a.fr', [open('http://a.fr'), open('http://a.fr', false)])).toBeNull();
    expect(next('http://a.fr', [1, 2].map(() => open('http://a.fr', true, 'mcp__x__get')), 'mcp__x__get')).toBeNull();
  });
  it('lets a first search and a real change of words go', () => {
    expect(ask('chips paprika', [])).toBeNull();
    expect(ask('snack épicé supermarché', [empty('chips paprika')])).toBeNull();
  });
  it('answers the same query itself, whether it had found something or not', () => {
    expect(ask('Chips au paprika', [found('chips paprika')])).toMatchObject({ kind: 'duplicate', output: { status: 'duplicate' } });
    expect(ask('chips paprika', [found('chips paprika')]).output.message).toMatch(/plus haut/);
    expect(ask('chips paprika', [empty('chips paprika')]).output.message).toMatch(/rien donné/);
  });
  it('stops after one rephrasing that gave nothing', () => {
    const g = ask('troisième essai', [empty('un essai'), empty('deuxième essai')]);
    expect(g.kind).toBe('stopped');
    expect(g.output.message).toMatch(/DuckDuckGo.*N’invente rien/s);
    expect(ask('autre sujet', [empty('un essai'), found('deuxième essai')])).toBeNull();
  });
  it('what the model is told to do is never shown to the person', async () => {
    const orders = /Sers-t’en|Fais autrement|invente|make anything up|Invent|Réponds|Dis à|Ne lance plus|Tu peux|conclus|reformule/;
    const stopped = ask('troisième essai', [empty('un essai'), empty('deuxième essai')]).output;
    const same = ask('chips paprika', [found('chips paprika')]).output;
    const limit = ask('autre', [found('a'), found('b')], 2).output;
    const reading = { name: 'code_read_file', args: { path: 'a' }, output: 'x' };
    const read = guardCall({ name: 'code_read_file', args: { path: 'a' }, executed: [reading, reading] }).output;
    const failed = { name: 'code_shell', args: { command: 'x' }, output: '{}', isError: true };
    const again = guardCall({ name: 'code_shell', args: { command: 'x' }, executed: [failed, failed] }).output;
    for (const out of [stopped, same, limit, read, again]) {
      expect(out.message).toMatch(orders);
      expect(out.said).toBeTruthy();
      const line = describeAction({ name: 'connector_web_search', args: { query: 'q' }, output: JSON.stringify(out), guard: 'stopped' });
      expect(line.notes.join(' ')).toContain(out.said);
      expect(line.notes.join(' ')).not.toMatch(orders);
    }
    // Under the answer too.
    const r = searchReport([search('q', { status: 'error', code: 'network', engine: 'duckduckgo', said: 'DuckDuckGo est injoignable.', message: 'DuckDuckGo est injoignable. Tu peux réessayer une fois. N’invente rien.' })]);
    expect(r).toMatchObject({ status: 'failed', message: 'DuckDuckGo est injoignable.' });
  });
  it('never tries again a key that was refused, but allows another try after a failure of the network', () => {
    const bad = (code) => search('q1', { status: 'error', code, engine: 'tavily', message: 'non' });
    expect(ask('q2', [bad('invalid_key')]).kind).toBe('stopped');
    expect(ask('q2', [bad('timeout')])).toBeNull();
    expect(ask('q3', [bad('timeout'), search('q2', { status: 'error', code: 'network', engine: 'tavily', message: 'non' })]).kind).toBe('stopped');
  });
  it('counts only what was really sent', () => {
    const five = ['a1', 'b2', 'c3', 'd4', 'e5'].map((q) => found(q));
    expect(ask('f6', five).kind).toBe('limit');
    expect(ask('f6', five, 6)).toBeNull();
    expect(ask('f6', [...five.slice(0, 4), { ...found('a1'), guard: 'duplicate' }])).toBeNull();
  });
  it('does not ask the user twice for the search they refused', () => {
    const denied = { name: 'connector_web_search', args: { query: 'secret' }, output: JSON.stringify({ error: 'non', denied: true }), isError: true };
    expect(ask('secret', [denied])).toMatchObject({ kind: 'duplicate', output: { message: expect.stringMatching(/refusé/) } });
  });
  it('stops the third identical reading of a file, unless something acted in between', () => {
    const read = { name: 'connector_fs_read', args: { filePath: 'C:/a.txt' }, output: 'x' };
    const g = (executed) => guardCall({ name: 'connector_fs_read', args: { filePath: 'C:/a.txt' }, executed });
    expect(g([read])).toBeNull();
    expect(g([read, read])?.kind).toBe('duplicate');
    expect(g([read, { ...read, output: 'y' }])).toBeNull();
    expect(g([read, read, { name: 'connector_shell_exec', args: {}, output: '' }])).toBeNull();
    expect(guardCall({ name: 'mcp__jobs__status', args: {}, executed: [1, 2].map(() => ({ name: 'mcp__jobs__status', args: {}, output: 'en cours' })) })).toBeNull();
  });
});

describe('sources come from the tools, never from the model', () => {
  it('takes one from each search in turn, five at most, without repeating one', () => {
    const r = searchReport([found('un', 4), found('deux', 4), { ...found('un', 4), guard: 'duplicate' }]);
    expect(r).toMatchObject({ status: 'ok', engine: 'tavily', searches: 2 });
    expect(r.sources).toHaveLength(5);
    expect(r.sources.map((s) => s.url)).toEqual(['https://site0.fr/un', 'https://site0.fr/deux', 'https://site1.fr/un', 'https://site1.fr/deux', 'https://site2.fr/un']);
    expect(r.sources[0]).toEqual({ title: 'T0', domain: 'site0.fr', url: 'https://site0.fr/un' });
  });
  it('drops addresses that are not web pages, and characters that hide text', () => {
    const r = searchReport([search('q', { status: 'ok', engine: 'brave', results: [{ title: 'x', url: 'javascript:alert(1)' }, { title: 'Bon\u202Esite\nici', url: 'https://www.bon.fr/a' }] })]);
    expect(r.sources).toEqual([{ title: 'Bon site ici', domain: 'bon.fr', url: 'https://www.bon.fr/a' }]);
  });
  it('tells an empty search from a failed one, and nothing when nothing was searched', () => {
    expect(searchReport([empty('a')])).toMatchObject({ status: 'empty', engine: 'duckduckgo', sources: [] });
    expect(searchReport([search('a', { status: 'error', code: 'invalid_key', engine: 'tavily', message: 'clé invalide' })])).toMatchObject({ status: 'failed', message: 'clé invalide' });
    expect(searchReport([{ name: 'connector_fs_read', args: {}, output: 'https://faux.fr' }])).toBeNull();
    expect(nothingSaid([empty('a')])).toMatch(/rien trouvé/);
    expect(searchOutcome(found('a')).results).toHaveLength(1);
  });
  it('brings back the sources of a helper', () => {
    const r = searchReport([{ name: 'delegate_task', args: {}, output: JSON.stringify({ status: 'done', result: 'r', sources: [{ title: 'S', url: 'https://s.fr' }] }) }]);
    expect(r.sources).toEqual([{ title: 'S', domain: 's.fr', url: 'https://s.fr/' }]);
  });
});

describe('engines: typed errors, and one more try at most', () => {
  const res = (status, json = {}) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => json });
  const call = (answers, cfg = { engine: 'tavily', apiKey: 'k' }) => {
    let n = 0;
    const p = webSearch('q', cfg, {
      fetchImpl: async () => {
        const a = answers[Math.min(n++, answers.length - 1)];
        if (a instanceof Error) throw a;
        return a;
      },
    });
    return p.then((out) => ({ out, n }), (err) => ({ code: err.code, message: err.message, n }));
  };
  it.each([[401, 'invalid_key'], [432, 'quota'], [433, 'quota'], [429, 'rate_limited'], [403, 'refused'], [500, 'server']])('HTTP %i → %s, sent once', async (status, code) => {
    expect(await call([res(status)])).toMatchObject({ code, n: 1 });
  });
  it('tries a cut connection once more, never twice', async () => {
    expect(await call([new TypeError('fetch failed'), res(200, { results: [{ title: 'a', url: 'https://a' }] })])).toMatchObject({ n: 2, out: { results: [{ url: 'https://a' }] } });
    expect(await call([new TypeError('fetch failed')])).toMatchObject({ n: 2, code: 'network' });
    expect(await call([res(503)])).toMatchObject({ n: 2, code: 'server' });
    expect(await call([Object.assign(new Error('late'), { name: 'TimeoutError' })])).toMatchObject({ n: 1, code: 'timeout' });
  });
  it('does not follow a SearXNG address that sends elsewhere, and keeps its folder', async () => {
    expect(await call([res(302)], { engine: 'searxng', searxngUrl: 'http://127.0.0.1:8888' })).toMatchObject({ code: 'refused', n: 1 });
    let seen;
    await webSearch('q', { engine: 'searxng', searxngUrl: 'https://moi.fr/searx/' }, { fetchImpl: async (u) => ((seen = String(u)), res(200, { results: [] })) });
    expect(seen).toBe('https://moi.fr/searx/search?q=q&format=json');
  });
});

describe('in a real answer', () => {
  let model, srv, sent, answers;
  const chat = async (content, extra = {}) => {
    const r = await srv.api('POST', '/api/chat/send', { content, model: 'fake:m', ...extra });
    void r;
    const conv = srv.db.listConversations(1)[0];
    return srv.db.getConversation(conv.id).messages.at(-1);
  };
  const lastTool = (b) => b.messages.filter((m) => m.role === 'tool').at(-1)?.content || '';
  let script = () => 'ok';
  beforeAll(async () => {
    model = await fakeModel((b, n) => script(b, n));
    srv = await startWithModel(model, {
      searchFetch: async (u, o) => {
        sent.push({ url: String(u), body: o?.body ? JSON.parse(o.body) : null });
        return answers(u, o);
      },
    });
  });
  afterAll(async () => {
    await srv.stop();
    await model.close();
  });
  const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });

  it('criterion a: DuckDuckGo finds nothing, two calls at most, an honest answer, and the box to set up a real engine', async () => {
    sent = [];
    answers = () => json({ RelatedTopics: [] });
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? 'Je n’ai pas trouvé.' : toolCall('connector_web_search', { query: `chips paprika Leclerc Bourg-Neuf essai${model.seen.length}` }));
    const m = await chat('chips paprika Leclerc Bourg-Neuf');
    expect(sent).toHaveLength(2);
    expect(m.content).toBe('Je n’ai pas trouvé.');
    expect(m.meta.search).toMatchObject({ status: 'empty', engine: 'duckduckgo', searches: 2, sources: [] });
    expect(lastTool(model.seen[1])).toMatch(/no_results/);
    expect(lastTool(model.seen[1])).not.toMatch(/"results": \[\]/);
    expect(model.seen.at(-1).messages.at(-1).content).toMatch(/Fin des outils/);
  });

  it('criterion c: a small model repeats the same query eight times: sent once, written down, and the answer ends', async () => {
    sent = [];
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? '' : toolCall('connector_web_search', { query: 'Chips PAPRIKA' }));
    const m = await chat('chips ?');
    expect(sent).toHaveLength(1);
    expect(model.seen.length).toBeLessThanOrEqual(4);
    expect(m.content).toMatch(/rien trouvé sur le web/);
    expect(m.tool_calls.filter((t) => t.guard === 'duplicate').length).toBeGreaterThan(0);
    const log = await srv.api('GET', '/api/proactive/searches');
    expect(log.searches.slice(0, 2).map((s) => s.status)).toContain('duplicate');
    expect(log.stats.stopped).toBeGreaterThan(0);
  });

  it('criterion d: a refused key: said by the test, by the tool and by the connector, and never tried again', async () => {
    await srv.api('POST', '/api/connectors/web_search', { config: { engine: 'tavily', apiKey: 'tvly-mauvaise-cle-123456' } });
    sent = [];
    answers = () => json({}, 401);
    const t = await srv.api('POST', '/api/connectors/web_search/test');
    expect(t).toMatchObject({ ok: false, code: 'invalid_key', message: expect.stringMatching(/clé invalide/) });
    expect(t.connectors.find((c) => c.id === 'web_search').search).toMatchObject({ ready: false, code: 'failed' });
    sent = [];
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? 'La recherche ne marche pas.' : toolCall('connector_web_search', { query: `essai ${model.seen.length}` }));
    const m = await chat('prix du pain ?');
    expect(sent).toHaveLength(1);
    expect(m.meta.search).toMatchObject({ status: 'failed', message: expect.stringMatching(/clé invalide/) });
    expect(JSON.stringify(m)).not.toContain('tvly-mauvaise');
    expect(JSON.stringify(await srv.api('GET', '/api/proactive/searches'))).not.toContain('tvly-mauvaise');
  });

  it('criterion f: five searches, then the model ends with what it has', async () => {
    sent = [];
    answers = (u, o) => (String(u).includes('/usage') ? json({}, 404) : json({ results: [{ title: JSON.parse(o.body).query, url: `https://r.fr/${sent.length}`, content: 'c' }] }));
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? 'Voilà ce que j’ai.' : toolCall('connector_web_search', { query: `sujet${model.seen.length} unique${model.seen.length}` }));
    const m = await chat('compare dix produits');
    expect(sent.filter((s) => s.body)).toHaveLength(5);
    expect(m.content).toBe('Voilà ce que j’ai.');
    expect(m.meta.search.sources).toHaveLength(5);
    expect(m.meta.search.sources[0]).toMatchObject({ domain: 'r.fr' });
  });

  it('eight turns of other tools also end with an answer', async () => {
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? 'Fini.' : toolCall('connector_http_fetch', { url: `http://127.0.0.1/${model.seen.length}` }));
    expect((await chat('lis ces pages')).content).toBe('Fini.');
    expect(model.seen).toHaveLength(9);
    expect(toolsOf(model.seen.at(-1)).length).toBeGreaterThan(0);
  });

  it('a model that keeps calling a tool that does not exist is stopped too', async () => {
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? 'Bon.' : toolCall('outil_invente', { n: model.seen.length }));
    expect((await chat('vas-y')).content).toBe('Bon.');
    expect(model.seen).toHaveLength(3);
  });

  it('an agent has its own limit', async () => {
    const { agent } = await srv.api('POST', '/api/proactive/agents', { name: 'Veille', model: 'fake:m', tools: ['connector_web_search'], max_searches: 2 });
    expect(agent.max_searches).toBe(2);
    sent = [];
    model.seen.length = 0;
    script = (b) => (b.tool_choice === 'none' ? 'Fin.' : toolCall('connector_web_search', { query: `objet${model.seen.length}` }));
    await srv.api('POST', '/api/chat/send', { conversationId: agent.conversation_id, content: 'cherche' });
    expect(sent.filter((s) => s.body)).toHaveLength(2);
    const log = await srv.api('GET', `/api/proactive/searches?agent=${agent.id}`);
    expect(log.searches.map((s) => s.status)).toContain('limit');
    expect(log.today.find((t) => t.agent_id === agent.id)).toMatchObject({ engine: 'tavily', searches: 2, found: 2 });
  });
});

describe('what did not happen is said by OpenLab, whatever the model says', () => {
  const pay = (amount, isError, payee = 'boutique.fr') => ({ name: 'browser_click', isError, args: { ref: 'e1', _risk: { money: { payee, amount, shown: `${amount} €` } } }, output: '' });
  it('a refused payment, a message that was not sent', () => {
    expect(notDone([pay(12.5, false), pay(90, true), pay(90, true)])).toBe('**Vérifié par OpenLab :** Aucun paiement de 90 € n’a été fait à boutique.fr.');
    expect(notDone([{ name: 'channel_send', isError: true, args: { to: '1', _to: 'Signal · Ana' }, output: '' }])).toContain('Le message à Signal · Ana n’est pas parti.');
  });
  it('nothing when it was done, at once or in the end, nor for another tool', () => {
    expect(notDone([pay(12.5, false)])).toBe('');
    expect(notDone([pay(90, true), pay(90, false)])).toBe('');
    expect(notDone([{ name: 'browser_open', isError: true, args: { url: 'http://a.fr' }, output: '' }])).toBe('');
  });
});

describe('a large model', () => {
  const empty = (query) => ({ name: 'connector_web_search', args: { query }, output: '{"status":"no_results","results":[]}' });
  const found = (query) => ({ name: 'connector_web_search', args: { query }, output: '{"status":"ok","results":[{"url":"https://a.fr"}]}' });
  const words = Array.from({ length: 30 }, (_, i) => `sujet${i} detail${i}`);
  it('searches as much as it needs, and is only stopped in a dead end', () => {
    expect(ask('encore autre chose', words.map(found), 100)).toBe(null);
    expect(ask('encore autre chose', words.slice(0, 5).map(empty), 100)).toBe(null);
    expect(ask('encore autre chose', words.slice(0, 6).map(empty), 100)?.kind).toBe('stopped');
    expect(ask('encore autre chose', words.slice(0, 2).map(empty))?.kind).toBe('stopped');
  });
});
