// Zenodo: datasets, reports and software put down by researchers.
// Documentation read on 2026-12-23: https://developers.zenodo.org/ (no key to search; 30 searches a minute).
import { list, plain, plainQuery } from './_help.mjs';

export default {
  id: 'zenodo',
  name: 'Zenodo',
  family: 'science',
  about: ['Jeux de données, rapports et logiciels de chercheurs', 'Datasets, reports and software of researchers'],
  privacy: ['La recherche part chez Zenodo.', 'The search is sent to Zenodo.'],
  every: 2000,
  rank: 7,
  good: ['jeu de données', 'données de recherche', 'rapport technique', 'dataset', 'research data'],
  async search(q, { get, limit }) {
    const { hits } = await get(`https://zenodo.org/api/records?${new URLSearchParams({ q: plainQuery(q), size: limit, sort: 'bestmatch' })}`);
    return hits.hits.map((r) => ({
      title: r.metadata.title,
      url: r.links?.self_html || r.doi_url,
      doi: r.doi,
      content: plain(r.metadata.description),
      date: r.metadata.publication_date,
      authors: list(r.metadata.creators).map((c) => c.name),
      type: r.metadata.resource_type?.title,
      lang: r.metadata.language,
    }));
  },
};
