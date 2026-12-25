// A site: the same construction as a prototype, always with the pages of a site. In a sentence, “a website” is read as a prototype;
// ticked, or made from a finished study, it is this one.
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
  sheet: async (ctx) => ({ ...(await prototype.sheet(ctx, { site: true })), site: true }),
};
