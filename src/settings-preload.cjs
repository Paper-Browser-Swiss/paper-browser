const { contextBridge, ipcRenderer } = require('electron');

const on = (channel, callback) => ipcRenderer.on(channel, (_event, value) => callback(value));

contextBridge.exposeInMainWorld('paper', {
  ready: () => ipcRenderer.send('paper:settings-ready'),
  action: (name, value) => ipcRenderer.send('paper:settings-action', name, value),
  editFavorite: (change) => ipcRenderer.invoke('paper:edit-favorite', change),
  onState: (callback) => on('paper:state', callback),
  onSavedPasswords: (callback) => on('paper:saved-passwords', callback),
  onNotice: (callback) => on('paper:notice', callback),
});
