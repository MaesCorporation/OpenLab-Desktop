// data.gouv.fr: the public data of France. What is found is the description of a dataset and its files, not its figures.
// Documentation read on 2026-12-23: https://guides.data.gouv.fr/api-de-data.gouv.fr/reference and
// https://www.data.gouv.fr/api/1/swagger.json (reading needs no key; no limit is given, one request a second here).
import { lines, plain } from './_help.mjs';

export default {
  id: 'datagouv',
  name: 'data.gouv.fr',
  family: 'stats',
  about: ['Jeux de données publics français', 'French public datasets'],
  privacy: ['La recherche part chez data.gouv.fr.', 'The search is sent to data.gouv.fr.'],
  every: 1000,
  rank: 4,
  good: ['données', 'open data', 'jeu de données', 'fichier', 'commune', 'département', 'région', 'france', 'dataset'],
  async search(q, { get, limit }) {
    const url = new URL('https://www.data.gouv.fr/api/2/datasets/search/');
    url.search = new URLSearchParams({ q: q.slice(0, 300), page_size: limit });
    const { data } = await get(url);
    return data.map((d) => ({
      title: d.title,
      url: d.page || d.self_web_url || `https://www.data.gouv.fr/datasets/${d.slug || d.id}`,
      content: `${plain(d.description)}\n\n${lines([
        ['Producteur', d.organization?.name],
        ['Période', d.temporal_coverage && `${String(d.temporal_coverage.start).slice(0, 10)} – ${String(d.temporal_coverage.end || '').slice(0, 10)}`],
        ['Mis à jour', String(d.last_update || d.last_modified || '').slice(0, 10)],
        ['Licence', d.license],
      ])}`,
      date: d.last_update || d.last_modified,
      authors: d.organization?.name,
      type: 'jeu de données',
      lang: 'fr',
    }));
  },
};
