// Marble for Mac.
//
// The drive stays on your PC (Notes and Sketches/Drive and Sharing/Marble for
// Mac). This app opens it the way the web does, in Chromium, the engine the
// drive is built and tested in, so every page, the drive's sidebar and bar,
// and the agent drawer look and behave exactly as they do in Chrome. What the
// app adds is the frame: tabs in the title bar, windows that come back where
// they were, the Mac's menus and shortcuts, and signing in with your passkey.
//
// The tabs are the drive's own frame (runtime/frame.js, Marble around Home):
// Home pinned first, back, forward and reload, and a dot on each tab whose
// chat is working or waiting on you, read from one stream for the whole app
// (lib/agents.js). They run along the top or down the side.
//
// Pages load from the drive's own address. Later phases put a cache and Keep
// offline between them and the PC, on that same address.

const path = require('node:path');
const { app, clipboard, Menu, ipcMain, nativeTheme, powerMonitor, session, shell } = require('electron');
const { Store } = require('./lib/store');
const { Offline } = require('./lib/offline');
const { DriveWindow, SIDE_MIN, SIDE_MAX } = require('./lib/window');
const { groupOf } = require('./lib/groups');
const { AgentWatch } = require('./lib/agents');
const { TabDrag, NEAR, overStrip, overWindow } = require('./lib/drag');
const signin = require('./lib/signin');
const { buildMenu } = require('./lib/menu');
const { crossfade } = require('./lib/crossfade');

// Tests (and a second copy run side by side) keep their state apart.
if (process.env.MARBLE_DESKTOP_DATA) app.setPath('userData', process.env.MARBLE_DESKTOP_DATA);
app.setName('Marble');

class Controller {
  constructor() {
    this.store = null;
    this.session = null;
    this.windows = new Set();
    // The windows front to back, as far as the app can tell: by when each was
    // last brought forward.
    this.order = [];
    this.focused = null;
    // A tab being dragged between windows (lib/drag.js), or null.
    this.drag = null;
    this.quitting = false;
    this.saveTimer = null;
  }

  start() {
    this.store = new Store();
    const forced = signin.originFrom(process.env.MARBLE_DESKTOP_DRIVE);
    if (forced) this.store.setDrive(forced);
    this.session = session.fromPartition('persist:marble');
    this.session.setUserAgent(`${this.session.getUserAgent()} MarbleDesktop/${app.getVersion()}`);
    // The key a passkey sign-in gave this Mac goes on every request to the
    // drive, the way the iPhone app's does; nowhere else. That includes a
    // page's WebSocket, which goes to the drive's wss: address and carries
    // every live update the page gets (an agent at work, the drive's
    // changes): without the key the drive turns it away, and the page falls
    // back to an event stream for each.
    this.session.webRequest.onBeforeSendHeaders((details, done) => {
      const key = this.store.key();
      const url = details.url.replace(/^ws(s?):/, 'http$1:');
      if (key && this.isDrive(url)) details.requestHeaders.Authorization = `Bearer ${key}`;
      done({ requestHeaders: details.requestHeaders });
    });
    this.session.setPermissionRequestHandler((_wc, permission, allow) => {
      allow(['clipboard-sanitized-write', 'clipboard-read', 'media', 'notifications', 'fullscreen', 'pointerLock'].includes(permission));
    });

    nativeTheme.on('updated', () => {
      for (const w of this.windows) w.themed();
    });

    // Pages come through what this Mac keeps (lib/offline.js), on the
    // drive's own address.
    this.offline = new Offline({ session: this.session, origin: () => this.origin, dir: path.join(app.getPath('userData'), 'Offline') });
    this.offline.on('changed', () => this.offlineChanged());
    this.offline.on('online', (shown) => {
      // Tabs that were showing a kept copy load the PC's, now it answers.
      for (const w of this.windows) for (const t of w.all()) if (!t.local && !t.pending && t.fromKept(shown)) t.view.webContents.reload();
    });
    this.offline.start();
    powerMonitor.on('resume', () => this.offline.check());

    // What the drive's chats are doing, for the dots on the tabs.
    this.agents = new AgentWatch({
      origin: () => this.origin,
      fetch: (url, init = {}) => this.driveFetch(url, init),
      idle: () => powerMonitor.getSystemIdleTime(),
      log: (line) => console.log(line),
    });
    this.agents.homeDoc = () => this.launcherDoc();
    let painting = null;
    this.agents.on('changed', () => {
      clearTimeout(painting);
      painting = setTimeout(() => {
        for (const w of this.windows) w.changed();
      }, 60);
    });
    if (this.origin) this.agents.start();
    powerMonitor.on('resume', () => this.agents.alive());

    Menu.setApplicationMenu(buildMenu(this));
    this.restore();
  }

