// The report read again, sentence by sentence, against its sources. The model of these tests answers what it is told
// to: they prove the mechanism, not the judgement of a real model.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageMarkdown } from '../../src/components/MessageMarkdown.tsx';
import { SENTENCES, sentenceParts } from '../../src/components/studies/Passage.tsx';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { firstPass, verdictsIn } from '../../server/research/review.mjs';
import { langOf, mapSentences, readings, seal } from '../../server/research/text.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
  setServerLang('fr');
});

const FRENCH = {
  title: 'Entreprises',
  url: 'https://insee.exemple/tpe',
  text: `${'Présentation générale du document. '.repeat(30)}En 2025, 42 % des petites entreprises de la région ont un site internet. Seules 18 % des petites entreprises vendent en ligne. Le nombre de boutiques physiques augmente dans les centres anciens. ${'Suite du texte de la page. '.repeat(30)}`,
};
const ENGLISH = {
  title: 'Survey',
  url: 'https://survey.example/shops',
  text: `${'General introduction to the survey and its method. '.repeat(20)}The average shop spends 1,500 euros on its website, and most of the owners are satisfied with it. ${'More about the method of the survey. '.repeat(20)}`,
};
const TRUE_FR = '42 % des petites entreprises de la région ont un site internet [S1].';
const TRUE_EN = 'Une boutique dépense en moyenne 1 500 euros pour son site [S2].';
const CONTRARY = 'Le nombre de boutiques physiques diminue dans les centres anciens [S1].';
const WRONG_MEANING = '42 % des petites entreprises de la région vendent en ligne [S1].';
const NOTHING = 'Les commerçants sont tous convaincus par internet.';
const INVENTED = '67 % des petites entreprises de la région ont un site internet [S1].';

const bare = (s) => s.replace(/ \[S\d\]/, '');
/** What a careful reader would answer. */
const JUDGE = [
  [TRUE_FR, 'OUI'],
  [TRUE_EN, 'OUI'],
  [CONTRARY, 'NON'],
  [WRONG_MEANING, 'NON'],
  [INVENTED, 'OUI'], // wrong on purpose: the code has the last word on figures
].map(([s, said]) => [bare(s), said]);

