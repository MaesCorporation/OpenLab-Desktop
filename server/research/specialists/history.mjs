import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Histoire et contexte', 'History and context'),
  does: tr('D’où vient le sujet, ce qui a changé.', 'Where the subject comes from, what changed.'),
  mission: tr('Donne le contexte utile et les dates, sans anachronisme.', 'Give the useful context and dates, without anachronism.'),
  gives: tr('Les dates et les changements utiles pour comprendre.', 'The dates and changes that help to understand.'),
  first: [
    { name: 'Gallica', site: 'gallica.bnf.fr', base: 'gallica' },
    { name: 'Persée', site: 'persee.fr' },
    { name: 'Vie publique', site: 'vie-publique.fr' },
  ],
  words: ['history', 'timeline', 'archives'],
  aka: ['historien', 'historian'],
});
