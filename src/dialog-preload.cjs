const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('paperDialog', {
  onContent: (callback) => ipcRenderer.on('paper:dialog-content', (_event, content) => callback(content)),
  onTransfers: callback => ipcRenderer.on('paper:transfers', (_event, token, entries) => callback(token, entries)),
  onClear: (callback) => ipcRenderer.on('paper:dialog-clear', (_event, token) => callback(token)),
  onHide: callback => ipcRenderer.on('paper:dialog-hide', (_event, token) => callback(token)),
  hidden: token => ipcRenderer.send('paper:dialog-hidden', token),
  finish: (token, response, values) => ipcRenderer.send('paper:dialog-response', token, response, values),
});
