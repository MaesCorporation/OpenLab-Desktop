import { guardedRequest, isPrivateHostUrl } from '../security/netguard.mjs';
import { tr } from '../i18n.mjs';
// Web search engines for the `connector_web_search` tool. Endpoints, auth and error codes
// checked against each provider's documentation (2026-12):
//   SearXNG  GET {url}/search?q=…&format=json   (JSON format must be enabled on the instance)
//   Brave    GET https://api.search.brave.com/res/v1/web/search?q=…  header X-Subscription-Token
//            monthly quota in the second value of X-RateLimit-Limit / -Remaining (0: no quota)
//   Tavily   POST https://api.tavily.com/search {query, max_results}  header Authorization: Bearer
//            401 key, 429 too fast, 432 plan limit, 433 pay-as-you-go limit; GET /usage for the credits
//   DuckDuckGo instant answers: encyclopedic answers only, NOT a full search engine.
//   OpenLab's browser: the Chromium of the desktop app opens the result page of the engine the user chose,
//   and reads it (electron/browser.cjs). No key, no search service in between.

/** The engines OpenLab's browser can open. Their pages are read in electron/browser.cjs. */
export const BROWSER_ENGINES = { duckduckgo: 'DuckDuckGo', bing: 'Bing', google: 'Google', startpage: 'Startpage' };
export const browserEngineOf = (cfg = {}) => (Object.hasOwn(BROWSER_ENGINES, cfg.browserEngine || '') ? cfg.browserEngine : 'duckduckgo');

export const ENGINES = {
  browser: {
    get label() {
      return tr('Navigateur d’OpenLab (Chromium sur cet ordinateur)', 'OpenLab’s browser (Chromium on this computer)');
    },
    needsKey: false,
    needsUrl: false,
    needsBrowser: true,
    leaves: true,
    get about() {
      return tr(
        'Vraie recherche sur le web : le navigateur d’OpenLab ouvre la page de résultats du moteur que vous choisissez, et la lit. Profil séparé de votre navigateur personnel. Vous pouvez le regarder faire.',
        'Real web search: OpenLab’s browser opens the result page of the engine you choose, and reads it. Its profile is apart from your personal browser. You can watch it.'
      );
    },
    get privacy() {
      return tr(
        'Chaque requête part de votre ordinateur vers le moteur choisi, comme si vous cherchiez vous-même.',
        'Each query goes from your computer to the chosen engine, as if you searched yourself.'
      );
    },
  },
  tavily: {
    label: 'Tavily',
    needsKey: true,
    needsUrl: false,
    leaves: true,
    get about() {
      return tr(
        'Vraie recherche sur le web, faite pour les agents. 1 000 recherches gratuites par mois, sans carte bancaire.',
        'Real web search, made for agents. 1,000 free searches a month, without a bank card.'
      );
    },
    get privacy() {
      return tr('Chaque requête part chez Tavily.', 'Each query is sent to Tavily.');
    },
  },
  searxng: {
    get label() {
      return tr('SearXNG (votre instance)', 'SearXNG (your instance)');
    },
    needsKey: false,
    needsUrl: true,
    leaves: true,
    get about() {
      return tr(
        'Vraie recherche sur le web avec un moteur libre que vous hébergez. Le format « json » doit être activé (search.formats dans settings.yml).',
        'Real web search with a free engine you host yourself. The “json” format must be enabled (search.formats in settings.yml).'
      );
    },
    get privacy() {
      return tr(
        'OpenLab ne parle qu’à votre instance. C’est elle qui interroge ensuite les moteurs que vous y avez choisis.',
        'OpenLab only talks to your instance. The instance then asks the engines you chose in it.'
      );
    },
  },
  brave: {
    label: 'Brave Search API',
    needsKey: true,
    needsUrl: false,
    leaves: true,
    get about() {
      return tr('Vraie recherche sur le web, avec l’index de Brave.', 'Real web search, with the index of Brave.');
    },
    get privacy() {
      return tr('Chaque requête part chez Brave.', 'Each query is sent to Brave.');
    },
  },
  duckduckgo: {
    get label() {
      return tr('DuckDuckGo (réponses instantanées uniquement, souvent aucun résultat)', 'DuckDuckGo (instant answers only, often no result)');
    },
    needsKey: false,
    needsUrl: false,
    leaves: true,
    limited: true,
    get about() {
      return tr(
        'Définitions encyclopédiques seulement. Ce n’est pas une recherche sur le web : une question sur un produit, un prix ou l’actualité ne donne en général rien.',
        'Encyclopedic definitions only. This is not a web search: a question about a product, a price or the news usually gives nothing.'
      );
    },
    get privacy() {
      return tr('Chaque requête part chez DuckDuckGo.', 'Each query is sent to DuckDuckGo.');
    },
  },
};

