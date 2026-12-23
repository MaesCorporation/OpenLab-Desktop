// What OpenLab's browser reads in a page, and which addresses it never reaches. No Electron here: it is tested alone.

/** Addresses the pages of the web may never reach: this computer and its local network. */
function isPrivateHost(hostname) {
  const h = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '0.0.0.0') return true;
  if (['127.', '10.', '192.168.', '169.254.'].some((p) => h.startsWith(p)) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (h === '::1' || h === '::' || /^f[cd][0-9a-f]{2}:/.test(h) || h.startsWith('fe80:') || /^::ffff:(127|10|192\.168)\./.test(h)) return true;
  return false;
}

// --- Search engines, read in their own page --------------------------------------------------------------

/**
 * How each engine shows its results. Read in the page, in a world of its own (the page's scripts cannot change
 * what is read). The address of a result is taken from the link, then decoded here, never from the text.
 */
const ENGINES = {
  duckduckgo: {
    label: 'DuckDuckGo',
    url: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
    item: '.web-result',
    link: 'a.result__a',
    title: 'a.result__a',
    snippet: '.result__snippet',
  },
  bing: {
    label: 'Bing',
    url: (q, language = 'fr') => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=${language}`,
    item: '#b_results > li.b_algo',
    link: 'h2 a',
    title: 'h2',
    snippet: '.b_caption p, .b_lineclamp2, .b_lineclamp3, .b_lineclamp4, .b_paractl',
  },
  google: {
    label: 'Google',
    url: (q, language = 'fr') => `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=${language}`,
    item: '#search .MjjYud, #search .g',
    link: 'a:has(h3)',
    title: 'h3',
    snippet: '.VwiC3b, [data-sncf], .IsZvec',
  },
  startpage: {
    label: 'Startpage',
    url: (q) => `https://www.startpage.com/sp/search?query=${encodeURIComponent(q)}`,
    item: '.w-gl .result, .result',
    link: 'a.result-title, a.result-link',
    title: '.wgl-title, .result-title h2, h2',
    snippet: '.description, p.description',
  },
};

/** Runs in the page: what it shows, or why it shows nothing. */
function readPage(rule, max) {
  const text = (el) => (el ? el.innerText || el.textContent || '' : '').replace(/\s+/g, ' ').trim();
  const body = text(document.body).slice(0, 4000).toLowerCase();
  const asked =
    /unusual traffic|trafic inhabituel|not a robot|pas un robot|verify you are (a )?human|vérifiez que vous êtes|confirm you are human|bots use duckduckgo|solve the challenge|résolvez|complete the security check/.test(
      body
    ) ||
    Boolean(
      document.querySelector(
        'iframe[src*="captcha"], iframe[src*="challenges.cloudflare"], #captcha-form, #challenge-form, .anomaly-modal, #b_captcha, [id*="turnstile"]'
      )
    ) ||
    /\/sorry\//.test(location.pathname);
  const consent = location.hostname.startsWith('consent.') || /before you continue|avant d.accéder|avant de continuer/.test(body.slice(0, 600));
  const results = [];
  for (const item of document.querySelectorAll(rule.item)) {
    if (results.length >= max) break;
    if (/result--ad|ads-ad/.test(item.className)) continue;
    const a = item.querySelector(rule.link);
    const title = text(item.querySelector(rule.title) || a);
    const href = a && a.getAttribute('href');
    if (!href || !title) continue;
    results.push({ title: title.slice(0, 200), href: new URL(href, location.href).href, snippet: text(item.querySelector(rule.snippet)).slice(0, 500) });
  }
  return { blocked: results.length ? '' : asked ? 'check' : consent ? 'consent' : '', results, url: location.href };
}

/** The address a search engine's link leads to. */
function realUrl(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return '';
  }
  // DuckDuckGo: //duckduckgo.com/l/?uddg=<address>
  if (/(^|\.)duckduckgo\.com$/.test(u.hostname) && u.pathname === '/l/' && u.searchParams.get('uddg')) return realUrl(u.searchParams.get('uddg'));
  // Bing: /ck/a?...&u=a1<base64url of the address>
  if (/(^|\.)bing\.com$/.test(u.hostname) && u.pathname === '/ck/a') {
    const v = u.searchParams.get('u') || '';
    if (v.startsWith('a1')) {
      try {
        return realUrl(Buffer.from(v.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8'));
      } catch {
        return '';
      }
    }
    return '';
  }
  // Google: /url?q=<address>
  if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') return realUrl(u.searchParams.get('q') || u.searchParams.get('url') || '');
  if (!['http:', 'https:'].includes(u.protocol)) return '';
  // An ad, or a link to the engine itself, is not a source.
  if (/(^|\.)(duckduckgo\.com|bing\.com|google\.[a-z.]+|startpage\.com)$/.test(u.hostname) && !/^(support|help)\./.test(u.hostname)) return '';
  return u.href;
}

/**
 * Does this name lead to this computer or the local network once resolved (DNS)? An address of the web that
 * points inside is refused like a local one. `lookup`: dns.promises.lookup, or a stand-in for the tests.
 * Answers are kept a minute.
 */
const resolved = new Map();
async function resolvesPrivate(hostname, lookup) {
  const h = String(hostname || '').toLowerCase();
  if (!h || /^[\d.]+$/.test(h) || h.includes(':')) return false; // an address, already checked as such
  const known = resolved.get(h);
  if (known && known.until > Date.now()) return known.inside;
  let inside = false;
  try {
    inside = (await lookup(h, { all: true })).some((a) => isPrivateHost(a.address));
  } catch {
    inside = false; // not resolved: the request fails by itself
  }
  resolved.set(h, { inside, until: Date.now() + 60_000 });
  return inside;
}

module.exports = { ENGINES, readPage, realUrl, isPrivateHost, resolvesPrivate };
