// HAL, the open archive of French research.
// Documentation read on 2026-12-23: https://api.archives-ouvertes.fr/docs/search
// No key. No limit is given: one request a second here.
import { list, plainQuery } from './_help.mjs';

export default {
  id: 'hal',
  name: 'HAL',
  family: 'science',
  about: ['Publications scientifiques françaises', 'French scientific publications'],
  privacy: ['La recherche part chez HAL.', 'The search is sent to HAL.'],
  every: 1000,
  rank: 2,
  good: [
    'recherche',
    'étude',
    'université',
    'sociologie',
    'économie',
    'urbanisme',
    'pédagogie',
    'psychologie',
    'environnement',
    'climat',
    'télétravail',
    'société',
  ],
  async search(q, { get, limit }) {
    const url = new URL('https://api.archives-ouvertes.fr/search/');
    url.search = new URLSearchParams({
      q: plainQuery(q),
      rows: limit,
      wt: 'json',
      fl: 'title_s,abstract_s,uri_s,publicationDate_s,authFullName_s,docType_s,language_s,doiId_s,fileMain_s',
    });
    const { response } = await get(url);
    return response.docs.map((d) => ({
      title: list(d.title_s)[0],
      url: d.uri_s,
      content: list(d.abstract_s).join('\n\n'),
      read: d.fileMain_s,
      date: d.publicationDate_s,
      authors: d.authFullName_s,
      type: d.docType_s,
      lang: list(d.language_s)[0],
      doi: d.doiId_s,
    }));
  },
};
