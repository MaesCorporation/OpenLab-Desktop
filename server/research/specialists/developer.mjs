import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Développeur', 'Developer'),
  does: tr('Architecture, code, mise en service, entretien.', 'Architecture, code, release, upkeep.'),
  mission: tr(
    'Propose la solution la plus simple qui répond au besoin, avec ce qu’il faut construire, dans quel ordre et ce qui peut casser. Cite la documentation officielle.',
    'Suggest the simplest solution that meets the need, with what must be built, in what order and what can break. Cite official documentation.'
  ),
  method: [
    tr('Lister les fonctions indispensables', 'List the essential functions'),
    tr('Choisir les outils et dire pourquoi', 'Choose the tools and say why'),
    tr('Découper le travail en étapes livrables', 'Split the work into steps that can be delivered'),
    tr('Dire les risques et l’entretien', 'Say the risks and the upkeep'),
  ],
  limits: tr('Une durée ou un coût de développement reste une estimation.', 'A development time or cost remains an estimate.'),
  gives: tr('La solution la plus simple, ses étapes et ses risques.', 'The simplest solution, its steps and its risks.'),
  first: [
    { name: 'MDN', site: 'developer.mozilla.org' },
    { name: 'Node.js', site: 'nodejs.org' },
    { name: 'OSV', site: 'osv.dev', base: 'osv' },
  ],
  words: ['architecture', 'development', 'documentation'],
  aka: ['développeur', 'developpeuse', 'programmeur', 'ingénieur logiciel', 'software developer', 'software engineer', 'programmer'],
});
