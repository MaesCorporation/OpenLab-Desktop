import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Environnement', 'Environment'),
  does: tr('Climat, énergie, déchets, impact.', 'Climate, energy, waste, impact.'),
  mission: tr(
    'Regarde l’impact sur l’environnement, l’énergie et les règles qui s’appliquent. Appuie-toi sur les agences publiques et les études. Donne les ordres de grandeur et leurs limites.',
    'Look at the impact on the environment, energy and the rules that apply. Rely on public agencies and studies. Give orders of magnitude and their limits.'
  ),
  aka: ['écologie', 'climat', 'ecology', 'climate'],
});
