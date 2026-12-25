// Hacker News, through Algolia: what people who make software read and say of it.
// Documentation read on 2026-12-23: https://hn.algolia.com/api (no key; 10,000 requests an hour for each address).
import { plain } from './_help.mjs';

export default {
  id: 'hackernews',
  name: 'Hacker News',
  family: 'code',
  about: ['Articles et avis partagés par des développeurs, en anglais', 'Articles and opinions shared by developers'],
  privacy: ['La recherche part chez Algolia, qui fait la recherche de Hacker News.', 'The search is sent to Algolia, which runs the search of Hacker News.'],
  every: 500,
  rank: 4,
  good: ['startup', 'développeur', 'retour d’expérience', 'informatique', 'open source', 'saas', 'developer', 'software'],
  sample: 'database',
  async search(q, { get, limit, lang }) {
    const { hits } = await get(`https://hn.algolia.com/api/v1/search?${new URLSearchParams({ query: q.slice(0, 250), tags: 'story', hitsPerPage: limit })}`);
    return hits.map((h) => {
      const talk = `https://news.ycombinator.com/item?id=${h.objectID}`;
      return {
        title: h.title,
        url: h.url || talk,
        read: h.url || talk,
        content: plain(h.story_text),
        snippet: `${h.points} points, ${h.num_comments} ${lang === 'en' ? 'comments' : 'commentaires'} : ${talk}`,
        date: h.created_at,
        type: 'discussion',
        lang: 'en',
      };
    });
  },
};
