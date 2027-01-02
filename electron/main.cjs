const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  powerSaveBlocker,
  utilityProcess,
  safeStorage,
  systemPreferences,
  shell,
  session,
  powerMonitor,
  globalShortcut,
  Notification,
} = require('electron');
const path = require('path');
const ipcGuard = require('./ipc-guard.cjs');
const { createFrameRules } = require('./frames.cjs');
const fs = require('fs');
const crypto = require('crypto');
const { portableDir, resolveDataDir } = require('./data-dir.cjs');
const desktop = require('./desktop.cjs');
const browser = require('./browser.cjs');
const { systemCheck } = require('./system-check.cjs');

/** Product identity: openlab.config.json is the single source of truth. */
const APP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'openlab.config.json'), 'utf-8'));

const isDev = !app.isPackaged;

// Same userData folder name in dev and packaged builds (appData/OpenLab).
app.setName(APP.name);

// Isolated profile for tests and development (never touches the user's real data).
const isolatedProfile = Boolean(process.env[`${APP.envPrefix}USER_DATA_DIR`]);
/** Tests only, in their own profile: the page is drawn in memory, no window and no system notification. */
const headless = isolatedProfile && process.env[`${APP.envPrefix}HEADLESS`] === '1';
if (isolatedProfile) {
  app.setPath('userData', path.resolve(process.env[`${APP.envPrefix}USER_DATA_DIR`]));
}
/** Not installed, only unzipped (Windows): its data is beside it, and nothing of another OpenLab is copied in it. */
const portable = isolatedProfile ? '' : portableDir({ exe: process.execPath, packaged: app.isPackaged });
if (portable) app.setPath('userData', portable);
const DEV_URL = 'http://localhost:5173';
const PREFERRED_PORT = APP.defaultPort;

/** Random secret shared only with our own window (via IPC) and the backend (via its message port). */
const appSecret = crypto.randomBytes(32).toString('base64url');

let mainWindow = null;
let backend = null;
let backendPort = null;
let quitting = false;
/** Shutdown of the backend, once asked: quitting waits for it, then goes on. */
let stopping = null;
let agentPaused = false;
/** What the engine said last: work under way, consent waited for, agents that take the initiative. */
let engineState = { running: 0, waiting: 0, agents: 0 };
/** Times of the last unexpected stops of the backend. */
let crashes = [];
const RESTART_DELAYS_MS = [1000, 5000, 15000];
const SHUTDOWN_MS = 5000;

/** Notices shown once in the UI (data import…). */
const startupNotices = [];

function getDataDir() {
  const res = resolveDataDir(APP, {
    userData: app.getPath('userData'),
    appData: app.getPath('appData'),
    allowImport: !isolatedProfile && !portable,
  });
  if (res.importedFrom) {
    startupNotices.push({
      id: 'data-imported',
      level: 'info',
      message: `Vos données ont été importées depuis ${res.importedFrom}. Le dossier d'origine n'a pas été modifié.`,
      // English text: the server picks the one matching the app language when it sends the notice.
      en: `Your data was imported from ${res.importedFrom}. The original folder was not changed.`,
    });
    if (res.otherLegacyDirs.length) {
      startupNotices.push({
        id: 'data-other-legacy',
        level: 'info',
        message: `D'autres dossiers d'anciennes versions existent et n'ont pas été importés : ${res.otherLegacyDirs.join(', ')}.`,
        en: `Other folders from older versions exist and were not imported: ${res.otherLegacyDirs.join(', ')}.`,
      });
    }
  }
  return res.dataDir;
}

/**
 * Returns the 32-byte key that encrypts provider API keys in SQLite.
 * The key itself is protected by the OS through safeStorage (DPAPI, Keychain,
 * libsecret/kwallet). Without OS encryption it is stored in clear next to the
 * database and the UI warns the user (`keyStorage: 'weak'`).
 */
