const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  ipcRenderer.on(channel, (_event, value) => callback(value));
}

contextBridge.exposeInMainWorld('paper', {
  ready: () => ipcRenderer.send('paper:ready'),
  action: (name, value) => ipcRenderer.send('paper:action', name, value),
  onState: (callback) => subscribe('paper:state', callback),
  onSuggestions: (callback) => subscribe('paper:suggestion-state', callback),
  onFocusAddress: (callback) => subscribe('paper:focus-address', callback),
  onFocusFind: (callback) => subscribe('paper:focus-find', callback),
  onTabWindowDragFailed: (callback) => subscribe('paper:tab-window-drag-failed', callback),
  onTabDropPreview: (callback) => subscribe('paper:tab-drop-preview', callback),
  onFindResult: (callback) => subscribe('paper:find-result', callback),
  editFavorite: (change) => ipcRenderer.invoke('paper:edit-favorite', change),
});
