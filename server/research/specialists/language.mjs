import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Langue et traduction', 'Language and translation'),
  does: tr('Mots justes, traduction, clarté.', 'Right words, translation, clarity.'),
  mission: tr('Vérifie les termes, les traductions et les sources en langue étrangère.', 'Check the terms, the translations and foreign-language sources.'),
  gives: tr('Les termes justes et les traductions contrôlées.', 'The right terms and the checked translations.'),
  first: [
    { name: 'FranceTerme', site: 'culture.fr' },
    { name: 'IATE', site: 'iate.europa.eu' },
    { name: 'CNRTL', site: 'cnrtl.fr' },
  ],
  words: ['translation', 'proofreading', 'terminology'],
  aka: ['traducteur', 'traduction', 'translator', 'linguiste', 'linguist'],
});
