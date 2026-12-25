import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Statisticien', 'Statistician'),
  does: tr('Données, méthodes, marges d’erreur, liens et causes.', 'Data, methods, margins of error, links and causes.'),
  mission: tr(
    'Juge la solidité des chiffres : d’où ils viennent, combien de personnes, quelle marge d’erreur. Sépare un lien d’une cause.',
    'Judge how solid the figures are: where they come from, how many people, what margin of error. Tell a link from a cause.'
  ),
  method: [
    tr('Dire l’origine et la date des données', 'Say the origin and the date of the data'),
    tr('Juger la taille et le choix de l’échantillon', 'Judge the size and the choice of the sample'),
    tr('Séparer les liens des causes', 'Tell links from causes'),
    tr('Dire ce que les chiffres ne permettent pas', 'Say what the figures do not allow'),
  ],
  limits: tr('Ne conclus pas au-delà des données du dossier.', 'Do not conclude beyond the data of the file.'),
  gives: tr('Un avis sur la solidité de chaque chiffre important.', 'An opinion on how solid each important figure is.'),
  words: ['statistics', 'sampling', 'data'],
  aka: ['statisticienne', 'statistiques', 'statistics', 'data scientist'],
  // Read by the code only (trades.mjs): the sites asked first, what is checked by itself, what is read again in its work.
  first: [
    { name: 'Insee', site: 'insee.fr', base: 'insee' },
    { name: 'Eurostat', site: 'ec.europa.eu/eurostat', base: 'eurostat' },
  ],
  proofs: ['sums', 'studies'],
  tests: ['study-without-size', 'cause-from-observation'],
  review: [
    tr('Chaque chiffre a son année, son unité et sa source', 'Each figure has its year, its unit and its source'),
    tr('La population comptée et la taille de l’échantillon sont dites', 'The population counted and the size of the sample are said'),
    tr('Un pourcentage dit de quoi il est la part', 'A percentage says what it is a share of'),
    tr('Points et pourcentages ne sont pas confondus', 'Points and percentages are not mixed up'),
    tr('Un lien n’est pas donné comme une cause', 'A link is not given as a cause'),
  ],
});
