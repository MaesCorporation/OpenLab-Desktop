// OpenLab's own browser: the Chromium of Electron, in a profile of its own (cookies, sessions and history apart
// from the user's personal browser and from the app). Agents search and browse with it, from this computer. The
// user sees it when they want, in a window with tabs, and can take over at any time: the agent then waits.
//
// It reads pages through their accessibility tree first (roles, names, stable references), and takes a picture
// when a page says too little. It never gets past a check that a site asks for, and never types a password.
const { app, BaseWindow, WebContentsView, ipcMain, nativeTheme, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { ENGINES, readPage, realUrl, isPrivateHost, resolvesPrivate } = require('./browser-pages.cjs');
const dns = require('dns');

const PARTITION = 'persist:openlab-browser';
/** A human pace: never two searches closer than this, and a pause between two actions of an agent. */
const PACE_MS = 1500;
const ACTION_PAUSE_MS = 350;
const LOAD_MS = 20_000;
const TOP = 92; // tab strip and address bar
const BANNER = 40;
const MAX_TABS = 12;

const fail = (code, message) => Object.assign(new Error(message), { code });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let configured = false;
let headless = false;
/** One page on this computer, for the end-to-end tests alone: without a window and on a profile of their own (electron/main.cjs). */
let testOrigin = '';
let win = null;
let chrome = null;
/** @type {Map<number, {id:number, view:any, kind:'search'|'agent'|'user', cdp:boolean}>} */
const tabs = new Map();
let active = 0;
let searchTab = 0;
let nextId = 1;
let lastSearch = 0;
/** 'agent': agents may act. 'user': the user took over, agents wait. */
let control = 'agent';
let notice = '';
/** How the app looks and speaks, and the search engine the user chose there: the same here, never another one. */
let look = { engine: 'duckduckgo', language: 'fr', dark: false };
const tx = (fr, en) => (look.language === 'en' ? en : fr);
/** Taken from the app each time the window is shown, and told by it when a setting changes. */
function setLook(next) {
  if (!next) return look;
  const engine = ENGINES[next.engine] ? next.engine : look.engine;
  // The page of the engine used before would look like the one in use: its tab goes.
  if (engine !== look.engine && tabs.has(searchTab)) closeTab(searchTab);
  look = { engine, language: next.language === 'en' ? 'en' : 'fr', dark: next.theme === 'system' ? nativeTheme.shouldUseDarkColors : next.theme === undefined ? look.dark : next.theme !== 'light' };
  if (win && !win.isDestroyed()) {
    win.setTitle(tx('OpenLab · Navigateur', 'OpenLab · Browser'));
    win.setBackgroundColor(look.dark ? '#1c1c1c' : '#f7f7f8');
  }
  publish();
  return look;
}
const refreshLook = () => askEngine('look', {}).then(setLook, () => look);
/** Tells the engine what happened outside its calls: a download asked for, a tab the user closed. */
let tell = () => {};
/** Asks the engine for something only it holds: the login the user saved for a site. */
let askEngine = async () => null;
/** Where the files the user agreed to download go. Nothing there is ever opened by OpenLab. */
let downloadDir = '';
/** Addresses the user agreed to download, waiting for their download to start. */
const agreed = new Set();
/** A name that stays in the folder: no path, nothing hidden, never the name of a file already there. */
function safeName(name) {
  const clean =
    String(name || 'telechargement')
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'telechargement';
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  let n = 0;
  let candidate = clean;
  while (fs.existsSync(path.join(downloadDir, candidate))) candidate = `${stem} (${++n})${ext}`;
  return candidate;
}

// --- The profile ---------------------------------------------------------------------------------------

/** The profile of the browser, set up once: no permission, no download without consent, nothing local. */
function browserSession() {
  const ses = session.fromPartition(PARTITION);
  if (configured) return ses;
  configured = true;
  // It is a Chromium: it says so, without the names of the app around it.
  ses.setUserAgent(app.userAgentFallback.replace(/\s(Electron|OpenLab)\/\S+/gi, ''));
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    // Camera, microphone, position, notifications…: refused, and said. The user grants nothing through an agent.
    say(
      tx(
        `${hostOf(details?.requestingUrl || wc.getURL())} a demandé une permission (${permission}) : refusée. OpenLab n’en accorde aucune à un site.`,
        `${hostOf(details?.requestingUrl || wc.getURL())} asked for a permission (${permission}): refused. OpenLab grants none to a site.`
      )
    );
    callback(false);
  });
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (event, item) => {
    const url = item.getURL();
    // Agreed to: saved in the browser's own folder, never opened.
    if (downloadDir && agreed.has(url)) {
      agreed.delete(url);
      fs.mkdirSync(downloadDir, { recursive: true });
      item.setSavePath(path.join(downloadDir, safeName(item.getFilename())));
      item.once('done', (_e, done) => tell({ type: 'downloaded', url, path: item.getSavePath(), state: done, size: item.getReceivedBytes() }));
      return;
    }
    // Anything else waits for the user's consent, asked by the engine in OpenLab.
    event.preventDefault();
    tell({ type: 'download', url, filename: item.getFilename(), size: item.getTotalBytes(), mime: item.getMimeType() });
    say(
      tx(
        `Téléchargement de « ${item.getFilename()} » : votre accord est demandé dans OpenLab. Rien n’est enregistré avant.`,
        `Download of “${item.getFilename()}”: your consent is asked for in OpenLab. Nothing is saved before.`
      )
    );
  });
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    let u;
    try {
      u = new URL(details.url);
    } catch {
      return callback({ cancel: true });
    }
    if (['data:', 'blob:', 'about:'].includes(u.protocol)) return callback({ cancel: false });
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return callback({ cancel: true });
    if (testOrigin && u.origin === testOrigin) return callback({ cancel: false });
    if (isPrivateHost(u.hostname)) return callback({ cancel: true });
    // A name of the web that resolves inside (DNS) is refused too.
    resolvesPrivate(u.hostname, dns.promises.lookup).then(
      (inside) => callback({ cancel: inside }),
      () => callback({ cancel: false })
    );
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

