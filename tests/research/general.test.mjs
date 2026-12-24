// A sentence that states something with neither a source nor a figure has its verdict too; one that states nothing has none.
// The sentences are those of real reports, on a neutral subject.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agrees, needsNone, passageFor, pagesOf, saidIn } from '../../server/research/general.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

describe('what states nothing is exempt, the rest is a fact', () => {
  const why = (text, o) => needsNone(text, o);
  it.each([
    ['announcement', 'Ce rapport détaille l’ensemble du réseau de lecture, depuis les définitions jusqu’aux modalités pratiques.'],
    ['announcement', 'Le tableau ci-dessous synthétise les données disponibles sur les horaires.'],
    ['announcement', 'This part presents the opening hours and the staff.'],
    ['lead', 'Voici un récapitulatif des données observées dans les sources :'],
    ['title', 'Gestion et accès'],
    ['question', 'Faut-il ouvrir le dimanche ?'],
    ['file', 'Manque : le détail des sanctions en cas de retard.'],
    ['file', 'Les sources ne précisent pas les taux de fréquentation par type de quartier.'],
    ['file', 'Les sources permettent de comparer plusieurs modes de prêt.'],
    ['file', 'De même, les aides pour les petites salles ne sont pas détaillées.'],
    ['file', 'Bien que la tendance soit connue, les chiffres de chaque année ne sont pas détaillés dans les sources fournies.'],
    ['advice', 'Pour réussir son inscription, il est essentiel de respecter certaines règles fondamentales.'],
    ['advice', 'Classer et ranger : Il est impératif de trier les livres régulièrement.'],
    ['opinion', 'À notre avis, les petites salles attirent un public plus fidèle.'],
  ])('%s: %s', (kind, text) => expect(why(text)).toBe(kind));

  it.each([
    'Les bibliothèques sont définies par la loi comme des lieux ouverts à tous.',
    'La technique de classement dépend directement de la taille de la salle.',
    'Certaines communes encouragent activement cette pratique par des aides financières.',
    'La méthode la plus courante dans les centres-villes est le prêt au comptoir.',
    'Les livres empruntés le plus souvent sont des romans.',
    // In doubt, a fact: it sounds like a link, and it says something of the world.
    'Cependant, cette évolution varie selon les territoires.',
    'Most villages have no reading room.',
  ])('a fact: %s', (text) => expect(why(text)).toBe(''));

  it('an introduction and an opinion are exempt by their place, unless they give a share in words', () => {
    const text = 'La lecture publique contribue à la vie des quartiers.';
    expect(why(text)).toBe('');
    expect(why(text, { part: 'intro' })).toBe('introduction');
    expect(why(text, { part: 'estimates' })).toBe('opinion');
    expect(why('Plus de la moitié des quartiers ont une salle de lecture.', { part: 'intro' })).toBe('');
    expect(why('À notre avis, la plupart des lecteurs viennent le soir.')).toBe('');
    // What goes on from an announcement, or from a sentence about the file.
    expect(why('Il examine également les aides et les règles récentes.', { before: 'announcement' })).toBe('announcement');
    expect(why('Il examine également les aides et les règles récentes.')).toBe('');
    expect(why('Elles ne détaillent pas non plus les raisons des abandons.', { before: 'file' })).toBe('file');
  });
});

describe('a quantity in words, beside a checked figure', () => {
  const HAVE = 'En 2024, 52 % des habitants ont accès à une salle de lecture.';
  it.each([
    ['no', 'Plus de la moitié des habitants n’ont pas accès à une salle de lecture.'],
    ['yes', 'Plus de la moitié des habitants ont accès à une salle de lecture.'],
    ['yes', 'Près de la moitié des habitants n’ont pas accès à une salle de lecture.'],
    ['no', 'Un tiers des habitants a accès à une salle de lecture.'],
    ['no', 'La plupart des habitants n’ont pas accès à une salle de lecture.'],
    ['yes', 'More than half of the habitants ont accès à une salle de lecture.'],
    ['', 'Plus de la moitié des bénévoles viennent le samedi.'],
    ['', 'Les habitants ont accès à une salle de lecture.'],
  ])('%s: %s', (said, text) => expect(agrees(text, HAVE)).toBe(said));
  it('what doubled, and two figures that cannot be told apart', () => {
    expect(agrees('Le nombre de prêts a doublé dans les quartiers.', 'Le nombre de prêts dans les quartiers a progressé de 18 %.')).toBe('no');
    expect(agrees('Le nombre de prêts a doublé dans les quartiers.', 'Le nombre de prêts dans les quartiers a progressé de 98 %.')).toBe('yes');
    expect(agrees('Un tiers des prêts sont des romans.', 'Les romans font 34 % des prêts, les albums 20 % des prêts.')).toBe('');
  });
  it('“this means that…” goes on from the sentence before it, whatever its words', () => {
    expect(agrees('Cela signifie que plus de la moitié du territoire n’a pas encore ouvert de lieu adapté.', HAVE, true)).toBe('no');
  });
});

