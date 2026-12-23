import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Emploi', 'Jobs'),
  does: tr('Métiers, formation, recrutement.', 'Occupations, training, recruitment.'),
  mission: tr(
    'Regarde les métiers, les salaires, les formations et les démarches, avec des sources publiques.',
    'Look at occupations, pay, training and procedures, with public sources.'
  ),
  aka: ['recruteur', 'recruiter'],
});