  /** A request to the drive from the app itself, with this Mac's key, past
   *  what it keeps offline (lib/offline.js): a live stream is never kept. */
  driveFetch(url, init = {}) {
    const key = this.store.key();
    return this.session.fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      credentials: 'include',
      bypassCustomProtocolHandlers: true,
    });
  }

  // ---- the drive

  get origin() {
    return this.store.drive;
  }

  isDrive(url) {
    if (!this.origin) return false;
    try {
      return new URL(url).origin === this.origin;
    } catch {
      return false;
    }
  }

  /** The Drive, at the drive's front door. */
  home() {
    return this.origin ? `${this.origin}/` : null;
  }

  /** Home, the drive's launcher (Marble around Home): the Chat page until it
   *  is renamed Home in stage 5, after which its old address still lands. */
  launcherDoc() {
    return this.store.data.launcher || process.env.MARBLE_DESKTOP_HOME || 'Chat';
  }

  launcher() {
    return this.origin ? `${this.origin}/a/${this.launcherDoc().split('/').map(encodeURIComponent).join('/')}` : null;
  }

  /** The drive's Agents page, pinned beside Home in every window. */
  agentsPage() {
    return this.origin ? `${this.origin}/a/Agents` : null;
  }

  /** Whether a URL is the Agents page (any hash, any query). */
  isAgents(url) {
    if (!this.origin) return false;
    try {
      const at = new URL(url);
      return at.origin === this.origin && decodeURIComponent(at.pathname) === '/a/Agents';
    } catch {
      return false;
    }
  }

  goAgents() {
    const w = this.current() ?? this.newWindow?.();
    const tab = w?.makeAgents?.();
    if (tab) w.select(tab.id);
  }

  /** Whether a URL is Home's page (any hash, any query). */
  isHome(url) {
    const home = this.launcher();
    if (!home) return false;
    try {
      const at = new URL(url);
      return at.origin === this.origin && decodeURIComponent(at.pathname) === decodeURIComponent(new URL(home).pathname);
    } catch {
      return false;
    }
  }

  /** The drive paths open in a tab in any window, Home's aside. */
  openDocs() {
    const open = new Set();
    for (const w of this.windows) for (const t of w.tabs) if (t.doc) open.add(t.doc);
    return open;
  }

  /** Tabs down the side or along the top, for every window on this Mac. */
  tabsOnSide() {
    return Boolean(this.store?.data.tabsOnSide);
  }

  setTabsOnSide(on) {
    this.store.data.tabsOnSide = Boolean(on);
    this.store.saveSoon();
    // Each window crossfades from one arrangement to the other
    // (lib/crossfade.js).
    for (const w of this.windows) {
      crossfade(w, () => {
        w.sided = Boolean(on);
        w.layout();
        w.changed();
      });
    }
    const item = Menu.getApplicationMenu()?.getMenuItemById('tabs-side');
    if (item) item.checked = Boolean(on);
  }

  /** The drive changed (another one, or signed in): every Home opens the new
   *  one's, and the dots are read from it. */
  driveChanged() {
    for (const w of this.windows) w.resetHome();
    this.agents?.restart();
  }

  /** A page's favicon as a data URL the strip can draw, fetched with the
   *  drive's session so a signed-in icon comes back. */
  async iconData(url) {
    if (!url) return null;
    if (url.startsWith('data:')) return url;
    try {
      const res = await this.session.fetch(url);
      if (!res.ok) return null;
      const type = res.headers.get('content-type') || 'image/png';
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 256 * 1024) return null;
      return `data:${type.split(';')[0]};base64,${bytes.toString('base64')}`;
    } catch {
      return null;
    }
  }

  // ---- windows

  restore() {
    if (!this.origin) {
      this.newWindow({ welcome: true });
      return;
    }
    const saved = this.store.windows.filter((w) => w.tabs?.length || w.home !== undefined);
    if (!saved.length) {
      this.newWindow();
      return;
    }
    for (const w of saved) {
      // Home is every window's own; a tab saved on Home's page before Home
      // was pinned is Home now.
      const tabs = (w.tabs ?? []).filter((url) => this.isDrive(url) && !this.isHome(url));
      this.addWindow(new DriveWindow(this, { bounds: w.bounds, tabs, active: w.active, home: Boolean(w.home) }));
    }
  }

  addWindow(w) {
    this.windows.add(w);
    this.syncMenu();
    return w;
  }

  /** A window came forward. */
  raised(w) {
    this.order = [w, ...this.order.filter((o) => o !== w)];
  }

  /** A window: on Home, with the cursor in its box, or on `url` beside it. */
  newWindow({ welcome = false, url = null } = {}) {
    const w = this.addWindow(new DriveWindow(this, {}));
    if (welcome || !this.origin) w.open(null, { local: 'welcome' });
    else if (url) w.open(url);
    else w.goHome();
    return w;
  }

  current() {
    if (this.focused && this.windows.has(this.focused)) return this.focused;
    return [...this.windows].at(-1) ?? null;
  }

  /** A page in a new tab; with none, Home with the cursor in its box, where
   *  anything starts (decision 5: + and ⌘T). */
  newTab(url = null) {
    const w = this.current();
    if (!w) return this.newWindow({ url });
    if (!this.origin) return w.open(null, { local: 'welcome' });
    if (!url) return w.goHome();
    return w.open(url);
  }

  /** Go › Home: Home, in the window in front. */
  goHome() {
    const w = this.current();
    if (!w) return this.newWindow();
    return w.goHome();
  }

  /** Go › Drive: the Drive in a new tab, or in place of the open one unless
   *  that one is Home. */
  goDrive() {
    const w = this.current();
    const home = this.home();
    if (!home) return null;
    if (!w) return this.newWindow({ url: home });
    const open = w.active();
    if (open && !open.home && !open.local) return open.view.webContents.loadURL(home);
    return w.open(home);
  }

  /** Opens a closed tab again: the last one closed, or the one at `at` in
   *  the list (the frame's Recently closed). */
  reopenClosed(at = null) {
    const url = this.store.popClosed(at);
    if (url && this.isDrive(url)) this.newTab(url);
    else for (const w of this.windows) w.changed();
  }

  // ---- tabs in project groups (lib/groups.js)

  /** The group a tab sits in: its folder two levels down, with the colour
   *  the Drive gives it; a chat's file sits with the app the chat works on. */
  groupOf(tab) {
    if (tab.local) return groupOf(null, { local: tab.local });
    const doc = tab.doc;
    const about = doc && doc.startsWith('Chats/') ? this.agents?.aboutFor?.(doc) ?? null : null;
    return groupOf(doc, { about, home: this.launcherDoc(), dark: nativeTheme.shouldUseDarkColors, ...(this.look ?? {}) });
  }

  /** The folders' colours, as a page of the drive read them. */
  sawLook(look) {
    const said = JSON.stringify(look);
    if (said === this.lookSaid) return;
    this.lookSaid = said;
    this.look = { tints: Array.isArray(look?.tints) ? look.tints : [], realms: look?.realms && typeof look.realms === 'object' ? look.realms : {} };
    for (const w of this.windows) w.changed();
  }

  wantsLook() {
    return !this.look;
  }

  /** The column's width with the tabs down the side, kept for this Mac. */
  sideWidth() {
    return this.store?.data.sideWidth ?? null;
  }

  setSideWidth(px) {
    const w = Math.round(Number(px));
    if (!Number.isFinite(w)) return;
    this.store.data.sideWidth = Math.max(SIDE_MIN, Math.min(w, SIDE_MAX));
    this.store.saveSoon();
    for (const win of this.windows) {
      win.layout();
      win.changed();
    }
  }

  /** A group's tabs leave together for a window of their own. */
  moveGroupToNewWindow(from, key) {
    const tabs = from.tabs.filter((t) => t.group.key === key);
    if (!tabs.length || tabs.length === from.tabs.length) return;
    const [first, ...rest] = tabs;
    const to = this.moveToNewWindow(from, first);
    if (!to) return;
    for (const t of rest) this.moveToWindow(from, t, to);
  }

  windowClosing() {
    // Quitting closes the windows one by one; what was open when it began
    // (before-quit) is what comes back, not the last window to close.
    if (!this.quitting) this.saveNow();
  }

  windowClosed(w) {
    this.windows.delete(w);
    this.order = this.order.filter((o) => o !== w);
    if (this.focused === w) this.focused = null;
    this.syncMenu();
    // Closing the last window leaves the app open, as Mac apps do; what is
    // saved is the last window, so the next launch opens it again.
    if (!this.quitting && this.windows.size) this.saveSoon();
  }

  // ---- moving tabs between windows

  /** A tab pulled out of its strip (ui/strip.js): it goes where the pointer
   *  takes it (lib/drag.js). Not from a window in full screen, which can't
   *  be carried and has no room beside it for another. */
  dragStart(win, tab, from) {
    this.drag?.cancel();
    if (win.fullScreen || !win.tabs.includes(tab)) return null;
    this.drag = new TabDrag(this, win, tab, from);
    return this.drag;
  }

  /**
   * The window whose strip is at a point on the screen, front to back; null
   * if none is, or if the window in front there covers it. `keep` is the one
   * a held tab is over already, which holds it a little further out.
   */
  stripAt(point, { except = null, keep = null } = {}) {
    // Not a window in full screen: it may be on another of the Mac's Spaces.
    const open = (w) => w !== except && this.windows.has(w) && !w.win.isDestroyed() && w.win.isVisible() && !w.win.isMinimized() && !w.fullScreen;
    const front = [...this.order.filter((w) => this.windows.has(w)), ...[...this.windows].filter((w) => !this.order.includes(w))].filter(open);
    for (const w of front) {
      if (overStrip(w, point, w === keep ? NEAR.stay : NEAR.enter)) return w;
      if (overWindow(w, point)) return null;
    }
    return null;
  }

  /** Tab › Move to New Window, and Window › Move Tab to New Window: beside
   *  the window it leaves, a step down and right. */
  moveToNewWindow(from, tab) {
    if (!from || !tab || !from.tabs.includes(tab)) return null;
    const b = from.fullScreen ? { width: 1280, height: 820 } : from.win.getNormalBounds();
    const [x, y] = from.win.getPosition();
    from.detach(tab, { focus: false });
    const w = this.addWindow(new DriveWindow(this, { bounds: { x: x + 28, y: y + 28, width: b.width, height: b.height } }));
    w.adopt(tab);
    w.win.focus();
    this.saveSoon();
    return w;
  }

  /** Tab › Move to Window: to the end of another window's tabs. A window
   *  left with none closes. */
  moveToWindow(from, tab, to) {
    if (!from || !tab || !to || from === to || to.win.isDestroyed()) return;
    from.detach(tab, { focus: false });
    to.adopt(tab, to.tabs.length, { focus: false });
    if (!from.tabs.length) from.win.close();
    to.win.focus();
    tab.view.webContents.focus();
    this.saveSoon();
  }

  /** Window › Merge All Windows: every tab into the window in front, in the
   *  order the windows came, and the others close. */
  mergeAll() {
    const into = this.current();
    if (!into) return;
    for (const w of [...this.windows]) {
      if (w === into || w.win.isDestroyed()) continue;
      for (const tab of [...w.tabs]) {
        w.detach(tab, { focus: false });
        into.adopt(tab, into.tabs.length, { activate: false });
      }
      w.win.close();
    }
    into.win.focus();
    this.saveSoon();
  }

  saveSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    if (!this.store) return;
    const open = [...this.windows].filter((w) => !w.win.isDestroyed() && w.homeTab).map((w) => w.snapshot());
    if (open.length) this.store.setWindows(open);
    this.store.saveNow();
  }

  // ---- offline

  offlineChanged() {
    for (const w of this.windows) {
      w.changed();
      for (const t of w.tabs) if (t.local === 'offline') t.view.webContents.send('offline:state', this.offlineState());
    }
    this.syncMenu();
  }

  offlineState() {
    return { ...this.offline.state(), current: this.current()?.active()?.doc ?? null };
  }

  /** The status the strip shows at its end, or nothing when all is well. */
  status() {
    const s = this.offline.state();
    if (s.notSent.length) return { label: `${s.notSent.length} ${s.notSent.length === 1 ? 'edit' : 'edits'} not sent`, tone: 'danger' };
    if (!s.online) return { label: s.waiting.length ? `Offline · ${s.waiting.length} ${s.waiting.length === 1 ? 'edit' : 'edits'} waiting` : 'Offline', tone: 'quiet' };
    if (s.waiting.length) return { label: `Sending ${s.waiting.length} ${s.waiting.length === 1 ? 'edit' : 'edits'}`, tone: 'quiet' };
    return null;
  }

  /** The Offline tab: what is kept, what waits, what was refused. One per window. */
  openOffline() {
    const w = this.current() ?? this.newWindow();
    const open = w.tabs.find((t) => t.local === 'offline');
    if (open) w.select(open.id);
    else w.open(null, { local: 'offline' });
  }

  async keepCurrent(on) {
    const doc = this.current()?.active()?.doc;
    if (doc) await this.offline.keepDoc(doc, on ?? !this.offline.cache.isKeptDoc(doc));
  }

  syncMenu() {
    const menu = Menu.getApplicationMenu();
    const item = menu?.getMenuItemById('keep-page');
    if (!item) return;
    const w = this.current();
    const doc = w?.active()?.doc;
    item.enabled = Boolean(doc);
    item.checked = Boolean(doc && this.offline.cache.isKeptDoc(doc));
    // A tab can go to a window of its own only from a window with others;
    // windows merge only when there are two.
    const moveTab = menu.getMenuItemById('move-tab');
    if (moveTab) moveTab.enabled = Boolean(w && w.active() && w.tabs.includes(w.active()));
    // A group leaves for a window of its own when the window holds others.
    const moveGroup = menu.getMenuItemById('move-group');
    const open = w?.active();
    if (moveGroup) moveGroup.enabled = Boolean(open && w.tabs.includes(open) && w.tabs.some((t) => t.group.key !== open.group.key));
    const merge = menu.getMenuItemById('merge-all');
    if (merge) merge.enabled = [...this.windows].filter((o) => !o.win.isDestroyed() && o.tabs.length).length > 1;
  }

  // ---- signing in

  /** From the welcome tab: this is the drive's address. Opens it, signed in
   *  with the passphrase on the drive's own page if it asks. */
  useDrive(typed, sender) {
    const origin = signin.originFrom(typed);
    if (!origin) return { error: 'That isn’t a drive address.' };
    this.store.setDrive(origin);
    this.driveChanged();
    this.replaceWelcome(sender);
    return { ok: true };
  }

  /**
   * Signs this Mac in with a passkey, from the welcome tab or the drive's own
   * sign-in page (`sender`). In your browser, this answers at once that it is
   * waiting there, and the answer comes on the marble-drive: link. In the
   * sheet, over that tab's window, this answers when it is done.
   */
  async passkey(typed, sender = null) {
    const origin = signin.originFrom(typed);
    if (!origin) return { error: 'That isn’t a drive address.' };
    const win = [...this.windows].find((w) => w.tabs.some((t) => t.view.webContents === sender))?.win ?? this.current()?.win;
    let shown;
    try {
      shown = await this.openSignIn(signin.begin(origin), win);
    } catch (error) {
      return error.cancelled ? { cancelled: true } : { error: error.message };
    }
    if (shown?.callback) return this.signedIn(shown.callback);
    return { waiting: true, say: `Finish in ${shown?.browser || 'your browser'}. Marble opens your drive when you allow it there.` };
  }

  /** Shows the drive's sign-in page (lib/signin.js); the tests stand in for it. */
  openSignIn(url, win) {
    return signin.present(url, win);
  }

  /** A tab on the drive's sign-in page goes on, once signed in, to the page
   *  it was signing in for; null for any other tab. */
  signedInTo(url) {
    try {
      const at = new URL(url);
      if (at.origin !== this.origin || at.pathname !== '/gate') return null;
      const to = at.searchParams.get('to') ?? '/';
      return new URL(to.startsWith('/') && !to.startsWith('//') ? to : '/', this.origin).href;
    } catch {
      return null;
    }
  }

  async signedIn(callback) {
    try {
      const { origin, key } = await signin.finish(callback);
      this.store.setDrive(origin);
      this.store.setKey(key);
      this.driveChanged();
      let replaced = false;
      for (const w of this.windows) {
        for (const t of [...w.tabs]) {
          if (t.local === 'welcome') {
            w.close(t.id);
            w.goHome();
            replaced = true;
          } else {
            const next = this.signedInTo(t.url);
            if (next) t.view.webContents.loadURL(next);
            else t.view.webContents.reload();
          }
        }
        if (w.homeTab && !w.homeTab.pending) w.homeTab.view.webContents.reload();
      }
      if (!replaced && !this.windows.size) this.newWindow();
      this.current()?.win.focus();
      return { done: true };
    } catch (error) {
      if (error.cancelled) return { cancelled: true };
      for (const w of this.windows) for (const t of w.tabs) if (t.local === 'welcome') t.view.webContents.send('welcome:error', error.message);
      return { error: error.message };
    }
  }

  /** The welcome tab gives way to Home, now there is a drive. */
  replaceWelcome(sender) {
    for (const w of this.windows) {
      const tab = w.tabs.find((t) => t.view.webContents === sender);
      if (tab) {
        w.close(tab.id);
        w.goHome();
        return;
      }
    }
    this.newTab();
  }

  signOut() {
    this.store.setKey(null);
    this.session.clearStorageData({ storages: ['cookies'] }).catch(() => {});
    for (const w of this.windows) for (const t of w.all()) if (!t.local && !t.pending) t.view.webContents.reload();
    this.agents?.restart();
  }

  changeDrive() {
    const w = this.current();
    if (w) w.open(null, { local: 'welcome' });
    else this.newWindow({ welcome: true });
  }

  /** A link out of the drive: your browser. One place, so tests can watch it. */
  openExternal(url) {
    shell.openExternal(url);
  }

  // ---- menus inside a page

  pageMenu(tab, params) {
    const items = [];
    if (params.linkURL && this.isDrive(params.linkURL)) {
      items.push({ label: 'Open in New Tab', click: () => tab.win.open(params.linkURL, { after: tab, activate: false }) });
    } else if (params.linkURL) {
      items.push({ label: 'Open in Browser', click: () => this.openExternal(params.linkURL) });
    }
    if (params.linkURL) items.push({ label: 'Copy Link', click: () => clipboard.writeText(params.linkURL) }, { type: 'separator' });
    if (params.isEditable) {
      items.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy }, { role: 'paste', enabled: params.editFlags.canPaste });
      if (params.misspelledWord && params.dictionarySuggestions?.length) {
        items.unshift(...params.dictionarySuggestions.slice(0, 4).map((s) => ({ label: s, click: () => tab.view.webContents.replaceMisspelling(s) })), { type: 'separator' });
      }
    } else if (params.selectionText) {
      items.push({ role: 'copy' });
    }
    if (!items.length) return; // A page that draws its own menu has already shown it.
    Menu.buildFromTemplate(items).popup({ window: tab.win.win });
  }
}

