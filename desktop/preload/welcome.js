// The welcome tab's bridge: open a drive by its address, or sign in with a passkey.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marbleWelcome', {
  open: (address) => ipcRenderer.invoke('welcome:open', address),
  passkey: (address) => ipcRenderer.invoke('welcome:passkey', address),
  drive: () => ipcRenderer.invoke('welcome:drive'),
  onError: (fn) => ipcRenderer.on('welcome:error', (_event, message) => fn(message)),
});
