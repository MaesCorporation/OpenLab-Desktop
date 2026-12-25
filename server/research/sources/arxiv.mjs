// arXiv: preprints in physics, mathematics, computer science, economics… Most are in English and not reviewed.
// Documentation read on 2026-12-23: https://info.arxiv.org/help/api/tou.html (no key; one request every three seconds,
// a single connection at a time) and https://info.arxiv.org/help/api/user-manual.html
import { attr, tag, tags, words } from './_help.mjs';

export default {
  id: 'arxiv',
  name: 'arXiv',
  family: 'science',
  about: ['Prépublications en sciences et informatique, surtout en anglais', 'Preprints in science and computing'],
  privacy: ['La recherche part chez arXiv.', 'The search is sent to arXiv.'],
  every: 3000,
  wait: 40_000,
  rank: 5,
  good: [
    'intelligence artificielle',
    'apprentissage automatique',
    'algorithme',
    'mathématique',
    'physique',
    'quantique',
    'informatique',
    'réseau de neurones',
    'modèle de langage',
    'machine learning',
    'artificial intelligence',
    'algorithm',
    'physics',
    'quantum',
    'neural',
    'language model',
    'arxiv',
  ],
  sample: 'energy',
  async search(q, { get, limit }) {
    const asked = words(q).slice(0, 8);
    if (!asked.length) return [];
    const url = `https://export.arxiv.org/api/query?search_query=${asked.map((w) => `all:${encodeURIComponent(w)}`).join('+AND+')}&start=0&max_results=${limit}`;
    const xml = await get(url, { as: 'text' });
    return tags(xml, 'entry').map(({ in: e }) => {
      const page = tag(e, 'id').replace(/^http:/, 'https:');
      const pdf = tags(e, 'link')
        .map((l) => l.attr)
        .find((a) => attr(a, 'title') === 'pdf');
      return {
        title: tag(e, 'title'),
        url: page,
        read: pdf ? attr(pdf, 'href').replace(/^http:/, 'https:') : '',
        content: tag(e, 'summary'),
        date: tag(e, 'published'),
        authors: tags(e, 'author').map((a) => tag(a.in, 'name')),
        doi: tag(e, 'doi'),
        type: 'prépublication',
        lang: 'en',
      };
    });
  },
};
