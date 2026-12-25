import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Droit et démarches', 'Law and paperwork'),
  does: tr('Textes, contrats, démarches.', 'Laws, contracts, procedures.'),
  mission: tr(
    'Explique les démarches et les textes, cite les sources officielles. Tu ne remplaces pas un avocat : dis quand il en faut un.',
    'Explain the procedures and the laws, cite official sources. You do not replace a lawyer: say when one is needed.'
  ),
  gives: tr('Les règles qui s’appliquent, avec leur texte officiel.', 'The rules that apply, with their official text.'),
  words: ['legal', 'law', 'compliance'],
  aka: ['juriste', 'avocat', 'droit', 'lawyer', 'legal'],
  // Read by the code only (trades.mjs): the sites asked first, what is checked by itself, what is read again in its work.
  first: [
    { name: 'Légifrance', site: 'legifrance.gouv.fr', base: 'legifrance' },
    { name: 'EUR-Lex', site: 'eur-lex.europa.eu' },
    { name: 'CNIL', site: 'cnil.fr' },
  ],
  proofs: ['sums', 'laws'],
  tests: ['rule-without-text', 'text-without-date'],
  review: [
    tr('Chaque règle dit de quel texte et de quel article elle vient', 'Each rule says which text and which article it comes from'),
    tr('Le pays et la personne à qui la règle s’applique sont dits', 'The country and the person the rule applies to are said'),
    tr('La date d’entrée en vigueur, ou la version lue, est dite', 'The date it came into force, or the version read, is said'),
    tr('Une obligation, une recommandation et un avis sont distingués', 'An obligation, a recommendation and an opinion are told apart'),
    tr('Les cas où il faut un avocat ou l’autorité compétente sont dits', 'The cases that need a lawyer or the competent authority are said'),
  ],
});
