import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Emploi', 'Jobs'),
  does: tr('Métiers, formation, recrutement.', 'Occupations, training, recruitment.'),
  mission: tr(
    'Regarde les métiers, les salaires, les formations et les démarches, avec des sources publiques.',
    'Look at occupations, pay, training and procedures, with public sources.'
  ),
  gives: tr('Les métiers, les salaires et les démarches, avec leur date.', 'The occupations, pay and procedures, with their date.'),
  first: [
    { name: 'France Travail', site: 'francetravail.org' },
    { name: 'Onisep', site: 'onisep.fr' },
    { name: 'Dares', site: 'dares.travail-emploi.gouv.fr' },
  ],
  words: ['recruitment', 'careers', 'salary'],
  aka: ['recruteur', 'recruiter'],
});
