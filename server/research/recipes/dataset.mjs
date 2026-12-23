// A data set: CSV, Excel, and a dictionary that says what each column holds. The dictionary is written by the code.
import { tr } from '../../i18n.mjs';
import { askTable, markdownTable, originOf, withProofs } from '../build/rows.mjs';

/** What a column holds, read in its cells. */
export function dictionary({ columns, rows }) {
  return columns.map((name, c) => {
    const all = rows.map((r) => r[c]).filter((v) => v !== '' && v !== null && v !== undefined);
    const numbers = all.filter((v) => typeof v === 'number');
    const kind = !all.length
      ? tr('vide', 'empty')
      : numbers.length === all.length
        ? tr('nombre', 'number')
        : numbers.length
          ? tr('nombre et texte', 'number and text')
          : tr('texte', 'text');
    const unit = /\(([^()]{1,20})\)\s*$/.exec(name)?.[1] || '';
    const range =
      numbers.length && numbers.length === all.length
        ? tr(`de ${Math.min(...numbers)} à ${Math.max(...numbers)}`, `from ${Math.min(...numbers)} to ${Math.max(...numbers)}`)
        : tr(`${new Set(all.map(String)).size} valeur(s) différente(s)`, `${new Set(all.map(String)).size} different value(s)`);
    return [name, kind, unit, `${all.length} / ${rows.length}`, range, String(all[0] ?? '')];
  });
}
const HEAD = () => [
  tr('Colonne', 'Column'),
  tr('Sorte', 'Kind'),
  tr('Unité', 'Unit'),
  tr('Remplies', 'Filled'),
  tr('Valeurs', 'Values'),
  tr('Exemple', 'Example'),
];

export default {
  id: 'dataset',
  name: ['Jeu de données', 'Data set'],
  help: [
    'Un tableau à réutiliser, avec la source de chaque ligne et le sens de chaque colonne.',
    'A table to use again, with the source of each line and the meaning of each column.',
  ],
  gives: ['CSV, Excel, dictionnaire', 'CSV, Excel, dictionary'],
  words: { named: /\b(?:jeu de donnees|data ?set|base de donnees|tableau de donnees)\b/, clear: /\b(?:jeu de donnees|data ?set)\b/ },
  ask: [
    {
      id: 'columns',
      text: ['Quelles colonnes voulez-vous ?', 'Which columns do you want?'],
      hint: ['Par exemple : ville, population, année', 'For example: city, population, year'],
    },
  ],
  specialists: [],
  level: 'balanced',

  plan: (_study, kit) => kit.simple(tr('Jeu de données', 'Data set')),
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const wish = ctx.answer('columns');
    const t = await askTable(
      ctx,
      `${tr('Rassemble les données que demande le sujet, dans un tableau.', 'Gather the data the subject asks for, in a table.')}${wish ? tr(` Colonnes voulues : ${wish}.`, ` Columns wanted: ${wish}.`) : ''}`
    );
    if (!t) throw new Error(tr('les sources ne donnent pas de quoi faire un tableau.', 'the sources do not give what to make a table.'));
    const full = withProofs(t);
    const about = { columns: HEAD(), rows: dictionary(full) };
    await ctx.give(tr('donnees.csv', 'data.csv'), markdownTable(full));
    await ctx.give(
      tr('donnees.xlsx', 'data.xlsx'),
      `# ${tr('Données', 'Data')}\n\n${markdownTable(full)}\n\n# ${tr('Dictionnaire', 'Dictionary')}\n\n${markdownTable(about)}`
    );
    ctx.keep({
      rows: t.rows.length,
      text: [
        `${originOf(t)} ${tr(`${t.rows.length} lignes, ${t.columns.length} colonnes.`, `${t.rows.length} lines, ${t.columns.length} columns.`)}`,
        t.rows.length > 10 && tr('Les 10 premières lignes :', 'The first 10 lines:'),
        markdownTable({ columns: full.columns, rows: full.rows.slice(0, 10) }),
        `**${tr('Dictionnaire des colonnes', 'Dictionary of the columns')}**`,
        markdownTable(about),
      ]
        .filter(Boolean)
        .join('\n\n'),
    });
  },
  checks: [(ctx) => (ctx.build.rows ? [] : [tr('Le jeu de données est vide.', 'The data set is empty.')])],
};
