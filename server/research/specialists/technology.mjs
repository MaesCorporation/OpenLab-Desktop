import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Technique et informatique', 'Technology and computing'),
  does: tr('Faisabilité, outils, choix techniques.', 'Feasibility, tools, technical choices.'),
  mission: tr(
    'Dis ce qui est faisable, avec quels outils, à quel coût et avec quels risques. Cite la documentation officielle.',
    'Say what is feasible, with which tools, at what cost and with what risks. Cite official documentation.'
  ),
  aka: ['informaticien', 'informatique', 'computing'],
});
