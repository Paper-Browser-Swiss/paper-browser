const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  ipcRenderer.on(channel, (_event, value) => callback(value));
}

contextBridge.exposeInMainWorld('paper', {
  platform: process.platform,
  ready: () => ipcRenderer.send('paper:ready'),
  action: (name, value) => ipcRenderer.send('paper:action', name, value),
  onState: (callback) => subscribe('paper:state', callback),
  onTransferProgress: callback => subscribe('paper:transfer-progress', callback),
  onToolbarPopup: (callback) => subscribe('paper:toolbar-popup', callback),
  onSuggestions: (callback) => subscribe('paper:suggestion-state', callback),
  onFocusAddress: (callback) => subscribe('paper:focus-address', callback),
  onClearInputs: callback => subscribe('paper:clear-inputs', callback),
  onBlurAddress: (callback) => subscribe('paper:blur-address', callback),
  onFocusFind: (callback) => subscribe('paper:focus-find', callback),
  onTabWindowDragEnded: (callback) => subscribe('paper:tab-window-drag-ended', callback),
  onDraggedTabPosition: (callback) => subscribe('paper:dragged-tab-position', callback),
  onFindResult: (callback) => subscribe('paper:find-result', callback),
  editFavorite: (change) => ipcRenderer.invoke('paper:edit-favorite', change),
});
