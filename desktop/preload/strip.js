// The tab strip's bridge to the app: the state it draws, and what a press asks.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marbleTabs', {
  onState: (fn) => ipcRenderer.on('tabs', (_event, state) => fn(state)),
  select: (id) => ipcRenderer.send('tab:select', id),
  close: (id) => ipcRenderer.send('tab:close', id),
  add: () => ipcRenderer.send('tab:new'),
  move: (id, to) => ipcRenderer.send('tab:move', id, to),
  menu: (id) => ipcRenderer.send('tab:menu', id),
});

contextBridge.exposeInMainWorld('marbleStatus', { open: () => ipcRenderer.send('strip:status') });
