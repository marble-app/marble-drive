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
  // Tabs in project groups: a group's tabs by name (its name pressed or
  // right-clicked), every tab and the ones closed lately (the Tabs button),
  // one of those back, and the column's width as its edge is dragged.
  groupMenu: (key) => ipcRenderer.send('tab:group-menu', key),
  allMenu: () => ipcRenderer.send('tab:all-menu'),
  reopen: (at) => ipcRenderer.send('tab:reopen', at),
  sideWidth: (px) => ipcRenderer.send('frame:side-width', px),
  // Agents, pinned beside Home; the tabs along the top or down the side;
  // and the tabs in the order they are drawn, for ⌘3 to ⌘9.
  agents: () => ipcRenderer.send('tab:agents'),
  toggleSide: () => ipcRenderer.send('frame:side'),
  drawn: (ids) => ipcRenderer.send('frame:drawn', ids),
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
