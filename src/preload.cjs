const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  ipcRenderer.on(channel, (_event, value) => callback(value));
}

contextBridge.exposeInMainWorld('paper', {
  ready: () => ipcRenderer.send('paper:ready'),
  action: (name, value) => ipcRenderer.send('paper:action', name, value),
  onState: (callback) => subscribe('paper:state', callback),
  onAddressError: (callback) => subscribe('paper:address-error', callback),
  onFocusAddress: (callback) => subscribe('paper:focus-address', callback),
});
