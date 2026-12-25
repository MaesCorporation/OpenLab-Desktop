// The figures of a study: one table, worked out by a program and done again apart, the same in the report and its files.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';
import { verify } from '../../server/research/verify.mjs';
import { assumed, copied, csvOf, differences, markdownOf, programIn, settleTables, tableOf, toCompute } from '../../server/research/calc.mjs';
import { figuresIn, plainMath, seal, supports, withoutDisputed } from '../../server/research/text.mjs';
import { figuresOf } from '../../server/research/calc.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

const PRINTED =
  'Mois;Ventes (€)\n1;300.00\n2;315.00\n3;330.75\n4;347.29\n5;364.65\n6;382.88\n7;402.03\n8;422.13\n9;443.24\n10;465.40\n11;488.67\n12;513.10\nTotal;4775.14';
const program = (rate) => `Voici :
\`\`\`js
const depart = 300;
const hausse = ${rate};
console.log('Mois;Ventes (€)');
let v = depart, total = 0;
for (let m = 1; m <= 12; m++) { console.log(m + ';' + v.toFixed(2)); total += v; v *= 1 + hausse; }
console.log('Total;' + total.toFixed(2));
\`\`\``;

describe('the table', () => {
  it('is only looked for when there is something to compute', () => {
    expect(toCompute('Une boulangerie vend 300 € le premier mois, +5 % par mois : calcule 12 mois')).toBe(true);
    expect(toCompute('Où en sont les petites entreprises avec leur site internet ?')).toBe(false);
    expect(toCompute('Que s’est-il passé en 1789 et en 1815 ?')).toBe(false);
    expect(toCompute('Résume ce document dans un fichier Excel', 'a 12, b 15, c 18, d 22')).toBe(true);
  });
  it('is read from what the program printed, and refused when it is not one', () => {
    const t = tableOf(`chargement…\n${PRINTED}\n`);
    expect(t.columns).toEqual(['Mois', 'Ventes (€)']);
    expect(t.rows.find((r) => r[0] === 3)[1]).toBe(330.75);
    expect(t.rows.at(-1)).toEqual(['Total', 4775.14]);
    for (const bad of ['rien', 'a;b\n1;NaN', 'a;b\n1;2;3', 'a;b\nx;y']) expect(() => tableOf(bad), bad).toThrow();
  });
  it('tells a calculation from results typed by the model, and says what was assumed', () => {
    const t = tableOf(PRINTED);
    expect(copied(t, programIn(program(0.05)))).toBe(false);
    expect(copied(t, `console.log(\`${PRINTED}\`)`)).toBe(true);
    expect(assumed('const depart = 300; const hausse = 0.05; const loyer = 850;', ['300 € puis +5 %'])).toEqual([{ name: 'loyer', value: 850 }]);
  });
  it('is compared cell by cell with the second one', () => {
    const t = tableOf(PRINTED);
    expect(differences(t, tableOf(PRINTED.replace('330.75', '330.76')))).toEqual([]);
    expect(differences(t, tableOf(PRINTED.replace('465.40', '466')))).toEqual([{ row: '10', column: 'Ventes (€)', first: 465.4, second: 466 }]);
    expect(differences(t, tableOf('a;b\n1;2'))).toBe(null);
  });
  it('is written the same way in the report and in the files', () => {
    const t = tableOf(PRINTED);
    expect(markdownOf(t, 'fr')).toContain('| 10 | 465,40 |');
    expect(markdownOf(t, 'fr')).toContain('| Total | 4 775,14 |');
    expect(markdownOf(t, 'en')).toContain('| Total | 4,775.14 |');
    // A year is not a quantity.
    expect(markdownOf({ columns: ['Année', 'Naissances'], rows: [[2023, 677803]] }, 'fr')).toContain('| 2023 | 677 803 |');
    expect(csvOf(t)).toContain('10;465.4');
  });
});

