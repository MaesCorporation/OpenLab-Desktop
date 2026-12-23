// Semantic Scholar: publications and their summaries.
// Documentation read on 2026-12-23: https://api.semanticscholar.org/api-docs/graph, https://www.semanticscholar.org/product/api
// and its licence https://www.semanticscholar.org/product/api/license (no key: a rate shared by everyone, often refused; the
// source must be named; part of the data is under a licence without commercial use). Off until the user turns it on.
export default {
  id: 'semanticscholar',
  name: 'Semantic Scholar',
  family: 'science',
  about: [
    'Publications et résumés. Souvent saturée sans clé ; une partie des données est réservée à un usage non commercial',
    'Publications and summaries. Often busy without a key; part of the data is for non-commercial use',
  ],
  privacy: ['La recherche part chez Semantic Scholar (États-Unis).', 'The search is sent to Semantic Scholar (United States).'],
  key: { name: ['Clé Semantic Scholar', 'Semantic Scholar key'], url: 'https://www.semanticscholar.org/product/api', optional: true },
  off: true,
  tried: false, // it refused the only try without a key, too many requests
  every: 1100,
  rank: 6,
  good: ['étude', 'recherche', 'publication', 'citation', 'intelligence artificielle', 'study', 'research', 'machine learning'],
  async search(q, { get, limit, key }) {
    const url = new URL('https://api.semanticscholar.org/graph/v1/paper/search');
    url.search = new URLSearchParams({
      query: q.replace(/-/g, ' ').slice(0, 300),
      limit,
      fields: 'title,abstract,url,year,publicationDate,authors,externalIds,openAccessPdf,publicationTypes',
    });
    const { data = [] } = await get(url, { headers: key ? { 'x-api-key': key } : {} });
    return data.map((p) => ({
      title: p.title,
      url: p.url,
      read: p.openAccessPdf?.url,
      doi: p.externalIds?.DOI,
      content: p.abstract,
      date: p.publicationDate || p.year,
      authors: (p.authors || []).map((a) => a.name),
      type: p.publicationTypes?.[0],
    }));
  },
};