/** Short name, for a sentence. */
export const engineName = (id) =>
  String(id).startsWith('browser')
    ? tr(
        `navigateur d’OpenLab (${BROWSER_ENGINES[String(id).split(':')[1]] || 'DuckDuckGo'})`,
        `OpenLab’s browser (${BROWSER_ENGINES[String(id).split(':')[1]] || 'DuckDuckGo'})`
      )
    : { tavily: 'Tavily', brave: 'Brave', searxng: 'SearXNG', duckduckgo: 'DuckDuckGo' }[id] || id;

/** An engine asked to prove one is human, another one took its place: said in the activity of a study and in its report. */
const plainName = (id) => BROWSER_ENGINES[String(id).split(':')[1]] || engineName(id);
export const swapped = (from, to) =>
  tr(
    `${plainName(from)} a demandé une vérification humaine, qu’OpenLab ne passe pas : des recherches ont été faites avec ${plainName(to)} à la place.`,
    `${plainName(from)} asked for a human check, which OpenLab does not pass: some searches were made with ${plainName(to)} instead.`
  );
export const isSwap = (text) => /a demandé une vérification humaine, qu’OpenLab|asked for a human check, which OpenLab/.test(String(text || ''));

/**
 * A search that could not be done, and why.
 *   config, invalid_key, quota, refused, blocked, budget: the same call fails again
 *   rate_limited, timeout, network, server: may work later
 */
export class SearchError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
/** Trying again in the same run changes nothing. */
export const PERMANENT = new Set(['config', 'invalid_key', 'quota', 'refused', 'blocked', 'budget', 'page_check', 'no_browser']);

const clip = (s, n = 500) =>
  String(s || '')
    .replace(/<\/?(strong|b|em|mark)>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

// --- SearXNG: which address is the user's own instance? -----------------------------------

const parse = (url) => {
  try {
    const u = new URL(url);
    return ['http:', 'https:'].includes(u.protocol) ? u : null;
  } catch {
    return null;
  }
};
export const originOf = (url) => parse(url)?.origin || '';

/**
 * In local-only mode, only this computer or an address the user confirmed as their instance.
 * @returns {'loopback'|'confirmed'|'unconfirmed'|'public'|'invalid'}
 */
export function searxngTrust(cfg = {}) {
  const u = parse(cfg.searxngUrl);
  if (!u) return 'invalid';
  if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return 'loopback';
  if (!isPrivateHostUrl(u.href)) return 'public';
  return cfg.searxngConfirmed === u.origin ? 'confirmed' : 'unconfirmed';
}
export const searxngAllowedLocally = (cfg) => ['loopback', 'confirmed'].includes(searxngTrust(cfg));

/** Only this address, without following a redirection that would lead elsewhere. */
async function askInstance(url, { onlyPrivate }) {
  const res = await guardedRequest(url.href, { headers: { Accept: 'application/json' }, timeoutMs: 12_000, allowPrivate: true, onlyPrivate });
  return { status: res.status, ok: res.status >= 200 && res.status < 300, headers: res.headers, json: async () => JSON.parse(await res.text()) };
}

// --- Asking -------------------------------------------------------------------------------

/** Why the engine refused, from its HTTP status. */
function httpError(engine, status) {
  const name = engineName(engine);
  const at = `${name} : HTTP ${status}`;
  if (status === 401) return new SearchError('invalid_key', `${at} ${tr('(clé invalide)', '(invalid key)')}`);
  if (status === 403) return new SearchError('refused', `${at} ${tr('(accès refusé)', '(access refused)')}`);
  if (status === 402 || status === 432 || status === 433) return new SearchError('quota', `${at} ${tr('(quota atteint)', '(quota reached)')}`);
  if (status === 422 && engine === 'brave')
    return new SearchError('invalid_key', `${at} ${tr('(clé invalide ou requête refusée)', '(invalid key or refused query)')}`);
  if (status === 429) return new SearchError('rate_limited', `${at} ${tr('(trop de requêtes, ou quota atteint)', '(too many requests, or quota reached)')}`);
  if (status >= 500) return new SearchError('server', `${at} ${tr('(panne du moteur)', '(engine failure)')}`);
  return new SearchError('refused', at);
}

const isTimeout = (err) => err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.code === 'ETIMEDOUT';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** One more try for a passing failure of the network, never two, and never for a refusal. */
async function send(engine, call) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await call();
    } catch (err) {
      if (err instanceof SearchError) throw err;
      if (isTimeout(err))
        throw new SearchError('timeout', tr(`${engineName(engine)} n’a pas répondu à temps.`, `${engineName(engine)} did not answer in time.`));
      if (err?.code === 'EPRIVATE') throw new SearchError('blocked', err.message);
      if (attempt > 1) throw new SearchError('network', tr(`${engineName(engine)} est injoignable.`, `${engineName(engine)} cannot be reached.`));
      await pause(250);
      continue;
    }
    if ([502, 503, 504].includes(res.status) && attempt === 1) {
      await pause(250);
      continue;
    }
    return res;
  }
}

