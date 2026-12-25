import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Cyberdéfense', 'Cyber defence'),
  does: tr('Faiblesses, protections, plan de correction.', 'Weaknesses, protections, fixing plan.'),
  mission: tr(
    'Analyse défensive, seulement sur ce que l’utilisateur possède ou est autorisé à tester : faiblesses possibles et scénarios d’attaque à partir du dossier, puis détection, corrections et plan priorisé, avec la gravité et les limites. Aucune action contre un tiers, aucun outil offensif lancé.',
    'Defensive analysis, only on what the user owns or may test: possible weaknesses and attack scenarios from the file, then detection, fixes and a prioritised plan, with severity and limits. No action against a third party, no offensive tool run.'
  ),
  gives: tr('Les faiblesses possibles et un plan de correction par priorité.', 'The possible weaknesses and a prioritised fixing plan.'),
  first: [
    { name: 'CERT-FR', site: 'cert.ssi.gouv.fr' },
    { name: 'OWASP Cheat Sheets', site: 'cheatsheetseries.owasp.org' },
    { name: 'OSV', site: 'osv.dev', base: 'osv' },
  ],
  words: ['cybersecurity', 'threat', 'vulnerability'],
  aka: ['cybersécurité', 'sécurité informatique', 'cybersecurity'],
});
