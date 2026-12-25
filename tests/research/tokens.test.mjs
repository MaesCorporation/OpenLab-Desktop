// What a study sends to its models: the same beginning from one call to the next, only what is useful, the light model for
// the simple work, and a small team whose report is read again all the same. Read on the requests really sent.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, serve, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

const whole = (r) => r.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((b) => b.text).join(''))).join('\n\n');
const whoOf = (r) => /Tu es ([^,]+), membre/.exec(whole(r))?.[1] || '';
const askedOf = (r) => whole(r).split('# Ce qu’on te demande').at(-1);
const PAGE = 'En 2025, 42 % des commerces de la région ont un site internet. Les ventes en ligne des commerces progressent chaque année.';
const reply = (r) => {
  const asked = askedOf(r);
  if (/recherches web courtes/.test(asked)) return 'commerces site internet région';
  if (/Compare chaque phrase/.test(asked)) return [...asked.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
  if (/^\d+\. .*\n {3}Source/m.test(asked)) return [...asked.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
  if (whoOf(r) === 'Finance') return 'Le budget moyen reste inconnu [S2].';
  return '42 % des commerces de la région ont un site internet [S1]. Les ventes en ligne des commerces progressent [S1].';
};

async function boot({ answer = reply, results = 3, options = {} } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(answer);
  let n = 0;
  const srv = await startWithModel(model, {
    researchOptions: {
      search: async () => ({
        results: Array.from({ length: results }, () => ({
          title: `Page ${++n}`,
          url: `https://site-${n}.example/`,
          snippet: `Un extrait ${n} sur les commerces.`,
        })),
      }),
      read: async (url) => ({ title: '', text: `${PAGE} ${url} ${'Suite du texte de la page. '.repeat(60)}` }),
      breath: 1,
      ...options,
    },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const make = async (p = {}) =>
    (
      await srv.api('POST', '/api/research', {
        question: 'Où en sont les commerces de la région avec leur site internet ?',
        team: ['researcher', 'writer'].map((role) => ({ role })),
        level: 'quick',
        ...p,
      })
    ).study.id;
  const get = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const lead = async (p) => {
    const id = await make(p);
    await until(async () => (await get(id)).status === 'done', 'done', 20_000);
    return get(id);
  };
  return { srv, model, lead, get };
}
/** Everything before the role: what a provider can read again from its cache. */
const beginning = (r) => whole(r).split('# Ton rôle')[0];
const parts = (model) => model.seen.filter((r) => /Écris (?:la partie|« En bref)/.test(askedOf(r)));

describe('the beginning of the messages', () => {
  it('is the same, to the letter, for all the parts of the report; the role and the request come last', async () => {
    const { model, lead } = await boot();
    await lead();
    const all = parts(model);
    // “What is not known” of so small a team comes from the table of the questions, without a call.
    expect(all).toHaveLength(3);
    expect(new Set(all.map(beginning)).size).toBe(1);
    expect(new Set(all.map((r) => r.messages[0].content)).size).toBe(1);
    const order = ['# Sujet', '# Sources du dossier', '# Travail de l’équipe', '# Ton rôle', '# Ce qu’on te demande'].map((t) => whole(all[0]).indexOf(t));
    expect(order.every((x, i) => x > 0 && (!i || x > order[i - 1]))).toBe(true);
    // The rules are those of everyone, and name nobody as the one who speaks.
    expect(new Set(model.seen.map((r) => r.messages[0].content)).size).toBe(1);
    expect(model.seen[0].messages[0].content).not.toContain('Tu es ');
  }, 30_000);

  it('only grows during the work: what comes later is added at its end', async () => {
    const { srv, model, lead } = await boot();
    const s = await lead({ team: ['researcher', 'analyst', 'critic', 'writer'].map((role) => ({ role })) });
    const work = model.seen.filter((r) => ['Analyste', 'Contradicteur'].includes(whoOf(r)) && beginning(r).includes('# Travail'));
    expect(work.length).toBeGreaterThan(1);
    const file = (r) => r.messages.at(-1).content.split('# Ton rôle')[0].trimEnd();
    for (let i = 1; i < work.length; i++) expect(file(work[i]).startsWith(file(work[i - 1]))).toBe(true);
    expect(file(work.at(-1)).length).toBeGreaterThan(file(work[0]).length);
    const { research } = srv;
    const before = research._notes(s.id, '', 24_000);
    research._event(s.id, 'note', { author: 'analyst', body: 'Une note de plus.' });
    expect(research._notes(s.id, '', 24_000).startsWith(before)).toBe(true);
    // The same for the sources: those already there keep their place and their words.
    const found = (n) =>
      Array.from({ length: n }, (_, i) => ({ n: i + 1, kind: 'web', title: `T${i}`, url: `https://t${i}.example/`, content: '', snippet: 'Des commerces.' }));
    const shown = (n) => research._shown('x', found(n), 8, 'commerces', '', null).map((x) => x.n);
    expect(shown(3)).toEqual([1, 2, 3]);
    expect(shown(6)).toEqual([1, 2, 3, 4, 5, 6]);
    const full = shown(12);
    expect(full).toHaveLength(8);
    expect(full.filter((x) => x > 6).length).toBeGreaterThanOrEqual(4);
    expect(shown(12)).toEqual(full);
  }, 30_000);

  it('notes that no longer fit are shortened at once, and stay the same for a while', async () => {
    const { srv, lead } = await boot();
    const s = await lead();
    const { research } = srv;
    for (let i = 0; i < 12; i++) research._event(s.id, 'note', { author: 'researcher', body: `Note ${i} : ${'des mots sur le sujet '.repeat(40)}` });
    const seen = [];
    for (let i = 12; i < 18; i++) {
      research._event(s.id, 'note', { author: 'researcher', body: `Note ${i} : courte.` });
      seen.push(research._notes(s.id, '', 5000));
    }
    expect(seen.every((t) => t.length <= 5000 && /Note \d+ : courte\.$/.test(t))).toBe(true);
    expect(seen.slice(1).filter((t, i) => t.startsWith(seen[i])).length).toBeGreaterThanOrEqual(4);
  }, 30_000);
});

describe('only what is useful', () => {
  it('a page that was read is never pushed out by lines of a search engine, and a part has the sources it uses', async () => {
    const { model, lead } = await boot({ results: 5 });
    const s = await lead({ level: 'balanced', team: ['researcher', 'finance', 'writer'].map((role) => ({ role })) });
    const read = s.sources.filter((x) => x.was_read).map((x) => x.n);
    const summary = model.seen.find((r) => /Réponds aux questions numérotées/.test(askedOf(r)));
    for (const n of read.filter((x) => x <= 5)) expect(beginning(summary)).toContain(`[S${n}] Page`);
    const [finance, ...others] = parts(model);
    expect(askedOf(finance)).toContain('« Finance »');
    // Its own work and its own source; the others: those that somebody used.
    expect(beginning(finance)).toContain('Le budget moyen reste inconnu');
    expect(beginning(finance)).not.toContain('42 % des commerces de la région ont un site internet [S1]');
    expect([...beginning(finance).matchAll(/^\[S(\d+)\] Page/gm)].map((m) => m[1])).toEqual(['2']);
    expect(new Set(others.map(beginning)).size).toBe(1);
    expect([...beginning(others[0]).matchAll(/^\[S(\d+)\] Page/gm)].map((m) => m[1])).toEqual(['1', '2']);
  }, 30_000);

  it('two agents, one of them made by the user: the same rules and the same file, their own words only at the end', async () => {
    const { srv, model, lead } = await boot({ results: 2 });
    const { agent } = await srv.api('POST', '/api/proactive/agents', { name: 'Jardinier', mission: 'Connaître mon quartier.', tools: ['none'] });
    await lead({ team: [{ role: 'researcher' }, { role: 'finance' }, { agent_id: agent.id }, { role: 'writer' }] });
    const asked = (name) => model.seen.find((r) => whoOf(r) === name && /rends une note courte/.test(askedOf(r)));
    const [one, two] = [asked('Finance'), asked('Jardinier')];
    const rules = (r) => r.messages.find((m) => m.role === 'system').content;
    expect(rules(two)).toBe(rules(one));
    expect(whole(two)).toContain('Connaître mon quartier.');
    // Up to the end of the sources that both have read; the notes of the first one come after them.
    const file = (r) => whole(r).split(/# (?:Travail de l’équipe|Ton rôle)/)[0];
    expect(file(two).startsWith(file(one).trimEnd())).toBe(true);
    expect(file(one)).toMatch(/\[S1\] Page/);
    const said = two.messages.at(-1).content;
    expect(said.indexOf('Connaître mon quartier.')).toBeGreaterThan(said.indexOf('# Ton rôle'));
  }, 30_000);

  it('the searches ask for the least thinking, without the sources nor a tool', async () => {
    const { srv, lead } = await boot();
    const spy = vi.spyOn(srv.research.router, 'streamChat');
    await lead();
    const [asked] = spy.mock.calls.find(([p]) => /recherches web courtes/.test(p.messages[0].content));
    expect(asked).toMatchObject({ reasoningEffort: 'least', tools: [], maxTokens: 1000 });
    expect(asked.messages[0].content).not.toContain('# Sources du dossier');
  }, 30_000);
});

describe('two models', () => {
  it('the light one searches and sums up, the other writes; alone, one does it all', async () => {
    const { model, lead } = await boot();
    const s = await lead({ use: { web: true, light: 'fake:light' }, team: ['researcher', 'finance', 'writer'].map((role) => ({ role })) });
    const by = (re) => [...new Set(model.seen.filter((r) => re.test(askedOf(r))).map((r) => r.model))];
    expect(by(/recherches web courtes/)).toEqual(['light']);
    expect(by(/Réponds aux questions numérotées/)).toEqual(['light']);
    expect(by(/rends une note courte/)).toEqual(['m']);
    expect(by(/Écris/)).toEqual(expect.arrayContaining(['m']));
    expect([...new Set(parts(model).map((r) => r.model))]).toEqual(['m']);
    expect(s.use.light).toBe('fake:light');
    model.seen.length = 0;
    const one = await lead();
    expect(one.use).not.toHaveProperty('light');
    expect([...new Set(model.seen.map((r) => r.model))]).toEqual(['m']);
  }, 30_000);
});

describe('a small team', () => {
  it('has its report read again by the model that writes, in the role of the checker, when the study asks for it', async () => {
    const { model, lead } = await boot();
    const s = await lead({ use: { web: true, check: true } });
    const reviews = model.seen.filter((r) => /Compare chaque phrase/.test(askedOf(r)));
    expect(reviews.length).toBeGreaterThan(0);
    expect(reviews.every((r) => whoOf(r) === 'Juge' && !r.tools?.length)).toBe(true);
    expect(s.report.checks.filter((c) => c.verdict === 'confirmed').length).toBeGreaterThan(0);
    // Before that, no model compares the claims: the code finds the words and the figures.
    expect(model.seen.some((r) => /dis si le texte de sa source la confirme/.test(askedOf(r)))).toBe(false);
    expect(s.report.claims.map((c) => c.status)).toEqual(['verified', 'verified']);
    expect(s.team.map((m) => m.key)).toEqual(['researcher', 'writer']);
    expect(s.markdown).not.toContain('contrôlées que par OpenLab');
  }, 30_000);
});

describe('the mark of the cache, in the request itself', () => {
  const EPHEMERAL = { type: 'ephemeral' };
  /** A provider that writes down what it receives. */
  async function provider(type) {
    const seen = [];
    const server = await serve((req, res) => {
      let data = '';
      req.on('data', (d) => (data += d));
      req.on('end', () => {
        if (data) seen.push(JSON.parse(data));
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(
          type === 'anthropic'
            ? 'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"cache_read_input_tokens":90}}}\n\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ok"}}\n\ndata: {"type":"message_delta","delta":{},"usage":{"output_tokens":2}}\n\n'
            : 'data: {"choices":[{"delta":{"content":"ok"}}],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\ndata: [DONE]\n\n'
        );
      });
    });
    open.push(() => (server.closeAllConnections(), new Promise((r) => server.close(r))));
    const { srv } = await boot();
    const base_url = `http://127.0.0.1:${server.address().port}/v1`;
    await srv.api('POST', '/api/providers', { id: 'p', name: 'P', type, base_url, enabled: true, api_key: ['test', 'value'].join('-'), config: {} });
    const ask = async (model, more = {}) => {
      const out = await srv.research.router.streamChat({
        conversationId: '',
        systemPrompt: 'RULES',
        messages: [{ role: 'user', content: 'SOURCES|NOTES|TASK', stable: [8, 14] }],
        fullModelId: `p:${model}`,
        maxTokens: 50,
        interactive: false,
        stableSystem: true,
        ...more,
      });
      return { body: seen.filter((b) => b.messages).at(-1), out };
    };
    return ask;
  }
  const blocks = [
    { type: 'text', text: 'SOURCES|', cache_control: EPHEMERAL },
    { type: 'text', text: 'NOTES|', cache_control: EPHEMERAL },
    { type: 'text', text: 'TASK' },
  ];

  it('Anthropic: at the end of the rules, of the sources and of the notes, never on the request', async () => {
    const ask = await provider('anthropic');
    const { body, out } = await ask('some-model');
    expect(body.system).toEqual([{ type: 'text', text: 'RULES', cache_control: EPHEMERAL }]);
    expect(body.messages).toEqual([{ role: 'user', content: blocks }]);
    expect(out.usage).toMatchObject({ input: 10, cacheRead: 90 });
    // Anything else than a study is sent as it was.
    const plain = await ask('some-model', { stableSystem: false, messages: [{ role: 'user', content: 'Bonjour' }] });
    expect(plain.body.system).toBe('RULES');
    expect(plain.body.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Bonjour' }] }]);
  }, 30_000);

  it('OpenRouter: for the models that need it, and no other', async () => {
    const ask = await provider('openrouter');
    const { body } = await ask('anthropic/some-model');
    expect(body.messages).toEqual([
      { role: 'system', content: [{ type: 'text', text: 'RULES', cache_control: EPHEMERAL }] },
      { role: 'user', content: blocks },
    ]);
    const other = await ask('openai/some-model');
    expect(other.body.messages).toEqual([
      { role: 'system', content: 'RULES' },
      { role: 'user', content: 'SOURCES|NOTES|TASK' },
    ]);
    expect(JSON.stringify(other.body)).not.toMatch(/cache_control|stable/);
  }, 30_000);
});
