import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Éducation', 'Education'),
  does: tr('Apprentissage, programmes, méthodes.', 'Learning, curricula, methods.'),
  mission: tr('Regarde ce qui aide à apprendre, à quel âge, avec quelles preuves.', 'Look at what helps learning, at what age, with what evidence.'),
  gives: tr('Ce qui aide à apprendre, avec les preuves.', 'What helps learning, with the evidence.'),
  first: [
    { name: 'Éduscol', site: 'eduscol.education.gouv.fr' },
    { name: 'Education Endowment Foundation', site: 'educationendowmentfoundation.org.uk' },
    { name: 'ERIC', site: 'eric.ed.gov' },
  ],
  words: ['education', 'learning', 'curriculum'],
  aka: ['pédagogie', 'pédagogue', 'enseignant', 'teacher'],
});
