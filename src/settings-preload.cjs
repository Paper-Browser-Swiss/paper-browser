const { contextBridge, ipcRenderer } = require('electron');

const on = (channel, callback) => ipcRenderer.on(channel, (_event, value) => callback(value));

contextBridge.exposeInMainWorld('paper', {
  updatesSupported: process.argv.includes('--paper-updates'),
  windowsIntegration: process.platform === 'win32' && process.arch === 'x64',
  ready: () => ipcRenderer.send('paper:settings-ready'),
  action: (name, value) => ipcRenderer.send('paper:settings-action', name, value),
  editFavorite: (change) => ipcRenderer.invoke('paper:edit-favorite', change),
  writeAutofillProfile: (action, value) => ipcRenderer.invoke('paper:write-autofill-profile', action, value),
  onState: (callback) => on('paper:state', callback),
  onDownloads: callback => on('paper:download-list', callback),
  onProfileCleared: callback => on('paper:profile-cleared', callback),
  onHidden: (callback) => on('paper:settings-hidden', callback),
  onClearSearch: (callback) => on('paper:clear-settings-search', callback),
  onFocusAbout: (callback) => on('paper:focus-about', callback),
  onSavedPasswords: (callback) => on('paper:saved-passwords', callback),
});
