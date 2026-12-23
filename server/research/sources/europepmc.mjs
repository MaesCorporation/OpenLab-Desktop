// Europe PMC: life sciences, with the whole text of the open articles.
// Documentation read on 2026-12-23: https://europepmc.org/RestfulWebService (no key, no limit given) and
// https://europepmc.org/Copyright (each article keeps its own licence).
import { list, plain, plainQuery } from './_help.mjs';

const API = 'https://www.ebi.ac.uk/europepmc/webservices/rest';

export default {
  id: 'europepmc',
  name: 'Europe PMC',
  family: 'science',
  about: ['Santé et sciences de la vie, avec le texte entier des articles ouverts', 'Health and life sciences, with the whole text of open articles'],
  privacy: ['La recherche part chez Europe PMC.', 'The search is sent to Europe PMC.'],
  every: 500,
  rank: 2,
  good: ['santé', 'maladie', 'médical', 'traitement', 'biologie', 'génétique', 'épidémie', 'nutrition', 'health', 'disease', 'biology', 'genetic', 'epidemic'],
  sample: 'sleep',
  async search(q, { get, limit }) {
    const { resultList } = await get(`${API}/search?${new URLSearchParams({ query: plainQuery(q), format: 'json', resultType: 'core', pageSize: limit })}`);
    return list(resultList?.result).map((a) => ({
      title: plain(a.title),
      url: `https://europepmc.org/article/${a.source}/${a.id}`,
      read: a.isOpenAccess === 'Y' && a.pmcid ? `${API}/${a.pmcid}/fullTextXML` : '',
      doi: a.doi,
      content: plain(a.abstractText),
      date: a.firstPublicationDate || a.pubYear,
      authors: list(a.authorList?.author).map((x) => x.fullName),
      type: 'article',
      lang: a.language,
    }));
  },
};
