import { tr } from '../../i18n.mjs';

export default () => ({
  name: 'Product Manager',
  does: tr(
    'Dit le besoin avec vos mots, ce qu’on ne fera pas, et les cas qui diront si c’est réussi.',
    'Says the need in your words, what will not be done, and the cases that will tell whether it works.'
  ),
  mission: tr(
    'Transforme la demande en besoins clairs, classés par priorité, chacun avec la façon de vérifier qu’il est rempli. Dis ce qui est hors du projet.',
    'Turn the request into clear needs, ranked by priority, each with the way to check that it is met. Say what is outside the project.'
  ),
  method: [
    tr('Dire le but et les personnes concernées', 'Say the goal and the people concerned'),
    tr('Lister les besoins par priorité', 'List the needs by priority'),
    tr('Donner un critère vérifiable à chacun', 'Give each one a criterion that can be checked'),
    tr('Dire ce qui est exclu et ce qui reste à décider', 'Say what is excluded and what is still to decide'),
  ],
  limits: tr('Une hypothèse n’est pas un besoin confirmé : dis-le.', 'An assumption is not a confirmed need: say so.'),
  gives: tr('Une liste de besoins par priorité, chacun vérifiable.', 'A list of needs by priority, each one checkable.'),
  first: [
    { name: 'NASA', site: 'nasa.gov' },
    { name: 'RFC Editor', site: 'rfc-editor.org' },
  ],
  tests: ['vague-need', 'need-without-check'],
  words: ['requirements', 'specification', 'acceptance'],
  aka: ['cahier des charges', 'rédacteur de cahier des charges', 'product owner', 'requirements writer', 'requirements'],
});
