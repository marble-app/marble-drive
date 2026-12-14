// The frame's bridge to the app (runtime/frame.js, copied into ui/): the state
// it draws, and what a press asks.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marbleTabs', {
  onState: (fn) => ipcRenderer.on('tabs', (_event, state) => fn(state)),
  select: (id) => ipcRenderer.send('tab:select', id),
  close: (id) => ipcRenderer.send('tab:close', id),
  add: () => ipcRenderer.send('tab:new'),
  // Home, pinned first; and back, forward and reload, on the open tab.
  home: () => ipcRenderer.send('tab:home'),
  back: () => ipcRenderer.send('tab:nav', 'back'),
  forward: () => ipcRenderer.send('tab:nav', 'forward'),
  reload: () => ipcRenderer.send('tab:nav', 'reload'),
  // A right-click on the frame itself: tabs on the top or the side.
  frameMenu: () => ipcRenderer.send('frame:menu'),
  move: (id, to) => ipcRenderer.send('tab:move', id, to),
  menu: (id) => ipcRenderer.send('tab:menu', id),
  // A tab pulled out of the strip (lib/drag.js): where the pointer takes it,
  // in screen points, from this strip for as long as the button is down.
  dragStart: (id, from) => ipcRenderer.send('tab:drag-start', id, from),
  dragMove: (at) => ipcRenderer.send('tab:drag-move', at),
  dragEnd: (at) => ipcRenderer.send('tab:drag-end', at),
  dragCancel: () => ipcRenderer.send('tab:drag-cancel'),
  // A tab from elsewhere held over this strip, gone from it, or a drag the
  // app ended (Escape).
  onOver: (fn) => ipcRenderer.on('drag:over', (_event, over) => fn(over)),
  onLeave: (fn) => ipcRenderer.on('drag:leave', (_event, left) => fn(left)),
  onStop: (fn) => ipcRenderer.on('drag:stop', () => fn()),
});

contextBridge.exposeInMainWorld('marbleStatus', { open: () => ipcRenderer.send('strip:status') });
