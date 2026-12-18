// OpenLab's own browser: the Chromium of Electron, in a profile of its own (cookies, sessions and history apart
// from the user's personal browser and from the app). Agents search the web with it, from this computer, with
// the search engine the user chose. It reads pages; it never gets past a check that a site asks for.
const { app, BrowserWindow, session } = require('electron');
const { ENGINES, readPage, realUrl, isPrivateHost } = require('./browser-pages.cjs');

const PARTITION = 'persist:openlab-browser';
/** A human pace: never two searches closer than this. */
const PACE_MS = 1500;
const LOAD_MS = 20_000;

let configured = false;
let searchWindow = null;
let lastSearch = 0;
let headless = false;

const fail = (code, message) => Object.assign(new Error(message), { code });

/** The profile of the browser, set up once: no permission, no download, nothing local. */
function browserSession() {
  const ses = session.fromPartition(PARTITION);
  if (configured) return ses;
  configured = true;
  // It is a Chromium: it says so, without the names of the app around it.
  ses.setUserAgent(app.userAgentFallback.replace(/\s(Electron|OpenLab)\/\S+/gi, ''));
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (event) => event.preventDefault());
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    let u;
    try {
      u = new URL(details.url);
    } catch {
      return callback({ cancel: true });
    }
    if (['data:', 'blob:', 'about:'].includes(u.protocol)) return callback({ cancel: false });
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return callback({ cancel: true });
    callback({ cancel: isPrivateHost(u.hostname) });
  });
  return ses;
}

/** Is this one of the browser's pages? The rules of the app window do not apply to them. */
function isBrowserContents(contents) {
  try {
    return contents.session === session.fromPartition(PARTITION);
  } catch {
    return false;
  }
}

const WEB_PREFS = () => ({
  session: browserSession(),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  spellcheck: false,
  offscreen: headless,
});

function getSearchWindow() {
  if (searchWindow && !searchWindow.isDestroyed()) return searchWindow;
  searchWindow = new BrowserWindow({ width: 1100, height: 800, show: false, title: 'OpenLab — Recherche', webPreferences: WEB_PREFS() });
  searchWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  searchWindow.webContents.setAudioMuted(true);
  searchWindow.on('closed', () => (searchWindow = null));
  return searchWindow;
}

function load(wc, url) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      wc.stop();
      reject(fail('timeout', 'La page n’a pas fini de charger à temps.'));
    }, LOAD_MS);
    wc.loadURL(url).then(
      () => (clearTimeout(timer), resolve()),
      (err) => {
        clearTimeout(timer);
        // A redirection that was cancelled still leaves a page to read.
        if (err.code === 'ERR_ABORTED') resolve();
        else reject(fail('network', `La page n’a pas pu s’ouvrir (${err.code || 'erreur'}).`));
      }
    );
  });
}

async function search({ engine = 'duckduckgo', query, maxResults = 6 } = {}) {
  const rule = ENGINES[engine];
  if (!rule) throw fail('config', 'Moteur de recherche inconnu pour le navigateur.');
  const q = String(query || '')
    .trim()
    .slice(0, 400);
  if (!q) throw fail('config', 'Requête vide.');
  const wait = lastSearch + PACE_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastSearch = Date.now();
  const win = getSearchWindow();
  await load(win.webContents, rule.url(q));
  // The results of some engines arrive after the page: a few seconds at most.
  let page = { blocked: '', results: [], url: '' };
  const end = Date.now() + 6000;
  for (;;) {
    const out = await win.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${readPage})(${JSON.stringify(rule)}, ${Number(maxResults) * 2})` }]);
    page = out || page;
    if (page.results.length || page.blocked || Date.now() > end) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  const seen = new Set();
  const results = [];
  for (const r of page.results) {
    const url = realUrl(r.href);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    results.push({ title: r.title, url, snippet: r.snippet });
    if (results.length >= maxResults) break;
  }
  return { engine, results, blocked: results.length ? '' : page.blocked, page: page.url };
}

/** Shows the window of the search, for the user to look, or to take over when a site asks for a check. */
function show() {
  if (headless) return false;
  const win = getSearchWindow();
  win.show();
  win.focus();
  return true;
}

/** What the engine asks for, through the bridge. */
async function handle(op, args = {}) {
  if (op === 'search') return search(args);
  if (op === 'show') return show();
  if (op === 'engines') return Object.entries(ENGINES).map(([id, e]) => ({ id, label: e.label }));
  throw fail('config', 'Action du navigateur inconnue.');
}

function setup({ headless: h = false } = {}) {
  headless = h;
  browserSession();
}

module.exports = { PARTITION, setup, handle, isBrowserContents, isPrivateHost, realUrl, ENGINES };
