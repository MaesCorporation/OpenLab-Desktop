// The Guardian: news in English, with the text of the articles.
// Documentation read on 2026-12-23: https://open-platform.theguardian.com/access/ and
// https://open-platform.theguardian.com/documentation/search (key of a developer, free for a NON-COMMERCIAL use only; one
// request a second, 500 a day). Not tried for real: it needs an account.
import { plain } from './_help.mjs';

export default {
  id: 'guardian',
  name: 'The Guardian',
  family: 'actualite',
  about: ['Actualité en anglais. Clé gratuite pour un usage non commercial seulement', 'News in English. The free key is for non-commercial use only'],
  privacy: ['La recherche part chez The Guardian.', 'The search is sent to The Guardian.'],
  key: { name: ['Clé The Guardian', 'The Guardian key'], url: 'https://open-platform.theguardian.com/access/' },
  tried: false,
  every: 1100,
  rank: 4,
  good: ['actualité', 'royaume-uni', 'international', 'politique', 'élection', 'climat', 'news', 'election', 'uk', 'britain', 'politics'],
  sample: 'climate',
  async search(q, { get, limit, key }) {
    const { response } = await get(
      `https://content.guardianapis.com/search?${new URLSearchParams({ q: q.slice(0, 250), 'page-size': limit, 'order-by': 'relevance', 'show-fields': 'trailText,bodyText,byline', 'api-key': key })}`
    );
    return response.results.map((r) => ({
      title: plain(r.webTitle),
      url: r.webUrl,
      snippet: plain(r.fields?.trailText),
      content: plain(r.fields?.bodyText),
      full: Boolean(r.fields?.bodyText),
      date: r.webPublicationDate,
      authors: r.fields?.byline,
      type: 'article',
      lang: 'en',
    }));
  },
};
