const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('paperDialog', {
  onContent: (callback) => ipcRenderer.on('paper:dialog-content', (_event, content) => callback(content)),
  onTransfers: callback => ipcRenderer.on('paper:transfers', (_event, token, entries) => callback(token, entries)),
  onClear: (callback) => ipcRenderer.on('paper:dialog-clear', (_event, token) => callback(token)),
  finish: (token, response, values) => ipcRenderer.send('paper:dialog-response', token, response, values),
});
