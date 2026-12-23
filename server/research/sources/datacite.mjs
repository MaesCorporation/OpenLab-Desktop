// DataCite: the DOI of datasets, reports and preprints of thousands of archives.
// Documentation read on 2026-12-23: https://support.datacite.org/docs/api-queries and
// https://support.datacite.org/docs/rate-limit (no key; 500 requests in five minutes for who gives no address).
import { list, plain, plainQuery } from './_help.mjs';

export default {
  id: 'datacite',
  name: 'DataCite',
  family: 'science',
  about: ['Jeux de données et rapports de milliers d’archives', 'Datasets and reports of thousands of archives'],
  privacy: ['La recherche part chez DataCite.', 'The search is sent to DataCite.'],
  every: 1000,
  wait: 45_000,
  rank: 8,
  good: ['jeu de données', 'données de recherche', 'doi', 'dataset', 'research data'],
  async search(q, { get, limit }) {
    const { data } = await get(`https://api.datacite.org/dois?${new URLSearchParams({ query: plainQuery(q), 'page[size]': limit })}`, { timeout: 30_000 });
    return data.map(({ attributes: d }) => ({
      title: plain(list(d.titles)[0]?.title),
      url: d.url || `https://doi.org/${d.doi}`,
      doi: d.doi,
      content: plain(list(d.descriptions).find((x) => x.descriptionType === 'Abstract')?.description || list(d.descriptions)[0]?.description),
      snippet: typeof d.publisher === 'string' ? d.publisher : d.publisher?.name,
      date: list(d.dates).find((x) => x.dateType === 'Issued')?.date || d.publicationYear,
      authors: list(d.creators).map((c) => c.name),
      type: d.types?.resourceTypeGeneral,
      lang: d.language,
    }));
  },
};