/** Everything the profile kept: cookies, sessions, history, cache, storage. */
async function clearProfile() {
  for (const id of tabs.keys()) closeTab(id);
  const ses = browserSession();
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
  await ses.clearHostResolverCache();
  return true;
}

// --- The window and its tabs --------------------------------------------------------------------------------

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * The tab strip and address bar, as one page built in memory: OpenLab does not load local files in its windows.
 * Its own styles and script only; nothing from outside (default-src 'none').
 */
function toolbarPage() {
  const dir = path.join(__dirname, 'browser-ui');
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf-8');
  const html = read('index.html')
    .replace(
      /<meta http-equiv="Content-Security-Policy"[^>]*>/,
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:" />`
    )
    .replace(/<link rel="stylesheet" href="browser-ui.css" \/>/, `<style>${read('browser-ui.css')}</style>`)
    .replace(/<script src="browser-ui.js"><\/script>/, `<script>${read('browser-ui.js').replace(/<\/script/gi, '<\\/script')}</script>`);
  return `data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`;
}

function getWindow() {
  if (win && !win.isDestroyed()) return win;
  win = new BaseWindow({
    width: 1200,
    height: 860,
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: tx('OpenLab · Navigateur', 'OpenLab · Browser'),
    backgroundColor: look.dark ? '#1c1c1c' : '#f7f7f8',
  });
  // Its own bar says everything: no menu of the system above it.
  win.removeMenu();
  chrome = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'browser-ui-preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: headless,
    },
  });
  win.contentView.addChildView(chrome);
  chrome.webContents.loadURL(toolbarPage());
  chrome.webContents.on('did-finish-load', publish);
  win.on('resize', layout);
  // Closing the window hides it: the tabs stay, an agent may be using them.
  win.on('close', (event) => {
    if (app.isQuitting?.() || quitting) return;
    event.preventDefault();
    win.hide();
  });
  win.on('closed', () => {
    win = null;
    chrome = null;
    tabs.clear();
  });
  layout();
  return win;
}
let quitting = false;
app.on('before-quit', () => (quitting = true));

function layout() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  const top = TOP + (notice ? BANNER : 0);
  chrome?.setBounds({ x: 0, y: 0, width, height: top });
  for (const t of tabs.values()) {
    const shown = t.id === active;
    t.view.setVisible(shown);
    if (shown) t.view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  }
}

/** The state shown in the tab strip. */
function state() {
  return {
    tabs: [...tabs.values()].map((t) => ({
      id: t.id,
      kind: t.kind,
      title: t.view.webContents.getTitle() || hostOf(t.view.webContents.getURL()) || tx('Nouvel onglet', 'New tab'),
      url: t.view.webContents.getURL(),
      loading: t.view.webContents.isLoading(),
    })),
    active,
    control,
    notice,
    canFill: Boolean(tabs.get(active)?.canFill),
    language: look.language,
    dark: look.dark,
    engine: ENGINES[look.engine].label,
    canBack: Boolean(tabs.get(active)?.view.webContents.navigationHistory.canGoBack()),
    canForward: Boolean(tabs.get(active)?.view.webContents.navigationHistory.canGoForward()),
  };
}
function publish() {
  try {
    chrome?.webContents.send('browser-ui:state', state());
  } catch {
    // the window is going away
  }
}
function say(text) {
  notice = String(text || '').slice(0, 300);
  layout();
  publish();
}