const whoOf = (r) => /(?:Tu es|You are) ([^,]+),/.exec(r.messages.map((m) => m.content).join('\n'))?.[1] || '';
const askedOf = (r) =>
  String(r.messages.at(-1).content)
    .split(/# (?:Ce qu’on te demande|What you are asked)/)
    .at(-1);
const isReview = (r) => /Compare chaque phrase|Compare each sentence/.test(askedOf(r));
const linesOf = (r) => [...askedOf(r).matchAll(/^(\d+)\. (.*)$/gm)].map((m) => [m[1], m[2]]);
const judge = (r) =>
  linesOf(r)
    .map(([n, s]) => `${n} : ${JUDGE.find(([x]) => x === s)?.[1] || 'OUI'}`)
    .join('\n');

/** A study led to its end: `facts` and `brief` are what the writer writes, `review` how the checker answers. */
async function lead({ facts = '', brief = 'Voici la réponse.', review = judge, pages = [FRENCH, ENGLISH], team, p = {}, options = {}, lang = 'fr' }) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel((r, n, res) => {
    const asked = askedOf(r);
    if (isReview(r)) return review(r, n, res);
    if (/recherches web courtes|short web searches/.test(asked)) return 'petites entreprises site internet';
    if (/En bref|In short/.test(asked)) return typeof brief === 'function' ? brief() : brief;
    if (/Ce qui est établi|What is established/.test(asked)) return typeof facts === 'function' ? facts() : facts;
    return whoOf(r) === 'Vérificateur' ? '' : 'Rien de plus.';
  });
  const srv = await startWithModel(model, {
    researchOptions: {
      search: async () => ({ results: pages.map((x) => ({ title: x.title, url: x.url, snippet: 'extrait' })) }),
      read: async (url) => pages.find((x) => x.url === url),
      breath: 1,
      ...options,
    },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  setServerLang(lang);
  const { study } = await srv.api('POST', '/api/research', {
    question: 'Où en sont les petites entreprises avec internet ?',
    team: (team || ['researcher', 'checker', 'writer']).map((role) => ({ role })),
    level: 'quick',
    ...p,
  });
  const get = async () => (await srv.api('GET', `/api/research/${study.id}`)).study;
  const done = async (status = 'done') => {
    await until(async () => (await get()).status === status, status, 20_000);
    return get();
  };
  return { srv, model, id: study.id, get, done, reviews: () => model.seen.filter(isReview) };
}
const part = (s, title) => s.markdown.split(`## ${title}\n`)[1]?.split('\n## ')[0] || '';
const verdictOf = (s, x) => s.report.checks.find((c) => c.text === bare(x));

describe('what is established', () => {
  it('keeps what its source says, in French or in English, and takes out the rest', async () => {
    const { done } = await lead({ facts: [TRUE_FR, TRUE_EN, CONTRARY, WRONG_MEANING, NOTHING, INVENTED].map((l) => `- ${l}`).join('\n') });
    const s = await done();
    const facts = part(s, 'Ce qui est établi');
    // 1 and 2: right, with a source in French, then in English.
    expect(facts).toContain('42 % des petites entreprises de la région ont un site internet [[1]]');
    expect(facts).toContain('1 500 euros pour son site [[2]]');
    expect(facts).not.toContain('non vérifié');
    // 3 to 6: the contrary, the right figure with another meaning, neither source nor figure, an invented figure.
    for (const wrong of ['diminue', 'vendent en ligne', 'convaincus', '67 %']) expect(facts).not.toContain(wrong);
    expect(facts.trim().split('\n')).toHaveLength(2);

    expect(part(s, 'Estimations et avis')).toContain(`Écrit sans source, à prendre comme un avis :\n\n- ${NOTHING}`);
    const unknown = part(s, 'Ce qu’on ne sait pas');
    expect(unknown).toMatch(/Retiré du rapport, la source dit autre chose : « Le nombre de boutiques physiques diminue/);
    expect(unknown).toMatch(/Retiré du rapport, la source dit autre chose : « 42 % des petites entreprises de la région vendent en ligne/);
    expect(unknown).toMatch(/Non confirmé par la source citée : « 67 %/);
    // Said once, as taken out: nowhere else in the report.
    expect(s.markdown.match(/diminue/g)).toHaveLength(1);

    // Each sentence has its verdict, and the passage that was read, 600 characters at most.
    expect([TRUE_FR, TRUE_EN, CONTRARY, WRONG_MEANING, NOTHING, INVENTED].map((x) => verdictOf(s, x).verdict)).toEqual([
      'confirmed',
      'confirmed',
      'contradicted',
      'contradicted',
      'unverified',
      'unverified',
    ]);
    expect(verdictOf(s, TRUE_EN).read).toEqual([{ n: 2, text: expect.stringContaining('1,500 euros') }]);
    expect(s.report.checks.every((c) => c.read.every((r) => r.text.length <= 600))).toBe(true);
  }, 30_000);

  it('takes a false sentence out of the summary and of its last message too', async () => {
    const { srv, done } = await lead({ facts: TRUE_FR, brief: `${TRUE_FR} ${CONTRARY}` });
    const s = await done();
    expect(part(s, 'En bref')).toContain('42 %');
    expect(part(s, 'En bref')).not.toContain('diminue');
    expect(s.report.sections.find((x) => x.key === 'brief').body).not.toContain('diminue');
    expect(s.events.at(-1).body).not.toContain('diminue');
    // The files handed over hold the same text, without the signs of the screen.
    expect(s.markdown).not.toMatch(/[⟦⟧]/);
    expect(s.marked).toMatch(/⟦\d+⟧42 % des petites/);
    const word = s.events.at(-1).data.files.find((f) => f.name === 'rapport.docx');
    const { preview } = await srv.api('GET', `/api/files/${word.id}/preview`);
    expect(preview.html).toContain('Retiré du rapport');
    expect(preview.html).not.toMatch(/[⟦⟧]/);
    expect(s.events.at(-1).data.files.map((f) => f.name)).toContain('rapport.pdf');
  }, 30_000);
});

describe('the model that judges', () => {
  const many = Array.from({ length: 23 }, (_, i) => `- Le point numéro ${i + 100} des petites entreprises de la région est présenté [S1].`).join('\n');

  it('is asked by batches of ten, without a tool, and never twice for the same sentence', async () => {
    const { reviews, get, done, srv, id } = await lead({ facts: many, brief: `${TRUE_FR} Les petites entreprises de la région vendent peu en ligne [S1].` });
    const s = await done();
    expect(reviews().map((r) => linesOf(r).length)).toEqual([10, 10, 5]);
    expect(reviews().every((r) => !r.tools?.length)).toBe(true);
    // Counted with the other calls of the study.
    expect(s.measure.calls).toBeGreaterThan(3);
    // One more question: the facts and the summary are written again, in the same words. Nothing is judged again.
    await srv.api('POST', `/api/research/${id}/say`, { text: 'Et pour les plus petites ?' });
    await until(async () => (await get()).events.filter((e) => e.kind === 'report').length === 2, 'second report', 20_000);
    expect(reviews()).toHaveLength(3);
    const again = await done();
    expect(again.report.checks.map((c) => c.verdict)).toEqual(s.report.checks.map((c) => c.verdict));
  }, 40_000);

  it('an answer that cannot be read confirms nothing', async () => {
    const { done } = await lead({ facts: `${TRUE_FR} ${TRUE_EN}`, review: () => 'Tout me semble correct.' });
    const s = await done();
    // The words and the figure are there: found by the code, no more. In another language: not verified, and said so.
    expect(verdictOf(s, TRUE_FR)).toMatchObject({ verdict: 'found', why: '' });
    expect(verdictOf(s, TRUE_EN)).toMatchObject({ verdict: 'unverified', why: 'language' });
    expect(part(s, 'Ce qui est établi')).toMatch(/pour son site \[\[2\]\]\([^)]*\)\. \*\(non vérifié\)\*/);
    expect(s.markdown).toContain('2 phrase(s) avec une source n’ont été contrôlées que par OpenLab');
  }, 30_000);

  it('a local server that stops does not hold the report', async () => {
    const { done, reviews } = await lead({ facts: `${TRUE_FR} ${CONTRARY}`, review: () => ({ status: 500, body: '{"error":"stopped"}' }) });
    const s = await done();
    expect(s.status).toBe('done');
    expect(reviews().length).toBeLessThanOrEqual(3);
    expect(s.report.checks.some((c) => c.verdict === 'confirmed')).toBe(false);
    expect(s.events.map((e) => e.body).join('\n')).toContain('Le rapport garde le contrôle fait par OpenLab.');
    expect(part(s, 'Ce qui est établi')).toContain('42 %');
  }, 30_000);

  it('a pause during the reading keeps what was judged, and goes on from there', async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    let n = 0;
    const review = async (r) => {
      if (++n === 2) await gate;
      return judge(r);
    };
    const { srv, id, get, done, reviews } = await lead({ facts: many, review });
    await until(() => n === 2, 'second batch');
    await srv.api('POST', `/api/research/${id}/pause`, {});
    const paused = await done('paused');
    release();
    expect(paused.report.checks.filter((c) => c.said)).toHaveLength(10);
    await srv.api('POST', `/api/research/${id}/start`, {});
    const s = await done();
    expect(reviews().map((r) => linesOf(r).length)).toEqual([10, 10, 10, 3]);
    expect(s.report.checks.every((c) => c.said)).toBe(true);
    expect((await get()).markdown).not.toContain('contrôlées que par OpenLab');
  }, 40_000);

  it('stops asking when the budget is spent', async () => {
    const { srv, done, reviews } = await lead({ facts: many, p: { cap_usd: 100, start: false }, options: { isLocal: () => false } });
    const real = srv.research.router.streamChat.bind(srv.research.router);
    vi.spyOn(srv.research.router, 'streamChat').mockImplementation(async (q) => ({
      ...(await real(q)),
      cost: { costUsd: /Compare chaque phrase/.test(JSON.stringify(q.messages)) ? 100 : 0, known: true },
    }));
    const id = (await srv.api('GET', '/api/research')).studies[0].id;
    await srv.api('POST', `/api/research/${id}/start`, {});
    const s = await done();
    const [[asked]] = srv.research.router.streamChat.mock.calls.filter(([q]) => /Compare chaque phrase/.test(JSON.stringify(q.messages)));
    expect(asked).toMatchObject({ reasoningEffort: 'least', tools: [], source: 'study' });
    expect(reviews()).toHaveLength(1);
    expect(s.report.checks.filter((c) => c.said)).toHaveLength(10);
    expect(s.markdown).toContain('13 phrase(s) avec une source n’ont été contrôlées que par OpenLab');
  }, 30_000);

  it('a chosen time that ends during the reading ends the study, with the verdicts of the code', async () => {
    const { srv, id, done, reviews } = await lead({ facts: TRUE_FR, review: () => new Promise(() => {}) });
    await until(() => reviews().length === 1, 'reading');
    await srv.api('POST', `/api/research/${id}/pause`, {});
    await done('paused');
    srv.db.db.prepare('UPDATE research SET elapsed_ms = 598500, max_minutes = 10 WHERE id = ?').run(id);
    await srv.api('POST', `/api/research/${id}/start`, {});
    const s = await done();
    expect(reviews()).toHaveLength(2);
    expect(verdictOf(s, TRUE_FR).verdict).toBe('found');
    expect(s.elapsed_ms).toBeLessThan(605_000);
  }, 30_000);

  it('is not called when the team has no checker', async () => {
    const { done, reviews } = await lead({ facts: TRUE_FR, team: ['researcher', 'writer'] });
    const s = await done();
    expect(reviews()).toEqual([]);
    expect(verdictOf(s, TRUE_FR).verdict).toBe('found');
  }, 30_000);
});

