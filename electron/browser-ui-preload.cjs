// The tab strip of OpenLab's browser: it receives the state of the tabs, and sends a few named actions. Nothing else.
const { contextBridge, ipcRenderer } = require('electron');

const ACTIONS = new Set(['select', 'close', 'new', 'go', 'back', 'forward', 'reload', 'take', 'give', 'dismiss', 'fill']);

contextBridge.exposeInMainWorld('openlabBrowser', {
  onState: (callback) => ipcRenderer.on('browser-ui:state', (_event, state) => callback(state)),
  act: (action, arg) => {
    if (ACTIONS.has(action)) ipcRenderer.send('browser-ui:act', action, arg === undefined ? null : String(arg).slice(0, 2000));
  },
});