/** Reads a file, or null if it does not exist (no exists-then-read race). */
function readIfExists(file, encoding) {
  try {
    return fs.readFileSync(file, encoding);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function loadDataKey(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const sealed = path.join(dataDir, 'keystore.bin');
  const plain = path.join(dataDir, 'keystore.plain');

  if (await safeStorage.isAsyncEncryptionAvailable()) {
    let protection = 'os';
    if (process.platform === 'linux') {
      const backendName = safeStorage.getSelectedStorageBackend();
      if (backendName === 'basic_text' || backendName === 'unknown') protection = 'weak';
    }
    const sealedBuf = readIfExists(sealed);
    if (sealedBuf) {
      try {
        const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(sealedBuf);
        if (shouldReEncrypt) fs.writeFileSync(sealed, await safeStorage.encryptStringAsync(result), { mode: 0o600 });
        return { hex: result, protection };
      } catch (err) {
        // The OS keychain changed (new user profile, reinstall). Keep the unreadable file
        // for diagnosis; stored API keys will have to be entered again.
        console.error('[OpenLab] Clé de chiffrement illisible, une nouvelle clé est créée :', err.message);
        fs.renameSync(sealed, `${sealed}.unreadable-${Date.now()}`);
      }
    }
    const plainHex = readIfExists(plain, 'utf-8');
    if (plainHex !== null) {
      // Upgrade a key created while OS encryption was unavailable.
      const hex = plainHex.trim();
      fs.writeFileSync(sealed, await safeStorage.encryptStringAsync(hex), { mode: 0o600 });
      fs.rmSync(plain, { force: true });
      return { hex, protection };
    }
    const hex = crypto.randomBytes(32).toString('hex');
    // 'wx': fails rather than overwrite a key that appeared meanwhile (data would be lost).
    fs.writeFileSync(sealed, await safeStorage.encryptStringAsync(hex), { mode: 0o600, flag: 'wx' });
    return { hex, protection };
  }

  const existing = readIfExists(plain, 'utf-8');
  if (existing !== null) return { hex: existing.trim(), protection: 'weak' };
  const hex = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(plain, hex, { mode: 0o600, flag: 'wx' });
  return { hex, protection: 'weak' };
}

/** A long work is not stopped by the sleep of the computer. The screen can go off. */
let awake = null;
function stayAwake(busy) {
  if (busy && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
  if (!busy && awake !== null) {
    powerSaveBlocker.stop(awake);
    awake = null;
  }
}

/** Starts the backend inside Electron's own runtime: no system Node.js required. */
async function startBackend() {
  const dataDir = getDataDir();
  const { hex, protection } = await loadDataKey(dataDir);
  const port = backendPort || PREFERRED_PORT; // a restart keeps the address of the window
  return new Promise((resolve, reject) => {

    backend = utilityProcess.fork(path.join(__dirname, '../server/main.mjs'), [], {
      serviceName: `${APP.name} Backend`,
      stdio: 'inherit',
    });

    let settled = false;
    backend.on('message', (msg) => {
      if (!msg) return;
      if (msg.type === 'proactive') {
        agentPaused = Boolean(msg.state?.paused);
        engineState = { running: Number(msg.state?.running) || 0, waiting: Number(msg.state?.waiting) || 0, agents: Number(msg.state?.agents) || 0 };
        desktop.refreshTray();
      }
      if (msg.type === 'notification') showNotification(msg.notification);
      if (msg.type === 'busy') stayAwake(msg.busy);
      if (msg.type === 'preview') frames.addPreview(String(msg.url));
      if (msg.type === 'browser-need-result') {
        engineAsks.get(msg.id)?.(msg.value ?? null);
        engineAsks.delete(msg.id);
      }
      // The engine asks OpenLab's browser for something: a search, a page. The answer goes back with its number.
      if (msg.type === 'browser') {
        const reply = (out) => {
          try {
            backend?.postMessage({ type: 'browser-result', id: msg.id, ...out });
          } catch {
            // the engine stopped meanwhile
          }
        };
        const answer = msg.op === 'system-check' ? systemCheck(msg.args?.op, msg.args?.message, { headless, systemPreferences }) : browser.handle(String(msg.op), msg.args || {});
        answer.then(
          (value) => reply({ ok: true, value }),
          (err) => reply({ ok: false, error: err.message, code: err.code || 'error' })
        );
      }
      // Only a folder: a file would be run by its program.
      if (msg.type === 'open-folder' && fs.existsSync(msg.folder) && fs.statSync(msg.folder).isDirectory()) shell.openPath(msg.folder);
      if (settled) return;
      if (msg.type === 'ready') {
        settled = true;
        resolve(msg.port);
      } else if (msg.type === 'error') {
        settled = true;
        reject(new Error(msg.error));
      }
    });

    backend.on('exit', (code) => {
      backend = null;
      stayAwake(false);
      if (!settled) {
        settled = true;
        reject(new Error(`Le backend s'est arrêté au démarrage (code ${code}).`));
        return;
      }
      if (!quitting) restartBackend(code);
    });

    backend.postMessage({
      type: 'init',
      options: {
        port,
        // In dev the Vite proxy targets a fixed port; packaged builds fall back to any free port.
        allowPortFallback: !isDev,
        dataDir,
        appSecret,
        dataKeyHex: hex,
        keyProtection: protection,
        startupNotices,
        allowedDevOrigins: isDev ? [DEV_URL] : [],
        // `--safe-mode`: theme.json, layout.json, user.css and extensions are ignored.
        safeMode: process.argv.includes('--safe-mode'),
      },
    });
  });
}

/** The browser asks the engine for what only it holds (a login the user saved). No answer within 10 s: nothing. */
const engineAsks = new Map();
let engineAskId = 0;
function askEngine(op, args) {
  return new Promise((resolve) => {
    const id = ++engineAskId;
    const timer = setTimeout(() => {
      engineAsks.delete(id);
      resolve(null);
    }, 10_000);
    engineAsks.set(id, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    try {
      backend?.postMessage({ type: 'browser-need', id, op, args });
    } catch {
      resolve(null);
    }
  });
}

/** System notifications come from here: they work with the window closed. A click opens the subject. */
const shown = new Set();
function showNotification({ id, title, body }) {
  if (headless || !Notification.isSupported()) return;
  const n = new Notification({ title: String(title).slice(0, 200), body: String(body || '').slice(0, 300), silent: true });
  shown.add(n); // kept until it closes, or its click would be lost
  const forget = () => shown.delete(n);
  n.on('close', forget);
  n.on('failed', forget);
  n.on('click', () => {
    forget();
    openWindow();
    mainWindow?.webContents.send('desktop:open-notification', String(id));
  });
  n.show();
}

function openWindow() {
  if (!mainWindow) createWindow();
  if (headless) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** The backend died: start it again, unless it keeps dying. */
async function restartBackend(code) {
  const now = Date.now();
  crashes = [...crashes.filter((t) => now - t < 5 * 60_000), now];
  const delay = RESTART_DELAYS_MS[crashes.length - 1];
  if (delay === undefined) {
    dialog.showErrorBox('OpenLab', `Le moteur local s'arrête sans cesse (code ${code}). OpenLab va se fermer.`);
    app.quit();
    return;
  }
  console.error(`[OpenLab] Moteur local arrêté (code ${code}), redémarrage dans ${delay} ms.`);
  await new Promise((r) => setTimeout(r, delay));
  if (quitting) return;
  try {
    backendPort = await startBackend();
    mainWindow?.loadURL(isDev ? DEV_URL : `http://127.0.0.1:${backendPort}/`);
  } catch (err) {
    console.error('[OpenLab]', err.message);
    if (!quitting) restartBackend(code);
  }
}

function tellBackend(msg) {
  try {
    backend?.postMessage(msg);
  } catch {
    // stopped meanwhile
  }
}

function appOrigin() {
  return isDev ? DEV_URL : `http://127.0.0.1:${backendPort}`;
}

function isAppUrl(rawUrl) {
  try {
    return new URL(rawUrl).origin === new URL(appOrigin()).origin;
  } catch {
    return false;
  }
}

const frames = createFrameRules({ isAppUrl });

/** Only accept IPC from our main window's top frame, loaded from our own origin. */
function isTrustedSender(event) {
  return ipcGuard.isTrustedSender(event, mainWindow, appOrigin());
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    backgroundColor: '#171717',
    title: APP.name,
    show: false,
    webPreferences: {
      additionalArguments: [`--openlab-locale=${(isolatedProfile && process.env[`${APP.envPrefix}LOCALE`]) || app.getLocale()}`],
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      offscreen: headless,
    },
  });

  // Launched at login with "start hidden": stay in the tray.
  const startHidden = headless || process.argv.includes('--hidden');
  mainWindow.once('ready-to-show', () => {
    if (!startHidden) mainWindow?.show();
  });

  // Windows closes the session of the user: locked with it, when that was chosen.
  mainWindow.on('session-end', () => tellBackend({ type: 'system-locked' }));

  // Closing the window keeps OpenLab in the tray (scheduled tasks keep running).
  mainWindow.on('close', (event) => {
    if (!quitting && desktop.readDesktopSettings().minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // Never navigate away from the app; external https links open in the system browser.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (new URL(url).protocol === 'https:' || frames.isPreview(url)) shell.openExternal(url);
    } catch {
      // ignore malformed URLs
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(isDev ? DEV_URL : `http://127.0.0.1:${backendPort}/`);
}

app.on('web-contents-created', (_event, contents) => {
  // OpenLab's browser has its own profile and its own rules (electron/browser.cjs): it browses the web, and never
  // reaches the app nor the local network.
  if (browser.isBrowserContents(contents)) return;
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Sub-frames (artifacts) may not navigate themselves to another site: that would
  // let an artifact exfiltrate its content through the URL (risk C5).
  contents.on('will-frame-navigate', (details) => {
    if (details.isMainFrame) return;
    if (!frames.mayLoad(details.url, details.frame?.url)) details.preventDefault();
  });
});

// Two copies of OpenLab share the same data: the one that is open has to say so when the other is started.
const gotLock = app.requestSingleInstanceLock({ exe: process.execPath });
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', async (_event, _argv, _cwd, other) => {
    if (mainWindow) openWindow();
    const exe = String(other?.exe || '');
    if (headless || !exe || path.resolve(exe) === path.resolve(process.execPath) || path.basename(exe).toLowerCase() !== path.basename(process.execPath).toLowerCase() || !fs.existsSync(exe)) return;
    const en = !app.getLocale().startsWith('fr');
    const { response } = await dialog.showMessageBox({
      type: 'question',
      title: APP.name,
      message: en ? 'Another copy of OpenLab is already open' : 'Une autre version d’OpenLab est déjà ouverte',
      detail: `${en ? 'Open now:' : 'Ouverte :'} ${process.execPath}\n${en ? 'You started:' : 'Vous avez lancé :'} ${exe}`,
      buttons: en ? ['Switch to the one I started', 'Stay here'] : ['Passer à celle que j’ai lancée', 'Rester ici'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response !== 0) return;
    app.relaunch({ execPath: exe, args: [] });
    app.quit();
  });

  // Windows shows notifications only for an application it can name.
  // Not in a test profile: Electron then points the Start menu shortcut of the user at the copy under test.
  if (process.platform === 'win32' && !isolatedProfile) app.setAppUserModelId(APP.appId);
  app.whenReady().then(async () => {
    browser.setup({
      headless,
      testPage: (headless && process.env[`${APP.envPrefix}TEST_PAGE`]) || '',
      askEngine,
      downloads: path.join(getDataDir(), 'browser-downloads'),
      // What happens in the browser outside an agent's calls (a download asked for) goes to the engine.
      onEvent: (event) => {
        try {
          backend?.postMessage({ type: 'browser-event', event });
        } catch {
          // the engine is restarting
        }
      },
    });
    try {
      backendPort = await startBackend();
    } catch (err) {
      dialog.showErrorBox('OpenLab', `Impossible de démarrer le moteur local : ${err.message}`);
      app.quit();
      return;
    }
    // will-frame-navigate is not emitted for every script navigation of a sandboxed
    // sub-frame (e.g. location.href set while the artifact document is still loading).
    // Cancelling the request itself closes risk C5 for all cases: no sub-frame of the
    // app may load anything outside the app origin (the URL would carry the data out),
    // but the preview of Code, which loads its own server (frames.cjs).
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      const blocked = details.resourceType === 'subFrame' && /^(https?|wss?|ftp):/i.test(details.url) && !frames.mayLoad(details.url, details.frame?.url);
      callback({ cancel: blocked });
    });
    createWindow();
    try {
      desktop.createTray({
        appName: APP.name,
        showWindow: openWindow,
        getSettings: desktop.readDesktopSettings,
        isPaused: () => agentPaused,
        getState: () => engineState,
        onActivity: () => {
          openWindow();
          mainWindow?.webContents.send('desktop:open-notification', '');
        },
        onQuit: () => quitForGood(),
        onTogglePause: (paused) => tellBackend({ type: 'set-paused', paused }),
        onToggleLaunch: async (enabled) => {
          const s = { ...desktop.readDesktopSettings(), launchAtLogin: enabled };
          desktop.writeDesktopSettings(s);
          desktop.applyLaunchAtLogin(enabled, { appName: APP.name, startHidden: s.startHidden });
        },
      });
    } catch (err) {
      console.error('[OpenLab] Zone de notification indisponible :', err.message);
    }
    setTalkShortcut(desktop.readDesktopSettings().talkShortcut);
    desktop.setupAutoUpdates({
      enabled: desktop.readDesktopSettings().autoUpdate,
      notify: (state) => mainWindow?.webContents.send('desktop:update-status', state),
    });
    // Tasks that came due while the computer slept are looked at now.
    for (const why of ['suspend', 'lock-screen', 'shutdown']) powerMonitor.on(why, () => tellBackend({ type: 'system-locked' }));
    powerMonitor.on('resume', () => tellBackend({ type: 'resume' }));
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && backendPort) createWindow();
    });
  });
}

