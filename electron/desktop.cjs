// Desktop integration: settings (JSON in userData), tray icon, launch at
// login, auto-updates from GitHub Releases, and detached artifact windows.
const { app, Tray, Menu, nativeImage, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULTS = { minimizeToTray: true, launchAtLogin: false, startHidden: false, autoUpdate: true, talkShortcut: false };

function settingsFile() {
  return path.join(app.getPath('userData'), 'desktop.json');
}

function readDesktopSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf-8'));
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (typeof raw[k] === 'boolean') out[k] = raw[k];
    return out;
  } catch {
    return { ...DEFAULTS }; // missing or corrupt file: defaults, never half-loaded
  }
}

function writeDesktopSettings(s) {
  const file = settingsFile();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, file);
}

/** Only known boolean keys are accepted from the renderer. */
function sanitizeDesktopPatch(patch) {
  const out = {};
  if (patch && typeof patch === 'object') for (const k of Object.keys(DEFAULTS)) if (typeof patch[k] === 'boolean') out[k] = patch[k];
  return out;
}

// --- Launch at login -------------------------------------------------------
function linuxAutostartFile(appName) {
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', `${appName.toLowerCase()}.desktop`);
}

function applyLaunchAtLogin(enabled, { appName, startHidden }) {
  const args = startHidden ? ['--hidden'] : [];
  if (process.platform === 'linux') {
    const file = linuxAutostartFile(appName);
    if (!enabled) return fs.rmSync(file, { force: true });
    // AppImage: the stable path is $APPIMAGE, not the mounted executable.
    const exec = process.env.APPIMAGE || process.execPath;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `[Desktop Entry]\nType=Application\nName=${appName}\nExec="${exec}"${args.length ? ` ${args.join(' ')}` : ''}\nX-GNOME-Autostart-enabled=true\nTerminal=false\n`
    );
    return;
  }
  app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: startHidden, args });
}

// --- Tray -----------------------------------------------------------------
let tray = null;

function trayImage() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  let img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) return nativeImage.createEmpty();
  img = img.resize({ width: process.platform === 'darwin' ? 18 : 16, height: process.platform === 'darwin' ? 18 : 16, quality: 'best' });
  return img;
}

function createTray({ appName, showWindow, onToggleLaunch, getSettings, isPaused, onTogglePause, getState = () => ({ running: 0, waiting: 0, agents: 0 }), onActivity = showWindow, onQuit }) {
  if (tray) return tray;
  tray = new Tray(trayImage());
  tray.setToolTip(appName);
  const rebuild = () => {
    const s = getSettings();
    const st = getState();
    const line = isPaused()
      ? 'Agents en pause'
      : [st.agents ? `${st.agents} agent${st.agents > 1 ? 's' : ''} actif${st.agents > 1 ? 's' : ''}` : 'Aucun agent actif', st.running && `${st.running} en cours`, st.waiting && `${st.waiting} accord${st.waiting > 1 ? 's' : ''} attendu${st.waiting > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
    tray.setToolTip(`${appName} : ${line}`);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: line, enabled: false },
        { type: 'separator' },
        { label: `Ouvrir ${appName}`, click: showWindow },
        ...(st.waiting ? [{ label: 'Voir les accords demandés', click: onActivity }] : []),
        { type: 'separator' },
        { label: 'Mettre l’agent en pause', type: 'checkbox', checked: isPaused(), click: (item) => onTogglePause(item.checked) },
        { label: 'Lancer au démarrage', type: 'checkbox', checked: s.launchAtLogin, click: (item) => onToggleLaunch(item.checked).then(rebuild) },
        { type: 'separator' },
        onQuit ? { label: `Quitter ${appName} et arrêter les agents`, click: onQuit } : { label: `Quitter ${appName}`, role: 'quit' },
      ])
    );
  };
  rebuild();
  tray.on('click', showWindow);
  tray.rebuildMenu = rebuild;
  return tray;
}

// --- Auto-updates ---------------------------------------------------------
let updaterState = { status: 'idle', version: '', error: '' };

/**
 * electron-updater reads app-update.yml (written by electron-builder when a
 * `publish` target is configured). Without it — dev, or a build without a
 * GitHub repository — updates are simply unavailable, never an error dialog.
 */
function setupAutoUpdates({ enabled, notify }) {
  if (!app.isPackaged) {
    updaterState = { status: 'disabled', version: '', error: 'Mises à jour indisponibles en développement.', reason: 'dev' };
    return updaterState;
  }
  const ymlPath = path.join(process.resourcesPath, 'app-update.yml');
  if (!fs.existsSync(ymlPath)) {
    updaterState = { status: 'unavailable', version: '', error: 'Cette version n’a pas de source de mises à jour configurée.', reason: 'no-feed' };
    return updaterState;
  }
  if (!enabled) {
    updaterState = { status: 'disabled', version: '', error: '' };
    return updaterState;
  }
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  const set = (s) => {
    updaterState = { ...updaterState, ...s };
    notify(updaterState);
  };
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: '' }));
  autoUpdater.on('update-available', (i) => set({ status: 'downloading', version: i.version }));
  autoUpdater.on('update-not-available', () => set({ status: 'up-to-date' }));
  autoUpdater.on('update-downloaded', (i) => set({ status: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => set({ status: 'error', error: String(e?.message || e).slice(0, 300) }));
  autoUpdater.checkForUpdates().catch((e) => set({ status: 'error', error: String(e?.message || e).slice(0, 300) }));
  return updaterState;
}

function installUpdateNow() {
  if (updaterState.status !== 'ready') return false;
  require('electron-updater').autoUpdater.quitAndInstall();
  return true;
}

// --- Detached artifact window ---------------------------------------------
const ARTIFACT_KINDS = new Set(['html', 'react', 'svg', 'mermaid']);

/**
 * Opens an artifact in its own window. The page is /artifact-frame, whose CSP
 * includes `sandbox allow-scripts`: even as a top-level window it runs with an
 * opaque origin, no network, no preload.
 */
function openArtifactWindow({ origin, kind, code, title, show = true }) {
  if (!ARTIFACT_KINDS.has(kind) || typeof code !== 'string' || code.length > 5_000_000) return false;
  const win = new BrowserWindow({
    show,
    width: 1000,
    height: 760,
    title: `${String(title || 'Artéfact').slice(0, 80)} — OpenLab`,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
  });
  win.webContents.once('did-finish-load', () => {
    const msg = JSON.stringify({ type: 'openlab:render', kind, code });
    win.webContents.executeJavaScript(`window.postMessage(${msg}, '*'); true`).catch(() => {});
  });
  win.loadURL(`${origin}/artifact-frame`);
  return true;
}

module.exports = {
  readDesktopSettings,
  writeDesktopSettings,
  sanitizeDesktopPatch,
  applyLaunchAtLogin,
  createTray,
  setupAutoUpdates,
  installUpdateNow,
  openArtifactWindow,
  refreshTray: () => tray?.rebuildMenu?.(),
  getUpdaterState: () => updaterState,
  linuxAutostartFile,
};
