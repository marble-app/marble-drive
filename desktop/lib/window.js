// One Marble window: its sidebar (runtime/frame.js, in ui/strip.html), and
// beside it the page of the tab you are on, exactly as it is on the web. Each
// tab is a WebContentsView of its own, so a tab you leave keeps its place, its
// scroll and its unsaved typing.
//
// The places come first, pinned: Home (the drive's launcher), Agents, the
// Drive and My Day. They are kept apart from `tabs`, the ones you opened, so
// moving, dragging, closing and saving tabs never touch them. A place's page
// loads the first time it is shown, so a window made by pulling a tab out of
// another doesn't load a Home nobody looked at. A place is open once in a
// window: a link to it goes to its pin.
//
// The sidebar can be put away (⌃⌘S), and goes by itself while the window is
// too narrow for it and a page of a desk's width; brought back there it lies
// over the page until you go somewhere. With it away the page has the whole window,
// and what is left of the sidebar, its head, sits at the start of the page's
// own bar, which is told how much room to leave (--marble-frame-inset,
// runtime/shell.js). Over a page with no bar the head is a bar of its own.

const path = require('node:path');
const { BaseWindow, WebContentsView, Menu, nativeTheme } = require('electron');
const { grouped } = require('./groups');

// The head's height, the same as the page's own bar (runtime/shell.js BAR),
// so the traffic lights and both sets of buttons sit on one line.
const HEAD = 44;
// The sidebar's width, until it is dragged to another (frame.css .resize):
// wide enough that most titles take one line.
const SIDE = 272;
const SIDE_MIN = 208;
const SIDE_MAX = 440;
// Where the head's buttons start: after the traffic lights, or near the edge
// in full screen, where they are hidden (frame.css --inset).
const INSET = { normal: 84, full: 12 };
// The head's four buttons, and the room after them, with the sidebar away.
const BUTTONS = 4 * 28 + 3 * 2 + 6;
// Where the first tab you opened sits in a new window's sidebar (frame.css):
// past the head, the places (32 and 2 each, then 16) and its group's name
// (30). A tab pulled out into a window of its own is placed by it, so it sits
// under the pointer.
const first = (places) => ({ x: 8, y: HEAD + places * 34 + 16 + 30 });
// The least a page gets beside the sidebar: any narrower and it takes the
// shape it has on a phone (runtime/shell.js PHONE).
const PAGE_MIN = 720;
const PAPER = { light: '#eceae1', dark: '#121416' };

/** The places, in the order they are pinned. */
const PLACES = { home: 'Home', agents: 'Agents', drive: 'Drive', day: 'My Day' };

let seq = 0;

const SUBLABELS = (() => {
  if (process.platform !== 'darwin') return false;
  const [major, minor] = String(process.getSystemVersion?.() ?? '0').split('.').map(Number);
  return major > 14 || (major === 14 && minor >= 4);
})();

/** When something happened, in a few words: "at 9:40", "yesterday",
 *  "on 3 Dec". */
function when(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(d)) / 86_400_000);
  if (days === 0) return `at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  if (days === 1) return 'yesterday';
  return `on ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
}

class Tab {
  constructor(win, { url, local = null, pin = null, defer = false }) {
    this.win = win;
    this.id = ++seq;
    this.url = url;
    this.local = local;
    // The place this is the pin of (main.js places), or null: a tab you opened.
    this.pin = pin;
    this.title = '';
    this.icon = null;
    this.loading = !defer;
    this.failed = null;
    this.tone = null;
    // Whether the page has a bar of its own at its top now (preload/page.js),
    // and the room that bar leaves for the window's head.
    this.bar = false;
    this.room = 0;
    // When this tab was last looked at: a reply that finished after it, while
    // you were on another tab, is one you haven't read.
    this.seenAt = 0;
    // A page not loaded yet: it loads when the tab is first shown.
    this.pending = defer ? url : null;
    this.view = null;
    if (!defer) this.makeView();
    if (local) this.view.webContents.loadFile(path.join(__dirname, `../ui/${local}.html`));
    else if (!defer) this.view.webContents.loadURL(url);
  }

