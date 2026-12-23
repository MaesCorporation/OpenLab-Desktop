// Crossref: the references of scientific publications, with their DOI.
// Documentation read on 2026-12-23: https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/
// (no key; one list a second, one at a time, for those who give no address).
import { list, plain } from './_help.mjs';

export default {
  id: 'crossref',
  name: 'Crossref',
  family: 'science',
  about: ['Références scientifiques et DOI, toutes disciplines', 'Scientific references and DOI, all subjects'],
  privacy: ['La recherche part chez Crossref.', 'The search is sent to Crossref.'],
  every: 1100,
  rank: 5,
  good: ['doi', 'article scientifique', 'publication', 'référence', 'bibliographie', 'revue scientifique', 'journal article', 'reference', 'literature review'],
  async search(q, { get, limit }) {
    const url = new URL('https://api.crossref.org/works');
    url.search = new URLSearchParams({ query: q.slice(0, 300), rows: limit, select: 'DOI,title,abstract,URL,issued,author,type,container-title' });
    const { message } = await get(url);
    return message.items.map((w) => ({
      title: plain(list(w.title)[0]),
      url: w.URL,
      doi: w.DOI,
      content: plain(w.abstract),
      snippet: plain(w.abstract) || [list(w['container-title'])[0], w.issued?.['date-parts']?.[0]?.[0]].filter(Boolean).join(', '),
      date: w.issued?.['date-parts']?.[0],
      authors: list(w.author).map((a) => a.name || [a.given, a.family].filter(Boolean).join(' ')),
      type: w.type,
    }));
  },
};
