// The web search the user set up in Plug-ins › Connectors › Web search: a browser, Tavily, SearXNG, Brave or DuckDuckGo.
export default {
  id: 'web',
  name: ['Le web', 'The web'],
  family: 'web',
  about: ['Recherche générale, avec le moteur choisi plus haut', 'General search, with the engine chosen above'],
  privacy: ['La recherche part chez votre moteur de recherche.', 'The search is sent to your search engine.'],
  async search(q, { web, cost, limit, told }) {
    const out = await web(q);
    if (out.costUsd) cost(out.costUsd);
    if (out.instead) told?.(out.instead);
    if (out.error && !out.results?.length) throw Object.assign(new Error(out.error), { status: 502 });
    return (out.results || []).slice(0, limit).map((r) => ({ title: r.title || r.url, url: r.url, snippet: r.snippet || r.content || '', date: r.date }));
  },
};
