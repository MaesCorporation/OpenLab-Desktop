// Minimal bridge: only these functions are visible to the page. No Node.js,
// no generic ipcRenderer access. The main process validates every sender.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  /** Language of the system, offered at the first start; the user chooses. */
  locale: (process.argv.find((a) => a.startsWith('--openlab-locale=')) || '').slice(17),
  /** Per-launch secret that authenticates this window to the local backend. */
  getAppSecret: () => ipcRenderer.sendSync('openlab:get-app-secret'),
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  /** Restart OpenLab (used after scheduling a backup restore). */
  relaunch: () => ipcRenderer.send('app:relaunch'),
  getDesktopSettings: () => ipcRenderer.invoke('desktop:get-settings'),
  setDesktopSettings: (patch) => ipcRenderer.invoke('desktop:set-settings', patch),
  getUpdateStatus: () => ipcRenderer.invoke('desktop:update-status'),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  getAppVersion: () => ipcRenderer.invoke('desktop:app-version'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('desktop:update-status', listener);
    return () => ipcRenderer.removeListener('desktop:update-status', listener);
  },
  /** The user clicked a system notification. */
  onOpenNotification: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('desktop:open-notification', listener);
    return () => ipcRenderer.removeListener('desktop:open-notification', listener);
  },
  /** The shortcut to speak was pressed, wherever the user is. */
  onTalk: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('desktop:talk', listener);
    return () => ipcRenderer.removeListener('desktop:talk', listener);
  },
  openArtifactWindow: (kind, code, title) => ipcRenderer.invoke('artifact:open-window', { kind, code, title }),
  /** PNG (data URL) of a rectangle of this window — used to export a design preview. */
  /** The report of a study as a PDF, where the user chooses. */
  savePdf: (html, name) => ipcRenderer.invoke('document:save-pdf', { html, name }),
  /** A copy of a file, opened in the application the user has for it. @returns what went wrong, or '' */
  openOutside: (id, name) => ipcRenderer.invoke('file:open-outside', { id, name }),
  capturePreview: (rect) => ipcRenderer.invoke('artifact:capture', rect),
});
