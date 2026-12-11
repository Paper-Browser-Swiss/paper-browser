const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('suggestions', {
  onItems: (callback) => ipcRenderer.on('paper:suggestion-items', (_event, value) => callback(value)),
  pick: (token, index) => ipcRenderer.send('paper:suggestion-pick', token, index),
  dismiss: (token, index) => ipcRenderer.send('paper:suggestion-dismiss', token, index),
});