function newTab(kind) {
  if (tabs.size >= MAX_TABS) {
    // The oldest tab an agent opened makes room; the user's own tabs are never closed for it.
    const old = [...tabs.values()].find((t) => t.kind === 'agent' && t.id !== active);
    if (!old) throw fail('limit', tx(`Trop d’onglets ouverts (${MAX_TABS}). Fermez-en un.`, `Too many tabs open (${MAX_TABS}). Close one.`));
    closeTab(old.id);
  }
  getWindow();
  const view = new WebContentsView({
    webPreferences: {
      session: browserSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      backgroundThrottling: false,
      offscreen: headless,
    },
  });
  const id = nextId++;
  tabs.set(id, { id, view, kind, cdp: false });
  win.contentView.addChildView(view);
  const wc = view.webContents;
  wc.setAudioMuted(true);
  // A link that opens a new window opens a new tab of the same browser.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) setImmediate(() => openTab(url, { kind: tabs.get(id)?.kind || 'user', select: true }).catch(() => {}));
    return { action: 'deny' };
  });
  wc.on('did-stop-loading', () => void knowsLogin(id));
  for (const e of ['did-navigate', 'did-start-loading']) wc.on(e, () => tabs.has(id) && (tabs.get(id).canFill = false));
  for (const e of ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) wc.on(e, publish);
  wc.on('render-process-gone', () => say(tx('Une page s’est arrêtée. Rechargez-la.', 'A page stopped. Reload it.')));
  select(id);
  return tabs.get(id);
}

function select(id) {
  if (!tabs.has(id)) return false;
  active = id;
  layout();
  publish();
  return true;
}

function closeTab(id) {
  const t = tabs.get(id);
  if (!t) return false;
  try {
    if (t.cdp) t.view.webContents.debugger.detach();
  } catch {
    // already gone
  }
  win?.contentView.removeChildView(t.view);
  t.view.webContents.close();
  tabs.delete(id);
  if (searchTab === id) searchTab = 0;
  if (active === id) active = [...tabs.keys()].at(-1) || 0;
  layout();
  publish();
  return true;
}

function load(wc, url) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      wc.stop();
      reject(fail('timeout', tx('La page n’a pas fini de charger à temps.', 'The page did not finish loading in time.')));
    }, LOAD_MS);
    wc.loadURL(url).then(
      () => (clearTimeout(timer), resolve()),
      (err) => {
        clearTimeout(timer);
        // A redirection that was cancelled still leaves a page to read.
        if (err.code === 'ERR_ABORTED') resolve();
        else if (err.code === 'ERR_BLOCKED_BY_CLIENT')
          reject(fail('blocked', tx('Adresse refusée : le navigateur d’OpenLab n’ouvre ni cet ordinateur ni le réseau local.', 'Address refused: OpenLab’s browser opens neither this computer nor the local network.')));
        else reject(fail('network', tx('La page n’a pas pu s’ouvrir. Vérifiez l’adresse et votre connexion.', 'The page could not be opened. Check the address and your connection.')));
      }
    );
  });
}

