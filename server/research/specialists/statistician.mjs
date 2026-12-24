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
});