/** Quitting stops the agents too: said first when something is under way or waits for the user. */
async function quitForGood() {
  const { running, waiting, agents } = engineState;
  if (running || waiting || agents) {
    const en = app.getLocale().startsWith('en');
    const said = [
      running && (en ? `${running} run(s) under way: they will start again at the next opening.` : `${running} exécution(s) en cours : elles reprendront à la prochaine ouverture.`),
      waiting && (en ? `${waiting} request(s) waiting for your consent.` : `${waiting} demande(s) attendent votre accord.`),
      agents && (en ? `${agents} agent(s) with initiative will stop reminding you.` : `${agents} agent(s) avec initiative ne vous relanceront plus.`),
    ].filter(Boolean);
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: APP.name,
      message: en ? 'Quit OpenLab and stop the agents?' : 'Quitter OpenLab et arrêter les agents ?',
      detail: said.join('\n'),
      buttons: en ? ['Keep it running', 'Quit'] : ['Le garder ouvert', 'Quitter'],
      defaultId: 0,
      cancelId: 0,
    });
    if (response !== 1) return;
  }
  app.quit();
}

/** Off unless the user turned it on: a shortcut of the whole system can belong to another program. */
const TALK = 'CommandOrControl+Alt+Space';
function setTalkShortcut(on) {
  globalShortcut.unregister(TALK);
  if (!on) return true;
  return globalShortcut.register(TALK, () => {
    openWindow();
    mainWindow?.webContents.send('desktop:talk');
  });
}