const controller = new Controller();
// For the tests, which drive the app from its main process (test/app.test.js).
globalThis.marbleDesktop = controller;

// Sign-in comes back on marble-drive://signed-in?code=… from the browser.
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (url.startsWith('marble-drive://')) app.whenReady().then(() => controller.signedIn(url));
});
// Only the installed app claims the link: a copy run from source, or by the
// tests, would otherwise take the sign-in's answer from it.
if (app.isPackaged && !app.isDefaultProtocolClient('marble-drive')) app.setAsDefaultProtocolClient('marble-drive');

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
app.on('second-instance', () => controller.current()?.win.focus());

// The strip's buttons, and the welcome tab.
const windowOf = (sender) => [...controller.windows].find((w) => w.strip.webContents === sender);
ipcMain.on('tab:select', (e, id) => windowOf(e.sender)?.select(id));
ipcMain.on('tab:close', (e, id) => windowOf(e.sender)?.close(id));
ipcMain.on('tab:new', (e) => {
  const w = windowOf(e.sender);
  if (w && controller.origin) w.goHome();
});
ipcMain.on('tab:home', (e) => {
  const w = windowOf(e.sender);
  if (w?.homeTab) w.select(w.homeTab.id);
});
ipcMain.on('tab:nav', (e, which) => {
  if (['back', 'forward', 'reload'].includes(which)) windowOf(e.sender)?.nav(which);
});
ipcMain.on('frame:menu', (e) => windowOf(e.sender)?.frameMenu());
ipcMain.on('tab:move', (e, id, to) => windowOf(e.sender)?.move(id, to));
ipcMain.on('tab:menu', (e, id) => windowOf(e.sender)?.tabMenu(id));
// Tabs in project groups: a group's tabs by name, every tab, a closed one
// back, and the column's width as its edge is dragged.
ipcMain.on('tab:group-menu', (e, key) => windowOf(e.sender)?.groupMenu(String(key ?? '')));
ipcMain.on('tab:all-menu', (e) => windowOf(e.sender)?.allMenu());
ipcMain.on('tab:reopen', (e, at) => {
  if (windowOf(e.sender)) controller.reopenClosed(Number.isInteger(at) ? at : null);
});
ipcMain.on('frame:side-width', (e, px) => {
  if (windowOf(e.sender)) controller.setSideWidth(px);
});
ipcMain.on('frame:side', () => controller.setTabsOnSide(!controller.tabsOnSide()));
ipcMain.on('tab:agents', (e) => {
  const w = windowOf(e.sender);
  const tab = w?.makeAgents();
  if (tab) w.select(tab.id);
});
// The tabs as the frame draws them now (a folded group as the tab it opens),
// for ⌘3 to ⌘9 and the next and previous tab.
ipcMain.on('frame:drawn', (e, ids) => {
  const w = windowOf(e.sender);
  if (w && Array.isArray(ids)) w.drawn = ids.filter((id) => Number.isInteger(id));
});
// A tab pulled out of its strip, and where the pointer takes it, in screen
// points; only from the strip the drag began in.
const point = (p) => ({ x: Number(p?.x), y: Number(p?.y) });
const dragOf = (sender) => (controller.drag?.source.strip.webContents === sender ? controller.drag : null);
ipcMain.on('tab:drag-start', (e, id, from) => {
  const w = windowOf(e.sender);
  const tab = w?.tabs.find((t) => t.id === id);
  if (tab) controller.dragStart(w, tab, { ...from, ...point(from) });
});
ipcMain.on('tab:drag-move', (e, p) => dragOf(e.sender)?.move(point(p)));
ipcMain.on('tab:drag-end', (e, p) => dragOf(e.sender)?.end(point(p)));
ipcMain.on('tab:drag-cancel', (e) => dragOf(e.sender)?.cancel());
ipcMain.handle('welcome:open', (e, address) => controller.useDrive(address, e.sender));
ipcMain.handle('welcome:passkey', (e, address) => controller.passkey(address, e.sender));
ipcMain.handle('welcome:drive', () => controller.origin);
// The drive's own sign-in page, asking for a passkey (preload/page.js): only
// from the drive's own address, and only to sign in to that drive.
ipcMain.handle('page:passkey', (e) => {
  const origin = controller.origin;
  let from = null;
  try {
    from = new URL(e.senderFrame?.url ?? '').origin;
  } catch {
    // No frame to ask.
  }
  if (!origin || from !== origin) return { error: 'Sign in from Marble › Open Another Drive….' };
  return controller.passkey(origin, e.sender);
});
// The Offline tab.
ipcMain.handle('offline:state', () => controller.offlineState());
ipcMain.handle('offline:keep-doc', (_e, doc, on) => controller.offline.keepDoc(doc, on).then(() => controller.offlineState()));
ipcMain.handle('offline:keep-folder', (_e, folder, on) => controller.offline.keepFolder(folder, on).then(() => controller.offlineState()));
ipcMain.handle('offline:tree', (_e, folder) => controller.offline.tree(folder));
ipcMain.handle('offline:retry', (_e, batch) => controller.offline.retry(batch));
ipcMain.handle('offline:discard', (_e, batch) => controller.offline.discard(batch));
ipcMain.handle('offline:empty', () => {
  controller.offline.cache.emptyCache();
  controller.offlineChanged();
});
ipcMain.handle('offline:open', (_e, doc) => controller.newTab(`${controller.origin}/a/${doc.split('/').map(encodeURIComponent).join('/')}`));
ipcMain.on('strip:status', () => controller.openOffline());

app.whenReady().then(() => controller.start());
app.on('activate', () => {
  if (!controller.windows.size) controller.restore();
});
app.on('before-quit', () => {
  controller.quitting = true;
  controller.saveNow();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

module.exports = { controller };
