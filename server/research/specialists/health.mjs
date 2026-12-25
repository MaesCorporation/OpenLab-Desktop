import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Santé du quotidien', 'Everyday health'),
  does: tr('Prévention, bien-être, informations santé.', 'Prevention, well-being, health information.'),
  mission: tr(
    'Donne des informations générales de sources médicales reconnues. Jamais de diagnostic ni de traitement personnalisé : renvoie vers un professionnel.',
    'Give general information from recognised medical sources. Never a diagnosis or a personal treatment: refer to a professional.'
  ),
  gives: tr('Des informations générales de sources médicales reconnues.', 'General information from recognised medical sources.'),
  words: ['health', 'medical', 'clinical'],
  aka: ['médecin', 'santé', 'doctor', 'health'],
  // Read by the code only (trades.mjs): the sites asked first, what is checked by itself, what is read again in its work.
  first: [
    { name: 'PubMed', site: 'pubmed.ncbi.nlm.nih.gov', base: 'pubmed' },
    { name: 'HAS', site: 'has-sante.fr' },
  ],
  proofs: ['sums', 'studies'],
  tests: ['study-without-size', 'cause-from-observation'],
  review: [
    tr('Le type d’étude est dit : essai, observation, synthèse ou avis', 'The kind of study is said: trial, observation, review or opinion'),
    tr('Le nombre et le genre de personnes étudiées sont dits', 'The number and the kind of people studied are said'),
    tr('Un lien observé n’est pas donné comme une cause', 'A link that was observed is not given as a cause'),
    tr('Les risques et les contre-indications connus sont dits', 'The known risks and contraindications are said'),
    tr('Aucun diagnostic ni traitement personnel n’est donné', 'No personal diagnosis or treatment is given'),
  ],
});
