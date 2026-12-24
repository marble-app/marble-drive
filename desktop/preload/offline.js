// The Offline tab's bridge: what this Mac keeps, and what it asks to change.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marbleOffline', {
  state: () => ipcRenderer.invoke('offline:state'),
  onState: (fn) => ipcRenderer.on('offline:state', (_event, state) => fn(state)),
  keepDoc: (doc, on) => ipcRenderer.invoke('offline:keep-doc', doc, on),
  keepFolder: (folder, on) => ipcRenderer.invoke('offline:keep-folder', folder, on),
  tree: (folder) => ipcRenderer.invoke('offline:tree', folder),
  retry: (batch) => ipcRenderer.invoke('offline:retry', batch),
  discard: (batch) => ipcRenderer.invoke('offline:discard', batch),
  empty: () => ipcRenderer.invoke('offline:empty'),
  open: (doc) => ipcRenderer.invoke('offline:open', doc),
});