async function openTab(url, { kind = 'agent', select: show = true } = {}) {
  if (!/^https?:\/\//i.test(String(url))) throw fail('config', 'Seules les adresses http et https s’ouvrent.');
  const prev = active;
  const t = newTab(kind);
  if (!show && prev) select(prev);
  await load(t.view.webContents, url);
  return t.id;
}

function show(id) {
  getWindow();
  if (id) select(Number(id));
  // Nothing open yet: a blank tab and its address bar, no search, no page chosen for the user.
  if (!tabs.size) newTab('user');
  if (headless) return false;
  win.show();
  win.focus();
  return true;
}

// --- Searching ---------------------------------------------------------------------------------------------

/** Did the search page get past the check the user was asked for? */
async function passed(id) {
  const wc = tabs.get(id)?.view.webContents;
  if (!wc || wc.isLoading()) return false;
  try {
    const out = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${readPage})(${JSON.stringify(ENGINES[look.engine])}, 1)` }]);
    return Boolean(out?.results.length);
  } catch {
    return false; // between two pages
  }
}

/**
 * Shows a tab to the user, gives them control, and waits until they give it back (5 minutes at most).
 * @returns {Promise<boolean>} true when the user gave control back in time
 */
async function waitForUser(id, text, watched = 0) {
  control = 'user';
  show(id);
  say(text);
  const end = Date.now() + 5 * 60_000;
  while (control === 'user' && Date.now() < end) {
    await sleep(500);
    // The page that asked for a check shows its results: it was done, nothing more to press.
    if (watched && (await passed(watched))) {
      control = 'agent';
      say('');
    }
  }
  const back = control === 'agent';
  control = 'agent';
  if (!back) say('');
  return back;
}

async function search({ engine = look.engine, query, maxResults = 6, test = false } = {}) {
  const rule = ENGINES[engine];
  if (!rule) throw fail('config', 'Moteur de recherche inconnu pour le navigateur.');
  const q = String(query || '')
    .trim()
    .slice(0, 400);
  if (!q) throw fail('config', 'Requête vide.');
  const wait = lastSearch + PACE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastSearch = Date.now();
  // The engine is the one of the settings: what the window shows follows it.
  if (engine !== look.engine) setLook({ ...look, engine });
  // Searches go in a tab of their own, which the user can look at: it does not take the place of theirs.
  if (!tabs.has(searchTab)) searchTab = newTab('search').id;
  const wc = tabs.get(searchTab).view.webContents;
  await load(wc, rule.url(q, look.language));
  // The results of some engines arrive after the page: a few seconds at most.
  let page = { blocked: '', results: [], url: '' };
  const end = Date.now() + 6000;
  for (;;) {
    const out = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${readPage})(${JSON.stringify(rule)}, ${Number(maxResults) * 2})` }]);
    page = out || page;
    if (page.results.length || page.blocked || Date.now() > end) break;
    await sleep(400);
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
  let blocked = results.length ? '' : page.blocked;
  // A check asked by the engine: the user is shown the page and does it, the search waits for them, then goes on.
  if (blocked === 'check' && !headless && !test) {
    tell({ type: 'check', url: page.url });
    const again = await waitForUser(
      searchTab,
      tx(
        `${rule.label} demande une vérification. Faites-la dans cet onglet : la recherche reprend seule ensuite (cinq minutes au plus).`,
        `${rule.label} asks for a check. Do it in this tab: the search then goes on by itself (five minutes at most).`
      ),
      searchTab
    );
    if (again) {
      const out = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${readPage})(${JSON.stringify(rule)}, ${Number(maxResults) * 2})` }]);
      for (const r of out?.results || []) {
        const url = realUrl(r.href);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        results.push({ title: r.title, url, snippet: r.snippet });
        if (results.length >= maxResults) break;
      }
      blocked = results.length ? '' : out?.blocked || 'check';
    }
  }
  // The check of the connector leaves nothing behind: its tab closes.
  if (test && !blocked) closeTab(searchTab);
  if (blocked)
    say(
      tx(
        `${rule.label} demande une vérification. OpenLab ne la fait pas à votre place : faites-la ici, ou choisissez un autre moteur dans Plug-ins.`,
        `${rule.label} asks for a check. OpenLab does not do it for you: do it here, or choose another engine in Plug-ins.`
      )
    );
  return { engine, results, blocked, page: page.url, tab: searchTab };
}

// --- An agent at the controls ------------------------------------------------------------------------------

/** The tab an agent works in: the one it names, or the one in front. */
function tabFor(id) {
  const t = tabs.get(Number(id) || active);
  if (!t) throw fail('no_tab', 'Aucun onglet ouvert : ouvre d’abord une page avec browser_open.');
  return t;
}

async function cdp(t, method, params = {}) {
  const dbg = t.view.webContents.debugger;
  if (!t.cdp) {
    dbg.attach('1.3');
    t.cdp = true;
    dbg.on('detach', () => (t.cdp = false));
  }
  return dbg.sendCommand(method, params);
}

function mine() {
  if (control === 'user') throw fail('user_control', 'L’utilisateur a pris la main dans le navigateur. Attends qu’il la rende, ou réponds avec ce que tu as.');
}

const INTERACTIVE = new Set([
  'link',
  'button',
  'textbox',
  'searchbox',
  'combobox',
  'checkbox',
  'radio',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'tab',
  'option',
  'switch',
  'slider',
  'spinbutton',
  'listbox',
  'treeitem',
]);

/** Runs in the page: its text, and whether it asks for a check or holds text that looks like an order to an agent. */
function pageText() {
  const text = (document.body?.innerText || '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const low = text.slice(0, 6000).toLowerCase();
  const check =
    /unusual traffic|trafic inhabituel|not a robot|pas un robot|verify you are (a )?human|vérifiez que vous êtes|confirm you are human|complete the security check|checking your browser|vérification de votre navigateur/.test(
      low
    ) ||
    Boolean(
      document.querySelector(
        'iframe[src*="captcha"], iframe[src*="challenges.cloudflare"], #captcha-form, #challenge-form, [id*="turnstile"], .g-recaptcha, .h-captcha'
      )
    );
  return { text: text.slice(0, 8000), check, password: Boolean(document.querySelector('input[type=password]')) };
}

/** What the agent sees of a page: its interactive elements with a reference, its headings, and its text. */
async function snapshot({ tab } = {}) {
  const t = tabFor(tab);
  const wc = t.view.webContents;
  await cdp(t, 'Accessibility.enable');
  await cdp(t, 'DOM.getDocument', { depth: 0 });
  const { nodes } = await cdp(t, 'Accessibility.getFullAXTree');
  const items = [];
  for (const n of nodes) {
    if (n.ignored || !n.backendDOMNodeId) continue;
    const role = n.role?.value;
    const name = String(n.name?.value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    if (role === 'heading' && name) items.push({ role, name });
    if (!INTERACTIVE.has(role)) continue;
    const prop = (k) => n.properties?.find((p) => p.name === k)?.value?.value;
    if (prop('disabled') === true && role !== 'link') continue;
    items.push({
      ref: `e${n.backendDOMNodeId}`,
      role,
      name,
      ...(n.value?.value !== undefined && n.value.value !== '' ? { value: String(n.value.value).slice(0, 80) } : {}),
      ...(prop('checked') !== undefined ? { checked: prop('checked') } : {}),
      ...(prop('expanded') !== undefined ? { expanded: prop('expanded') } : {}),
    });
    if (items.length >= 220) break;
  }
  const page = await wc.executeJavaScriptInIsolatedWorld(1002, [{ code: `(${pageText})()` }]);
  if (page.check) say(`${hostOf(wc.getURL())} demande une vérification. L’agent s’arrête : vous pouvez la faire vous-même ici.`);
  return { tab: t.id, url: wc.getURL(), title: wc.getTitle(), items, text: page.text, check: page.check, password: page.password };
}

async function nodeOf(t, ref) {
  const id = Number(String(ref || '').replace(/^e/, ''));
  if (!Number.isInteger(id) || id <= 0) throw fail('config', `Référence inconnue : ${ref}. Reprends une référence de browser_snapshot.`);
  try {
    const { object } = await cdp(t, 'DOM.resolveNode', { backendNodeId: id });
    return { id, objectId: object.objectId };
  } catch {
    throw fail('stale', `L’élément ${ref} n’est plus dans la page (elle a changé). Reprends browser_snapshot.`);
  }
}

/** What an element is, for the engine to decide whether acting on it needs the user's consent. */
const DESCRIBE = `function () {
  const el = this;
  const tag = el.tagName ? el.tagName.toLowerCase() : '';
  const type = String(el.getAttribute && el.getAttribute('type') || '').toLowerCase();
  const form = el.form || (el.closest && el.closest('form')) || null;
  const link = el.closest && el.closest('a[href]');
  const label = String(el.innerText || el.value || (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder'))) || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
  const submit = (tag === 'button' && (type === '' || type === 'submit') && Boolean(form)) || (tag === 'input' && (type === 'submit' || type === 'image'));
  const card = (x) => /^cc-(number|csc|exp)/.test(String(x.getAttribute('autocomplete') || '')) || /card.?number|numero.?(de.?)?carte|cvc|cvv|iban/i.test((x.name || '') + ' ' + (x.id || ''));
  const box = form || (el.closest && el.closest('[role=dialog],main,section')) || document.body;
  const text = String(box.innerText || '').slice(0, 20000);
  const totals = (text.match(/[^\\n]*(?:total|montant|à payer|a payer|amount due|to pay|you pay)[^\\n]*(?:\\n[^\\n]*\\d[^\\n]*)?/gi) || []).filter((l) => /\\d/.test(l) && !/sous-total|subtotal|sub-total/i.test(l));
  const amounts = [label, totals.slice(-1)[0] || '', text.length < 1500 ? text : ''].filter((x) => /\\d/.test(x)).map((x) => x.slice(0, 1500));
  return { tag, type, label, amounts, card: Boolean(el.getAttribute && card(el)), href: link ? link.href : '', download: Boolean(link && link.hasAttribute('download')), submit, form: form ? { method: String(form.method || 'get').toLowerCase(), action: form.action || location.href, card: Array.from(form.elements || []).some((x) => x.getAttribute && card(x)) } : null, password: type === 'password' || (el.getAttribute && el.getAttribute('autocomplete') === 'current-password'), url: location.href };
}`;

async function describe({ tab, ref } = {}) {
  const t = tabFor(tab);
  const { objectId } = await nodeOf(t, ref);
  const { result } = await cdp(t, 'Runtime.callFunctionOn', { objectId, functionDeclaration: DESCRIBE, returnByValue: true });
  return result.value;
}

/** After an action: the page may load. Waits for it, a little, then lets it settle. */
async function settle(t, started, { grace = 250 } = {}) {
  const wc = t.view.webContents;
  // A click may start loading a page a moment later, on a slow computer: it is waited for, a little.
  const until = Date.now() + grace;
  while (Date.now() < until && !wc.isLoading() && wc.getURL() === started) await sleep(80);
  const end = Date.now() + LOAD_MS;
  while (wc.isLoading() && Date.now() < end) await sleep(150);
  await sleep(ACTION_PAUSE_MS);
  return wc.getURL() !== started;
}

async function click({ tab, ref } = {}) {
  mine();
  const t = tabFor(tab);
  const before = t.view.webContents.getURL();
  const { id, objectId } = await nodeOf(t, ref);
  await cdp(t, 'Runtime.callFunctionOn', { objectId, functionDeclaration: 'function () { this.scrollIntoView({ block: "center", inline: "center" }); }' });
  // A link is followed by the element itself: the same everywhere, even when the page is drawn off screen.
  const { result: isLink } = await cdp(t, 'Runtime.callFunctionOn', {
    objectId,
    returnByValue: true,
    functionDeclaration: 'function () { return Boolean(this.closest && this.closest("a[href]")); }',
  });
  let done = false;
  if (isLink.value) {
    await cdp(t, 'Runtime.callFunctionOn', { objectId, functionDeclaration: 'function () { (this.closest("a[href]") || this).click(); }' });
    done = true;
  }
  if (!done)
    try {
      const { model } = await cdp(t, 'DOM.getBoxModel', { backendNodeId: id });
      const q = model.content;
      const x = (q[0] + q[2] + q[4] + q[6]) / 4;
      const y = (q[1] + q[3] + q[5] + q[7]) / 4;
      if (model.width > 0 && model.height > 0) {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
          await cdp(t, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        done = true;
      }
    } catch {
      // no box: an element out of the layout
    }
  if (!done) await cdp(t, 'Runtime.callFunctionOn', { objectId, functionDeclaration: 'function () { this.click(); }' });
  const moved = await settle(t, before, { grace: 1500 });
  return { tab: t.id, moved, url: t.view.webContents.getURL() };
}

async function type({ tab, ref, text = '', submit = false } = {}) {
  mine();
  const t = tabFor(tab);
  const before = t.view.webContents.getURL();
  const { id, objectId } = await nodeOf(t, ref);
  const d = (await cdp(t, 'Runtime.callFunctionOn', { objectId, functionDeclaration: DESCRIBE, returnByValue: true })).result.value;
  // A password never goes through a model: the user types it, in the window.
  if (d.password)
    throw fail('password', 'C’est un champ de mot de passe : l’agent n’y tape jamais rien. L’utilisateur se connecte lui-même, dans la fenêtre du navigateur.');
  await cdp(t, 'DOM.scrollIntoViewIfNeeded', { backendNodeId: id }).catch(() => {});
  await cdp(t, 'DOM.focus', { backendNodeId: id });
  await cdp(t, 'Runtime.callFunctionOn', {
    objectId,
    functionDeclaration:
      'function () { if ("value" in this) { this.value = ""; this.dispatchEvent(new Event("input", { bubbles: true })); } else if (this.isContentEditable) { this.textContent = ""; } }',
  });
  await cdp(t, 'Input.insertText', { text: String(text).slice(0, 5000) });
  if (submit) {
    for (const type of ['keyDown', 'keyUp'])
      await cdp(t, 'Input.dispatchKeyEvent', {
        type,
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13,
        ...(type === 'keyDown' ? { text: '\r' } : {}),
      });
  }
  const moved = await settle(t, before, { grace: submit ? 1500 : 250 });
  return { tab: t.id, moved, url: t.view.webContents.getURL() };
}

async function choose({ tab, ref, value = '' } = {}) {
  mine();
  const t = tabFor(tab);
  const { objectId } = await nodeOf(t, ref);
  const { result } = await cdp(t, 'Runtime.callFunctionOn', {
    objectId,
    arguments: [{ value: String(value) }],
    returnByValue: true,
    functionDeclaration:
      'function (want) { if (this.tagName !== "SELECT") return "not_select"; const w = String(want).trim().toLowerCase(); const o = [...this.options].find((x) => x.value.toLowerCase() === w || x.text.trim().toLowerCase() === w) || [...this.options].find((x) => x.text.trim().toLowerCase().includes(w)); if (!o) return "none:" + [...this.options].map((x) => x.text.trim()).slice(0, 30).join(" | "); this.value = o.value; this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })); return "ok:" + o.text.trim(); }',
  });
  if (result.value === 'not_select')
    throw fail('config', 'Ce n’est pas une liste de choix. Pour un champ, utilise browser_type ; pour un bouton, browser_click.');
  if (String(result.value).startsWith('none:')) throw fail('config', `Aucun choix ne correspond. Choix possibles : ${String(result.value).slice(5)}`);
  await settle(t, t.view.webContents.getURL());
  return { tab: t.id, chosen: String(result.value).slice(3) };
}

async function scroll({ tab, direction = 'down' } = {}) {
  mine();
  const t = tabFor(tab);
  const dy = direction === 'up' ? -0.8 : 0.8;
  await t.view.webContents.executeJavaScriptInIsolatedWorld(1002, [{ code: `window.scrollBy(0, Math.round(window.innerHeight * ${dy})); true` }]);
  await sleep(ACTION_PAUSE_MS);
  return { tab: t.id };
}

async function navigate({ tab, url, back = false, forward = false } = {}) {
  mine();
  const t = tabFor(tab);
  const wc = t.view.webContents;
  if (back || forward) {
    const before = wc.getURL();
    if (back && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (forward && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else throw fail('config', back ? 'Pas de page précédente.' : 'Pas de page suivante.');
    await settle(t, before, { grace: 1500 });
  } else {
    if (!/^https?:\/\//i.test(String(url))) throw fail('config', 'Seules les adresses http et https s’ouvrent.');
    await load(wc, url);
  }
  return { tab: t.id, url: wc.getURL() };
}

async function wait({ tab, ms = 1000, text = '' } = {}) {
  const t = tabFor(tab);
  const end = Date.now() + Math.min(15_000, Math.max(200, Number(ms) || 1000));
  if (!text) {
    await sleep(end - Date.now());
    return { tab: t.id, found: true };
  }
  while (Date.now() < end) {
    const has = await t.view.webContents.executeJavaScriptInIsolatedWorld(1002, [
      { code: `(document.body?.innerText || '').includes(${JSON.stringify(String(text))})` },
    ]);
    if (has) return { tab: t.id, found: true };
    await sleep(300);
  }
  return { tab: t.id, found: false };
}

/** A picture of the visible part of the page, for a page that says too little through its structure. */
async function screenshot({ tab } = {}) {
  const t = tabFor(tab);
  const wc = t.view.webContents;
  const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => null)]);
  // Electron's own picture first; on a computer without a graphics card it can stay empty, then the page is asked.
  const image = await within(wc.capturePage(), 10_000).catch(() => null);
  let data = image && !image.isEmpty() ? image.toJPEG(55).toString('base64') : '';
  if (!data)
    data =
      (await within(cdp(t, 'Page.captureScreenshot', { format: 'jpeg', quality: 55, captureBeyondViewport: false }), 15_000).catch(() => null))?.data || '';
  // Drawn off screen (a computer without a display): the next frame the page paints is the picture.
  if (!data && wc.isOffscreen())
    data =
      (await within(
        new Promise((resolve) => {
          wc.once('paint', (_e, _dirty, img) => resolve(img && !img.isEmpty() ? img.toJPEG(55).toString('base64') : ''));
          wc.invalidate();
        }),
        8_000
      )) || '';
  // The window is closed: a hidden page is not drawn. It is drawn for an instant, transparent and without focus.
  if (!data && !headless && win && !win.isDestroyed() && !win.isVisible()) {
    const prev = active;
    select(t.id);
    win.setOpacity(0);
    win.showInactive();
    try {
      await sleep(500);
      const img = await within(wc.capturePage(), 10_000).catch(() => null);
      data = img && !img.isEmpty() ? img.toJPEG(55).toString('base64') : '';
    } finally {
      win.hide();
      win.setOpacity(1);
      if (prev && prev !== t.id) select(prev);
    }
  }
  if (!data) throw fail('no_picture', 'Le navigateur n’a pas pu prendre de capture de cette page.');
  return { tab: t.id, url: wc.getURL(), mimeType: 'image/jpeg', data };
}

// --- What the engine asks for, through the bridge ----------------------------------------------------------

async function handle(op, args = {}) {
  switch (op) {
    case 'search':
      return search(args);
    case 'show':
      await refreshLook();
      return show(args.tab);
    case 'look':
      return setLook(args);
    case 'engines':
      return Object.entries(ENGINES).map(([id, e]) => ({ id, label: e.label }));
    case 'open':
      mine();
      return { tab: await openTab(args.url, { kind: 'agent', select: args.background !== true }) };
    case 'navigate':
      return navigate(args);
    case 'snapshot':
      return snapshot(args);
    case 'describe':
      return describe(args);
    case 'click':
      return click(args);
    case 'type':
      return type(args);
    case 'select':
      return choose(args);
    case 'scroll':
      return scroll(args);
    case 'wait':
      return wait(args);
    case 'screenshot':
      return screenshot(args);
    case 'tabs':
      return state();
    case 'close':
      return { closed: closeTab(Number(args.tab)) };
    case 'control':
      return { control };
    // The user answered elsewhere: the page they were asked to look at waits no more.
    case 'release':
      control = 'agent';
      return true;
    case 'say':
      say(args.text);
      return true;
    case 'clear':
      return clearProfile();
    case 'download':
      // The user agreed, in OpenLab: this address only, once.
      if (!/^https?:\/\//i.test(String(args.url))) throw fail('config', 'Adresse de téléchargement invalide.');
      agreed.add(String(args.url));
      browserSession().downloadURL(String(args.url));
      return { started: true, folder: downloadDir };
    default:
      throw fail('config', 'Action du navigateur inconnue.');
  }
}

/** The tab strip and the address bar talk here. Only that view may: nothing else sends these messages. */
function uiAction(event, action, arg) {
  if (!chrome || event.sender !== chrome.webContents) return;
  const t = tabs.get(active);
  if (action === 'select') select(Number(arg));
  else if (action === 'close') closeTab(Number(arg));
  else if (action === 'new') newTab('user');
  else if (action === 'go') {
    let url = String(arg || '').trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = /\s/.test(url) || !url.includes('.') ? ENGINES[look.engine].url(url, look.language) : `https://${url}`;
    const tab = t || newTab('user');
    load(tab.view.webContents, url).catch((err) => say(err.message));
  } else if (action === 'back') t?.view.webContents.navigationHistory.goBack();
  else if (action === 'forward') t?.view.webContents.navigationHistory.goForward();
  else if (action === 'reload') t?.view.webContents.reload();
  else if (action === 'take') {
    control = 'user';
    say(tx('Vous avez la main. L’agent attend : rendez-la quand vous avez fini.', 'You have control. The agent waits: give it back when you are done.'));
  } else if (action === 'give') {
    control = 'agent';
    say('');
  } else if (action === 'dismiss') say('');
  else if (action === 'fill') fillLogin().catch((err) => say(err.message));
  publish();
}

/** A password field on the page, and a login saved for this very site: only then is filling offered. */
async function knowsLogin(id) {
  const tab = tabs.get(id);
  const host = tab && hostOf(tab.view.webContents.getURL());
  if (!host) return;
  let can = false;
  try {
    const field = await tab.view.webContents.executeJavaScriptInIsolatedWorld(1003, [
      { code: `[...document.querySelectorAll('input[type=password]')].some((e) => e.offsetParent !== null && !e.disabled)` },
    ]);
    can = Boolean(field) && Boolean(await askEngine('has-login', { host }));
  } catch {
    can = false;
  }
  if (!tabs.has(id)) return;
  tabs.get(id).canFill = can;
  publish();
}

/**
 * The user asked to fill in the login they saved for this site. It goes from the engine to the page here, in the
 * main process: never through a model, never in a journal. Only on the exact site it was saved for.
 */
async function fillLogin() {
  const t = tabs.get(active);
  if (!t) return;
  const wc = t.view.webContents;
  const host = hostOf(wc.getURL());
  const login = host ? await askEngine('login', { host }) : null;
  if (!login) return say(tx(`Aucun identifiant enregistré pour ${host || 'cette page'}. Ajoutez-en un dans OpenLab, Paramètres › Navigateur.`, `No login saved for ${host || 'this page'}. Add one in OpenLab, Settings › Browser.`));
  const found = await wc.executeJavaScriptInIsolatedWorld(1003, [
    {
      code: `(() => {
        const visible = (e) => e && e.offsetParent !== null && !e.disabled && !e.readOnly;
        const pass = [...document.querySelectorAll('input[type=password]')].find(visible);
        if (!pass) return 'none';
        const inputs = [...(pass.form || document).querySelectorAll('input')].filter((e) => visible(e) && /^(text|email|tel|)$/.test(e.type) && e !== pass);
        const user = inputs.filter((e) => e.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || inputs[0];
        if (user) { user.focus(); user.select && user.select(); return 'user'; }
        pass.focus();
        return 'pass';
      })()`,
    },
  ]);
  if (found === 'none') return say(tx('Pas de champ de mot de passe visible sur cette page.', 'No password field to be seen on this page.'));
  if (found === 'user') {
    wc.insertText(login.username);
    await wc.executeJavaScriptInIsolatedWorld(1003, [
      {
        code: `(() => { const p = [...document.querySelectorAll('input[type=password]')].find((e) => e.offsetParent !== null); if (p) { p.focus(); p.select && p.select(); } })()`,
      },
    ]);
  }
  wc.insertText(login.password);
  say(tx(`Identifiants de ${host} remplis. À vous de valider la connexion.`, `Login of ${host} filled in. Confirming it is up to you.`));
}

function setup({ headless: h = false, testPage = '', onEvent = () => {}, askEngine: ask = async () => null, downloads = '' } = {}) {
  headless = h;
  testOrigin = h ? testPage : '';
  tell = onEvent;
  askEngine = ask;
  downloadDir = downloads;
  browserSession();
  ipcMain.on('browser-ui:act', uiAction);
}

module.exports = { PARTITION, setup, handle, isBrowserContents, isPrivateHost, realUrl, ENGINES };
