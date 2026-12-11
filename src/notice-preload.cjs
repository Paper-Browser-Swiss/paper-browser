const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('paperNotice', {
  onContent: (callback) => ipcRenderer.on('paper:notice-content', (_event, value) => callback(value)),
  height: (height) => ipcRenderer.send('paper:notice-action', 'height', height),
  dismiss: () => ipcRenderer.send('paper:notice-action', 'dismiss'),
});
