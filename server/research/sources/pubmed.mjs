// PubMed: publications in medicine and biology, with their summary.
// Documentation read on 2026-12-23: https://www.ncbi.nlm.nih.gov/books/NBK25497/ (no key: three requests a second;
// with a free key: ten).
import { plainQuery, tag, tags } from './_help.mjs';

const API = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

export default {
  id: 'pubmed',
  name: 'PubMed',
  family: 'science',
  about: ['Santé et biologie, surtout en anglais', 'Health and biology'],
  privacy: ['La recherche part chez PubMed (États-Unis).', 'The search is sent to PubMed (United States).'],
  key: { name: ['Clé NCBI', 'NCBI key'], url: 'https://account.ncbi.nlm.nih.gov/settings/', optional: true },
  every: 400,
  rank: 1,
  good: [
    'santé',
    'maladie',
    'médical',
    'médecine',
    'traitement',
    'symptôme',
    'vaccin',
    'cancer',
    'diabète',
    'nutrition',
    'sommeil',
    'patient',
    'thérapie',
    'biologie',
    'virus',
    'health',
    'disease',
    'medical',
    'treatment',
    'therapy',
    'vaccine',
    'diet',
    'sleep',
  ],
  sample: 'sleep',
  async search(q, { get, limit, key }) {
    const more = key ? { api_key: key } : {};
    const { esearchresult } = await get(
      `${API}/esearch.fcgi?${new URLSearchParams({ db: 'pubmed', term: plainQuery(q), retmax: limit, retmode: 'json', sort: 'relevance', ...more })}`
    );
    const ids = esearchresult?.idlist || [];
    if (!ids.length) return [];
    const xml = await get(`${API}/efetch.fcgi?${new URLSearchParams({ db: 'pubmed', id: ids.join(','), retmode: 'xml', ...more })}`, { as: 'text' });
    return tags(xml, 'PubmedArticle').map(({ in: a }) => {
      const cited = tags(a, 'MedlineCitation')[0]?.in || a;
      const pmid = tag(cited, 'PMID');
      const at = tags(cited, 'PubDate')[0]?.in || '';
      const month = tag(at, 'Month');
      return {
        title: tag(cited, 'ArticleTitle'),
        url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
        content: tags(cited, 'AbstractText')
          .map((t) => tag(`<x>${t.in}</x>`, 'x'))
          .join('\n\n'),
        date: [
          tag(at, 'Year') || tag(at, 'MedlineDate').slice(0, 4),
          MONTHS[month.slice(0, 3).toLowerCase()] || (/^\d+$/.test(month) ? month.padStart(2, '0') : ''),
        ]
          .filter(Boolean)
          .join('-'),
        authors: tags(cited, 'Author').map((x) => [tag(x.in, 'ForeName'), tag(x.in, 'LastName')].filter(Boolean).join(' ')),
        doi: tags(a, 'ArticleId')
          .filter((x) => /doi/.test(x.attr))
          .map((x) => tag(`<x>${x.in}</x>`, 'x'))[0],
        type: 'article',
        lang: tag(cited, 'Language').slice(0, 2),
      };
    });
  },
};