  /** The tab's page, made when the tab is first shown for one that waits
   *  (Home, in a window opened on another tab). */
  makeView() {
    const { local } = this;
    // A tab can move to another window (lib/drag.js), so everything below
    // asks for its window when it happens, as this.win, never the one it
    // was opened in.
    const controller = this.win.controller;
    this.view = new WebContentsView({
      webPreferences: local
        ? { preload: path.join(__dirname, `../preload/${local}.js`), contextIsolation: true, sandbox: true }
        : {
            session: controller.session,
            preload: path.join(__dirname, '../preload/page.js'),
            contextIsolation: true,
            sandbox: true,
            spellcheck: true,
          },
    });
    this.view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#16181a' : '#ffffff');
    const wc = this.view.webContents;

    // A link or a script that asks for a new window: a page of this drive
    // opens in a new tab beside this one; anything else in your browser.
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (controller.isDrive(url)) {
        this.win.open(url, { after: this.pinned ? null : this, activate: disposition !== 'background-tab' });
      } else if (/^(https?|mailto):/.test(url)) {
        controller.openExternal(url);
      }
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      // A place stays itself: a link from it to another page opens in a tab.
      // And a place is open once: a link to it goes to its pin.
      const place = controller.placeOf?.(url) ?? null;
      if (controller.isDrive(url) && place !== this.pin && !controller.isSignIn?.(url)) {
        event.preventDefault();
        this.win.open(url, { after: this.pinned ? null : this });
        return;
      }
      if (controller.isDrive(url) || url.startsWith('file:') || url.startsWith('about:')) return;
      event.preventDefault();
      if (/^(https?|mailto):/.test(url)) controller.openExternal(url);
    });
    wc.on('page-title-updated', (_event, title) => {
      this.title = title;
      this.win.changed();
    });
    wc.on('page-favicon-updated', async (_event, icons) => {
      this.icon = await controller.iconData(icons?.[0]);
      this.win.changed();
    });
    wc.on('did-start-loading', () => {
      this.loading = true;
      this.win.changed();
    });
    wc.on('did-stop-loading', () => {
      this.loading = false;
      this.lookAsked = false;
      this.win.changed();
      this.readTone();
    });
    const moved = (_event, to) => {
      if (!to.startsWith('file:')) {
        this.url = to;
        this.failed = null;
      }
      this.win.changed();
    };
    wc.on('did-navigate', (event, to) => {
      // A new page: the room its bar was told to leave went with the last one.
      this.room = 0;
      this.roomKey = null;
      if (/^(file|about):/.test(to) || !controller.isDrive(to) || !new URL(to).pathname.startsWith('/a/')) this.barred(false);
      moved(event, to);
    });
    wc.on('dom-ready', () => this.makeRoom());
    wc.on('did-navigate-in-page', moved);
    wc.on('did-fail-load', (_event, code, description, url, isMain) => {
      // -3 is a load the page itself stopped (a redirect, a new navigation).
      if (!isMain || code === -3 || local) return;
      this.failed = description;
      this.loading = false;
      wc.loadFile(path.join(__dirname, '../ui/unreachable.html'), { query: { url, why: description } });
      this.win.changed();
    });
    // A press on the page puts a sidebar out over it back.
    wc.on('focus', () => this.win.setOut?.(false));
    wc.on('render-process-gone', () => wc.reload());
    wc.on('context-menu', (_event, params) => controller.pageMenu(this, params));

  }

  /** The page's own bar came or went (preload/page.js). */
  barred(on) {
    if (this.bar === on) return;
    this.bar = on;
    this.makeRoom();
    if (this.win.activeId === this.id) {
      this.win.layout();
      this.win.changed();
    }
    if (on) this.readTone();
  }

  /** Tells the page's bar how much room the window's head takes at its start,
   *  with the sidebar away; none with it out. */
  async makeRoom() {
    if (this.local || !this.view || this.view.webContents.isDestroyed()) return;
    const want = this.win.away && this.bar ? this.win.headWidth - 8 : 0;
    if (want === this.room) return;
    this.room = want;
    const wc = this.view.webContents;
    const was = this.roomKey;
    this.roomKey = null;
    try {
      if (want) {
        const key = await wc.insertCSS(`:root { --marble-frame-inset: ${want}px; }`);
        if (this.room === want) this.roomKey = key;
        else wc.removeInsertedCSS(key).catch(() => {});
      }
      if (was) await wc.removeInsertedCSS(was);
    } catch {
      // The page went while it was asked; the next one is told afresh.
    }
  }

  /** Loads a page held back until the tab was shown. */
  wake() {
    if (!this.pending) return;
    const url = this.pending;
    this.pending = null;
    this.loading = true;
    this.makeView();
    this.view.webContents.loadURL(url);
  }

  /** The colour of the drive's own bar on this page, so the strip's tab for it
   *  reads as part of the same surface. Asked after every load. */
  async readTone() {
    if (this.local || !this.view || this.view.webContents?.isDestroyed?.() !== false) return;
    try {
      const read = await this.view.webContents.executeJavaScript(`(() => {
        const shell = document.querySelector('marble-shell');
        const bar = shell?.shadowRoot?.querySelector('.bar');
        // A colour you can see: a page that paints its root rather than its
        // body leaves the body clear, and a clear open tab can't be found.
        const of = (el) => {
          const c = el && getComputedStyle(el).backgroundColor;
          const clear = !c || c === 'transparent' || (c.startsWith('rgba(') && c.endsWith(', 0)'));
          return clear ? null : c;
        };
        const shown = bar && getComputedStyle(bar).visibility !== 'hidden' && bar.getBoundingClientRect().height > 0;
        // The colours the Drive gives its folders, for the tabs' groups.
        const look = shell && (shell.tints || shell.realms) ? { tints: shell.tints || [], realms: shell.realms || {} } : null;
        // Which page is the Drive, as the host tells the shell on every page.
        const told = document.querySelector('script[data-home]')?.dataset;
        const drive = told?.home || null;
        // And the folder the person's work is in, when it has its own.
        if (look) look.work = told?.workspace || null;
        return { drive, tone: (shown && of(bar)) || of(document.body) || of(document.documentElement) || null, look };
      })()`, true);
      this.tone = read?.tone ?? null;
      if (read?.drive) this.win.controller.sawDrive?.(read.drive);
      if (read?.look) this.win.controller.sawLook?.(read.look);
      // The shell reads the folders' colours once it has the tree; ask
      // again in a moment if this page had none yet.
      else if (!this.lookAsked && this.win.controller.wantsLook?.()) {
        this.lookAsked = true;
        setTimeout(() => this.readTone(), 2500);
      }
    } catch {
      this.tone = null;
    }
    this.win.changed();
  }

  /** The drive path of the page this tab shows, or null. */
  get doc() {
    if (this.local || !this.url || !this.win.controller.isDrive(this.url)) return null;
    const p = new URL(this.url).pathname;
    if (!p.startsWith('/a/')) return null;
    try {
      return decodeURIComponent(p.slice(3));
    } catch {
      return null;
    }
  }

  /** Whether this tab is showing one of these kept copies (cache keys). */
  fromKept(keys) {
    const doc = this.doc;
    return Boolean(doc && keys.includes(`/a/${doc}`));
  }

  /** A place: pinned first, never closed or moved. */
  get pinned() {
    return Boolean(this.pin);
  }

  get home() {
    return this.pin === 'home';
  }

  get agents() {
    return this.pin === 'agents';
  }

  /** Goes to `url`, loading it now or when the tab is first shown. */
  go(url) {
    this.stale = false;
    if (this.pending) this.pending = url;
    else if (this.url !== url) this.view.webContents.loadURL(url);
    this.url = url;
  }

  /** The project group this tab sits in (lib/groups.js). */
  get group() {
    return this.win.controller.groupOf?.(this) ?? { key: '', name: 'This drive', color: null };
  }

  get name() {
    if (this.pin) return PLACES[this.pin];
    if (this.local === 'welcome') return 'Open your drive';
    if (this.local === 'offline') return 'Offline';
    if (this.title) return this.title;
    try {
      const last = decodeURIComponent(new URL(this.url).pathname.split('/').filter(Boolean).pop() ?? '');
      return last || 'Drive';
    } catch {
      return 'Drive';
    }
  }

  destroy() {
    try {
      this.view?.webContents.close();
    } catch {
      // Already gone with its window.
    }
  }
}

