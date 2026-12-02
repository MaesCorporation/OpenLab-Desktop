// Minimal bridge: only these functions are visible to the page. No Node.js,
// no generic ipcRenderer access. The main process validates every sender.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  /** Per-launch secret that authenticates this window to the local backend. */
  getAppSecret: () => ipcRenderer.sendSync('openlab:get-app-secret'),
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  /** Restart OpenLab (used after scheduling a backup restore). */
  relaunch: () => ipcRenderer.send('app:relaunch'),
});
