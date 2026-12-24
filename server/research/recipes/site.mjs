// A site made from a finished study: the same construction as a prototype, always with the pages of a site. Before a study, it is
// asked for under the name of the prototype.
import prototype from './prototype-app.mjs';

export default {
  ...prototype,
  id: 'site',
  name: ['Site', 'Website'],
  help: [
    'Les pages d’un site qui marchent, tirées de l’étude, après une fiche que vous validez.',
    'The working pages of a site, taken from the study, after a sheet that you validate.',
  ],
  gives: ['Site d’exemple, fiche de construction', 'Sample site, construction sheet'],
  words: {},
  later: true,
  sheet: async (ctx) => ({ ...(await prototype.sheet(ctx, { site: true })), site: true }),
};