class DriveWindow {
  /** `show: false` makes it hidden and leaves the focus where it is: a window
   *  a dragged tab is pulled out into appears under the pointer, and the one
   *  it came from keeps the pointer (lib/drag.js). */
  constructor(controller, { bounds = null, tabs = [], active = 0, home = false, pinned = null, show = true } = {}) {
    this.controller = controller;
    // The sidebar put away, as this Mac keeps it when the window is made;
    // from then on only its own crossfade turns it (main.js). And whether it
    // is out over the page, in a window too narrow for both.
    this.shut = Boolean(controller.sidebarAway?.());
    this.out = false;
    this.wasAway = null;
    // The page you are on is dark or light, and the sidebar with it.
    this.tabs = [];
    // The places' tabs, by their names in PLACES.
    this.places = new Map();
    // The tabs in the order the frame draws them now, a folded group counted
    // once as the tab it would open: ⌘5 to ⌘9 go by it.
    this.drawn = null;
    this.activeId = null;
    // The tabs in the order they were last looked at, most recent last:
    // closing the open tab goes back to the one you were on before it.
    this.recent = [];
    this.fullScreen = false;
    const dark = nativeTheme.shouldUseDarkColors;
    this.win = new BaseWindow({
      ...(bounds ?? { width: 1280, height: 820 }),
      minWidth: PAGE_MIN,
      minHeight: 400,
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 15 },
      backgroundColor: dark ? PAPER.dark : PAPER.light,
      title: 'Marble',
      show,
    });
    this.strip = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, '../preload/strip.js'), contextIsolation: true, sandbox: true },
    });
    this.strip.setBackgroundColor(dark ? PAPER.dark : PAPER.light);
    this.win.contentView.addChildView(this.strip);
    this.strip.webContents.loadFile(path.join(__dirname, '../ui/strip.html'));
    this.strip.webContents.on('did-finish-load', () => this.changed());

    this.win.on('resize', () => {
      this.layout();
      if (this.wasAway !== this.away) this.changed();
    });
    this.win.on('focus', () => {
      controller.focused = this;
      controller.raised?.(this);
      // A window brought forward by a dropped tab focuses that tab itself.
      if (!controller.drag) this.active()?.view.webContents.focus();
    });
    for (const [event, on] of [['enter-full-screen', true], ['leave-full-screen', false]]) {
      this.win.on(event, () => {
        this.fullScreen = on;
        this.layout();
        this.changed();
      });
    }
    this.win.on('moved', () => controller.saveSoon());
    this.win.on('close', () => controller.windowClosing(this));
    this.win.on('closed', () => {
      for (const tab of this.all()) tab.destroy();
      try {
        this.strip.webContents.close();
      } catch {
        // Gone with the window.
      }
      controller.windowClosed(this);
    });

    this.makePlaces();
    for (const url of tabs) this.open(url, { activate: false });
    const pin = this.places.get(pinned) ?? null;
    const first = pin ?? (home || pinned === 'home' || !this.tabs.length ? this.homeTab : this.tabs[Math.min(Math.max(0, active), this.tabs.length - 1)]);
    if (first) this.select(first.id, { focus: show });
    this.layout();
    if (show) {
      controller.focused = this;
      controller.raised?.(this);
    }
  }

  /** A pin for each place the drive has now (main.js places). None on the
   *  first launch, before a drive is chosen; no My Day for a drive with none.
   *  A place whose page is another one now (another drive, a new day) opens
   *  that one the next time it is gone to. */
  makePlaces() {
    const now = this.controller.places?.() ?? [];
    for (const { key, url } of now) {
      const tab = this.places.get(key);
      if (!tab) {
        this.places.set(key, new Tab(this, { url, pin: key, defer: true }));
        this.places.get(key).front = url;
      } else if (tab.front !== url) {
        tab.front = url;
        // Not loaded yet, or already there (the Drive's own address, once
        // learned): nothing to do. Else it goes there the next time you go
        // to it, never from under you.
        if (tab.pending) tab.go(url);
        else tab.stale = this.controller.placeOf(tab.url) !== key;
      }
    }
    for (const [key, tab] of [...this.places]) {
      if (now.some((p) => p.key === key)) continue;
      this.places.delete(key);
      const on = this.activeId === tab.id;
      if (on && tab.view) this.win.contentView.removeChildView(tab.view);
      tab.destroy();
      if (on) {
        this.activeId = null;
        const next = this.homeTab ?? this.tabs[0];
        if (next) this.select(next.id);
      }
    }
  }

  /** The app has just learned which page a place is: a tab saved on it (by
   *  the app before 0.4, which had no such place) becomes the place, at the
   *  folder or view it was on, and open if it was open. */
  foldInto(key) {
    const pin = this.places.get(key);
    if (!pin) return;
    for (const tab of this.tabs.filter((t) => !t.local && this.controller.placeOf(t.url) === key)) {
      const on = this.activeId === tab.id;
      this.tabs = this.tabs.filter((t) => t !== tab);
      this.recent = this.recent.filter((r) => r !== tab.id);
      if (on) {
        pin.go(tab.url);
        this.select(pin.id, { focus: false });
      }
      if (tab.view) this.win.contentView.removeChildView(tab.view);
      tab.destroy();
    }
    this.changed();
  }

  /** A place whose page moved on since it was loaded goes to the new one. */
  freshen(tab) {
    if (!tab?.stale) return;
    tab.go(tab.front);
  }

  get homeTab() {
    return this.places.get('home') ?? null;
  }

  get agentsTab() {
    return this.places.get('agents') ?? null;
  }

  /** The places, in their order. */
  pins() {
    return Object.keys(PLACES).map((key) => this.places.get(key)).filter(Boolean);
  }

  /** The drive changed: every place opens the new one's. */
  resetPlaces() {
    const on = this.active()?.pin ?? null;
    for (const [key, tab] of [...this.places]) {
      if (this.activeId === tab.id) {
        this.win.contentView.removeChildView(tab.view);
        this.activeId = null;
      }
      tab.destroy();
      this.places.delete(key);
    }
    this.makePlaces();
    const next = this.places.get(on) ?? (this.activeId ? null : this.homeTab);
    if (next) this.select(next.id);
    else this.changed();
  }

  /** The places and then every tab, in the host's order. */
  all() {
    return [...this.pins(), ...this.tabs];
  }

  /** The places and then the tabs as the sidebar draws them: what ⌘1 to
   *  ⌘9 and the next and previous tab go by. */
  shown() {
    const drawn = (this.drawn ?? []).map((id) => this.tabs.find((t) => t.id === id)).filter(Boolean);
    return [...this.pins(), ...(drawn.length ? drawn : this.tabs)];
  }

  tab(id) {
    return this.all().find((t) => t.id === id) ?? null;
  }

  active() {
    return this.tab(this.activeId);
  }

  /** Opens a page in a new tab: after `after`, or at the end. A place opens
   *  in its pin instead, at the folder or chat the address names. */
  open(url, { after = null, activate = true, local = null } = {}) {
    const pin = local ? null : this.places.get(this.controller.placeOf?.(url)) ?? null;
    if (pin) {
      const at = new URL(url);
      if (at.hash || at.search) pin.go(url);
      if (activate) this.select(pin.id);
      return pin;
    }
    const tab = new Tab(this, { url, local });
    const at = after ? this.tabs.indexOf(after) + 1 : this.tabs.length;
    this.tabs.splice(at > 0 ? at : this.tabs.length, 0, tab);
    if (activate || !this.activeId) this.select(tab.id);
    else this.changed();
    return tab;
  }

  /** Shows a tab. `focus: false` leaves the keyboard (and on a Mac the
   *  window order) alone: giving a page the keyboard brings its window
   *  forward, which a window shown mid-drag must not do. */
  select(id, { focus = true, walking = false } = {}) {
    const next = this.tab(id);
    if (!next) return;
    const prev = this.active();
    if (prev && prev !== next) {
      prev.seenAt = Date.now();
      this.win.contentView.removeChildView(prev.view);
    }
    this.out = false;
    this.freshen(next);
    next.wake();
    next.seenAt = Date.now();
    this.activeId = id;
    // A ⌃Tab walk files its order once it ends (recentStep).
    if (!walking) {
      this.walk = null;
      this.recent = [...this.recent.filter((r) => r !== id), id].slice(-40);
    }
    this.win.contentView.addChildView(next.view);
    this.layout();
    if (focus) next.view.webContents.focus();
    this.changed();
    this.controller.syncMenu?.();
  }

  close(id) {
    // A place never closes; asked to, with nothing else open, its window does.
    if (this.pins().some((t) => t.id === id)) {
      if (!this.tabs.length) this.win.close();
      return;
    }
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [tab] = this.tabs.splice(i, 1);
    if (!tab.local && tab.url) this.controller.store.pushClosed({ url: tab.url, title: tab.name });
    this.recent = this.recent.filter((r) => r !== id);
    if (this.activeId === id) {
      this.win.contentView.removeChildView(tab.view);
      this.activeId = null;
      // Back to where you were before this one, as a page's Back would; past
      // Home, which is where you started the chat you are closing.
      const before = [...this.recent].reverse().map((r) => this.tab(r)).find((t) => t && !t.home);
      const next = before ?? this.tabs[Math.min(i, this.tabs.length - 1)] ?? this.homeTab;
      if (next) this.select(next.id);
    }
    tab.destroy();
    if (!this.tabs.length && !this.homeTab) this.win.close();
    else this.changed();
  }

  /** Home, shown, with the cursor in its box: where anything starts (+, ⌘T).
   *  A chat left open on it goes back to the launcher first. */
  goHome({ focus = true } = {}) {
    const home = this.homeTab;
    if (!home) return;
    this.select(home.id, { focus });
    if (!focus) return;
    const wc = home.view.webContents;
    const box = () => wc.executeJavaScript(`(() => {
      if (/^#[0-9a-f]{12}$/.test(location.hash)) location.hash = '';
      const box = document.querySelector('.dock .field textarea') || document.querySelector('main textarea, textarea');
      box?.focus();
      return Boolean(box);
    })()`, true).catch(() => false);
    if (wc.isLoading() || home.loading) wc.once('did-stop-loading', () => setTimeout(box, 50));
    else box();
  }

  /** Goes to a place. The one you are on already goes to its front: Home to
   *  its box, the Drive to its top folder. */
  goPlace(key) {
    const tab = this.places.get(key);
    if (!tab) return;
    if (this.activeId !== tab.id || tab.stale) this.select(tab.id);
    else if (key === 'home') this.goHome();
    else if (key === 'drive' && new URL(tab.url).hash) tab.view.webContents.executeJavaScript("location.hash = '#/'", true).catch(() => {});
  }

  /** Back, forward or reload, on the open tab. */
  nav(which) {
    const wc = this.active()?.view.webContents;
    if (!wc || wc.isDestroyed()) return;
    if (which === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (which === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (which === 'reload') wc.reload();
  }

  /**
   * Takes a tab out of this window without closing it, to go to another
   * (adopt): the page keeps running, with its scroll, its typing and its live
   * updates. The tab beside it opens in its place. A window left with no
   * tabs stays open; whoever moved the tab closes it.
   */
  detach(tab, { focus = true } = {}) {
    const i = this.tabs.indexOf(tab);
    if (i < 0) return -1;
    this.tabs.splice(i, 1);
    if (this.activeId === tab.id) {
      if (!this.win.isDestroyed()) this.win.contentView.removeChildView(tab.view);
      this.activeId = null;
      const next = this.tabs[Math.min(i, this.tabs.length - 1)] ?? this.homeTab;
      if (next && !this.win.isDestroyed()) this.select(next.id, { focus });
    }
    this.changed();
    return i;
  }

  /** Puts a tab from another window into this one, at `at` (the end if not
   *  said), as it is. */
  adopt(tab, at = this.tabs.length, { activate = true, focus = true } = {}) {
    tab.win = this;
    this.tabs.splice(Math.max(0, Math.min(at, this.tabs.length)), 0, tab);
    if (activate || !this.activeId) this.select(tab.id, { focus });
    else this.changed();
    return tab;
  }

  move(id, to) {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [tab] = this.tabs.splice(i, 1);
    this.tabs.splice(Math.max(0, Math.min(to, this.tabs.length)), 0, tab);
    this.changed();
  }

  /** The next or previous tab as the sidebar draws them, the places among
   *  them. The open tab may be folded in a group; then it counts from
   *  its group's place. */
  step(by) {
    const all = this.shown();
    if (all.length < 2) return;
    let i = all.findIndex((t) => t.id === this.activeId);
    if (i < 0) i = Math.max(0, all.findIndex((t) => t.group?.key === this.active()?.group?.key));
    this.select(all[(i + by + all.length) % all.length].id);
  }

  /** ⌘1 to ⌘9: the places, then the tabs as they are drawn, a folded
   *  group as the tab it opens; -1 is the last. */
  selectIndex(n) {
    const all = this.shown();
    const tab = n === -1 ? all.at(-1) : all[n];
    if (tab) this.select(tab.id);
  }

  /**
   * ⌃Tab: the tab you used before this one; pressed again within a moment,
   * the one before that, and so on, as a Mac's app switcher does. ⌃⇧Tab goes
   * back the other way along the same walk. When the walk ends, the tab it
   * started from is the one before where it ended, so ⌃Tab again goes back.
   */
  recentStep(by = 1) {
    const now = Date.now();
    let walk = this.walk;
    if (!walk || now - walk.at > 1200) {
      const order = [...this.recent].reverse().filter((id) => this.tab(id));
      if (order.length < 2) return;
      walk = { order, i: 0, from: this.activeId };
    }
    walk.i = Math.max(0, Math.min(walk.order.length - 1, walk.i + by));
    walk.at = now;
    this.walk = walk;
    const id = walk.order[walk.i];
    this.select(id, { walking: true });
    clearTimeout(this.walkEnd);
    this.walkEnd = setTimeout(() => {
      if (this.walk !== walk) return;
      this.walk = null;
      const keep = this.recent.filter((r) => r !== walk.from && r !== id);
      this.recent = [...keep, ...(walk.from !== id && this.tab(walk.from) ? [walk.from] : []), id];
    }, 1200);
  }

  /** The sidebar's width: the one you gave it, less what the page beside it
   *  needs. So dragging it wide, or the window narrow, stops it or shrinks it,
   *  and never makes it vanish from under your hand. Out over the page, in a
   *  window too narrow for both, it takes nothing from the page. */
  get sideWidth() {
    const w = Math.max(SIDE_MIN, Math.min(Number(this.controller.sideWidth?.()) || SIDE, SIDE_MAX));
    if (this.win.isDestroyed()) return Math.round(w);
    const [width] = this.win.getContentSize();
    const room = this.narrow ? width / 2 : width - PAGE_MIN;
    return Math.round(Math.max(SIDE_MIN, Math.min(w, room)));
  }

  /** Too narrow for the sidebar, at its least, beside the page. */
  get narrow() {
    if (this.win.isDestroyed()) return false;
    return this.win.getContentSize()[0] - SIDE_MIN < PAGE_MIN;
  }

  /** The page has the whole window: put away by you, or for want of room. */
  get away() {
    return this.shut || this.narrow;
  }

  /** The sidebar in a narrow window: out over the page, or back. */
  setOut(on) {
    if (this.out === on) return;
    this.out = on;
    this.layout();
    this.changed();
  }

  /** The head's width, with the sidebar away. */
  get headWidth() {
    return (this.fullScreen ? INSET.full : INSET.normal) + BUTTONS;
  }

  /** The sidebar and the page beside it; or, with the sidebar away, the page
   *  over the whole window with the head laid over the start of its bar, or
   *  under the head if it has no bar. */
  layout() {
    const [width, height] = this.win.getContentSize();
    const tab = this.active();
    if (!this.away) this.out = false;
    if (!this.away) {
      const side = this.sideWidth;
      this.strip.setBounds({ x: 0, y: 0, width: side, height });
      tab?.view.setBounds({ x: side, y: 0, width: Math.max(0, width - side), height });
    } else {
      const over = Boolean(tab?.bar);
      const top = over ? 0 : HEAD;
      // Over the page's bar, all but the line under it.
      if (this.out) this.strip.setBounds({ x: 0, y: 0, width: this.sideWidth, height });
      else this.strip.setBounds({ x: 0, y: 0, width: over ? this.headWidth : width, height: over ? HEAD - 1 : HEAD });
      tab?.view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
      // The page was added last, so it lies over the head: bring that back up.
      this.win.contentView.addChildView(this.strip);
    }
    tab?.makeRoom();
    this.controller.saveSoon();
  }

  /** Dark or light: as the page you are on is, by the colour of its bar, so
   *  the window is one surface; as the Mac is, before a page has said. */
  get dark() {
    const tone = this.active()?.tone ?? '';
    const [r, g, b] = (tone.match(/[\d.]+/g) ?? []).map((n) => (tone.startsWith('color(') ? n * 255 : Number(n)));
    if (b !== undefined) this.lastDark = 0.299 * r + 0.587 * g + 0.114 * b < 128;
    return this.lastDark ?? nativeTheme.shouldUseDarkColors;
  }

  /** What the strip draws, sent whenever any of it changes. */
  changed() {
    // A page's icon or title can arrive after its window has closed.
    if (!this.strip?.webContents || this.strip.webContents.isDestroyed() || this.win.isDestroyed()) return;
    const tab = this.active();
    this.wasAway = this.away;
    this.win.setTitle(tab ? tab.name : 'Marble');
    const kept = this.controller.offline?.cache;
    const agents = this.controller.agents;
    const history = tab?.view.webContents.navigationHistory;
    // Each project's tabs together (lib/groups.js), so the sidebar draws them
    // as one group and ⌘5 to ⌘9 go through them in that order.
    const groups = new Map(this.tabs.map((t) => [t, t.group]));
    this.tabs = grouped(this.tabs, (t) => groups.get(t).key);
    this.strip.webContents.send('tabs', {
      dark: this.dark,
      status: this.controller.status?.() ?? null,
      inset: this.fullScreen ? INSET.full : INSET.normal,
      full: this.fullScreen,
      away: this.away && !this.out,
      out: this.out,
      over: Boolean(tab?.bar),
      tone: this.away ? tab?.tone ?? null : null,
      title: tab ? tab.name : '',
      closed: (this.controller.store?.recentClosed?.(8) ?? []).map((c) => ({ ...c, when: c.closedAt ? when(c.closedAt) : '' })),
      nav: {
        back: Boolean(history?.canGoBack()),
        forward: Boolean(history?.canGoForward()),
        reload: Boolean(tab && !tab.local),
      },
      // Agents says what the chats open in no tab are doing: how many wait on
      // you, else whether any is at work.
      pins: this.pins().map((t) => ({
        id: t.id,
        key: t.pin,
        name: t.name,
        active: t.id === this.activeId,
        loading: t.loading,
        ...(t.agents && agents ? agents.elsewhere(this.controller.openDocs()) : {}),
      })),
      tabs: this.tabs.map((t) => {
        const active = t.id === this.activeId;
        const { mark, unread } = agents && t.doc ? agents.markFor(t.doc, { seenAt: t.seenAt, active }) : { mark: null, unread: false };
        // A wait you have looked at: a group's name then goes back to where
        // you were, and draws the ring fainter. A new wait starts over.
        if (mark !== 'waiting') t.waitSeen = false;
        else if (active) t.waitSeen = true;
        return {
          id: t.id,
          title: t.name,
          icon: t.icon,
          loading: t.loading,
          failed: Boolean(t.failed),
          local: t.local ?? null,
          active,
          kept: Boolean(kept && t.doc && kept.isKeptDoc(t.doc)),
          mark,
          unread,
          seenAt: t.seenAt,
          group: groups.get(t),
          chat: Boolean(t.doc && t.doc.startsWith('Chats/')),
          waitSeen: Boolean(t.waitSeen),
        };
      }),
    });
    this.controller.syncMenu?.();
    this.controller.saveSoon();
  }

  tabMenu(id) {
    const items = this.tabMenuItems(id);
    if (items) Menu.buildFromTemplate(items).popup({ window: this.win });
  }

  /** What a right-click on a tab offers (the tests press these directly). */
  tabMenuItems(id) {
    const c = this.controller;
    const place = this.pins().find((t) => t.id === id);
    if (place) {
      return [{ label: 'Reload', click: () => (place.pending ? this.select(place.id) : place.view.webContents.reload()) }];
    }
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return null;
    const others = this.tabs.filter((t) => t !== tab);
    const right = this.tabs.slice(this.tabs.indexOf(tab) + 1);
    const windows = [...c.windows].filter((w) => w !== this && !w.win.isDestroyed() && w.tabs.length);
    return [
      { label: 'Reload', click: () => tab.view.webContents.reload() },
      { label: 'Duplicate', enabled: !tab.local, click: () => this.open(tab.url, { after: tab }) },
      {
        label: 'Keep Offline',
        type: 'checkbox',
        enabled: Boolean(tab.doc),
        checked: Boolean(tab.doc && this.controller.offline.cache.isKeptDoc(tab.doc)),
        click: (item) => this.controller.offline.keepDoc(tab.doc, item.checked),
      },
      { type: 'separator' },
      { label: 'Move to New Window', enabled: others.length > 0, click: () => c.moveToNewWindow(this, tab) },
      {
        label: 'Move to Window',
        enabled: windows.length > 0,
        submenu: windows.length ? windows.map((w) => ({ label: w.label(), click: () => c.moveToWindow(this, tab, w) })) : [{ label: 'No other windows', enabled: false }],
      },
      { type: 'separator' },
      { label: 'Close Tab', click: () => this.close(tab.id) },
      { label: 'Close Other Tabs', enabled: others.length > 0, click: () => others.forEach((t) => this.close(t.id)) },
      { label: 'Close Tabs Below', enabled: right.length > 0, click: () => right.forEach((t) => this.close(t.id)) },
    ];
  }

  /** A group's tabs, by their whole names, and what can be done to all of
   *  them: what a right-click on a group's name opens. */
  groupMenuItems(key) {
    const c = this.controller;
    const tabs = this.tabs.filter((t) => t.group.key === key);
    if (!tabs.length) return null;
    const others = this.tabs.length - tabs.length;
    return [
      ...tabs.map((t) => this.tabItem(t)),
      { type: 'separator' },
      { label: 'Move Group to New Window', enabled: others > 0, click: () => c.moveGroupToNewWindow?.(this, key) },
      { label: tabs.length === 1 ? 'Close Tab' : `Close ${tabs.length} Tabs`, click: () => tabs.forEach((t) => this.close(t.id)) },
    ];
  }

  groupMenu(key) {
    const items = this.groupMenuItems(key);
    if (items) Menu.buildFromTemplate(items).popup({ window: this.win });
  }

  /** One tab, by its whole name, ticked when it is the open one, and what
   *  its chat is doing, so a menu loses no mark the frame draws. */
  tabItem(t) {
    const agents = this.controller.agents;
    const { mark, unread } = agents && t.doc ? agents.markFor(t.doc, { seenAt: t.seenAt, active: t.id === this.activeId }) : { mark: null, unread: false };
    const said = mark === 'waiting' ? 'Waiting on you' : mark === 'working' ? 'An agent is working' : unread ? 'A reply you haven’t read' : null;
    const item = { label: t.name, type: 'checkbox', checked: t.id === this.activeId, click: () => this.select(t.id) };
    if (said) {
      // A Mac draws a menu row's second line from macOS 14.4; before that,
      // and elsewhere, the state goes after the name.
      if (SUBLABELS) item.sublabel = said;
      else item.label = `${t.name} — ${said.toLowerCase()}`;
    }
    return item;
  }

  /** How a menu names this window: its open tab, and how many more it holds. */
  label() {
    const open = this.active() ?? this.tabs[0];
    const more = this.tabs.length - 1;
    const name = open ? open.name : 'Marble';
    return more > 0 ? `${name} and ${more} more` : name;
  }

  // ---- a tab dragged from another window (lib/drag.js)

  /** Where this window's sidebar is on the screen, in screen points. */
  stripBounds() {
    const b = this.win.getContentBounds();
    return { x: b.x, y: b.y, width: this.sideWidth, height: b.height };
  }

  /** A tab held over this strip: the strip makes room for it where it would
   *  land and draws it under the pointer. */
  dragOver(point, drag) {
    if (this.strip.webContents.isDestroyed()) return;
    const b = this.win.getContentBounds();
    const t = drag.tab;
    this.strip.webContents.send('drag:over', {
      x: point.x - b.x,
      y: point.y - b.y,
      grabX: drag.grab.x,
      grabY: drag.grab.y,
      width: drag.width,
      tab: { id: t.id, title: t.name, icon: t.icon, tone: t.tone, loading: t.loading, failed: Boolean(t.failed), local: t.local ?? null },
    });
  }

  /** The tab moved on: the strip closes the room it made. `dropped` names a
   *  tab that is about to arrive in it, so the room stays until it does. */
  dragLeave(dropped = null) {
    if (!this.strip.webContents.isDestroyed()) this.strip.webContents.send('drag:leave', { dropped });
  }

  /** Where in this strip a tab let go now lands, read from the room the strip
   *  made for it (the same slot it showed); null if it made none. */
  async dropIndex() {
    if (this.strip.webContents.isDestroyed()) return null;
    try {
      const at = await this.strip.webContents.executeJavaScript('typeof dropIndex === "function" ? dropIndex() : null', true);
      return Number.isInteger(at) ? at : null;
    } catch {
      return null;
    }
  }

  /** The Mac switched between light and dark: the frame follows at once. */
  themed() {
    this.changed();
    for (const tab of this.all()) tab.readTone();
  }

  /** What is saved of this window between launches. */
  snapshot() {
    const kept = this.tabs.filter((t) => !t.local && t.url);
    return {
      bounds: this.win.isDestroyed() ? null : this.win.getNormalBounds(),
      tabs: kept.map((t) => t.url),
      active: Math.max(0, kept.findIndex((t) => t.id === this.activeId)),
      home: Boolean(this.homeTab && this.activeId === this.homeTab.id),
      pinned: this.active()?.pin ?? null,
    };
  }
}

module.exports = { DriveWindow, PLACES, HEAD, SIDE, SIDE_MIN, SIDE_MAX, INSET, first };
