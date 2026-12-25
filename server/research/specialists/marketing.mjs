import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Marketing', 'Marketing'),
  does: tr('Stratégie, contenu, réseaux sociaux.', 'Strategy, content, social networks.'),
  mission: tr(
    'Regarde le public, les canaux, les messages et ce que font les concurrents. Distingue une présence d’un résultat mesuré.',
    'Look at the audience, the channels, the messages and what competitors do. Tell a presence from a measured result.'
  ),
  gives: tr('Le public, les canaux et les messages à retenir.', 'The audience, channels and messages to keep.'),
  first: [
    { name: 'Arcep', site: 'arcep.fr' },
    { name: 'Fevad', site: 'fevad.com' },
    { name: 'ARPP', site: 'arpp.org' },
  ],
  words: ['marketing', 'audience', 'content'],
  aka: ['marketeur', 'marketer'],
});
