import { tr } from '../i18n.mjs';
// Web search engines for the `connector_web_search` tool. Endpoints and auth
// checked against each provider's documentation (2026-12):
//   SearXNG  GET {url}/search?q=…&format=json   (JSON format must be enabled on the instance)
//   Brave    GET https://api.search.brave.com/res/v1/web/search?q=…  header X-Subscription-Token
//   Tavily   POST https://api.tavily.com/search {query, max_results}  header Authorization: Bearer
//   DuckDuckGo instant answers: encyclopedic answers only, NOT a full search engine.

export const ENGINES = {
  searxng: { get label() {
      return tr('SearXNG (votre instance)', 'SearXNG (your instance)');
    }, needsKey: false, needsUrl: true },
  brave: { label: 'Brave Search API', needsKey: true, needsUrl: false },
  tavily: { label: 'Tavily', needsKey: true, needsUrl: false },
  duckduckgo: { get label() {
      return tr('DuckDuckGo – réponses instantanées (limité)', 'DuckDuckGo – instant answers (limited)');
    }, needsKey: false, needsUrl: false },
};

const clip = (s, n = 500) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * @param {{engine:string, searxngUrl?:string, apiKey?:string}} cfg
 * @returns {Promise<{engine:string, results:{title:string,url:string,snippet:string}[], note?:string}>}
 */
export async function webSearch(query, cfg, { fetchImpl = fetch, maxResults = 6 } = {}) {
  const q = String(query || '').trim().slice(0, 400);
  if (!q) throw new Error(tr('Requête vide.', 'Empty query.'));
  const engine = cfg.engine || 'duckduckgo';
  const timeout = AbortSignal.timeout(12_000);

  if (engine === 'searxng') {
    if (!cfg.searxngUrl) throw new Error(tr('URL SearXNG non configurée.', 'SearXNG URL not set.'));
    const u = new URL('/search', cfg.searxngUrl);
    u.searchParams.set('q', q);
    u.searchParams.set('format', 'json');
    const res = await fetchImpl(u, { signal: timeout, headers: { Accept: 'application/json' } });
    if (res.status === 403) throw new Error(tr('SearXNG refuse le format JSON : activez « json » dans search.formats de settings.yml.', 'SearXNG refuses the JSON format: enable “json” in search.formats in settings.yml.'));
    if (!res.ok) throw new Error(`SearXNG : HTTP ${res.status}`);
    const json = await res.json();
    return { engine, results: (json.results || []).slice(0, maxResults).map((r) => ({ title: clip(r.title, 200), url: r.url, snippet: clip(r.content) })) };
  }
  if (engine === 'brave') {
    if (!cfg.apiKey) throw new Error(tr('Clé Brave Search manquante.', 'Brave Search key missing.'));
    const u = new URL('https://api.search.brave.com/res/v1/web/search');
    u.searchParams.set('q', q);
    u.searchParams.set('count', String(maxResults));
    const res = await fetchImpl(u, { signal: timeout, headers: { Accept: 'application/json', 'X-Subscription-Token': cfg.apiKey } });
    if (!res.ok) throw new Error(`Brave Search : HTTP ${res.status}${res.status === 401 ? tr(' (clé invalide)', ' (invalid key)') : res.status === 429 ? tr(' (quota atteint)', ' (quota reached)') : ''}`);
    const json = await res.json();
    return { engine, results: (json.web?.results || []).slice(0, maxResults).map((r) => ({ title: clip(r.title, 200), url: r.url, snippet: clip(r.description) })) };
  }
  if (engine === 'tavily') {
    if (!cfg.apiKey) throw new Error(tr('Clé Tavily manquante.', 'Tavily key missing.'));
    const res = await fetchImpl('https://api.tavily.com/search', {
      method: 'POST',
      signal: timeout,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ query: q, max_results: maxResults, search_depth: 'basic' }),
    });
    if (!res.ok) throw new Error(`Tavily : HTTP ${res.status}${res.status === 401 ? tr(' (clé invalide)', ' (invalid key)') : res.status === 429 ? tr(' (quota atteint)', ' (quota reached)') : ''}`);
    const json = await res.json();
    return { engine, results: (json.results || []).slice(0, maxResults).map((r) => ({ title: clip(r.title, 200), url: r.url, snippet: clip(r.content) })) };
  }
  // DuckDuckGo instant answers
  const u = new URL('https://api.duckduckgo.com/');
  u.searchParams.set('q', q);
  u.searchParams.set('format', 'json');
  u.searchParams.set('no_html', '1');
  const res = await fetchImpl(u, { signal: timeout });
  if (!res.ok) throw new Error(`DuckDuckGo : HTTP ${res.status}`);
  const data = await res.json();
  const results = [];
  if (data.AbstractText) results.push({ title: clip(data.Heading, 200), url: data.AbstractURL, snippet: clip(data.AbstractText) });
  for (const t of data.RelatedTopics || []) {
    if (results.length >= maxResults) break;
    if (t.Text && t.FirstURL) results.push({ title: clip(t.Text, 120), url: t.FirstURL, snippet: clip(t.Text) });
  }
  return {
    engine,
    results,
    note: 'Réponses instantanées DuckDuckGo : uniquement des définitions encyclopédiques, pas un index du web. Configurez SearXNG, Brave ou Tavily pour une vraie recherche.',
  };
}
