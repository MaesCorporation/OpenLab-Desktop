// The recipes: a result chosen before the launch, made at the end of the same search and the same check.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { countIn } from '../../server/files/size.mjs';
import { wantedFiles, wantedResult } from '../../server/files/wanted.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { staticProblems, trialProblems } from '../../server/research/build/app.mjs';
import { chartsIn } from '../../server/research/build/charts.mjs';
import { crossCheck, threeLines } from '../../server/research/build/cross.mjs';
import { jsonIn, say } from '../../server/research/build/json.mjs';
import { cleanOutline, outlineFor } from '../../server/research/build/outline.mjs';
import { errorsOf, groupLines, isQuote, quoteOf } from '../../server/research/build/quotes.mjs';
import { tableOfText } from '../../server/research/build/rows.mjs';
import { cleanRecords, cleanSheet, sheetText } from '../../server/research/build/sheet.mjs';
import { cleanTexts, filesOf, pageOf } from '../../server/research/build/template.mjs';
import { citations, mapSentences, plainOf, subjectOf } from '../../server/research/text.mjs';
import { risOf } from '../../server/research/recipes/bibliography.mjs';
import { dictionary } from '../../server/research/recipes/dataset.mjs';
import { discover, RECIPES } from '../../server/research/recipes/index.mjs';
import { fitted } from '../../server/research/recipes/one-page.mjs';
import { slidesIn } from '../../server/research/recipes/slides.mjs';
import { experts } from '../../server/research/roles.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
  setServerLang?.('fr');
});

