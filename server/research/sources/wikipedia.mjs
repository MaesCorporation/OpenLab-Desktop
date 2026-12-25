// Wikipedia, in the language of the application.
// Documentation read on 2026-12-23: https://www.mediawiki.org/wiki/API:Etiquette and
// https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits (no key; 10 requests a minute for a client that is not
// identified, one at a time). OpenLab gives its name but no contact address: it stays under the lowest limit.
export default {
  id: 'wikipedia',
  name: ['Wikipédia', 'Wikipedia'],
  family: 'culture',
  about: ['Encyclopédie : contexte, définitions, dates', 'Encyclopedia: context, definitions, dates'],
  privacy: ['La recherche part chez Wikipédia.', 'The search is sent to Wikipedia.'],
  every: 6000,
  wait: 40_000,
  rank: 4,
  general: true,
  good: ['définition', 'qui est', 'c’est quoi', 'histoire', 'origine', 'biographie', 'définir', 'definition', 'who is', 'what is', 'history', 'origin'],
  async search(q, { get, limit, lang }) {
    const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
    url.search = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: 2,
      generator: 'search',
      gsrsearch: q.slice(0, 300),
      gsrlimit: limit,
      prop: 'extracts|info',
      exintro: 1,
      explaintext: 1,
      exlimit: limit,
      inprop: 'url',
      maxlag: 5,
    });
    const out = await get(url);
    return (out.query?.pages || [])
      .sort((a, b) => a.index - b.index)
      .map((p) => ({ title: p.title, url: p.fullurl, read: p.fullurl, content: p.extract, type: 'encyclopédie', lang }));
  },
};