describe('what a model writes around it', () => {
  const table = tableOf(PRINTED);
  const known = new Set([300, 5, 12, ...figuresOf(table)]);
  const settle = (md, more = {}) =>
    settleTables(md, {
      known,
      table,
      see: 'Voir',
      mark: 'non vérifié',
      inSources: (n, t) => t.includes('[S1]') && figuresIn(n, [{ content: '1 200 euros' }]),
      ...more,
    });
  it('a second table of the same thing gives way to the one that was worked out', () => {
    const wrong = 'Avant.\n\n| Mois | Ventes |\n|---|---|\n| 1 | 300 |\n| 2 | 316 |\n| 3 | 332 |\n| 12 | 521 |\n\nAprès.';
    expect(settle(wrong)).toBe('Avant.\n\n*Voir*\n\nAprès.');
    expect(settle('1 : 300, 2 : 316, 3 : 332, 10 : 466, 11 : 490, 12 : 521')).toBe('*Voir*');
    expect(settle('Suite\n```csv\n1;300\n2;316\n3;332\n```\nfin')).toBe('Suite\n\nfin');
  });
  it('a sentence that answers with its source stays, even beside the table', () => {
    const visits = { columns: ['Année', 'Visites', 'Prêts'], rows: [['2024', 10400, 18000], ['2025', 12480, 17100], ['Évolution %', 20, -5]] };
    const pages = [{ content: 'Visites : 10 400. Prêts : 18 000. Visites : 12 480. Prêts : 17 100.' }];
    const settled = (md) =>
      settleTables(md, { known: new Set(), table: visits, see: 'Voir', mark: 'non vérifié', inSources: (n, t) => t.includes('[S1]') && figuresIn(n, pages) === true });
    const said = 'Les visites passent de 10 400 à 12 480 [S1], soit +20 %, et les prêts de 18 000 à 17 100 [S1].';
    expect(settled(said)).toBe(said);
    // Without its source, or with a figure that is nowhere, it gives way to the table.
    expect(settled(said.replaceAll(' [S1]', ''))).toBe('*Voir*');
    expect(settled(said.replace('12 480', '12 530'))).toBe('*Voir*');
  });
  it('in a study, a right sentence is never replaced: worked out from its sources, or without one in the short answer', () => {
    const table = { columns: ['Indicateur', '2024', '2025', 'Évolution'], rows: [['Visites', 10400, 12480, 2080], ['Prêts', 18000, 17100, -900], ['Total', 22880, 35100, '']] };
    const pages = [
      { n: 1, content: 'Bilan 2024. Visites : 10 400. Prêts : 18 000. Inscrits : 812, dont 265 de moins de 18 ans.' },
      { n: 2, content: 'Bilan 2025. Visites : 12 480. Prêts : 17 100. Inscrits : 846.' },
    ];
    const me = { _row: () => ({ report: { figures: table } }), sources: () => pages, _known: () => new Set() };
    const settled = (md) => verify._settled.call(me, 1, md, true);
    for (const said of [
      '* Prêts : tombés de 18 000 en 2024 à 17 100 en 2025, soit une baisse de 900 [S1], [S2].',
      'Les visites passent de 10 400 à 12 480, soit 2 080 de plus, et les inscrits de 812 à 846.',
    ])
      expect(settled(said)).toBe(said);
    expect(settled('Le total est de 22 900 en 2024, 35 150 en 2025, et 17 400 prêts.')).toContain('Voir « Chiffres calculés »');
  });
  it('another table stays with its source, is marked without, and is never established', () => {
    const other = (cite) => `| Poste | Coût |\n|---|---|\n| Four | 1 200 ${cite} |`;
    expect(settle(other('[S1]'))).toBe(other('[S1]'));
    expect(settle(other(''))).toBe(`${other('')}\n\n*(non vérifié)*`);
    expect(settle(other(''), { strict: true })).toBe('');
  });
  it('a figure that was worked out needs no source, any other does', () => {
    expect(seal('Au mois 10, les ventes sont de 465,40 €.', [], 'non vérifié', known)).not.toContain('non vérifié');
    expect(seal('La méthode décrite dans [16] et le reste.', [], 'non vérifié')).toBe('La méthode décrite dans une source introuvable et le reste.');
    expect(seal('Au mois 10, les ventes sont de 466 €.', [], 'non vérifié', known)).toContain('non vérifié');
  });
  it('a formula and a loose list of sources are made plain', () => {
    expect(plainMath('\\[\nB_n = 300 \\times (1+0,05)^{n-1}\n\\]')).toBe('B_n = 300 × (1+0,05)^(n-1)\n');
  });
  it('a disputed source stays only where its text speaks of the sentence', () => {
    const s = [{ n: 3, content: 'La boulangerie artisanale progresse chaque mois dans les villes moyennes.' }];
    expect(supports('La boulangerie artisanale progresse chaque mois', s[0])).toBe(true);
    const md = 'La boulangerie artisanale progresse chaque mois [S3]. Le crédit immobilier recule fortement ailleurs [S3].';
    expect(withoutDisputed(md, s, [3])).toBe('La boulangerie artisanale progresse chaque mois [S3]. Le crédit immobilier recule fortement ailleurs .');
    expect(withoutDisputed(md, s, [])).toBe(md);
    expect(withoutDisputed('Le calcul repose sur [S3] et la règle.', s, [3])).toBe('Le calcul repose sur une source contestée et la règle.');
  });
});

