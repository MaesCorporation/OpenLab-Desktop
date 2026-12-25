// The windows of the applications that OpenLab made. Each one has a profile of its own, kept in memory: neither the session of
// OpenLab, nor the one of its browser, nor a cookie of another application. It only reaches the address it was opened on: not
// the server of OpenLab, which is on this same computer, not the network, not a file.
const { BrowserWindow, session } = require('electron');
const crypto = require('crypto');

let headless = false;
/** Open pages: id → window. Those of the user carry the id of their study, those of a trial a number. */
const pages = new Map();

/** Is this request for the application itself? */
function allowed(rawUrl, origin) {
  if (/^(?:data|blob):/i.test(rawUrl)) return true;
  try {
    return new URL(rawUrl).origin === origin;
  } catch {
    return false;
  }
}

function make(url, { width, height, show, title }) {
  const { origin, hostname, protocol } = new URL(url);
  if (hostname !== '127.0.0.1' || protocol !== 'http:') throw new Error('address refused');
  const ses = session.fromPartition(`app-${crypto.randomUUID()}`);
  ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !allowed(details.url, origin) }));
  ses.setPermissionRequestHandler((_wc, _what, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  // During a trial, a button that gives a file is only seen to work.
  if (!show) ses.on('will-download', (event) => event.preventDefault());
  const win = new BrowserWindow({
    show: show && !headless,
    width,
    height,
    useContentSize: true,
    title,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false, offscreen: !show || headless, backgroundThrottling: false },
  });
  const wc = win.webContents;
  wc.on('will-navigate', (event, to) => {
    if (!allowed(to, origin)) event.preventDefault();
  });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-attach-webview', (event) => event.preventDefault());
  return win;
}
const pageOf = (id) => {
  const win = pages.get(id);
  if (!win || win.isDestroyed()) throw new Error('page closed');
  return win;
};
const cdp = async (win, method, params) => {
  const { debugger: dbg } = win.webContents;
  if (!dbg.isAttached()) dbg.attach('1.3');
  return dbg.sendCommand(method, params);
};
/** The size of the page, whatever the smallest window the system accepts. */
const sizeTo = (win, width, height) => cdp(win, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

async function handle(op, args) {
  switch (op) {
    case 'app-page:show': {
      const id = String(args.id);
      const old = pages.get(id);
      if (old && !old.isDestroyed()) {
        if (new URL(old.webContents.getURL() || args.url).origin === new URL(args.url).origin) {
          if (headless) return true;
          if (old.isMinimized()) old.restore();
          old.show();
          old.focus();
          return true;
        }
        old.destroy();
      }
      const win = make(args.url, { width: 1200, height: 820, show: true, title: String(args.title || '').slice(0, 80) });
      pages.set(id, win);
      win.on('closed', () => pages.get(id) === win && pages.delete(id));
      await win.loadURL(args.url);
      return true;
    }
    case 'app-page:hide':
      pages.get(String(args.id))?.destroy();
      return true;
    case 'app-page:open': {
      const id = `trial-${crypto.randomUUID()}`;
      const win = make(args.url, { width: args.width, height: args.height, show: false, title: 'OpenLab' });
      pages.set(id, win);
      await win.loadURL(args.url);
      await sizeTo(win, args.width, args.height);
      return id;
    }
    case 'app-page:load':
      await new Promise((resolve) => {
        const { webContents } = pageOf(args.id);
        webContents.once('did-stop-loading', resolve);
        webContents.reload();
      });
      return true;
    case 'app-page:size':
      await sizeTo(pageOf(args.id), args.width, args.height);
      return true;
    case 'app-page:run':
      return pageOf(args.id).webContents.executeJavaScript(String(args.code), true);
    case 'app-page:shot':
      return (await cdp(pageOf(args.id), 'Page.captureScreenshot', { format: 'png' })).data;
    case 'app-page:close':
      pages.get(args.id)?.destroy();
      pages.delete(args.id);
      return true;
    default:
      throw new Error(`unknown: ${op}`);
  }
}

const closeAll = () => {
  for (const win of pages.values()) if (!win.isDestroyed()) win.destroy();
  pages.clear();
};
const configure = (o) => {
  headless = Boolean(o.headless);
};

module.exports = { handle, allowed, closeAll, configure };