async function readJson(engine, res) {
  try {
    return await res.json();
  } catch {
    throw new SearchError('server', tr(`Réponse illisible de ${engineName(engine)}.`, `Unreadable answer from ${engineName(engine)}.`));
  }
}

/**
 * @param {{engine:string, searxngUrl?:string, apiKey?:string, browserEngine?:string}} cfg
 * @param {{fetchImpl?:typeof fetch, browser?:{ask:Function}|null, maxResults?:number, signal?:AbortSignal, onlyPrivate?:boolean}} [opts]
 *   `onlyPrivate`: local-only mode, the instance must really be on this computer or its network
 * @returns {Promise<{engine:string, results:{title:string,url:string,snippet:string}[], note?:string, quota?:{limit:number, used:number}}>}
 * @throws {SearchError}
 */
export async function webSearch(query, cfg, { fetchImpl = null, browser = null, maxResults = 6, signal, onlyPrivate = false, test = false } = {}) {
  const q = String(query || '')
    .trim()
    .slice(0, 400);
  if (!q) throw new SearchError('config', tr('Requête vide.', 'Empty query.'));
  const engine = cfg.engine || 'browser';

  if (engine === 'browser') {
    if (!browser)
      throw new SearchError(
        'no_browser',
        tr(
          'Le navigateur d’OpenLab n’existe que dans l’application de bureau. Sur un serveur, choisissez un autre moteur dans le connecteur Recherche web.',
          'OpenLab’s browser only exists in the desktop app. On a server, choose another engine in the Web search connector.'
        )
      );
    const which = browserEngineOf(cfg);
    const name = BROWSER_ENGINES[which];
    let out;
    try {
      out = await browser.ask('search', { engine: which, query: q, maxResults, ...(test ? { test: true } : {}) }, 6 * 60_000);
    } catch (err) {
      if (signal?.aborted) throw err;
      const code = ['timeout', 'config'].includes(err.code) ? err.code : 'network';
      throw new SearchError(code, `${tr('Navigateur d’OpenLab', 'OpenLab’s browser')}, ${name} : ${err.message}`);
    }
    if (out?.blocked === 'check')
      throw new SearchError(
        'page_check',
        tr(
          `${name} demande une vérification (du type « je ne suis pas un robot ») et l’utilisateur ne l’a pas faite à temps. Dis-lui qu’il peut la faire dans le navigateur d’OpenLab (« Voir le navigateur ») puis te redemander ; en dernier recours seulement, propose un autre moteur. Ne change pas de moteur toi-même.`,
          `${name} asks for a check (like “I am not a robot”). OpenLab does not get around it: the search stops. The user can open OpenLab’s browser to do it themselves, or choose another engine.`
        )
      );
    if (out?.blocked === 'consent')
      throw new SearchError(
        'page_check',
        tr(
          `${name} demande d’abord d’accepter ou de refuser ses conditions. C’est à l’utilisateur de le faire, dans le navigateur d’OpenLab.`,
          `${name} first asks to accept or refuse its terms. The user has to do it, in OpenLab’s browser.`
        )
      );
    return {
      engine: `browser:${which}`,
      results: (out?.results || [])
        .filter((r) => /^https?:\/\//i.test(String(r?.url)))
        .slice(0, maxResults)
        .map((r) => ({ title: clip(r.title, 200), url: String(r.url), snippet: clip(r.snippet) })),
    };
  }
  const ask = fetchImpl || fetch;
  const limit = () => (signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000));
  const pack = (list, url, text) =>
    (Array.isArray(list) ? list : []).slice(0, maxResults).map((r) => ({ title: clip(r.title, 200), url: r[url], snippet: clip(r[text]) }));

  if (engine === 'searxng') {
    if (!cfg.searxngUrl) throw new SearchError('config', tr('URL SearXNG non configurée.', 'SearXNG URL not set.'));
    const base = parse(cfg.searxngUrl);
    if (!base) throw new SearchError('config', tr('URL SearXNG invalide.', 'Invalid SearXNG URL.'));
    const u = new URL(`${base.pathname.replace(/\/$/, '')}/search`, base.origin);
    u.searchParams.set('q', q);
    u.searchParams.set('format', 'json');
    const res = await send(engine, () =>
      fetchImpl ? fetchImpl(u, { signal: limit(), redirect: 'manual', headers: { Accept: 'application/json' } }) : askInstance(u, { onlyPrivate })
    );
    if (res.status === 403)
      throw new SearchError(
        'refused',
        tr(
          'SearXNG refuse le format JSON : activez « json » dans search.formats de settings.yml.',
          'SearXNG refuses the JSON format: enable “json” in search.formats in settings.yml.'
        )
      );
    if (res.status >= 300 && res.status < 400)
      throw new SearchError(
        'refused',
        tr(
          'Cette adresse renvoie vers une autre : indiquez l’adresse finale de votre instance.',
          'This address redirects to another one: enter the final address of your instance.'
        )
      );
    if (!res.ok) throw httpError(engine, res.status);
    return { engine, results: pack((await readJson(engine, res)).results, 'url', 'content') };
  }
  if (engine === 'brave') {
    if (!cfg.apiKey) throw new SearchError('config', tr('Clé Brave Search manquante.', 'Brave Search key missing.'));
    const u = new URL('https://api.search.brave.com/res/v1/web/search');
    u.searchParams.set('q', q);
    u.searchParams.set('count', String(maxResults));
    const res = await send(engine, () => ask(u, { signal: limit(), headers: { Accept: 'application/json', 'X-Subscription-Token': cfg.apiKey } }));
    if (!res.ok) throw httpError(engine, res.status);
    const month = (name) => Number(String(res.headers?.get?.(name) || '').split(',')[1]);
    const total = month('x-ratelimit-limit');
    return {
      engine,
      results: pack((await readJson(engine, res)).web?.results, 'url', 'description'),
      ...(total > 0 && Number.isFinite(month('x-ratelimit-remaining')) ? { quota: { limit: total, used: total - month('x-ratelimit-remaining') } } : {}),
    };
  }
  if (engine === 'tavily') {
    if (!cfg.apiKey) throw new SearchError('config', tr('Clé Tavily manquante.', 'Tavily key missing.'));
    const res = await send(engine, () =>
      ask('https://api.tavily.com/search', {
        method: 'POST',
        signal: limit(),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({ query: q, max_results: maxResults, search_depth: 'basic' }),
      })
    );
    if (!res.ok) throw httpError(engine, res.status);
    return { engine, results: pack((await readJson(engine, res)).results, 'url', 'content') };
  }
  // DuckDuckGo instant answers
  const u = new URL('https://api.duckduckgo.com/');
  u.searchParams.set('q', q);
  u.searchParams.set('format', 'json');
  u.searchParams.set('no_html', '1');
  const res = await send(engine, () => ask(u, { signal: limit() }));
  if (!res.ok) throw httpError(engine, res.status);
  const data = await readJson(engine, res);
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

/** Credits used and allowed this month, when the engine says it. null when it does not. */
export async function searchQuota(cfg, { fetchImpl = null } = {}) {
  if (cfg.engine !== 'tavily' || !cfg.apiKey) return null;
  const res = await (fetchImpl || fetch)('https://api.tavily.com/usage', {
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) return null;
  const { key = {}, account = {} } = await res.json();
  if (Number(key.limit) > 0) return { limit: Number(key.limit), used: Number(key.usage) || 0 };
  if (Number(account.plan_limit) > 0) return { limit: Number(account.plan_limit), used: Number(account.plan_usage) || 0 };
  return null;
}