it('a study in English is judged in English', async () => {
  const { done, reviews } = await lead({
    lang: 'en',
    facts: '- The average shop spends 1,500 euros on its website [S1].\n- Most of the owners are unhappy with their website [S1].',
    brief: 'Here is the answer.',
    pages: [ENGLISH],
    review: () => '1: YES\n2: NO, the owners are satisfied',
  });
  const s = await done();
  expect(askedOf(reviews()[0])).toContain('ABSENT: the passage does not speak of it.');
  expect(part(s, 'What is established').trim()).toMatch(/^- The average shop spends 1,500 euros on its website \[\[1\]\]\S+$/);
  expect(part(s, 'What is not known')).toContain('Taken out of the report, the source says otherwise: “Most of the owners are unhappy');
}, 30_000);

it('a report made before the verdicts opens as it was', async () => {
  const { srv, id, done } = await lead({ facts: TRUE_FR });
  const s = await done();
  const { checks: _, ...report } = JSON.parse(srv.db.db.prepare('SELECT report_json FROM research WHERE id = ?').get(id).report_json);
  srv.db.db.prepare('UPDATE research SET report_json = ? WHERE id = ?').run(JSON.stringify(report), id);
  const { study } = await srv.api('GET', `/api/research/${id}`);
  expect(study.marked).toBeUndefined();
  expect(part(study, 'Ce qui est établi')).toBe(part(s, 'Ce qui est établi'));
}, 30_000);

