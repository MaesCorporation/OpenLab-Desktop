// OpenAlex: publications of all subjects, with their summary and where to read them for free.
// Documentation read on 2026-12-23: https://help.openalex.org/api/authentication/ and https://help.openalex.org/api/searching/
// (works without a key for a light use; a free key gives a daily budget ten times larger).
import { list } from './_help.mjs';

/** The summary is given as « word → its places ». */
const summary = (index) => {
  const out = [];
  for (const [word, at] of Object.entries(index || {})) for (const i of at) out[i] = word;
  return out.join(' ').replace(/\s+/g, ' ').trim();
};

export default {
  id: 'openalex',
  name: 'OpenAlex',
  family: 'science',
  about: ['Publications de toutes disciplines, avec leurs résumés', 'Publications of all subjects, with their summaries'],
  privacy: ['La recherche part chez OpenAlex.', 'The search is sent to OpenAlex.'],
  key: { name: ['Clé OpenAlex', 'OpenAlex key'], url: 'https://openalex.org/settings/api', optional: true },
  every: 500,
  rank: 3,
  good: [
    'étude',
    'recherche',
    'publication',
    'scientifique',
    'efficacité',
    'méta-analyse',
    'revue de littérature',
    'study',
    'studies',
    'research',
    'evidence',
    'effectiveness',
  ],
  async search(q, { get, limit, key }) {
    const url = new URL('https://api.openalex.org/works');
    url.search = new URLSearchParams({
      search: q.slice(0, 300),
      per_page: limit,
      select: 'id,doi,title,publication_date,authorships,abstract_inverted_index,primary_location,open_access,type,language',
      ...(key ? { api_key: key } : {}),
    });
    const { results } = await get(url);
    return results.map((w) => ({
      title: w.title,
      url: w.primary_location?.landing_page_url || w.doi || w.id,
      read: w.open_access?.oa_url,
      doi: w.doi,
      content: summary(w.abstract_inverted_index),
      snippet: w.primary_location?.source?.display_name,
      date: w.publication_date,
      authors: list(w.authorships).map((a) => a.author?.display_name),
      type: w.type,
      lang: w.language,
    }));
  },
};
