// The report read again, sentence by sentence, against its sources. The model of these tests answers what it is told
// to: they prove the mechanism, not the judgement of a real model.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageMarkdown } from '../../src/components/MessageMarkdown.tsx';
import { SENTENCES, sentenceParts } from '../../src/components/studies/Passage.tsx';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { agreed, firstPass, verdictsIn, withoutRemark, judged, refused, secondly, widerFor } from '../../server/research/review.mjs';
import { claimsOf, langOf, mapSentences, readings, seal } from '../../server/research/text.mjs';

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
async function lead({
  facts = '',
  estimates = 'Rien de plus.',
  unknown = 'Rien de plus.',
  brief = 'Voici la réponse.',
  review = judge,
  pages = [FRENCH, ENGLISH],
  team,
  p = {},
  options = {},
  lang = 'fr',
}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel((r, n, res) => {
    const asked = askedOf(r);
    if (isReview(r)) return review(r, n, res);
    if (/recherches web courtes|short web searches/.test(asked)) return 'petites entreprises site internet';
    if (/En bref|In short/.test(asked)) return typeof brief === 'function' ? brief() : brief;
    if (/Ce qui est établi|What is established/.test(asked)) return typeof facts === 'function' ? facts() : facts;
    if (/Estimations et avis/.test(asked)) return estimates;
    if (/Ce qu’on ne sait pas/.test(asked)) return unknown;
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

describe('one fact has one outcome', () => {
  // The sentences of a real report, judged by a small model.
  const PAGE = {
    title: 'Bilan',
    url: 'https://bilan.exemple/essai',
    text: `${'Présentation du bilan. '.repeat(30)}Les entreprises notent une baisse de 71 % des facteurs de burn-out et une baisse de 57 % des autres indicateurs liés à la santé mentale. ${'Suite du bilan. '.repeat(30)}`,
  };
  const ALONE = 'Les résultats publiés montrent une baisse de 71 % des facteurs de burn-out [S1].';
  const OTHER = 'Il y a également eu une réduction de 57 % des autres indicateurs liés à la santé mentale [S1].';
  const SUMMARY =
    'Les résultats publiés montrent une baisse de 71 % des facteurs de burn-out et une réduction de 57 % des autres indicateurs liés à la santé mentale [S1].';
  const INFERRED = 'L’équipe déduit que l’essai a été bénéfique, marquant une baisse de 71 % des facteurs de burn-out [S1].';
  const no =
    (...wrong) =>
    (r) =>
      linesOf(r)
        .map(([n, x]) => `${n} : ${wrong.map(bare).includes(x) ? 'NON' : 'OUI'}`)
        .join('\n');
  const asked = { question: 'Que montre l’essai mené dans les entreprises ?' };

  it('contradicted here and confirmed there: not verified, out of what is established and of the summary, and said once', async () => {
    const { done, reviews } = await lead({
      facts: `${ALONE} ${OTHER}`,
      estimates: INFERRED,
      brief: `L’essai a eu lieu dans les entreprises. ${SUMMARY}`,
      pages: [PAGE],
      review: no(ALONE),
      p: asked,
    });
    const s = await done();
    // The one that was refused is read once more, with a wider passage: the reader stands by its answer.
    expect(reviews()).toHaveLength(2);
    expect(linesOf(reviews()[1]).map(([, x]) => x)).toEqual([bare(ALONE)]);
    expect([ALONE, SUMMARY, INFERRED].map((x) => verdictOf(s, x))).toEqual(Array(3).fill(expect.objectContaining({ verdict: 'unverified', why: 'disagree' })));
    // The other figure of the same source has no disagreement: it stays.
    expect(verdictOf(s, OTHER).verdict).toBe('confirmed');
    expect(part(s, 'Ce qui est établi').trim()).toMatch(/^Il y a également eu une réduction de 57 %[^\n]*$/);
    expect(part(s, 'En bref')).not.toContain('71 %');
    expect(s.events.at(-1).body).not.toContain('71 %');
    // Kept where it was an opinion, with its mark, and not a second time.
    expect(part(s, 'Estimations et avis')).toMatch(/marquant une baisse de 71 %[^\n]*\*\(non vérifié\)\*/);
    expect(part(s, 'Estimations et avis').match(/71 %/g)).toHaveLength(1);
    const unknown = part(s, 'Ce qu’on ne sait pas');
    expect(unknown.match(/Le contrôle ne s’accorde pas sur ce chiffre/g)).toHaveLength(1);
    expect(unknown).not.toContain('Retiré du rapport');
  }, 30_000);

  it('with no other place for it, the fact is kept once among the opinions, in the words that were not contradicted', async () => {
    const { done } = await lead({ facts: ALONE, brief: SUMMARY, pages: [PAGE], review: no(ALONE), p: asked });
    const s = await done();
    const opinions = part(s, 'Estimations et avis');
    expect(opinions).toMatch(/Le contrôle ne s’accorde pas sur ces chiffres :\n\n- Les résultats[^\n]*57 %[^\n]*\*\(non vérifié\)\*/);
    expect(opinions.match(/71 %/g)).toHaveLength(1);
    expect(part(s, 'Ce qui est établi')).toContain('Aucune affirmation n’a pu être confirmée');
  }, 30_000);

  it('contradicted everywhere: taken out everywhere, and said once', async () => {
    const { done } = await lead({
      facts: ALONE,
      estimates: INFERRED,
      unknown: 'La source indique une baisse de 71 % des facteurs de burn-out [S1]. On ignore le coût de l’essai.',
      pages: [PAGE],
      review: no(ALONE, INFERRED),
      // With someone more than who searches and who writes, a model writes this part.
      team: ['researcher', 'analyst', 'checker', 'writer'],
      p: asked,
    });
    const s = await done();
    expect(s.markdown.match(/71 %/g)).toHaveLength(1);
    const unknown = part(s, 'Ce qu’on ne sait pas');
    expect(unknown).toContain('On ignore le coût de l’essai.');
    expect(unknown).toMatch(/Retiré du rapport, la source dit autre chose : « Les résultats publiés montrent une baisse de 71 %/);
  }, 30_000);

  it('the same figure said of something else is another fact, when the passage has the words of the right one', () => {
    const read = [{ n: 1, text: FRENCH.text.slice(900, 1400) }];
    const check = (raw, verdict) => ({ text: bare(raw), cites: [1], read, verdict, why: '' });
    const out = agreed([check(TRUE_FR, 'confirmed'), check(WRONG_MEANING, 'contradicted')]);
    expect(out.map((c) => c.verdict)).toEqual(['confirmed', 'contradicted']);
    // Another source, or a figure of the question: nothing in common.
    const far = { ...check(ALONE, 'contradicted'), cites: [2] };
    expect(agreed([check(SUMMARY, 'confirmed'), far])[0].verdict).toBe('confirmed');
    expect(agreed([check(SUMMARY, 'confirmed'), check(ALONE, 'contradicted')], new Set([71]))[0].verdict).toBe('confirmed');
  });
});

describe('a second look, wider, for the sentences that were refused', () => {
  const filler = 'Le devis détaille chaque poste avec sa quantité et son prix. '.repeat(120);
  const page = { n: 1, content: `Devis A pour la toiture, 110 m². ${filler} Total TTC du devis A : 13 530 €. ${filler}` };
  const first = (text, said, why = 'figure') => ({ text, cites: [1], read: [{ n: 1, text: page.content.slice(0, 600) }], key: 'k', said, verdict: said === 'no' ? 'contradicted' : 'unverified', why, ...(why === 'figure' ? { lost: [13530] } : {}) });

  it('a sentence said by the second passage loses its mark', () => {
    const c = first('Le devis A coûte 13 530 € TTC.', 'yes');
    expect(refused(c)).toBe(true);
    const read = widerFor(c.text, [page]);
    expect(read[0].text).toContain('13 530 €');
    expect(read[0].text.length).toBeLessThan(4000);
    expect(secondly(c, { said: 'yes', read })).toMatchObject({ verdict: 'confirmed' });
    // Asked twice at most.
    expect(refused(secondly(c, { said: 'missing', read }))).toBe(false);
  });
  it('a wrong figure stays marked, even when the reader says yes', () => {
    const c = first('Le devis A coûte 14 530 € TTC.', 'yes');
    expect(secondly({ ...c, lost: [14530] }, { said: 'yes', read: widerFor(c.text, [page]) }).verdict).toBe('unverified');
  });
  it('a doubt, a silence or another no change nothing', () => {
    const c = first('Le devis A comprend la dépose.', 'no', '');
    const read = widerFor(c.text, [page]);
    for (const said of ['no', 'missing', undefined]) expect(secondly(c, { said, read }).verdict).toBe('contradicted');
  });
  it('without any source in the file, there is nothing to look at again: it stays marked', () => {
    expect(refused({ text: 'x', cites: [], read: [], said: 'yes', verdict: 'unverified', why: 'none' })).toBe(false);
    expect(widerFor('x', [])).toEqual([]);
  });
  it('a fall of 2.8 % is the figure −2.8 %', () => {
    const read = [{ n: 1, text: 'soit une baisse de 2,8 % par rapport à 2023' }];
    expect(judged({ text: 'Les naissances reculent (-2,8 %).', cites: [1], read, lost: [-2.8], verdict: 'unverified', why: 'figure' }, 'yes').verdict).toBe('confirmed');
  });
});

describe('a mark “not verified” that was wrong', () => {
  const read = [
    { n: 1, text: 'Bilan 2024 : prêts 18 000, inscrits 812, dont 265 de moins de 18 ans.' },
    { n: 2, text: 'Bilan 2025 : prêts 17 100. Seven percent of Kiwis smoke.' },
  ];
  const lost = (text, n) => judged({ text, cites: [1, 2], read, lost: [n], verdict: 'unverified', why: 'figure' }, 'yes').verdict;
  it('a difference, a share and a figure written in letters are done again by the code', () => {
    expect(lost('Les prêts baissent de 900, de 18 000 à 17 100.', 900)).toBe('confirmed');
    expect(lost('265 inscrits sur 812 sont mineurs, soit 32,6 %.', 32.6)).toBe('confirmed');
    expect(lost('Le taux de fumeurs reste à 7 %.', 7)).toBe('confirmed');
  });
  it('a wrong sum, or an invented figure, stays marked whatever the model says', () => {
    expect(lost('Les prêts baissent de 800, de 18 000 à 17 100.', 800)).toBe('unverified');
    expect(lost('265 inscrits sur 812 sont mineurs, soit 38,6 %.', 38.6)).toBe('unverified');
    expect(lost('Les prêts baissent de 900.', 900)).toBe('unverified');
    expect(lost('Le taux de fumeurs reste à 9 %.', 9)).toBe('unverified');
    expect(judged({ text: 'x', cites: [1], read, lost: [900], verdict: 'unverified', why: 'figure' }, 'no').verdict).toBe('contradicted');
  });
  it('a sentence confirmed is not marked because another one adds a wrong figure to it', () => {
    const check = (text, verdict) => ({ text, cites: [1, 2], read, verdict, said: verdict === 'confirmed' ? 'yes' : 'no', why: '' });
    const right = check('Les prêts passent de 18 000 à 17 100.', 'confirmed');
    const out = agreed([right, check('Les prêts passent de 18 000 à 17 100, et les visites montent de 3 080.', 'contradicted')]);
    expect(out.map((c) => c.verdict)).toEqual(['confirmed', 'unverified']);
    // Nothing more in the contradicted one: which of the two is right is not known.
    expect(agreed([right, check('Les ventes passent de 18 000 à 17 100.', 'contradicted')]).map((c) => c.verdict)).toEqual(['unverified', 'unverified']);
  });
});

describe('a sentence about the file is not a fact', () => {
  const ABOUT = [
    'Aucune source du dossier ne détaille les limites spécifiques de l’essai [S1].',
    'Cependant, aucune source du dossier ne détaille les limites spécifiques de l’essai ni les défis rencontrés pendant cette période [S1].',
    'Aucune source dans le dossier ne fournit d’informations sur les coûts, les problèmes techniques rencontrés ou les effets négatifs potentiels.',
    'Le dossier ne fournit aucune donnée comparative détaillée ni de prix réel du granulé [S1].',
    'Les sources ne précisent pas les limites opérationnelles ou financières de l’essai [S1].',
    'Aucune donnée chiffrée dans le dossier ne permet donc de déterminer la part du nucléaire.',
    'Aucune donnée chiffrée précise n’est fournie pour déterminer la part exacte du nucléaire en 2023.',
    'Bien que le sujet porte sur une maison ancienne, aucune donnée ne détaille les contraintes spécifiques de ce type de logement [S1].',
    'No source in the file details the limits of the trial [S1].',
    'However, none of the sources mention the costs [S1].',
    'The file does not provide any data on the costs [S1].',
    'The sources do not specify the long-term effects [S1].',
    'No data is available on the costs.',
  ];
  const FACTS = [
    'Aucune étude ne montre un effet durable sur la santé [S1].',
    'Aucune donnée n’indique que ce produit, disponible depuis longtemps, est dangereux [S1].',
    'Aucune source d’énergie n’est gratuite [S1].',
    'Les documents ne sont pas obligatoires pour voyager [S1].',
    'Les sources ne précisent pas le coût, mais les ventes augmentent partout [S1].',
    'Aucune source ne permet de dissocier leur part des 72,2 TWh produits [S1].',
    'No data shows that this product, available for years, is dangerous [S1].',
    'No source of energy is free [S1].',
  ];
  const file = { sources: [{ n: 1, content: 'Un texte.', snippet: '' }], known: new Set(), own: new Set(), lang: 'fr' };

  it('gets no verdict; a claim about the world, or one with a figure, does', () => {
    expect(ABOUT.filter((x) => firstPass(x, file, true))).toEqual([]);
    expect(FACTS.filter((x) => !firstPass(x, file, true))).toEqual([]);
    const law = [];
    mapSentences('Ce cadre vient des articles R. 181-16 et R. 181-46 du code [S1]. La vitamine D. Elle compte.', (x) => (law.push(x), x));
    expect(law).toHaveLength(3);
    expect(firstPass('Manque : le volume conseillé pour un foyer de 2 personnes [S1].', file)).toBe(null);
    expect(claimsOf([{ author: 'a', body: [ABOUT[0], FACTS[0]].join(' ') }], 5).map((c) => c.text)).toEqual([
      'Aucune étude ne montre un effet durable sur la santé .',
    ]);
  });

  it('is not sent to the model, nor taken out, nor said to be not confirmed', async () => {
    const { done, reviews } = await lead({ facts: `${TRUE_FR} ${ABOUT[0]} ${ABOUT[2]}` });
    const s = await done();
    expect(
      reviews()
        .flatMap(linesOf)
        .map(([, x]) => x)
    ).toEqual([bare(TRUE_FR)]);
    expect(part(s, 'Ce qui est établi')).toContain('Aucune source du dossier ne détaille');
    expect(s.report.checks).toHaveLength(1);
    expect(s.markdown).not.toMatch(/Retiré du rapport|Non confirmé|non vérifié|Écrit sans source/);
  }, 30_000);
});

describe('the model that judges', () => {
  const many = Array.from({ length: 23 }, (_, i) => `- Le point numéro ${i + 100} des petites entreprises de la région est présenté [S1].`).join('\n');

  it('is asked by batches of ten, without a tool, and never twice for the same sentence', async () => {
    const { reviews, get, done, srv, id } = await lead({ facts: many, brief: `${TRUE_FR} Les petites entreprises de la région vendent peu en ligne [S1].` });
    const s = await done();
    // By ten, then by four for those that were refused: twice at most.
    expect(reviews().map((r) => linesOf(r).length)).toEqual([10, 10, 5, 4, 4, 4, 4, 4, 3]);
    expect(reviews().every((r) => !r.tools?.length)).toBe(true);
    // Counted with the other calls of the study.
    expect(s.measure.calls).toBeGreaterThan(3);
    // One more question: the facts and the summary are written again, in the same words. Nothing is judged again.
    await srv.api('POST', `/api/research/${id}/say`, { text: 'Et pour les plus petites ?' });
    await until(async () => (await get()).events.filter((e) => e.kind === 'report').length === 2, 'second report', 20_000);
    expect(reviews()).toHaveLength(9);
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
    expect(reviews().map((r) => linesOf(r).length)).toEqual([10, 10, 10, 3, 4, 4, 4, 4, 4, 3]);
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
    review: (q) =>
      linesOf(q)
        .map(([n, x]) => `${n}: ${x.includes('unhappy') ? 'NO, the owners are satisfied' : 'YES'}`)
        .join('\n'),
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
    // As a local 9B model writes them: ten sentences were left without a verdict.
    expect(said('1. : OUI\n2. : ABSENT\n3) - NON')).toEqual([
      [1, 'yes'],
      [2, 'missing'],
      [3, 'no'],
    ]);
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

it('a remark at the end of a fact is not shown to the checker; another fact is', () => {
  expect(withoutRemark('89 % des foyers trient leurs déchets, ce qui ne correspond pas à la part nationale.')).toBe('89 % des foyers trient leurs déchets.');
  expect(withoutRemark('12 % of homes compost, which remains low.')).toBe('12 % of homes compost.');
  for (const t of [
    'La ville a 20 salles, ce qui représente une salle par quartier.',
    'Le tri progresse, ce qui reste loin des 34 % visés.',
    'La salle ouvre le soir, ce qui réduit la file du matin.',
  ])
    expect(withoutRemark(t)).toBe(t);
});
