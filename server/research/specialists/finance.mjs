import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Finance', 'Finance'),
  does: tr('Chiffres, tableaux, budgets et prix.', 'Figures, tables, budgets and prices.'),
  mission: tr(
    'Rassemble les chiffres, les prix et les budgets dans des tableaux simples, chacun avec sa source. Ne donne pas de conseil d’investissement personnalisé.',
    'Gather figures, prices and budgets in simple tables, each with its source. Give no personalised investment advice.'
  ),
  aka: ['financier', 'comptable', 'accountant'],
});
