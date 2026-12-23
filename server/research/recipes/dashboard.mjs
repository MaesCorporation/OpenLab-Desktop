// A dashboard: one page with totals, bars and a table that can be searched and sorted, and the same data in Excel. The code
// brings the whole page; a model only takes the figures from the sources.
import { tr } from '../../i18n.mjs';
import { triedText } from '../build/app.mjs';
import { askTable, markdownTable, originOf, withProofs } from '../build/rows.mjs';
import { boardOf } from '../build/template.mjs';

export default {
  id: 'dashboard',
  name: ['Tableau de bord', 'Dashboard'],
  help: ['Des totaux, des barres et un tableau à trier, sur une page.', 'Totals, bars and a table to sort, on one page.'],
  gives: ['Page, Excel', 'Page, Excel'],
  words: { named: /\b(?:tableau de bord|dashboard)\b/, clear: /\b(?:tableau de bord|dashboard)\b/ },
  ask: [
    {
      id: 'follow',
      text: ['Que voulez-vous suivre ?', 'What do you want to follow?'],
      hint: ['Par exemple : les ventes par mois', 'For example: sales by month'],
    },
  ],
  specialists: [],
  level: 'balanced',

  plan: (_study, kit) => kit.simple(tr('Tableau de bord', 'Dashboard'), [kit.step('try', 'openlab')]),
  code: {
    result: (study, kit) => (study.report.build?.text ? `${study.report.build.text}\n\n${triedText(study.report.build.trial)}` : kit.notDone()),
  },

  async build(ctx) {
    const wish = ctx.answer('follow');
    const t = await askTable(
      ctx,
      `${tr('Rassemble les chiffres utiles pour un tableau de bord sur le sujet.', 'Gather the useful figures for a dashboard on the subject.')}${wish ? tr(` À suivre : ${wish}.`, ` To follow: ${wish}.`) : ''}`
    );
    if (!t) throw new Error(tr('les sources ne donnent pas de chiffres à suivre.', 'the sources give no figures to follow.'));
    const title = ctx.study.title;
    const full = withProofs(t);
    const page = boardOf({ title, from: originOf(t).replace(/\s*\[S\d+\]/g, ''), columns: full.columns, rows: full.rows });
    ctx.artifact({ title, type: 'html', content: page });
    await ctx.give(tr('tableau-de-bord.xlsx', 'dashboard.xlsx'), `# ${tr('Données', 'Data')}\n\n${markdownTable(full)}`);
    ctx.keep({
      by: 'template',
      kind: 'html',
      page: true,
      screens: [{ title }],
      tries: 0,
      trial: null,
      text: `${originOf(t)} ${tr('La page est dans la Bibliothèque.', 'The page is in the Library.')}\n\n${markdownTable({ columns: full.columns, rows: full.rows.slice(0, 15) })}`,
    });
  },
  checks: [],
};