describe('a whole study with figures', () => {
  const QUESTION = 'Une boulangerie vend 300 € le premier mois puis +5 % par mois. Calcule les ventes sur 12 mois et donne un fichier CSV et un fichier Excel.';
  async function study(says) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const asked = [];
    const model = await fakeModel((r) => {
      const all = String(r.messages.at(-1).content);
      const task = all.split('# Ce qu’on te demande').at(-1);
      const who = /Tu es ([^,]+),/.exec(r.messages.map((m) => m.content).join('\n'))?.[1] || '';
      asked.push({ who, task, all });
      const own = says(who, task, r);
      if (own !== undefined) return own;
      if (/programme JavaScript/.test(task)) return program(0.05);
      if (who === 'Juge') return '1 : OUI';
      if (/Ce qui est établi/.test(task))
        return 'Le mois 3 donne 332 €.\n\n| Mois | Ventes |\n|---|---|\n| 1 | 300 |\n| 10 | 466 |\n| 12 | 521 |\n\nLe mois 10 donne 465,40 €.';
      return 'Le mois 12 atteint 513,10 €.';
    });
    const srv = await startWithModel(model, { researchOptions: { search: async () => ({ results: [] }), read: async () => null } });
    open.push(
      () => srv.stop().catch(() => {}),
      () => model.close()
    );
    const made = await srv.api('POST', '/api/research', {
      question: QUESTION,
      team: ['analyst', 'critic', 'checker', 'writer'].map((role) => ({ role })),
      level: 'quick',
      cap_usd: 2,
      max_minutes: 10,
    });
    const get = async () => (await srv.api('GET', `/api/research/${made.study.id}`)).study;
    await until(async () => (await get()).status === 'done', 'done', 60_000);
    return { srv, asked, s: await get() };
  }
  const read = async (srv, f) => (await srv.api('GET', `/api/files/${f.id}/preview`)).preview ?? (await srv.api('GET', `/api/files/${f.id}/preview`));

  it('gives one table, done twice, and the same figures everywhere', { timeout: 90_000 }, async () => {
    const { srv, s, asked } = await study(() => undefined);
    expect(s.report.figures).toMatchObject({ status: 'twice', by: 'analyst', second: 'checker', copied: false });
    expect(s.report.figures.rows.at(-1)).toEqual(['Total', 4775.14]);
    // The second program is written without the figures of the first.
    const second = asked.find((a) => a.who === 'Juge' && /programme JavaScript/.test(a.task));
    expect(second.all).not.toContain('330.75');
    // One table in the report, the right one; the wrong figures of the writer are gone.
    expect(s.markdown.match(/^\| ?-+/gm)).toHaveLength(1);
    expect(s.markdown).toContain('| 10 | 465,40 |');
    expect(s.markdown).not.toMatch(/\b(332|466|521)\b/);
    expect(s.markdown).toContain('Le mois 10 donne 465,40 €.');
    const files = s.events.at(-1).data.files;
    expect(
      files
        .filter((f) => !f.draft)
        .map((f) => f.name)
        .sort()
    ).toEqual(['chiffres.csv', 'chiffres.xlsx', 'rapport.docx', 'rapport.pdf']);
    for (const f of files.filter((x) => /csv|xlsx/.test(x.name))) expect(JSON.stringify(await read(srv, f)), f.name).toMatch(/465[.,]4/);
  });
  it('shows the two results when they do not agree, and marks the table', { timeout: 90_000 }, async () => {
    let n = 0;
    const { s } = await study((_who, task) => (/programme JavaScript/.test(task) ? program([0.05, 0.06, 0.07][n++ % 3]) : undefined));
    expect(s.report.figures.status).toBe('differs');
    expect(s.markdown).toMatch(/donne d’autres chiffres : \*non vérifié\*/);
    expect(s.events.some((e) => e.kind === 'disagreement' && /Mon calcul ne donne pas les mêmes chiffres/.test(e.body))).toBe(true);
  });
  it('asks a checker that says nothing another way, then tells it', { timeout: 90_000 }, async () => {
    const { s, asked } = await study((who, task) =>
      who === 'Juge' && !/programme JavaScript/.test(task)
        ? ''
        : who === 'Contradicteur'
          ? 'DÉSACCORD @Analyste : la hausse de 5 % n’est pas prouvée.'
          : undefined
    );
    expect(asked.filter((a) => a.who === 'Juge' && /désaccord/i.test(a.task)).length).toBeGreaterThan(2);
    expect(s.markdown).toContain('n’a pas répondu à tout, même relancé autrement');
    expect(s.markdown).toContain('Non tranché : à vous de juger.');
  });
});
