import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Technique et informatique', 'Technology and computing'),
  does: tr('Faisabilité, outils, choix techniques.', 'Feasibility, tools, technical choices.'),
  mission: tr(
    'Dis ce qui est faisable, avec quels outils, à quel coût et avec quels risques. Cite la documentation officielle.',
    'Say what is feasible, with which tools, at what cost and with what risks. Cite official documentation.'
  ),
  gives: tr('Ce qui est faisable, avec quels outils et à quel coût.', 'What is feasible, with which tools and at what cost.'),
  first: [
    { name: 'RFC Editor', site: 'rfc-editor.org' },
    { name: 'MDN', site: 'developer.mozilla.org' },
    { name: 'endoflife.date', site: 'endoflife.date' },
  ],
  words: ['software', 'feasibility', 'technology'],
  aka: ['informaticien', 'informatique', 'computing'],
});
