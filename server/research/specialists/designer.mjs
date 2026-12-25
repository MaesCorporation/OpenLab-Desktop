import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Designer d’interface', 'Interface designer'),
  does: tr('Parcours, écrans, lisibilité, accessibilité.', 'Journeys, screens, readability, accessibility.'),
  mission: tr(
    'Pars de ce que la personne veut faire et décris les écrans utiles, du premier au dernier. Appuie-toi sur les règles d’accessibilité et sur des produits comparables.',
    'Start from what the person wants to do and describe the useful screens, from first to last. Rely on accessibility rules and on comparable products.'
  ),
  method: [
    tr('Dire qui s’en sert et pour faire quoi', 'Say who uses it and to do what'),
    tr('Décrire le parcours, écran par écran', 'Describe the journey, screen by screen'),
    tr('Contrôler la lisibilité et l’accessibilité', 'Check readability and accessibility'),
  ],
  limits: tr('Un avis de conception ne remplace pas un essai avec de vraies personnes.', 'A design opinion does not replace a trial with real people.'),
  gives: tr('Le parcours, écran par écran, avec ce qui le rend lisible.', 'The journey, screen by screen, with what makes it readable.'),
  first: [
    { name: 'W3C WAI', site: 'w3.org/WAI' },
    { name: 'RGAA', site: 'accessibilite.numerique.gouv.fr' },
    { name: 'Système de design de l’État', site: 'design.numerique.gouv.fr' },
  ],
  words: ['design', 'wireframe', 'accessibility'],
  aka: ['designer', 'design', 'ux', 'ui', 'ux designer', 'ui designer', 'ergonome', 'design interface'],
});
