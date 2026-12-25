import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Immobilier', 'Property'),
  does: tr('Achat, location, prix, travaux.', 'Buying, renting, prices, works.'),
  mission: tr(
    'Regarde les prix, les loyers, les règles et les coûts cachés, avec la date et le lieu de chaque chiffre.',
    'Look at prices, rents, rules and hidden costs, with the date and place of each figure.'
  ),
  gives: tr('Les prix, les règles et les coûts cachés, datés et situés.', 'The prices, rules and hidden costs, with date and place.'),
  first: [
    { name: 'ANIL', site: 'anil.org' },
    { name: 'Observatoires des loyers', site: 'observatoires-des-loyers.org' },
    { name: 'data.gouv.fr', site: 'data.gouv.fr', base: 'datagouv' },
  ],
  words: ['property', 'housing', 'mortgage'],
  aka: ['agent immobilier', 'real estate'],
});
