// DOAJ: articles of the journals in open access.
// Documentation read on 2026-12-23: https://doaj.org/api/docs (searching needs no key; two requests a second) and
// https://doaj.org/terms/ (the data on articles is under CC0).
import { closest, list, plain, plainQuery, words } from './_help.mjs';

export default {
  id: 'doaj',
  name: 'DOAJ',
  family: 'science',
  about: ['Articles des revues en libre accès', 'Articles of open access journals'],
  privacy: ['La recherche part chez DOAJ.', 'The search is sent to DOAJ.'],
  every: 600,
  rank: 6,
  good: ['revue', 'article', 'libre accès', 'éducation', 'agriculture', 'environnement', 'open access', 'journal', 'education'],
  async search(q, { get, limit }) {
    // Its order says nothing of the closeness: more are asked for, and the closest are kept here.
    const all = words(plainQuery(q)).slice(0, 6);
    if (!all.length) return [];
    const { results } = await get(`https://doaj.org/api/search/articles/${encodeURIComponent(`bibjson.title:(${all.join(' AND ')})`)}?page=1&pageSize=25`);
    return closest(results, q, (r) => ({ title: r.bibjson.title, more: r.bibjson.abstract }), limit).map(({ id, bibjson: b }) => ({
      title: plain(b.title),
      url: `https://doaj.org/article/${id}`,
      read: list(b.link).find((l) => l.type === 'fulltext')?.url,
      doi: list(b.identifier).find((i) => /^doi$/i.test(i.type))?.id,
      content: plain(b.abstract),
      date: b.year && (Number(b.month) ? `${b.year}-${String(b.month).padStart(2, '0')}` : b.year),
      authors: list(b.author).map((a) => a.name),
      type: 'article',
      lang: list(b.journal?.language)[0]?.toLowerCase(),
    }));
  },
};