describe('the contract', () => {
  it('each recipe has what the engine and the launch screen need, in two languages', () => {
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    for (const r of RECIPES) {
      for (const k of ['name', 'help', 'gives']) expect(r[k], `${r.id}.${k}`).toHaveLength(2);
      expect((r.ask || []).length).toBeLessThanOrEqual(2);
      for (const q of r.ask || []) expect(q.text).toHaveLength(2);
      for (const role of r.specialists || []) expect(Object.keys(experts())).toContain(role);
      expect(['quick', 'balanced', 'deep']).toContain(r.level);
      expect(typeof r.plan).toBe('function');
      expect(r.outline || typeof r.build === 'function').toBe(true);
      expect(Boolean(r.validate)).toBe(typeof r.sheet === 'function');
    }
  });
  it('one more file is one more recipe; a wrong file takes nothing from the others', async () => {
    const files = fs.readdirSync('server/research/recipes').filter((f) => f !== 'index.mjs');
    expect(RECIPES).toHaveLength(files.length);
    expect(RECIPES.slice(0, 3).map((r) => r.id)).toEqual(['detailed-report', 'comparison', 'prototype-app']);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-recipes-'));
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fs.writeFileSync(
      path.join(dir, 'letter.mjs'),
      "export default { id: 'letter', name: ['Lettre', 'Letter'], words: { named: /\\blettre\\b/ }, plan() {}, build() {} };"
    );
    fs.writeFileSync(path.join(dir, 'broken.mjs'), 'export default {');
    const found = await discover(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(found.map((r) => r.id)).toEqual(['letter']);
    expect(quiet).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
    expect(wantedResult('Écris une lettre au syndic', found)?.recipe).toBe('letter');
  });
});

describe('recognising what is asked for', () => {
  const wants = (q) => wantedResult(q, RECIPES);
  it('a request that says it gets its recipe', () => {
    for (const [q, id] of [
      ['Fais-moi un prototype de site web', 'prototype-app'],
      ['Crée une application pour suivre des plantes', 'prototype-app'],
      ['Un prototype pour les plannings de bénévoles', 'prototype-app'],
      ['une présentation de 5 diapos', 'slides'],
      ['Prépare un cahier des charges pour une borne d’accueil', 'requirements'],
      ['Fais un rapport très détaillé sur les villes moyennes', 'detailed-report'],
      ['Build me a dashboard of sales', 'dashboard'],
      ['Rédige une note d’une page sur le compost', 'one-page'],
      ['Donne-moi une bibliographie sur les abeilles', 'bibliography'],
      ['Peux-tu me faire un jeu de données des communes ?', 'dataset'],
      ['Fais un comparatif de trois aspirateurs', 'comparison'],
    ])
      expect([q, wants(q)?.recipe]).toEqual([q, id]);
  });
  it('a doubt gives a question, never a choice made alone', () => {
    for (const [q, id] of [
      ['Je veux créer une app pour suivre ma santé.', 'prototype-app'],
      ['Un site pour vendre des vélos d’occasion', 'prototype-app'],
      ['Compare ces 3 devis de toiture.', 'comparison'],
      ['Prépare la présentation de mon association', 'slides'],
      ['Quel ordinateur pour une IA locale avec 2 000 € ?', 'comparison'],
    ]) {
      expect([q, wants(q)?.sure, wants(q)?.recipe]).toEqual([q, false, '']);
      expect(wants(q).recipes).toContain(id);
    }
  });
  it('a question about one of them is a study like any other', () => {
    for (const q of [
      'Combien coûte une application mobile ?',
      'Comment créer un site web accessible ?',
      'Quelle est la population de Lille ?',
      'Fais un rapport sur la création d’une application de santé',
      'L’effet du télétravail sur les villes moyennes en France.',
    ])
      expect([q, wants(q)?.sure ?? false]).toEqual([q, false]);
    expect(wants('Quelle est la population de Lille ?')).toBeNull();
  });
  it('slides are a file, in a chat too', () => {
    expect(wantedFiles('Fais une présentation de 5 diapos sur le vélo')).toEqual([{ name: '', ext: 'pptx', count: 5 }]);
    expect(wantedFiles('une présentation de 5 diapos')).toEqual([{ name: '', ext: 'pptx', count: 5 }]);
    expect(wantedFiles('Make a 6-slide presentation about water')).toEqual([{ name: '', ext: 'pptx', count: 6 }]);
    for (const q of ['Résume cette présentation de 5 diapos', 'Fais un résumé de la présentation de 5 diapos', 'Fais-moi une présentation de l’entreprise'])
      expect(wantedFiles(q)).toEqual([]);
    expect(wantedFiles('Fais une présentation de 5 diapos', ['ancienne.pptx'])).toEqual([]);
  });
});

describe('what a small model writes', () => {
  it('JSON is read as far as it can be', () => {
    expect(jsonIn('Voici :\n```json\n{"a":[1,2,],}\n```')).toEqual({ a: [1, 2] });
    expect(jsonIn('{"rows":[["a",1],["b",2],["c"')).toEqual({
      rows: [
        ['a', 1],
        ['b', 2],
      ],
    });
    expect(jsonIn('{"t":"une\nligne"}')).toEqual({ t: 'une\nligne' });
    expect(jsonIn('rien')).toBeNull();
  });
  it('a sheet that can be built comes out of anything', () => {
    for (const raw of [
      null,
      {},
      { screens: 'x', data: 3 },
      { screens: [{ title: '<b>Liste</b>', kind: 'nope' }] },
      { screens: Array(9).fill({ title: 'A', kind: 'list' }) },
    ]) {
      const s = cleanSheet(raw, 'Un prototype pour des plannings');
      expect(s.screens.length).toBeGreaterThanOrEqual(3);
      expect(s.screens.length).toBeLessThanOrEqual(5);
      expect(s.screens.some((x) => ['list', 'agenda'].includes(x.kind))).toBe(true);
      expect(s.data.fields[0].type).toBe('text');
      expect(JSON.stringify(s)).not.toContain('<b>');
    }
    // A source that does not exist is never cited; a calendar needs a date.
    const s = cleanSheet(
      {
        screens: [{ title: 'Semaine', kind: 'agenda', why: 'usage', cites: ['S2', 'S9'] }],
        data: { fields: [{ label: 'Nom' }, { label: 'Prix', type: 'prix' }] },
      },
      'q',
      3
    );
    expect(s.screens.find((x) => x.title === 'Semaine')).toMatchObject({ kind: 'list', cites: [2] });
    expect(s.data.fields[1].type).toBe('number');
    expect(sheetText(s)).toContain('[S2]');
    // Writing to somebody does not repeat the form that adds a line.
    const forms = [
      { title: 'Ajouter un contact', kind: 'form' },
      { title: 'Contact vendeur', kind: 'form' },
    ];
    expect(cleanSheet({ screens: forms }, 'q').screens.map((x) => x.kind)).toEqual(expect.arrayContaining(['form', 'contact']));
  });
  it('invented praise and figures never reach a screen', () => {
    const s = cleanSheet({ screens: [{ title: 'Accueil', kind: 'home' }] }, 'Un site');
    const [t] = cleanTexts(
      [
        {
          id: 's1',
          intro: 'Déjà 12 000 clients satisfaits !',
          button: 'Lorem ipsum',
          points: [
            { title: 'Avis clients', text: 'Super' },
            { title: 'Livraison', text: 'Partout en ville.' },
          ],
        },
      ],
      s,
      'Un site'
    );
    expect(t.intro).toBe(s.goal);
    expect(t.button).toBe('');
    expect(t.points).toEqual([{ title: 'Livraison', text: 'Partout en ville.' }]);
    expect(say('Texte à remplacer')).toBe('');
  });
  it('sample lines are of the right kind, whatever was given', () => {
    const { data } = cleanSheet(
      {
        data: {
          fields: [
            { label: 'Nom' },
            { label: 'Prix', type: 'number' },
            { label: 'Jour', type: 'date' },
            { label: 'État', type: 'choice', choices: ['Libre', 'Pris'] },
            { label: 'Neuf', type: 'yesno' },
          ],
        },
      },
      'q'
    );
    const rows = cleanRecords([['Vélo rouge', '120 €', '12/03/2026', 'pris', 'oui'], { Nom: 'Vélo bleu', prix: 90 }, 'rien', ['', 1]], data);
    expect(rows[0]).toEqual({ f0: 'Vélo rouge', f1: 120, f2: '2026-03-12', f3: 'Pris', f4: true });
    expect(rows[1]).toMatchObject({ f0: 'Vélo bleu', f1: 90 });
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const r of rows)
      expect([typeof r.f1, typeof r.f4, /^\d{4}-\d\d-\d\d$/.test(r.f2), ['Libre', 'Pris'].includes(r.f3)]).toEqual(['number', 'boolean', true, true]);
  });
  it('words of a model are data in the page: they cannot close its script', () => {
    const s = cleanSheet({ name: '</script><script>alert(1)</script>', goal: 'x </script>', screens: [] }, 'q');
    const page = pageOf(s, cleanTexts([{ id: 's1', intro: '</script><img src=x onerror=alert(1)>' }], s), cleanRecords([['</script>']], s.data));
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    expect(page).toContain('données d’exemple inventées');
  });
  it('the project in files passes its own tests', async () => {
    const s = cleanSheet(
      { data: { fields: [{ label: 'Nom' }, { label: 'Prix', type: 'number' }, { label: 'État', type: 'choice', choices: ['a', 'b'] }] } },
      'q'
    );
    const f = filesOf(s, cleanTexts(null, s), cleanRecords(null, s.data));
    const log = [];
    new Function('console', ['data.js', 'logic.js', 'test.js'].map((n) => f[n].replace(/^if \(typeof module.*$/m, '')).join('\n'))({ log: (l) => log.push(l) });
    expect(log.at(-1)).toMatch(/^\d+ ok$/);
  });
});

describe('quotes, read and added up by the code', () => {
  const A =
    '# Devis A\n\n| Poste | Quantité | Prix | Total |\n|---|---|---|---|\n| Dépose des tuiles | 100 | 12,00 € | 1 200,00 € |\n| Tuiles neuves | 100 | 45,00 € | 4 500,00 € |\n| Évacuation des gravats | 1 | 600,00 € | 600,00 € |\n\nTotal HT : 6 300,00 €\nTVA 10 % : 630,00 €\nTotal TTC : 6 930,00 €';
  const B =
    'Dépose des anciennes tuiles ........ 1 100,00 €\nFourniture de tuiles neuves ........ 4 300,00 €\nTotal HT 5 900,00 €\nTVA 10 % 590,00 €\nTotal TTC 6 490,00 €';
  it('a right one has no error, a wrong total is said with both figures', () => {
    const [a, b] = [quoteOf(A), quoteOf(B)];
    expect(a).toMatchObject({ ht: 6300, vat: 630, ttc: 6930, rate: 10 });
    expect(a.lines.map((l) => l.amount)).toEqual([1200, 4500, 600]);
    expect(errorsOf(a, 'A')).toEqual([]);
    expect(isQuote(b)).toBe(true);
    expect(errorsOf(b, 'B').join(' ')).toMatch(/total écrit est 5900.*2 lignes font 5400.*500 de trop/);
    expect(errorsOf({ ...a, lines: [{ label: 'X', qty: 3, unit: 10, amount: 40 }, ...a.lines.slice(1)] }, 'A')[0]).toMatch(/3 × 10 font 30, pas 40/);
  });
  it('a total with tax over lines without it is not called wrong', () => {
    expect(errorsOf(quoteOf('Pose ; 100,00\nPeinture ; 200,00\nTVA 20 % ; 60,00\nTotal TTC ; 360,00'), 'C')).toEqual([]);
  });
  it('what one lacks is seen; a mark that does not exist is left out', () => {
    const quotes = [quoteOf(A), quoteOf(B)];
    const groups = groupLines(quotes, [
      { name: 'Dépose', lines: ['A1', 'B1', 'Z9'] },
      { name: 'Encore', lines: ['A1'] },
    ]);
    expect(groups).toEqual([
      { name: 'Dépose', amounts: [1200, 1100] },
      { name: 'Tuiles neuves', amounts: [4500, 4300] },
      { name: 'Évacuation des gravats', amounts: [600, null] },
    ]);
    expect(
      groupLines(quotes)
        .filter((g) => g.amounts.includes(null))
        .map((g) => g.name)
    ).toEqual(['Évacuation des gravats']);
  });
});

describe('the parts of a long report, read together by the code', () => {
  const p = (n, title, body) => ({ key: `p${n}`, title: `${n}. ${title}`, body });
  it('a repeat goes away once, a wrong reference too, and figures that do not agree are said', () => {
    const out = crossCheck(
      [
        p(1, 'Situation', 'En 2025, 42 % des petites entreprises de la région ont un site internet [S1]. Le reste dépend du secteur.'),
        p(
          2,
          'Coûts',
          'En 2025, 42 % des petites entreprises de la région ont un site internet [S1]. Un site vitrine simple coûte 1 500 euros en moyenne [S2] (voir partie 9). Les délais varient (voir partie 1).'
        ),
        p(3, 'Moyens', 'Un site vitrine simple coûte 2 000 euros en moyenne [S3]. Voir la partie « Annexe perdue ».'),
      ],
      3,
      ['1. Situation', '2. Coûts', '3. Moyens']
    );
    expect(out.repeats).toBe(1);
    expect(out.references).toBe(2);
    expect(out.parts[1].body).toBe('Un site vitrine simple coûte 1 500 euros en moyenne [S2]. Les délais varient (voir partie 1).');
    expect(out.parts[2].body).toBe('Un site vitrine simple coûte 2 000 euros en moyenne [S3].');
    expect(out.conflicts).toHaveLength(1);
    expect(out.conflicts[0].b.title).toBe('3. Moyens');
  });
  it('another year, or another unit, is not a disagreement', () => {
    const out = crossCheck(
      [
        p(1, 'A', 'En 2020, la fréquentation des salles de sport atteint 12 % des habitants [S1].'),
        p(
          2,
          'B',
          'En 2024, la fréquentation des salles de sport atteint 18 % des habitants [S1]. La fréquentation des salles de sport atteint 300 personnes [S2].'
        ),
      ],
      2,
      []
    );
    expect(out.conflicts).toEqual([]);
  });
  it('the others read three lines, the best ones', () => {
    const lines = threeLines(
      'Une phrase générale sur le sujet étudié. Les prix ont augmenté de 12 % en un an [S1]. Une autre phrase sans aucune source ici. Le nombre d’élèves baisse depuis dix ans [S2]. Il y a 300 lieux ouverts dans la région [S3].'
    );
    expect(lines).toHaveLength(3);
    expect(lines.join(' ')).toMatch(/12 %.*élèves.*300/);
  });
  it('an outline keeps six to fifteen parts, without what OpenLab writes itself', () => {
    const raw = {
      parts: ['Introduction', '1. Contexte', 'Contexte', ...Array.from({ length: 20 }, (_, i) => ({ title: `Sujet ${i}`, asks: ['a', '', 'b'] })), 'Sources'],
    };
    const out = cleanOutline(raw);
    expect(out).toHaveLength(15);
    expect(out[0].title).toBe('Contexte');
    expect(out[1].asks).toEqual(['a', 'b']);
    expect(() => outlineFor(['Un', 'Deux'])).toThrow(/6 parties au moins/);
    expect(outlineFor(null).length).toBeGreaterThanOrEqual(6);
  });
  it('the subject is read without the request, and a range draws no bar', () => {
    expect(subjectOf('Fais un rapport très détaillé sur le prêt d’outils')).toBe('Le prêt d’outils');
    expect(subjectOf('Write a very detailed report on tool libraries')).toBe('Tool libraries');
    for (const q of ['Une étude sur le sommeil dit-elle vrai ?', 'Les sites des petites entreprises']) expect(subjectOf(q)).toBe(q);
    const table = (last) => `| Taille | Prix |\n| --- | --- |\n| Petit | 500 € |\n| Moyen | 1 000 € |\n| Grand | ${last} |`;
    expect(chartsIn([{ title: 'Prix', body: table('2 000 €') }])).toContain('█');
    expect(chartsIn([{ title: 'Prix', body: table('2 000 € - 5 000 €') }])).toBe('');
  });
  it('charts come from figures that were found, never from a doubtful table', () => {
    const table = '| Ville | Part (%) |\n| --- | --- |\n| A | 10 [S1] |\n| B | 20 [S1] |\n| C | 40 [S1] |\n| Total | 70 |';
    expect(chartsIn([{ title: '1. Villes', body: table }])).toMatch(/\| C \| █{24} \| 40 \|/);
    expect(chartsIn([{ title: '1. Villes', body: `${table}\n\n*(non vérifié)*` }])).toBe('');
  });
});

describe('small makers', () => {
  it('one page stays whole sentences within its room', () => {
    const text = `Réponse.\n\n## Pourquoi\n\n${'- Un point utile et court ici.\n'.repeat(100)}`;
    const out = fitted(text, 50);
    expect((out.match(/[\p{L}]+/gu) || []).length).toBeLessThanOrEqual(50);
    expect(out.endsWith('.')).toBe(true);
  });
  it('slides are read with their titles, however they are written', () => {
    expect(slidesIn('Intro\n# Diapo 1 : Le besoin\n- a\n\n## Le prix\n- b\n**Diapositive 3 : Fin**\n- c\n# Vide').map((s) => s.title)).toEqual([
      'Le besoin',
      'Le prix',
      'Fin',
    ]);
  });
  it('a RIS file has what is known, and no invented author', () => {
    const ris = risOf([
      { n: 1, kind: 'web', title: 'Étude', url: 'https://doi.org/10.1234/abc.5', content: 'Publié le 12 mars 2024. Texte.', at: '2026-01-02T00:00:00Z' },
    ]);
    expect(ris).toContain(
      'TY  - ELEC\r\nTI  - Étude\r\nUR  - https://doi.org/10.1234/abc.5\r\nDO  - 10.1234/abc.5\r\nPY  - 2024\r\nDA  - 2024/03/12/\r\nY2  - 2026/01/02'
    );
    expect(ris).not.toMatch(/^AU/m);
    expect(ris.trimEnd().endsWith('ER  -')).toBe(true);
  });
  it('a table of a document is taken as it is, and each column is described', () => {
    const t = tableOfText('mois;ventes\njanvier;10\nfévrier;12,5\nmars;');
    expect(t).toEqual({
      columns: ['mois', 'ventes'],
      rows: [
        ['janvier', 10],
        ['février', 12.5],
        ['mars', ''],
      ],
    });
    expect(dictionary(t)[1]).toEqual(['ventes', 'nombre', '', '2 / 3', 'de 10 à 12.5', '10']);
    expect(tableOfText('Un texte ; avec un point-virgule\net une suite')).toBeNull();
  });
  it('the code of a model is looked at before it is shown', () => {
    const sheet = { screens: [{ title: 'Accueil' }, { title: 'Liste' }] };
    const good = 'export default function App() { return <p>Prototype : données d’exemple inventées. Accueil Liste<input placeholder="Rechercher" /></p> }';
    expect(staticProblems(good, sheet)).toEqual([]);
    const bad = staticProblems(
      'export default () => <form onSubmit={x}>Lorem ipsum<b>4000 clients satisfaits</b><img src="https://ailleurs.test/a.png"/>{localStorage.a} Accueil</form>',
      sheet
    ).join('\n');
    for (const w of ['Texte provisoire', 'Avis ou promesse', 'données d’exemple', 'ailleurs', 'enregistrer', '<form>', 'Écran absent : Liste'])
      expect(bad).toContain(w);
    expect(
      trialProblems({ errors: [], screens: ['Accueil'], words: [], dead: ['Accueil › Voir'], wide: [{ screen: 'Accueil', by: 40 }], buttons: 1 }, sheet)
    ).toMatchObject({ broken: false, problems: [/jamais ouvert : Liste/, /sans effet/, /40 pixels/].map((re) => expect.stringMatching(re)) });
  });
});

// --- Whole studies, with a model under the test's control ----------------------------------------------------------

const PAGES = {
  'https://insee.exemple/tpe': `${'Présentation générale. '.repeat(20)}En 2025, 42 % des petites entreprises de la région ont un site internet. ${'Suite du texte. '.repeat(20)}`,
  'https://cci.exemple/prix': `${'Baromètre des prix. '.repeat(20)}Un site vitrine coûte 1 500 euros en moyenne. ${'Suite du texte. '.repeat(20)}`,
};
const search = async (q) => ({
  results: /introuvable/i.test(q)
    ? []
    : /prix|coût/i.test(q)
      ? [{ title: 'CCI, prix des sites', url: 'https://cci.exemple/prix', snippet: 'Prix des sites' }]
      : [{ title: 'INSEE, petites entreprises', url: 'https://insee.exemple/tpe', snippet: 'Entreprises et site internet' }],
});
const read = async (url) => ({ title: 'Page', text: PAGES[url] });
const askedOf = (r) => String(r.messages.at(-1).content).split('# Ce qu’on te demande').at(-1);
const TEAM = ['researcher', 'writer'].map((role) => ({ role }));

async function boot(reply, { online = false, ...options } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const asked = [];
  const model = await fakeModel((r, n, res) => {
    const a = askedOf(r);
    asked.push(a);
    if (/recherches web courtes/.test(a))
      return /introuvable/i.test(a) ? 'chose introuvable partout' : /coût|prix/i.test(a) ? 'prix site vitrine' : 'petites entreprises site internet';
    if (/Compare chaque phrase/.test(a))
      return a
        .split('\n')
        .filter((l) => /^\d+\. /.test(l))
        .map((l) => `${l.split('.')[0]} : OUI`)
        .join('\n');
    return reply(a, r, n, res) ?? 'Rien à dire.';
  });
  const srv = await startWithModel(model, {
    researchOptions: { search, read, screen: { there: 60, done: 3000 }, ...(online ? { isLocal: () => false } : {}), ...options },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const make = async (p) => {
    const out = await srv.api('POST', '/api/research', { team: TEAM, level: 'quick', use: { web: true, check: true }, ...p });
    if (out.error) throw new Error(out.error);
    return out.study.id;
  };
  const get = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const reach = async (id, what) => {
    await until(async () => what(await get(id)), 'study', 25_000).catch(async (err) => {
      const s = await get(id);
      throw new Error(`${err.message} ${s.status} ${JSON.stringify(s.steps.map((x) => [x.kind, x.state, x.error]))} ${s.note}`);
    });
    return get(id);
  };
  const file = (id, name) => {
    const f = srv.research?.made.last(`study:${id}`).find((x) => x.name === name);
    return f && srv.research.made.path(f.id);
  };
  return { ...srv, asked, make, get, reach, file };
}
const done = (s) => s.status === 'done';
const bytes = async (p) => (await import('node:fs')).readFileSync(p);

describe('a study without a recipe', () => {
  it('has the same steps and parts as before, and an unknown recipe is refused', async () => {
    const { make, get, api, asked } = await boot(() => '42 % des petites entreprises ont un site [S1].');
    const id = await make({ question: 'Où en sont les petites entreprises ?', start: false });
    const s = await get(id);
    expect(s.use.recipe).toBeUndefined();
    await api('POST', `/api/research/${id}/start`, {});
    await until(async () => (await get(id)).status === 'done', 'done', 20_000);
    const end = await get(id);
    expect(end.report.sections.map((x) => x.key)).toEqual(['facts', 'estimates', 'unknown', 'brief']);
    expect(end.steps.map((x) => x.kind)).toEqual(['search', 'verify', 'section', 'section', 'section', 'section']);
    expect(end.report.build).toBeUndefined();
    expect(asked.join('')).not.toContain('Tableau établi par OpenLab');
    expect((await api('POST', '/api/research', { question: 'Une question quelconque', team: TEAM, recipe: { id: 'nope' } })).error).toMatch(/n’existe pas/);
  });
  it('the launch screen gets the recipes, what the words want, and an outline', async () => {
    const { api } = await boot(() => '{"parts":[{"title":"Les prix","asks":["Combien ?"]}]}');
    const { recipes } = await api('GET', '/api/research/roles');
    expect(recipes.map((r) => r.id)).toContain('prototype-app');
    expect((await api('POST', '/api/research/recipe', { question: 'Fais-moi un prototype de site web' })).wanted).toMatchObject({
      recipe: 'prototype-app',
      sure: true,
    });
    const out = await api('POST', '/api/research/outline', { question: 'Les sites des petites entreprises' });
    expect(out.by).toBe('model');
    expect(out.parts[0]).toEqual({ title: 'Les prix', asks: ['Combien ?'] });
    expect(out.parts.length).toBe(6);
  });
});

describe('a very detailed report', () => {
  const outline = [
    'Situation des petites entreprises',
    'Prix des sites',
    'Chose introuvable',
    'Usage du site internet',
    'Coût pour les entreprises',
    'Évolution du site internet',
  ].map((title) => ({ title, asks: [`${title} : où en est-on ?`] }));
  const reply = (a) => {
    if (/Écris l’introduction/.test(a)) return 'Ce rapport parle des sites des petites entreprises.';
    if (/Écris la synthèse/.test(a)) return 'Moins de la moitié des petites entreprises ont un site internet : 42 % [S1].';
    const n = Number(/Écris la partie (\d+)/.exec(a)?.[1]);
    if (n === 1) return 'En 2025, 42 % des petites entreprises de la région ont un site internet [S1]. (voir partie 12)\nManque : le détail par ville.';
    if (n === 2) return 'Un site vitrine coûte 1 500 euros en moyenne [S2].';
    if (n === 4)
      return 'En 2025, 42 % des petites entreprises de la région ont un site internet [S1]. Le site internet sert surtout aux petites entreprises de la région [S1].';
    if (n === 5) return 'Rien de précis à ajouter ici, mais on peut penser que tout va bien.';
    if (n) return 'Un site internet coûte 9 999 euros aux petites entreprises [S1].';
  };
  it('each part is searched, written and checked; the others read three lines; the end is written last', async () => {
    const { make, reach, asked, file } = await boot(reply);
    const id = await make({ question: 'Les sites internet des petites entreprises', recipe: { id: 'detailed-report', outline } });
    const s = await reach(id, done);
    expect(s.steps.every((x) => x.state === 'done')).toBe(true);
    const by = Object.fromEntries(s.report.sections.map((x) => [x.key, x]));
    // A part without a source: two lines, and its writer was never asked.
    expect(by.p3.body.split('\n')).toHaveLength(2);
    expect(by.p3.unsourced).toBe(true);
    expect(asked.some((a) => /Écris la partie 3/.test(a))).toBe(false);
    // Written without a single source: not kept either.
    expect(by.p5.unsourced).toBe(true);
    // The same sentence twice, and a reference to a part that does not exist.
    expect(by.p1.body).toContain('42 %');
    expect(by.p1.body).not.toContain('partie 12');
    expect(by.p4.body).not.toContain('42 %');
    expect(s.report.cross).toMatchObject({ repeats: 1, references: 1 });
    // The other parts: three lines, not their text.
    const four = asked.find((a) => /Écris la partie 4/.test(a));
    expect(four).toContain('Un site vitrine coûte 1 500 euros');
    expect(four).toContain('« voir partie N »');
    // Each sentence with a figure or a source has its verdict, and a figure that its source does not have is marked.
    expect(s.report.checks.every((c) => ['found', 'confirmed', 'contradicted', 'unverified'].includes(c.verdict))).toBe(true);
    expect(s.markdown).toMatch(/9 999 euros[^\n]*non vérifié/);
    const known = new Set(s.report.checks.map((c) => c.text));
    for (const x of s.report.sections.filter((p) => /^p\d/.test(p.key) && !p.unsourced))
      mapSentences(x.body, (raw) => {
        if (citations(raw).length) expect(known).toContain(plainOf(raw));
        return raw;
      });
    // “Combien ?” searched alone finds anything: the subject always goes with it.
    const searched = s.events.filter((e) => e.kind === 'search').flatMap((e) => e.data.queries);
    expect(searched.length).toBeGreaterThan(5);
    for (const q of searched) expect(q).toMatch(/site|internet|entreprise/i);
    // Introduction and summary are written after all the parts.
    const order = asked
      .map((a) => (/Écris l’introduction/.test(a) ? 'intro' : /Écris la synthèse/.test(a) ? 'brief' : /Écris la partie/.test(a) ? 'part' : ''))
      .filter(Boolean);
    expect(order.slice(-2)).toEqual(['intro', 'brief']);
    for (const w of [
      '## Synthèse',
      '## Sommaire',
      '## 1. Situation',
      '## Méthode',
      '## Annexes',
      '## Sources',
      '## Limites',
      'Preuves par partie',
      'le détail par ville',
    ])
      expect(s.markdown).toContain(w);
    expect(file(id, 'rapport.docx')).toBeTruthy();
    expect(file(id, 'rapport.pdf')).toBeTruthy();
  });
  it('near its budget, the parts left are not searched, the summary is written, and the study ends as it should', async () => {
    const srv = await boot(reply);
    const id = await srv.make({ question: 'Les sites internet des petites entreprises', recipe: { id: 'detailed-report', outline }, cap_usd: 2 });
    await srv.reach(id, (s) => s.report.sections?.find((x) => x.key === 'p1')?.state === 'done');
    srv.db.db.prepare('UPDATE research SET spent_usd = 1.5 WHERE id = ?').run(id);
    const s = await srv.reach(id, done);
    expect(s.steps.filter((x) => x.kind === 'search' && x.state === 'skipped').length).toBeGreaterThan(0);
    expect(s.report.sections.find((x) => x.key === 'brief').body).toContain('42 %');
    expect(s.report.sections.find((x) => x.key === 'p6').state).toBe('done');
    expect(s.events.some((e) => /budget maximum approche/.test(e.body))).toBe(true);
  });
  it('is stopped, and goes on later with the parts that were left', async () => {
    const { make, reach, api, get } = await boot(reply);
    const id = await make({ question: 'Les sites internet des petites entreprises', recipe: { id: 'detailed-report', outline }, start: false });
    await api('POST', `/api/research/${id}/start`, {});
    await reach(id, (s) => s.report.sections?.find((x) => x.key === 'p1')?.state === 'done');
    await api('POST', `/api/research/${id}/pause`, {});
    const paused = await reach(id, (s) => s.status === 'paused');
    expect(paused.markdown).toContain('L’étude est en pause');
    await api('POST', `/api/research/${id}/stop`, {});
    const stopped = await get(id);
    expect(stopped.status).toBe('stopped');
    const left = stopped.steps.filter((x) => x.state === 'skipped').length;
    expect(left).toBeGreaterThan(5);
    expect(stopped.report.sections.find((x) => x.key === 'p6').missing).toBe(true);
    await api('POST', `/api/research/${id}/continue`, {});
    const end = await reach(id, done);
    expect(end.steps.every((x) => x.state === 'done')).toBe(true);
    expect(end.report.sections.find((x) => x.key === 'p6').body).toContain('9 999');
  });
});

describe('a comparison', () => {
  const quote = (lines, ht) => `${lines.map(([l, n]) => `${l} ; ${n},00`).join('\n')}\nTotal HT ; ${ht},00\n`;
  it('adds the quotes up, says the wrong total and what is missing, and gives an Excel file', async () => {
    const { make, reach, asked, file } = await boot((a) =>
      /Regroupe/.test(a)
        ? '{"groups":[{"name":"Dépose","lines":["A1","B1"]},{"name":"Tuiles","lines":["A2","B2"]},{"name":"Gravats","lines":["A3"]}]}'
        : /recommandation/.test(a)
          ? 'Le devis A est plus complet : 6300 contre 5400, avec les gravats. Il coûterait 7777 euros ailleurs.'
          : 'Le devis A, plus complet.'
    );
    const id = await make({
      question: 'Compare ces deux devis de toiture.',
      recipe: { id: 'comparison', answers: { priority: 'la durée' } },
      use: { web: false, check: true },
      documents: [
        {
          name: 'devis-a.txt',
          content: quote(
            [
              ['Dépose des tuiles', 1200],
              ['Tuiles neuves', 4500],
              ['Évacuation des gravats', 600],
            ],
            6300
          ),
        },
        {
          name: 'devis-b.txt',
          content: quote(
            [
              ['Dépose', 1100],
              ['Fourniture de tuiles', 4300],
            ],
            5900
          ),
        },
      ],
    });
    const s = await reach(id, done);
    expect(s.steps.filter((x) => x.state !== 'done')).toEqual([]);
    expect(s.markdown).toMatch(/devis-b \[2\] : le total écrit est 5 900, mais ses 2 lignes font 5 400, soit 500 de trop/);
    expect(s.markdown).toContain('devis-b n’a pas : Gravats.');
    expect(s.markdown).toContain('les totaux ne se comparent pas tels quels');
    // The figures of the table are known; one that comes from nowhere is marked.
    const advice = s.markdown.slice(s.markdown.indexOf('## Recommandation'), s.markdown.indexOf('## Ce qu’on ne sait pas'));
    expect(advice).toMatch(/6300 contre 5400, avec les gravats\.\s+Il/);
    expect(advice).toMatch(/7777 euros ailleurs\. \*\(non vérifié\)\*/);
    expect(asked.find((a) => /recommandation/.test(a))).toContain('la durée');
    const { readXlsx } = await import('../../server/files/preview.mjs');
    const book = await readXlsx(await bytes(file(id, 'comparatif.xlsx')));
    expect(book.sheets.map((x) => x.name)).toEqual(['Comparatif', 'Contrôles', 'Sources']);
    expect(book.sheets[0].rows.find((r) => /calculé/.test(r[0]))).toEqual(['Total des lignes, calculé par OpenLab', 6300, 5400]);
  });
  it('without quotes, a figure is looked for in its source, and an empty cell stays empty', async () => {
    const { make, reach } = await boot((a) =>
      /ce qu’il faut comparer/.test(a)
        ? '{"options":["Site vitrine","Boutique"],"criteria":[{"name":"Prix","unit":"€","better":"low"},{"name":"Part","unit":"%","better":"high"}]}'
        : /Pour « Site vitrine »/.test(a)
          ? '{"values":[{"n":1,"value":"1 500 euros","source":"S1"},{"n":2,"value":"88 %","source":"S1"}]}'
          : /Pour « Boutique »/.test(a)
            ? '{"values":[{"n":1,"value":"","source":""}]}'
            : 'Le site vitrine.'
    );
    const s = await reach(await make({ question: 'Site vitrine ou boutique, quel prix ?', recipe: { id: 'comparison' } }), done);
    expect(s.markdown).toMatch(/\| Prix \(€\) \| 1 500 euros \[\[1\]\]\([^)]*\) \| non trouvé \|/);
    expect(s.markdown).toMatch(/88 %[^|]*\(non vérifié\)/);
  });
});

const SHEET = JSON.stringify({
  name: 'Plannings',
  goal: 'Répartir les créneaux entre bénévoles.',
  data: {
    one: 'créneau',
    many: 'créneaux',
    fields: [
      { label: 'Tâche', type: 'text' },
      { label: 'Jour', type: 'date' },
      { label: 'État', type: 'choice', choices: ['Libre', 'Pris'] },
    ],
  },
  screens: [
    { title: 'Accueil', kind: 'home' },
    { title: 'Créneaux', kind: 'list', why: 'on cherche d’abord un jour', cites: [1] },
    { title: 'Ajouter', kind: 'form' },
  ],
  choices: [{ what: 'Un seul écran par action', why: 'plus simple au téléphone', cites: [1] }],
});
const PAGE = (body) =>
  `Voici :\n\`\`\`jsx\nexport default function App() {\n  // données d’exemple\n  const t = ['Accueil', 'Créneaux', 'Ajouter'];\n${body}\n}\n\`\`\``;
const seen = (over = {}) => ({ errors: [], screens: ['Accueil', 'Créneaux', 'Ajouter'], words: [], dead: [], wide: [], buttons: 7, ...over });

describe('a prototype', () => {
  const local = (a) =>
    /fiche de construction/.test(a)
      ? SHEET
      : /textes courts/.test(a)
        ? '{"screens":[{"id":"s2","intro":"Trouver un créneau."}]}'
        : /Invente 8/.test(a)
          ? '{"rows":[["Accueil du matin","2026-03-02","Libre"],["Buvette","2026-03-03","Pris"],["Rangement","2026-03-04","Libre"]]}'
          : undefined;
  const waiting = (s) => s.awaiting === 'sheet';
  it('waits for the sheet, builds from what the user validated, and says when no screen could try it', async () => {
    const { make, reach, api, db, get } = await boot(local);
    const id = await make({ question: 'Un prototype pour les plannings de bénévoles', recipe: { id: 'prototype-app' } });
    const s = await reach(id, waiting);
    expect(s.status).toBe('paused');
    expect(s.report.build.artifact_id).toBeUndefined();
    // Going on is not agreeing: nothing is built.
    await api('POST', `/api/research/${id}/start`, {});
    await reach(id, waiting);
    expect((await get(id)).report.build.artifact_id).toBeUndefined();
    const { sheet } = s.report.build;
    await api('POST', `/api/research/${id}/sheet`, {
      sheet: { ...sheet, goal: 'Autre but.', screens: sheet.screens.map((x) => (x.id === 's3' ? { ...x, title: 'Nouveau créneau' } : x)) },
    });
    const end = await reach(id, done);
    const art = db.getArtifact(end.report.build.artifact_id);
    // It is kept as a result of its study: it goes to its project and moves with it.
    expect(art.message_id).toBe(`study:${end.id}`);
    expect(art.type).toBe('html');
    const page = art.versions.at(-1).content;
    for (const w of ['Nouveau créneau', 'Accueil du matin', 'Trouver un créneau.', 'données d’exemple inventées']) expect(page).toContain(w);
    expect(end.report.build).toMatchObject({ by: 'template', validated: true, trial: { state: 'late' } });
    for (const w of [
      '## Fiche de construction',
      'Autre but.',
      'Fiche validée par vous',
      'plus simple au téléphone. [[1]](https://insee.exemple/tpe)',
      'ni comptes, ni garantie de sécurité',
      'Pas encore essayé',
    ])
      expect(end.markdown).toContain(w);
    // Opened later: tried then, and the report says it.
    await api('POST', `/api/research/${id}/tried`, {
      version: end.report.build.version,
      report: seen({ screens: ['Accueil', 'Créneaux', 'Nouveau créneau'] }),
    });
    const after = await get(id);
    expect(after.status).toBe('done');
    expect(after.markdown).toContain('3 écrans ouverts, 7 boutons essayés, tous agissent');
    expect((await api('POST', `/api/research/${id}/sheet`, {})).status_code).toBe(409);
  });
  it('is made even when the model answers nothing usable', async () => {
    const { make, reach, api, db } = await boot(() => 'Je ne sais pas faire du JSON.');
    const id = await make({ question: 'Un prototype pour les plannings de bénévoles', recipe: { id: 'prototype-app' } });
    await reach(id, waiting);
    await api('POST', `/api/research/${id}/sheet`, {});
    const s = await reach(id, done);
    expect(s.report.build.sheet.screens.length).toBeGreaterThanOrEqual(3);
    expect(db.getArtifact(s.report.build.artifact_id).versions.at(-1).content).toContain('var PROTO');
  });

  /** A screen of the application: it answers each trial as `answers` says. */
  const watch = (srv, id, answers) => {
    const versions = [];
    let on = true;
    (async () => {
      while (on) {
        const s = await srv.get(id).catch(() => null);
        const b = s?.report.build;
        if (b?.trial?.state === 'wait' && versions.length < b.trial.n) {
          versions.push(b.version);
          await srv.api('POST', `/api/research/${id}/tried`, { version: b.version, started: true });
          await srv.api('POST', `/api/research/${id}/tried`, { version: b.version, report: answers(b.trial.n) });
        }
        await new Promise((r) => setTimeout(r, 15));
      }
    })();
    open.unshift(() => (on = false));
    return versions;
  };
  const online = (fix) => (a) =>
    /fiche de construction, validée|décrit par cette fiche/.test(a)
      ? PAGE('  return <button>Mort</button>;')
      : /affiché pour de vrai/.test(a)
        ? fix(a)
        : /fiche de construction/.test(a)
          ? SHEET
          : undefined;
  it('online, the errors of the real display go back to the model, which only sends the changed lines', async () => {
    const srv = await boot(
      online(() => '<<<<<<< AVANT\n  return <button>Mort</button>;\n=======\n  return <button onClick={() => alert(1)}>Vif</button>;\n>>>>>>> APRÈS'),
      { online: true, screen: { there: 3000, done: 3000 } }
    );
    const id = await srv.make({ question: 'Un prototype pour les plannings de bénévoles', recipe: { id: 'prototype-app' } });
    const versions = watch(srv, id, (n) => seen(n === 1 ? { dead: ['Accueil › Mort'] } : {}));
    await srv.reach(id, waiting);
    await srv.api('POST', `/api/research/${id}/sheet`, {});
    const s = await srv.reach(id, done);
    expect(versions).toEqual([1, 2]);
    expect(s.report.build).toMatchObject({ by: 'model', tries: 2, trial: { problems: [] } });
    const [one, two] = srv.db.getArtifact(s.report.build.artifact_id).versions.map((v) => v.content);
    expect(two).toBe(one.replace('<button>Mort</button>', '<button onClick={() => alert(1)}>Vif</button>'));
    expect(srv.asked.find((a) => /affiché pour de vrai/.test(a))).toContain('Bouton sans effet : Accueil › Mort.');
  });
  it('three tries at most; a page that never shows is replaced by the template, and it is said', async () => {
    const srv = await boot(
      online(() => 'Je préfère tout réécrire.'),
      { online: true, screen: { there: 3000, done: 3000 } }
    );
    const id = await srv.make({ question: 'Un prototype pour les plannings de bénévoles', recipe: { id: 'prototype-app' } });
    watch(srv, id, (n) => (n <= 3 ? seen({ errors: ['x is not defined'], screens: [], buttons: 0 }) : seen()));
    await srv.reach(id, waiting);
    await srv.api('POST', `/api/research/${id}/sheet`, {});
    const s = await srv.reach(id, done);
    expect(s.report.build).toMatchObject({ by: 'template', fallback: true, trial: { state: 'done', problems: [] } });
    expect(srv.asked.filter((a) => /affiché pour de vrai/.test(a)).length).toBe(4); // two tries to correct, each asked once more
    expect(s.markdown).toContain('OpenLab l’a remplacée par son gabarit');
  });
});

describe('the other recipes', () => {
  const claims = '- 42 % des petites entreprises de la région ont un site internet [S1].';
  const run = async (recipe, question, reply, more = {}) => {
    const srv = await boot((a, r) => reply(a, r) ?? claims);
    const id = await srv.make({ question, recipe: { id: recipe, ...more } });
    const s = await srv.reach(id, (x) => done(x) || x.awaiting === 'sheet');
    return { srv, id, s };
  };
  it('one page: a Word file and a PDF of one page', async () => {
    const { srv, id, s } = await run('one-page', 'Une note d’une page sur les sites des petites entreprises', (a) =>
      /note d’une page/.test(a)
        ? `42 % des petites entreprises ont un site internet [S1].\n\n## Pourquoi\n\n${'- Un site internet sert aux petites entreprises de la région [S1].\n'.repeat(80)}`
        : undefined
    );
    expect(s.report.build).toMatchObject({ pages: 1 });
    expect(await countIn('note.pdf', await bytes(srv.file(id, 'note.pdf')))).toBe(1);
    expect(srv.file(id, 'note.docx')).toBeTruthy();
  });
  it('slides: as many as asked, the last one for the sources', async () => {
    const { srv, id, s } = await run('slides', 'Une présentation de 5 diapos sur les sites des petites entreprises', (a) =>
      /diapositives exactement/.test(a)
        ? Array.from({ length: 4 }, (_, i) => `# Idée ${i + 1}\n- Un point\n- 42 % ont un site internet [S1]`).join('\n\n')
        : undefined
    );
    expect(s.report.build).toMatchObject({ count: 5, is: 5 });
    expect(await countIn('presentation.pptx', await bytes(srv.file(id, 'presentation.pptx')))).toBe(5);
    expect(s.events.some((e) => /Aucun membre n’a réussi/.test(e.body))).toBe(false);
  });
  it('requirements: numbered functions, and what is not known stays a question', async () => {
    const { srv, id, s } = await run('requirements', 'Un cahier des charges pour une borne d’accueil', (a) =>
      /cahier des charges à partir/.test(a)
        ? '{"context":"Une borne.","users":["visiteurs"],"functions":[{"name":"Aide","need":"Demander de l’aide","done":"","rank":"could"},{"name":"Accueil","need":"Dire bonjour","done":"Le mot s’affiche","rank":"must","cites":[1,99]}],"open":["Le budget"]}'
        : undefined
    );
    expect(s.markdown).toMatch(/\| F1 \| Accueil \| Dire bonjour \| Le mot s’affiche \| indispensable \| \[\[1\]\]/);
    expect(s.markdown).toContain('- Le budget');
    expect(s.events.some((e) => /Sans moyen de vérifier : F2/.test(e.body))).toBe(true);
    expect(srv.file(id, 'cahier-des-charges.docx')).toBeTruthy();
  });
  it('a data set and a dashboard: each figure looked for in its source', async () => {
    const table =
      '{"columns":["Sujet","Valeur"],"rows":[{"cells":["Part avec un site",42],"source":"S1"},{"cells":["Autre part",77],"source":"S1"},{"cells":["Encore",""],"source":""}]}';
    const a = await run('dataset', 'Un jeu de données sur les sites des petites entreprises', (x) => (/Donne les colonnes/.test(x) ? table : undefined));
    const csv = (await bytes(a.srv.file(a.id, 'donnees.csv'))).toString('utf8');
    expect(csv).toContain('Part avec un site;42;S1;retrouvé');
    expect(csv).toContain('Autre part;77;S1;non vérifié');
    expect(a.srv.file(a.id, 'donnees.xlsx')).toBeTruthy();
    const b = await run('dashboard', 'Un tableau de bord sur les sites des petites entreprises', (x) => (/Donne les colonnes/.test(x) ? table : undefined));
    expect(b.srv.db.getArtifact(b.s.report.build.artifact_id).versions.at(-1).content).toContain('Part avec un site');
    expect(b.srv.file(b.id, 'tableau-de-bord.xlsx')).toBeTruthy();
  });
  it('a bibliography costs no call of its own', async () => {
    const { srv, id } = await run('bibliography', 'Une bibliographie sur les sites des petites entreprises', () => undefined);
    expect((await bytes(srv.file(id, 'bibliographie.ris'))).toString()).toContain('UR  - https://insee.exemple/tpe');
  });
  it('a whole project: a sheet first, then an archive with its tests', async () => {
    const { srv, id } = await run('project', 'Un projet complet pour des plannings', (a) => (/fiche de construction/.test(a) ? SHEET : undefined));
    await srv.api('POST', `/api/research/${id}/sheet`, {});
    const s = await srv.reach(id, done);
    const zip = await JSZip.loadAsync(await bytes(srv.file(id, 'projet.zip')));
    expect(
      Object.keys(zip.files)
        .filter((f) => !f.endsWith('/'))
        .sort()
    ).toEqual(['README.md', 'app.js', 'data.js', 'index.html', 'logic.js', 'style.css', 'test.js'].map((f) => `projet/${f}`));
    if (s.report.build.ran) expect(s.report.build.tests).toBeGreaterThan(5);
  });
});
