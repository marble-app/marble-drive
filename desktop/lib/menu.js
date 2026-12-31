// The menu bar. Tabs take the shortcuts Safari and Chrome give them; a page
// that binds the same key for itself (⌘Z in a document, ⌘K in a field) gets it
// first, because Chromium offers a key to the page before the menu.

const { Menu, app } = require('electron');

function buildMenu(c) {
  const tab = () => c.current()?.active() ?? null;
  const page = () => tab()?.view.webContents ?? null;
  // ⌘1 to ⌘4 are the places (Go); the tabs come after them.
  const tabKeys = [5, 6, 7, 8].map((n) => ({
    label: `Tab ${n}`,
    accelerator: `CmdOrCtrl+${n}`,
    visible: false,
    click: () => c.current()?.selectIndex(n - 1),
  }));

  return Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Open Another Drive…', click: () => c.changeDrive() },
        { label: 'Sign Out of This Mac', click: () => c.signOut() },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        // A new tab is Home, with the cursor in its box: anything starts there.
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => c.newTab() },
        { label: 'New Window', accelerator: 'CmdOrCtrl+N', click: () => c.newWindow() },
        { label: 'Reopen Closed Tab', accelerator: 'CmdOrCtrl+Shift+T', click: () => c.reopenClosed() },
        { type: 'separator' },
        { id: 'keep-page', label: 'Keep Page Offline', type: 'checkbox', enabled: false, click: (item) => c.keepCurrent(item.checked) },
        { label: 'Offline…', accelerator: 'Alt+CmdOrCtrl+O', click: () => c.openOffline() },
        { id: 'finder', label: 'Show Drive in Finder', type: 'checkbox', checked: Boolean(c.finder?.wanted), visible: Boolean(c.finder?.available), click: (item) => c.showInFinder(item.checked) },
        { type: 'separator' },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => {
          const w = c.current();
          const t = w?.active();
          if (t) w.close(t.id);
        } },
        { label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W', click: () => c.current()?.win.close() },
        { type: 'separator' },
        { label: 'Open in Browser', click: () => {
          const url = tab()?.url;
          if (url) c.openExternal(url);
        } },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Reload Page', accelerator: 'CmdOrCtrl+R', click: () => page()?.reload() },
        { label: 'Reload Ignoring Cache', accelerator: 'CmdOrCtrl+Shift+R', click: () => page()?.reloadIgnoringCache() },
        { type: 'separator' },
        { id: 'sidebar', label: c.sidebarLabel(), accelerator: 'Ctrl+CmdOrCtrl+S', click: () => c.toggleSidebar() },
        { type: 'separator' },
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => page()?.setZoomLevel(0) },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => page() && page().setZoomLevel(page().getZoomLevel() + 0.5) },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => page() && page().setZoomLevel(page().getZoomLevel() - 0.5) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Developer Tools', accelerator: 'Alt+CmdOrCtrl+I', click: () => page()?.toggleDevTools() },
      ],
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => page()?.navigationHistory.goBack() },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => page()?.navigationHistory.goForward() },
        { type: 'separator' },
        { label: 'Home', accelerator: 'CmdOrCtrl+1', click: () => c.goPlace('home') },
        { label: 'Agents', accelerator: 'CmdOrCtrl+2', click: () => c.goPlace('agents') },
        { label: 'Drive', accelerator: 'CmdOrCtrl+3', click: () => c.goPlace('drive') },
        // A drive with no day page has no fourth place: ⌘4 is the first tab.
        { id: 'go-day', label: 'My Day', accelerator: 'CmdOrCtrl+4', visible: Boolean(c.store?.data.dayDoc), click: () => (c.store.data.dayDoc ? c.goPlace('day') : c.current()?.selectIndex(3)) },
        { label: 'Home (the key it had)', accelerator: 'CmdOrCtrl+Shift+H', visible: false, click: () => c.goPlace('home') },
        { label: 'Agents (the key it had)', accelerator: 'CmdOrCtrl+Shift+A', visible: false, click: () => c.goPlace('agents') },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        // ⌃Tab goes back to the tab you used before, and on along the
        // tabs you used, pressed again. ⌘` and ⌘⇧` step through them as
        // they are drawn, the keys the owner gave tabs in Dia (The Island,
        // "Keys"); ⌘⇧] and ⌘⇧[, Safari's and Chrome's, still do the same.
        // In this app ⌘` no longer cycles windows.
        { label: 'Show Last-Used Tab', accelerator: 'Ctrl+Tab', click: () => c.current()?.recentStep(1) },
        { label: 'Show Last-Used Tab Back', accelerator: 'Ctrl+Shift+Tab', visible: false, click: () => c.current()?.recentStep(-1) },
        { label: 'Show Next Tab', accelerator: 'CmdOrCtrl+`', click: () => c.current()?.step(1) },
        { label: 'Show Previous Tab', accelerator: 'CmdOrCtrl+Shift+`', click: () => c.current()?.step(-1) },
        { label: 'Show Next Tab (Safari)', accelerator: 'CmdOrCtrl+Shift+]', visible: false, click: () => c.current()?.step(1) },
        { label: 'Show Previous Tab (Safari)', accelerator: 'CmdOrCtrl+Shift+[', visible: false, click: () => c.current()?.step(-1) },
        { label: 'Next Tab', accelerator: 'Alt+CmdOrCtrl+Right', visible: false, click: () => c.current()?.step(1) },
        { label: 'Previous Tab', accelerator: 'Alt+CmdOrCtrl+Left', visible: false, click: () => c.current()?.step(-1) },
        ...tabKeys,
        { label: 'Last Tab', accelerator: 'CmdOrCtrl+9', visible: false, click: () => c.current()?.selectIndex(-1) },
        { type: 'separator' },
        { id: 'move-tab', label: 'Move Tab to New Window', enabled: false, click: () => {
          const w = c.current();
          c.moveToNewWindow(w, w?.active());
        } },
        { id: 'move-group', label: 'Move Group to New Window', enabled: false, click: () => {
          const w = c.current();
          const key = w?.active()?.group?.key;
          if (w && key != null && !w.active()?.pinned) c.moveGroupToNewWindow(w, key);
        } },
        { id: 'merge-all', label: 'Merge All Windows', enabled: false, click: () => c.mergeAll() },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
  ]);
}

module.exports = { buildMenu };
