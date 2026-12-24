// A financial Excel that recalculates: the amounts are typed once, everything else is a formula. The lines, the totals and what
// is supposed are those of the business plan of the same study, when there is one: see build/budget.mjs.
import { tr } from '../../i18n.mjs';
import { budgetBook, budgetTables, closeBudget, makeBudget } from '../build/budget.mjs';
import plan from './business-plan.mjs';

export default {
  id: 'financial-model',
  name: ['Excel financier', 'Financial Excel'],
  help: [
    'Un budget sur douze mois qui se recalcule : changez un montant, les totaux suivent. Ce qui est supposé est marqué.',
    'A twelve-month budget that recalculates: change an amount and the totals follow. What is supposed is marked.',
  ],
  gives: ['Excel avec formules', 'Excel with formulas'],
  words: {
    named:
      /\b(?:(?:excel|tableur|modele|previsionnel|plan) financier|(?:excel|tableur|classeur) (?:du|de|pour le) budget|financial (?:excel|spreadsheet|model|forecast)|budget (?:excel|spreadsheet))\b/,
    clear: /\b(?:(?:excel|modele|previsionnel) financier|financial (?:excel|spreadsheet|model|forecast))\b/,
  },
  ask: plan.ask.filter((q) => q.id === 'known'),
  specialists: ['finance'],
  level: 'balanced',
  facts: true,
  limits: plan.limits,

  plan: (study, kit) => plan.plan(study, kit, tr('Excel financier', 'Financial Excel')),
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const budget = closeBudget(ctx, await makeBudget(ctx, { reuse: true }));
    ctx.keep({ text: budgetTables(budget).join('\n\n').replace(/^##/gm, '###'), sums: budget.sums });
    await ctx.give(tr('modele-financier.xlsx', 'financial-model.xlsx'), budgetBook(budget, { months: true }));
  },
  checks: [],
};
