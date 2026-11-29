// The only bridge between the page and the desktop. The page sees `window.native`.
// If you open src/index.html in a plain browser instead, `window.native` is
// undefined and the app falls back to browser behaviour.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('native', {
  flags: () => ipcRenderer.invoke('flags'),
  savePgn: (filename, text) => ipcRenderer.invoke('savePgn', { filename, text }),
  attention: () => ipcRenderer.invoke('attention'),
  snap: (name) => ipcRenderer.invoke('snap', name),
  selftestDone: (report) => ipcRenderer.invoke('selftestDone', report),
  selftestAccount: (server, account) => ipcRenderer.invoke('selftestAccount', server, account),
});