it('what a checked sentence already says, and the passage of what none says', () => {
  const checks = [{ text: 'Les salles de quartier ouvrent le samedi matin pour les familles.', verdict: 'confirmed' }];
  expect(saidIn('Pour les familles, les salles de quartier ouvrent le samedi.', checks)).toBe(checks[0]);
  expect(saidIn('Pour les familles, les salles de quartier n’ouvrent pas le samedi.', checks)).toBeNull();
  expect(saidIn('Les bénévoles tiennent le comptoir de prêt.', checks)).toBeNull();
  const pages = pagesOf([
    { n: 1, content: 'Le musée est fermé le lundi. Les visites se font en groupe, avec un guide de la ville.' },
    {
      n: 2,
      content: `${'Une page sur autre chose. '.repeat(20)}Dans les salles de quartier, des bénévoles tiennent le comptoir de prêt chaque jour. ${'Et la suite du texte. '.repeat(20)}`,
    },
  ]);
  expect(passageFor('Les bénévoles tiennent le comptoir de prêt.', pages)).toMatchObject({
    n: 2,
    text: expect.stringContaining('des bénévoles tiennent le comptoir'),
  });
  expect(passageFor('Les romans policiers plaisent aux adolescents.', pages)).toBeNull();
});

describe('in a study', () => {
  const open = [];
  afterEach(async () => {
    for (const close of open.splice(0)) await close();
    vi.restoreAllMocks();
  });
  const HAVE = '52 % des habitants de la ville ont accès à une salle de lecture';
  const PAGE = `En 2024, ${HAVE}. ${'Une phrase sans rapport avec la suite. '.repeat(20)}Des bénévoles tiennent le comptoir de prêt dans chaque salle de quartier. ${'Une autre phrase sans rapport. '.repeat(20)}Les horaires du soir attirent surtout des étudiants. ${'Encore une phrase sans rapport. '.repeat(20)}La ville compte 14 salles de lecture ouvertes le soir en semaine.`;
  const TRUE = 'Des bénévoles tiennent le comptoir de prêt dans les salles de quartier.';
  const FALSE = 'Les horaires du soir attirent surtout des familles et des étudiants.';
  const NOWHERE = 'Les romans policiers plaisent beaucoup aux adolescents.';
  const CONTRARY = 'Plus de la moitié des habitants de la ville n’ont pas accès à une salle de lecture.';
  const FIGURE = 'La ville compte 14 salles de lecture ouvertes le soir.';
  const LINK = 'Ce rapport présente les salles de lecture.';
  it('a confirmed one gets its number from OpenLab, a false one goes, an unfound one is marked and out of what is established', async () => {
    const reviews = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = await fakeModel((r) => {
      const a = String(r.messages.at(-1).content).split('# Ce qu’on te demande').at(-1);
      if (/^\s*Compare chaque phrase/.test(a)) {
        reviews.push(a);
        return [...a.matchAll(/^(\d+)\. (.*)$/gm)].map(([, n, t]) => `${n} : ${t.startsWith('Les horaires') ? 'NON' : 'OUI'}`).join('\n');
      }
      if (/recherches web courtes/.test(a)) return 'salles de lecture ville';
      if (/Ce qui est établi/.test(a))
        return `${HAVE} [S1]. ${TRUE} ${FALSE} ${NOWHERE} ${CONTRARY} ${FIGURE} La ville compte 77 salles de lecture ouvertes le soir.`;
      if (/En bref/.test(a)) return `${LINK} ${HAVE} [S1]. ${NOWHERE}`;
      return `${HAVE} [S1].`;
    });
    const srv = await startWithModel(model, {
      researchOptions: {
        search: async () => ({ results: [{ title: 'Lecture', url: 'https://ville.example/lecture', snippet: '' }] }),
        read: async () => ({ title: '', text: PAGE }),
      },
    });
    open.push(
      () => srv.stop().catch(() => {}),
      () => model.close()
    );
    const { study } = await srv.api('POST', '/api/research', {
      question: 'Où en sont les salles de lecture de la ville ?',
      level: 'quick',
      team: ['researcher', 'writer'].map((role) => ({ role })),
      use: { check: true },
    });
    const get = async () => (await srv.api('GET', `/api/research/${study.id}`)).study;
    await until(async () => (await get()).status === 'done', 'done', 20_000);
    const s = await get();
    const part = (title) => s.markdown.split(`## ${title}\n`)[1]?.split('\n## ')[0] || '';
    // One call for all of them, with the others.
    expect(reviews).toHaveLength(1);
    const facts = part('Ce qui est établi');
    expect(facts).toContain('dans les salles de quartier [[1]](https://ville.example/lecture).');
    // A figure written without its source has it back when the passage holds it; another figure does not.
    expect(facts).toContain('La ville compte 14 salles de lecture ouvertes le soir [[1]](https://ville.example/lecture).');
    expect(facts).not.toContain('77 salles');
    for (const t of [FALSE, NOWHERE, CONTRARY]) expect(facts).not.toContain(t);
    expect(part('En bref')).toContain(LINK);
    expect(part('En bref')).not.toContain('policiers');
    expect(part('Estimations et avis').match(/policiers/g)).toHaveLength(1);
    // What is taken out is said, with the passage that says otherwise.
    const unknown = part('Ce qu’on ne sait pas');
    expect(unknown).toMatch(/la source dit autre chose : « Plus de la moitié des habitants[^\n]*\[\[1\]\]/);
    expect(unknown).toMatch(/la source dit autre chose : « Les horaires du soir/);
    const verdict = (t) => s.report.checks.find((c) => c.text === t);
    expect(verdict(CONTRARY)).toMatchObject({ verdict: 'contradicted', why: 'quantity' });
    expect(verdict(NOWHERE)).toMatchObject({ verdict: 'unverified', why: 'nowhere' });
    expect(verdict(TRUE)).toMatchObject({ verdict: 'confirmed', add: 1 });
    expect(s.report.exempt).toContainEqual({ text: LINK, why: 'announcement' });
  });
});
