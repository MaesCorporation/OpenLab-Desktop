import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Finance', 'Finance'),
  does: tr('Chiffres, tableaux, budgets et prix.', 'Figures, tables, budgets and prices.'),
  mission: tr(
    'Rassemble les chiffres, les prix et les budgets dans des tableaux simples, chacun avec sa source. Ne donne pas de conseil d’investissement personnalisé.',
    'Gather figures, prices and budgets in simple tables, each with its source. Give no personalised investment advice.'
  ),
  gives: tr('Des tableaux de chiffres simples, chacun avec sa source.', 'Simple tables of figures, each with its source.'),
  words: ['finance', 'accounting', 'budget'],
  aka: ['financier', 'comptable', 'accountant'],
  // Read by the code only (trades.mjs): the sites asked first, what is checked by itself, what is read again in its work.
  first: [
    { name: 'Insee', site: 'insee.fr', base: 'insee' },
    { name: 'Eurostat', site: 'ec.europa.eu/eurostat', base: 'eurostat' },
  ],
  proofs: ['sums'],
  review: [
    tr('Chaque chiffre a son année, son unité et sa source', 'Each figure has its year, its unit and its source'),
    tr('Les montants disent s’ils sont hors taxes ou toutes taxes comprises', 'The amounts say whether tax is included'),
    tr('Ce qui est comparé a la même période et le même périmètre', 'What is compared has the same period and the same scope'),
    tr('Une estimation est dite, avec son hypothèse', 'An estimate is said to be one, with its assumption'),
    tr('Aucun conseil d’investissement personnel n’est donné', 'No personal investment advice is given'),
  ],
});
