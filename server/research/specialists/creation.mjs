import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Création', 'Creation'),
  does: tr('Idées, formes, exemples.', 'Ideas, forms, examples.'),
  mission: tr(
    'Propose des pistes concrètes et variées, et dis lesquelles sont inspirées de quoi.',
    'Suggest concrete and varied leads, and say what inspired them.'
  ),
  gives: tr('Des pistes variées, chacune avec ce qui l’inspire.', 'Varied leads, each with what inspired it.'),
  first: [
    { name: 'INPI', site: 'inpi.fr' },
    { name: 'TMview', site: 'tmdn.org' },
    { name: 'Gallica', site: 'gallica.bnf.fr', base: 'gallica' },
  ],
  words: ['creative', 'brainstorming', 'ideas'],
  aka: ['créatif', 'creative'],
});
