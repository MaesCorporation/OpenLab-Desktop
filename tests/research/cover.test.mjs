// What is answered is decided by the code, from the passages of the sources; and only what is not is searched again.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';
import { asksIn, coverageOf, documentGaps, openText, passagesText, plainAsks, searchesFor, siteOf, stopOf } from '../../server/research/cover.mjs';

const now = new Date('2026-06-01');
const page = (n, url, content, more = {}) => ({ n, kind: 'web', title: `Page ${n}`, url, content, snippet: '', ...more });
const ASKS = [
  { q: 'Quelle part des logements de la ville est chauffée au gaz en 2024 ?', searches: ['logements chauffés gaz ville 2024'] },
  { q: 'Quelle part des logements de la ville est chauffée au bois en 2024 ?', searches: ['logements chauffés bois ville 2024'] },
];
const GAS = 'En 2024, 41 % des logements de la ville sont chauffés au gaz.';
const state = (sources, asks = ASKS, o = {}) => coverageOf(asks, sources, { now, ...o });

describe('the table, by the code alone', () => {
  it('two independent sites, or one official, with the exact passage', () => {
    expect(state([]).map((a) => a.state)).toEqual(['none', 'none']);
    const [gas, wood] = state([page(1, 'https://a.example/x', GAS)]);
    expect(gas).toMatchObject({ state: 'partial', cites: [1], said: [{ n: 1, text: GAS }] });
    // Its neighbour is not answered by a sentence on something else.
    expect(wood.state).toBe('none');
    const other = 'Selon la mairie, le gaz chauffe 41 % des logements de la ville en 2024, loin devant les autres énergies du territoire.';
    expect(state([page(1, 'https://a.example/x', GAS), page(2, 'https://b.example/y', other)])[0]).toMatchObject({ state: 'covered', cites: [1, 2] });
    // The same site twice, or the same words on two sites, is one witness.
    expect(state([page(1, 'https://a.example/x', GAS), page(2, 'https://www.a.example/y', other)])[0].state).toBe('partial');
    expect(state([page(1, 'https://a.example/x', GAS), page(2, 'https://b.example/y', GAS)])[0].state).toBe('partial');
    expect(state([page(1, 'https://stats.gouv.fr/x', GAS)])[0]).toMatchObject({ state: 'covered', why: 'une source officielle' });
  });

  it('an extract that was not read, an old page, another year or a growth do not answer', () => {
    expect(state([{ ...page(1, 'https://stats.gouv.fr/x', ''), snippet: GAS }])[0]).toMatchObject({
      state: 'partial',
      why: expect.stringContaining('non lue'),
    });
    const ask = [{ q: 'Quelle part des logements de la ville est chauffée au gaz ?' }];
    expect(state([page(1, 'https://stats.gouv.fr/x', GAS.replace('En 2024, ', ''), { published: '2012-01-01' })], ask)[0]).toMatchObject({
      state: 'partial',
      why: 'source ancienne (2012)',
    });
    expect(state([page(1, 'https://stats.gouv.fr/x', GAS.replace('2024', '2019'))])[0].state).toBe('none');
    expect(state([page(1, 'https://stats.gouv.fr/x', 'En 2024, le chauffage au gaz des logements de la ville a progressé de 13,0 %.')])[0].state).toBe('none');
  });

  it('an official page that hardly speaks of it is not a witness beside a passage that says it', () => {
    const aside = 'En 2024, 84 % des prélèvements d’eau de la ville vont aux centrales au gaz.';
    const [gas] = state([page(1, 'https://stats.gouv.fr/x', aside), page(2, 'https://b.example/y', GAS)]);
    expect(gas).toMatchObject({ state: 'partial', why: 'une seule source' });
    expect(gas.said[0]).toEqual({ n: 2, text: GAS });
  });

  it('figures that do not agree are said, not chosen', () => {
    const [gas] = state([page(1, 'https://a.example/x', GAS), page(2, 'https://b.example/y', GAS.replace('41', '58'))]);
    expect(gas).toMatchObject({ state: 'disputed', cites: [1, 2] });
  });

  it('the words of a search in another language count', () => {
    const asks = [{ q: 'Quels effets sur le stress des salariés ?', searches: ['effets stress salariés', 'four day week employees stress burnout'] }];
    const text = 'During the four-day week trial, 39% of employees were less stressed and 71% had reduced levels of burnout.';
    expect(
      state(
        [
          page(1, 'https://uni.ac.uk/x', text),
          page(2, 'https://news.example/y', `The trial of a four day week: employees report less stress. ${text.slice(40)}`),
        ],
        asks
      )[0].cites
    ).toContain(1);
  });

  it('documents alone: they are the reference, each year is asked for, and what they do not agree on is told', () => {
    const doc = (n, title, content) => ({ n, kind: 'document', title, url: '', content, snippet: '', found_by: 'user' });
    const docs = [
      doc(1, 'bilan-2024.md', '# Club : bilan 2024\n\n- Entrées : 10 400\n- Inscrits au 31 décembre : 812, dont 265 de moins de 18 ans'),
      doc(2, 'bilan-2025.md', '# Club : bilan 2025\n\n- Entrées : 12 480\n- Inscrits au 31 décembre : 846'),
      doc(3, 'reunion.md', '# Réunion de janvier 2026\n\nLe bureau se félicite des « 12 840 entrées » de 2025.'),
    ];
    const asks = plainAsks('Comment les entrées ont-elles évolué entre 2024 et 2025, et combien d’inscrits avaient moins de 18 ans chaque année ?', 4);
    expect(asks).toMatchObject([
      { q: expect.stringContaining('entrées') },
      { q: 'Combien d’inscrits avaient moins de 18 ans chaque année ?', years: ['2024', '2025'] },
    ]);
    const [entries, young] = state(docs, asks, { own: true });
    expect(entries.state).toBe('covered');
    expect(young).toMatchObject({ state: 'partial', why: 'rien pour 2025', cites: [1] });
    const gaps = documentGaps(docs);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ a: { n: 2, text: 'Entrées : 12 480' }, b: { n: 3 } });
    expect(documentGaps([docs[1], doc(3, 'reunion.md', 'Près de 12 500 entrées en 2025.')])).toEqual([]); // rounded
    expect(openText({ asks: [{ ...asks[1], ...young, searches: [] }], gaps })).toMatch(/rien pour 2025 \[S1\][^]*12 840 entrées/);
  });

  it('reads what a model proposes, and does without it', () => {
    expect(asksIn('1. Combien de sites ? | nombre sites région\nDes mots seuls\n- Quel prix ? : \n@Analyste : non', 4)).toEqual({
      asks: [{ q: 'Combien de sites ?', searches: ['nombre sites région'] }],
      searches: ['nombre sites région', 'Des mots seuls'],
    });
    // The words of the user, when they already hold several questions; a small model that drifts is not followed.
    expect(plainAsks('Vélo ou bus pour aller au travail en ville : avantages, limites et coûts ?', 4).map((a) => a.q)).toEqual([
      'Avantages : Vélo ou bus pour aller au travail en ville ?',
      'Limites : Vélo ou bus pour aller au travail en ville ?',
      'Coûts : Vélo ou bus pour aller au travail en ville ?',
    ]);
    expect(asksIn('Quel prix pour les avions ? | prix avions\nQuel coût du vélo en ville ? | recherche "coût vélo ville"', 4, 'Le vélo en ville')).toEqual({
      asks: [{ q: 'Quel coût du vélo en ville ?', searches: ['coût vélo ville'] }],
      searches: ['coût vélo ville'],
    });
    expect(searchesFor('2. | prix du bus\nrien', [{ q: 'a' }, { q: 'b' }])).toEqual([{ ask: { q: 'b' }, q: 'prix du bus' }]);
    expect(plainAsks('Le compost en ville', 3)).toEqual([{ q: 'Le compost en ville', searches: [] }]);
    expect(siteOf({ url: 'https://www.stats.energie.gouv.fr/a' })).toBe('energie.gouv.fr');
    expect(siteOf({ url: 'https://fr.a.org/x' })).toBe('a.org');
  });

  it('takes out a year that the subject does not give, and keeps the one it gives', () => {
    const [a] = asksIn('Quelle est la population de Lille en 2024 ? | population Lille 2024', 3, 'Quelle est la population de Lille ?').asks;
    expect(a.q).toBe('Quelle est la population de Lille ?');
    const [b] = asksIn('Combien de naissances en France en 2023 ? | naissances 2023', 3, 'Combien de naissances en France en 2023 ?').asks;
    expect(b.q).toBe('Combien de naissances en France en 2023 ?');
    const [c] = asksIn('Quel PC en 2000 euros ? | pc ia', 3, 'Quel PC pour une IA avec 2 000 euros ?').asks;
    expect(c.q).toContain('2000 euros');
  });

  it('stops when all is answered, when nothing new comes, or at its rounds', () => {
    const open = [{ state: 'partial' }];
    expect(stopOf({ asks: [{ state: 'covered' }], round: 1, rounds: 3, idle: 0 })).toBe('covered');
    expect(stopOf({ asks: open, round: 1, rounds: 3, idle: 0 })).toBe('');
    expect(stopOf({ asks: open, round: 2, rounds: 3, idle: 2 })).toBe('idle');
    expect(stopOf({ asks: open, round: 3, rounds: 3, idle: 0 })).toBe('rounds');
  });

  it('gives the writer the passages, within the room there is', () => {
    const asks = ASKS.map((a, i) => ({ ...a, ...state([page(1, 'https://stats.gouv.fr/x', GAS)])[i] }));
    const text = passagesText(asks, 1000);
    expect(text).toContain(`[S1] ${GAS}`);
    expect(text).toContain('2. Quelle part des logements de la ville est chauffée au bois en 2024 ? (sans réponse)');
  });
});

