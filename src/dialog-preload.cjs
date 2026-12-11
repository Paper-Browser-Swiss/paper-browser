const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('paperDialog', {
  onContent: (callback) => ipcRenderer.on('paper:dialog-content', (_event, content) => callback(content)),
  finish: (token, response, values) => ipcRenderer.send('paper:dialog-response', token, response, values),
});