app.on('before-quit', () => {
  quitting = true;
});

// The backend puts its runs back in the queue and closes the database before the app exits.
app.on('will-quit', (event) => {
  if (!backend) return;
  event.preventDefault();
  stopping ||= new Promise((resolve) => {
    const timer = setTimeout(() => backend?.kill(), SHUTDOWN_MS);
    backend.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    tellBackend({ type: 'shutdown' });
  }).then(() => app.quit());
});

app.on('window-all-closed', () => {
  // With "minimize to tray" the window is only hidden, so this fires on real closes.
  if (desktop.readDesktopSettings().minimizeToTray && !quitting) return;
  if (process.platform !== 'darwin') app.quit();
});

// --- IPC (every handler checks its sender) ---
ipcMain.on('openlab:get-app-secret', (event) => {
  event.returnValue = isTrustedSender(event) ? appSecret : '';
});
ipcMain.on('window:minimize', (event) => {
  if (isTrustedSender(event)) mainWindow?.minimize();
});
ipcMain.on('window:maximize', (event) => {
  if (!isTrustedSender(event) || !mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', (event) => {
  if (isTrustedSender(event)) mainWindow?.close();
});
ipcMain.handle('window:isMaximized', (event) => (isTrustedSender(event) ? mainWindow?.isMaximized() ?? false : false));
// Desktop settings (tray, launch at login, updates): stored by the main process.
ipcMain.handle('desktop:get-settings', (event) => (isTrustedSender(event) ? desktop.readDesktopSettings() : null));
ipcMain.handle('desktop:set-settings', (event, patch) => {
  if (!isTrustedSender(event)) return null;
  const prev = desktop.readDesktopSettings();
  const next = { ...prev, ...desktop.sanitizeDesktopPatch(patch) };
  desktop.writeDesktopSettings(next);
  if (next.launchAtLogin !== prev.launchAtLogin || next.startHidden !== prev.startHidden) {
    desktop.applyLaunchAtLogin(next.launchAtLogin, { appName: APP.name, startHidden: next.startHidden });
  }
  if (next.talkShortcut !== prev.talkShortcut && !setTalkShortcut(next.talkShortcut)) {
    // Another program holds it: the setting says what is true.
    next.talkShortcut = false;
    desktop.writeDesktopSettings(next);
  }
  if (next.autoUpdate && !prev.autoUpdate) {
    desktop.setupAutoUpdates({ enabled: true, notify: (state) => mainWindow?.webContents.send('desktop:update-status', state) });
  }
  return next;
});
ipcMain.handle('desktop:update-status', (event) => (isTrustedSender(event) ? desktop.getUpdaterState() : null));
ipcMain.handle('desktop:install-update', (event) => (isTrustedSender(event) ? desktop.installUpdateNow() : false));
ipcMain.handle('desktop:app-version', (event) => (isTrustedSender(event) ? app.getVersion() : ''));
ipcMain.handle('artifact:capture', async (event, rect) => {
  if (!isTrustedSender(event) || !mainWindow || !rect || typeof rect !== 'object') return null;
  const n = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
  const r = { x: n(rect.x, 10000), y: n(rect.y, 10000), width: n(rect.width, 8000), height: n(rect.height, 8000) };
  if (r.width < 1 || r.height < 1) return null;
  const image = await mainWindow.webContents.capturePage(r);
  return image.isEmpty() ? null : image.toDataURL();
});
// A page without scripts, printed in a window nobody sees, then saved where the user says.
ipcMain.handle('document:save-pdf', async (event, { html, name } = {}) => {
  if (!isTrustedSender(event) || typeof html !== 'string' || html.length > 5_000_000) return null;
  const file = `${String(name || 'document').replace(/[^\p{L}\p{N} _-]+/gu, '-').slice(0, 80)}.pdf`;
  const forTests = isolatedProfile && process.env[`${APP.envPrefix}PDF_DIR`];
  const target = forTests ? path.join(forTests, file) : (await dialog.showSaveDialog(mainWindow, { defaultPath: file, filters: [{ name: 'PDF', extensions: ['pdf'] }] })).filePath;
  if (!target) return null;
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`);
    fs.writeFileSync(target, await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } }));
    return target;
  } finally {
    win.destroy();
  }
});

// A copy of a file of OpenLab, in the application the user has for it. Only what cannot hold a program.
const tr = (fr, en) => (app.getLocale().startsWith('fr') ? fr : en);
ipcMain.handle('file:open-outside', async (event, { id, name } = {}) => {
  if (!isTrustedSender(event) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(id))) return tr('Fichier introuvable.', 'File not found.');
  const clean = path.basename(String(name)).replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').replace(/[. ]+$/, '');
  if (!/\.(pdf|docx|xlsx|pptx|odt|ods|odp|rtf|csv|tsv|txt|md|json|png|jpe?g|webp|gif|bmp|avif|mp3|wav|ogg|m4a|flac|mp4|webm|mov|m4v|zip)$/i.test(clean))
    return tr('Ce type de fichier ne s’ouvre pas d’ici : téléchargez-le.', 'This type of file is not opened from here: download it.');
  const source = path.join(getDataDir(), 'attachments', id);
  if (!fs.existsSync(source)) return tr('Fichier introuvable.', 'File not found.');
  const folder = path.join(app.getPath('temp'), `${APP.id || 'openlab'}-copies`, id);
  const copy = path.join(folder, clean);
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(source, copy);
    // Said to come from elsewhere: Office opens it protected, as it does for a download.
    if (process.platform === 'win32') fs.writeFileSync(`${copy}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
  } catch (err) {
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) return err.message; // already open there
  }
  return headless ? '' : shell.openPath(copy);
});

ipcMain.handle('artifact:open-window', (event, payload) => {
  if (!isTrustedSender(event) || !payload || typeof payload !== 'object') return false;
  return desktop.openArtifactWindow({ origin: appOriginForArtifacts(), kind: payload.kind, code: payload.code, title: payload.title, show: !headless });
});

/** Artifact windows load /artifact-frame from the backend (also in dev, where the UI is on Vite). */
function appOriginForArtifacts() {
  return `http://127.0.0.1:${backendPort}`;
}

ipcMain.on('app:relaunch', (event) => {
  if (!isTrustedSender(event)) return;
  app.relaunch();
  app.quit();
});
ipcMain.handle('dialog:selectFolder', async (event) => {
  if (!isTrustedSender(event)) return null;
  const res = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  return res.canceled ? null : res.filePaths[0];
});