describe('a study searches until it has its answers', () => {
  const open = [];
  afterEach(async () => {
    for (const close of open.splice(0)) await close();
    vi.restoreAllMocks();
  });
  const WOOD = 'En 2024, 9 % des logements de la ville sont chauffés au bois.';
  const PAGES = {
    'https://stats.gouv.fr/gaz': GAS,
    'https://stats.gouv.fr/bois': WOOD,
    'https://blog.example/bois': 'Le bois se vend en bûches, en granulés ou en plaquettes.',
  };
  async function boot({ results, over = () => undefined, team = ['researcher', 'writer'], options = {} } = {}) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const asked = [];
    const searched = [];
    const model = await fakeModel(async (r) => {
      const a = String(r.messages.at(-1).content).split('# Ce qu’on te demande').at(-1);
      asked.push({ a, all: r.messages.at(-1).content });
      const custom = await over(a);
      if (custom !== undefined) return custom;
      if (/la question \? \| les mots à chercher/.test(a)) return ASKS.map((x) => `${x.q} | ${x.searches[0]}`).join('\n');
      if (/pas encore de réponse sûre/.test(a)) return '1 | part du bois chauffage logements\n1 | wood heating share homes [S1]';
      return '41 % des logements de la ville sont chauffés au gaz en 2024 [S1].';
    });
    const srv = await startWithModel(model, {
      researchOptions: {
        search: async (q) => (searched.push(q), { results: results(q).map((url) => ({ title: 'Chauffage', url, snippet: '' })) }),
        read: async (url) => ({ title: '', text: PAGES[url] ? `${PAGES[url]}\n\n${'Suite de la page, sans rapport. '.repeat(12)}` : '' }),
        ...options,
      },
    });
    open.push(
      () => srv.stop().catch(() => {}),
      () => model.close()
    );
    const make = async (p = {}) => {
      const out = await srv.api('POST', '/api/research', {
        question: 'Comment les logements de la ville sont-ils chauffés en 2024 ?',
        level: 'balanced',
        team: team.map((role) => ({ role })),
        ...p,
      });
      if (out.error) throw new Error(out.error);
      return out.study.id;
    };
    const get = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
    const done = async (id) => {
      await until(async () => (await get(id)).status === 'done', 'done', 20_000);
      return get(id);
    };
    return { srv, api: srv.api, asked, searched, make, get, done };
  }
  const words = (list, re) => list.filter((x) => re.test(x.a));

  it('all is answered in the first round: no other one, and no more call than before', async () => {
    const { asked, searched, make, done } = await boot({ results: (q) => [/bois/.test(q) ? 'https://stats.gouv.fr/bois' : 'https://stats.gouv.fr/gaz'] });
    const s = await done(await make());
    expect(s.report.coverage.asks.map((a) => a.state)).toEqual(['covered', 'covered']);
    expect(s.report.coverage.rounds).toEqual({ all: 1 });
    expect(searched).toHaveLength(2);
    expect(words(asked, /recherches? web courtes/)).toHaveLength(1);
    // Who sums up has each question with its exact passage.
    const note = words(asked, /Réponds aux questions numérotées/)[0].all;
    expect(note).toContain(`[S1] ${GAS}`);
    expect(s.markdown).not.toContain('Questions encore ouvertes');
  });

  it('only what is open is searched again, with other words and no number of the file; the first answer is there before', async () => {
    let first;
    const box = await boot({
      results: (q) => (/gaz/.test(q) ? ['https://stats.gouv.fr/gaz'] : /part du bois/.test(q) ? ['https://stats.gouv.fr/bois'] : ['https://blog.example/bois']),
      over: (a) => {
        if (/pas encore de réponse sûre/.test(a)) first = box.srv.research._row(box.id).report.coverage;
      },
    });
    box.id = await box.make();
    const s = await box.done(box.id);
    // At the end of round one, before any part of the report: a passage and its source.
    expect(first.asks[0]).toMatchObject({ state: 'covered', said: [{ n: 1, text: expect.stringContaining(GAS) }] });
    expect(first.asks[1].state).toBe('none');
    const again = words(box.asked, /pas encore de réponse sûre/);
    expect(again).toHaveLength(1);
    expect(again[0].a).not.toContain('au gaz');
    expect(box.searched.slice(2)).toEqual(['part du bois chauffage logements', 'wood heating share homes']);
    expect(s.report.coverage).toMatchObject({
      rounds: { all: 2 },
      asks: [{ state: 'covered' }, { state: 'covered', searches: expect.arrayContaining(['wood heating share homes']) }],
    });
    expect(s.events.filter((e) => e.kind === 'status').map((e) => e.body)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Tour de recherche 1 : 1 question\(s\) sur 2[^]*OpenLab cherche encore : [^]*bois/),
        expect.stringMatching(/^Tour de recherche 2 : 2 question/),
      ])
    );
    // A model believes it is still the year it was trained: each call that writes searches is told which one it is.
    const calls = words(box.asked, /recherches? web courtes/);
    expect(calls).toHaveLength(2);
    for (const { a } of calls) expect(a).toContain(`Nous sommes en ${new Date().getFullYear()} : n’ajoute aucune année`);
  });

  it('with a model online a few searches go at once, with a local one they take turns', async () => {
    for (const [local, most] of [
      [true, 1],
      [false, 2],
    ]) {
      let now = 0;
      let top = 0;
      const search = async (q) => {
        top = Math.max(top, ++now);
        await new Promise((r) => setTimeout(r, 30));
        now--;
        return { results: [{ title: 'Chauffage', url: /bois/.test(q) ? 'https://stats.gouv.fr/bois' : 'https://stats.gouv.fr/gaz', snippet: '' }] };
      };
      const { make, done } = await boot({ options: { search, isLocal: () => local } });
      const s = await done(await make());
      expect(top).toBe(most);
      // The sources keep the order of the questions, whichever answered first.
      expect(s.sources.map((x) => x.url)).toEqual(['https://stats.gouv.fr/gaz', 'https://stats.gouv.fr/bois']);
    }
  });

  it('quick makes one round; what stays open is said with the searches that were made', async () => {
    const { asked, make, done } = await boot({ results: (q) => (/gaz/.test(q) ? ['https://stats.gouv.fr/gaz'] : []) });
    const s = await done(await make({ level: 'quick' }));
    expect(words(asked, /pas encore de réponse sûre/)).toHaveLength(0);
    expect(s.markdown).toMatch(
      /Questions encore ouvertes[^]*au bois en 2024 \? Aucun passage exact retrouvé dans les sources\. Cherché : «\slogements chauffés bois ville 2024\s»/
    );
  });

  it('two rounds that bring nothing new are the end, whatever the level', async () => {
    const { searched, make, done } = await boot({ results: (q) => (/gaz/.test(q) ? ['https://stats.gouv.fr/gaz'] : []) });
    const s = await done(await make({ level: 'deep' }));
    expect(s.report.coverage.rounds.all).toBe(3);
    expect(new Set(searched).size).toBe(searched.length);
    expect(s.events.some((e) => /rien apporté de nouveau/.test(e.body))).toBe(true);
  });

  it('an instruction always gets its answer: applied, or refused with the reason', async () => {
    let hold = null;
    const { api, make, get, done } = await boot({
      results: () => ['https://stats.gouv.fr/gaz'],
      over: async (a) => {
        if (/L’utilisateur te demande/.test(a)) {
          expect(a).toContain('dis d’abord en une phrase si tu l’appliques');
          return 'J’applique la consigne : 41 % au gaz [S1].';
        }
        if (/Réponds aux questions numérotées/.test(a) && hold) await hold;
        return undefined;
      },
    });
    const id = await make({ level: 'quick' });
    await done(id);
    await api('POST', `/api/research/${id}/say`, { text: 'Cherche aussi le chauffage au gaz des écoles.' });
    await api('POST', `/api/research/${id}/start`, {});
    await until(async () => (await get(id)).events.some((e) => e.kind === 'answer' && /J’applique/.test(e.body)), 'applied', 20_000);
    // Stopped before its turn: told, with the reason.
    let free;
    hold = new Promise((resolve) => (free = resolve));
    const other = await make({ level: 'quick' });
    await until(async () => (await get(other)).report.coverage, 'the first round');
    await api('POST', `/api/research/${other}/say`, { text: 'Cherche aussi les écoles.' });
    const stopped = api('POST', `/api/research/${other}/stop`, {});
    free();
    await stopped;
    const told = (await get(other)).events.filter((e) => e.data.refused);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      kind: 'answer',
      target: 'user',
      body: expect.stringMatching(/^Consigne non appliquée : « Cherche aussi les écoles\. » Raison : .+/),
    });
  });
});
