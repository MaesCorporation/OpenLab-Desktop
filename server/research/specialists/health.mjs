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
});