describe('what the code does alone', () => {
  const file = (content, more = {}) => ({ sources: [{ n: 1, content, snippet: '' }], known: new Set(), own: new Set(), lang: 'fr', ...more });

  it('wants the figure and the words in the same passage', () => {
    const far = `Les ventes en ligne des boutiques progressent chaque année. ${'Texte sans rapport avec la question posée. '.repeat(40)}Le taux de chômage est de 37 %.`;
    expect(firstPass('Les ventes en ligne des boutiques progressent de 37 % chaque année [S1].', file(far)).verdict).toBe('unverified');
    expect(firstPass('Les ventes en ligne des boutiques progressent chaque année [S1].', file(far)).verdict).toBe('found');
  });
  it('two sources can each hold one of the figures', () => {
    const sources = [
      { n: 1, content: 'Le loyer moyen est de 900 euros par mois.', snippet: '' },
      { n: 2, content: 'Le chauffage coûte 150 euros par mois.', snippet: '' },
    ];
    const c = firstPass('Le loyer moyen est de 900 euros et le chauffage coûte 150 euros [S1, S2].', file('', { sources }));
    expect([c.verdict, c.read.map((r) => r.n).sort()]).toEqual(['found', [1, 2]]);
  });
  it('a source that does not exist, or that nobody could read, proves nothing', () => {
    expect(firstPass('Le loyer est de 900 euros [S7].', file('x'))).toMatchObject({ verdict: 'unverified', why: 'none' });
    expect(firstPass('Le loyer est de 900 euros [S1].', file(''))).toMatchObject({ verdict: 'unverified', why: 'unread' });
  });
  it('a figure worked out by a program needs no source; one of the user given back proves nothing', () => {
    const own = new Set([300]);
    const known = new Set([300, 513.1]);
    expect(firstPass('Le mois 12 atteint 513,10 euros.', file('', { own, known }), true)).toMatchObject({ verdict: 'found', why: 'computed' });
    expect(firstPass('La vente commence à 300 euros.', file('', { own, known }), true)).toMatchObject({ verdict: 'unverified', why: 'none' });
    expect(firstPass('La vente commence à 300 euros [S1].', file('Rien de tel ici.', { own, known }))).toMatchObject({ verdict: 'unverified', why: 'figure' });
  });
  it('reads the figures and the language of a source', () => {
    expect([...readings('1,500 euros')]).toEqual([1.5, 1500]);
    expect(readings('1.5 million people').has(1_500_000)).toBe(true);
    expect(langOf('The price of the shop is high and the owners are happy')).toBe('en');
    expect(langOf('Le prix des boutiques est élevé dans les centres')).toBe('fr');
    expect(langOf('42 % 17 % 12 %')).toBe('');
  });
  it('reads the verdicts as models write them, and gives none when in doubt', () => {
    const said = (t) => [...verdictsIn(t, 10)];
    expect(said('1 : OUI\n**2** : NON, il dit 18 %\n3. ABSENT\n- 4: YES')).toEqual([
      [1, 'yes'],
      [2, 'no'],
      [3, 'missing'],
      [4, 'yes'],
    ]);
    expect(said('| 1 | NO |\n| 2 | MISSING |')).toEqual([
      [1, 'no'],
      [2, 'missing'],
    ]);
    expect(said('1 : OUI\n1 : NON\n2 : peut-être\n3 : non vérifié\n12 : OUI\nOUI')).toEqual([]);
  });
  it('leaves titles, tables and code alone, and a short word is not the end of a sentence', () => {
    const seen = [];
    mapSentences('# Titre\n| a | 1 |\n```\ncode\n```\n- Un coût env. 300 euros [S1]. Et la suite.', (s) => (seen.push(s), s));
    expect(seen).toEqual(['Un coût env. 300 euros [S1].', 'Et la suite.']);
    expect(mapSentences('- Un.\n- Deux.', (s) => (s === 'Un.' ? '' : s))).toBe('- Deux.');
  });
  it('puts the signs of the screen around a sentence, and outside of its mark', () => {
    const find = () => ({ i: 4, verdict: 'unverified', why: 'absent', read: [] });
    const sources = [{ n: 1, url: 'https://a.exemple/', content: 'x', snippet: '' }];
    expect(seal('- Un fait [S1].', sources, 'non vérifié', new Set(), find, true)).toBe('- ⟦4⟧Un fait [[1]](https://a.exemple/).⟦/⟧ *(non vérifié)*');
    expect(seal('- Un fait [S1].', sources, 'non vérifié', new Set(), find)).toBe('- Un fait [[1]](https://a.exemple/). *(non vérifié)*');
  });
});

describe('on the screen', () => {
  const html = (content) => renderToStaticMarkup(createElement(MessageMarkdown, { content, plugins: SENTENCES, parts: sentenceParts(() => {}) }));
  const buttons = (h) => [...h.matchAll(/<span role="button"[^>]*>(.*?)<\/span>/g)].map((m) => m[1]);

  it('each sentence is one button, its links stay outside, and no sign is left', () => {
    const h = html('- ⟦0⟧**Prix** : 42 % [\\[1\\]](https://a.exemple/).⟦/⟧ ⟦1⟧La **suite.**⟦/⟧ *(non vérifié)*\n\n⟦2⟧Voir https://b.exemple/page.⟦/⟧ Fin.');
    expect(buttons(h)).toEqual(['<strong>Prix</strong> : 42 % ', 'La <strong>suite.</strong>', 'Voir ']);
    expect(h).toContain('<a href="https://a.exemple/">[1]</a>.');
    expect(h).toContain('<em>(non vérifié)</em>');
    expect(h).toContain('href="https://b.exemple/page');
    expect(h).not.toMatch(/[⟦⟧]|%E2%9F/);
    expect(h).toContain('tabindex="0"');
  });
  it('a bold that covers two sentences loses no word', () => {
    const h = html('⟦0⟧**Un fait. ⟦/⟧ ⟦1⟧Un autre.**⟦/⟧');
    expect(h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).toBe('Un fait. Un autre.');
    expect(h).not.toMatch(/[⟦⟧]/);
  });
});
