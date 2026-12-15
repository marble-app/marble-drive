// One Marble window: the frame (runtime/frame.js, in ui/strip.html) across
// the title bar or down the side, and beside it the page of the tab you are
// on, exactly as it is on the web (the drive's own sidebar, bar and drawer
// included). Each tab is a WebContentsView of its own, so a tab you leave
// keeps its place, its scroll and its unsaved typing.
//
// Home is the first tab, pinned (Marble around Home, stage 3): the drive's
// launcher, which it never closes. It is kept apart from `tabs`, the ones you
// opened, so moving, dragging and saving tabs never touch it. Its page loads
// the first time it is shown, so a window made by pulling a tab out of
// another doesn't load a Home nobody looked at.

const path = require('node:path');
const { BaseWindow, WebContentsView, Menu, nativeTheme } = require('electron');
const { grouped } = require('./groups');

// The strip's height: the traffic lights sit centred in it.
const STRIP = 40;
// The column's width, with the tabs down the side, until it is dragged to
// another (frame.css .resize): wide enough that most titles take one line.
const SIDE = 272;
const SIDE_MIN = 208;
const SIDE_MAX = 440;
// Where the frame starts: after the traffic lights, or near the edge in full
// screen, where they are hidden (frame.css --inset).
const INSET = { normal: 84, full: 12 };
// Where the first tab you opened sits in a new window's frame, past the
// buttons (82 wide, then 6) and Home (40, then 2) (frame.css): along the strip
// on top, where a tab stands 33 of its 40; down the column on the side, past
// the buttons' row (40, then 4), Home's (32, then 9) and its group's name (28).
// A tab pulled out into a window of its own is placed by it, so it sits under
// the pointer.
const FIRST = { top: { x: INSET.normal + 110 + 6 + 40 + 40 + 2, y: STRIP - 33 }, side: { x: 8, y: 40 + 4 + 32 + 2 + 32 + 9 + 28 } };
const PAPER = { light: '#f3f1ea', dark: '#1e2124' };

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
  constructor(win, { url, local = null, home = false, agents = false, defer = false }) {
    this.win = win;
    this.id = ++seq;
    this.url = url;
    this.local = local;
    this.home = home;
    // Agents, pinned beside Home: the drive's page of chats at work.
    this.agents = agents;
    this.title = '';
    this.icon = null;
    this.loading = !defer;
    this.failed = null;
    this.tone = null;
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
      // Home stays Home, and Agents Agents: a link from either to another
      // page opens in a tab of its own, and the pinned tab keeps its place.
      if (this.pinned && controller.isDrive(url) && !(this.home ? controller.isHome(url) : controller.isAgents(url))) {
        event.preventDefault();
        this.win.open(url);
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
    wc.on('did-navigate', moved);
    wc.on('did-navigate-in-page', moved);
    wc.on('did-fail-load', (_event, code, description, url, isMain) => {
      // -3 is a load the page itself stopped (a redirect, a new navigation).
      if (!isMain || code === -3 || local) return;
      this.failed = description;
      this.loading = false;
      wc.loadFile(path.join(__dirname, '../ui/unreachable.html'), { query: { url, why: description } });
      this.win.changed();
    });
    wc.on('render-process-gone', () => wc.reload());
    wc.on('context-menu', (_event, params) => controller.pageMenu(this, params));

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
        return { tone: (shown && of(bar)) || of(document.body) || of(document.documentElement) || null, look };
      })()`, true);
      this.tone = read?.tone ?? null;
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

  /** Home or Agents: pinned first, never closed or moved. */
  get pinned() {
    return this.home || this.agents;
  }

  /** The project group this tab sits in (lib/groups.js). */
  get group() {
    return this.win.controller.groupOf?.(this) ?? { key: '', name: 'This drive', color: null };
  }

  get name() {
    if (this.home) return 'Home';
    if (this.agents) return 'Agents';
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
    // Tabs down the side or along the top, as this Mac keeps it when the
    // window is made; from then on only its own crossfade turns it (side).
    this.sided = Boolean(controller.tabsOnSide?.());
    this.tabs = [];
    this.homeTab = null;
    this.agentsTab = null;
    // The tabs in the order the frame draws them now, a folded group counted
    // once as the tab it would open: ⌘3 to ⌘9 go by it.
    this.drawn = null;
    this.activeId = null;
    // The tabs in the order they were last looked at, most recent last:
    // closing the open tab goes back to the one you were on before it.
    this.recent = [];
    this.fullScreen = false;
    const dark = nativeTheme.shouldUseDarkColors;
    this.win = new BaseWindow({
      ...(bounds ?? { width: 1280, height: 820 }),
      minWidth: 560,
      minHeight: 400,
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 13 },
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

    this.win.on('resize', () => this.layout());
    this.win.on('focus', () => {
      controller.focused = this;
      controller.raised?.(this);
      // A window brought forward by a dropped tab focuses that tab itself.
      if (!controller.drag) this.active()?.view.webContents.focus();
    });
    this.win.on('enter-full-screen', () => {
      this.fullScreen = true;
      this.changed();
    });
    this.win.on('leave-full-screen', () => {
      this.fullScreen = false;
      this.changed();
    });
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

    this.makeHome();
    this.makeAgents();
    for (const url of tabs) this.open(url, { activate: false });
    const pin = pinned === 'agents' ? this.agentsTab : null;
    const first = pin ?? (home || pinned === 'home' || !this.tabs.length ? this.homeTab : this.tabs[Math.min(Math.max(0, active), this.tabs.length - 1)]);
    if (first) this.select(first.id, { focus: show });
    this.layout();
    if (show) {
      controller.focused = this;
      controller.raised?.(this);
    }
  }

  /** Home, while the drive is known: a drive's launcher, which this window
   *  never closes. None on the first launch, before a drive is chosen. */
  makeHome() {
    const url = this.controller.launcher?.();
    if (this.homeTab || !url) return this.homeTab;
    this.homeTab = new Tab(this, { url, home: true, defer: true });
    return this.homeTab;
  }

  /** Agents, pinned beside Home while the drive is known: its page of
   *  chats, loaded the first time it is shown. */
  makeAgents() {
    const url = this.controller.agentsPage?.();
    if (this.agentsTab || !url) return this.agentsTab;
    this.agentsTab = new Tab(this, { url, agents: true, defer: true });
    return this.agentsTab;
  }

  /** The drive changed: Home opens the new one's launcher. */
  resetHome() {
    const url = this.controller.launcher?.();
    const was = this.homeTab;
    if (was && was.url === url) return;
    const showing = was && this.activeId === was.id;
    if (was) {
      if (showing) this.win.contentView.removeChildView(was.view);
      was.destroy();
      this.homeTab = null;
      if (showing) this.activeId = null;
    }
    this.makeHome();
    const agentsWas = this.agentsTab;
    if (agentsWas && agentsWas.url !== this.controller.agentsPage?.()) {
      const on = this.activeId === agentsWas.id;
      if (on) this.win.contentView.removeChildView(agentsWas.view);
      agentsWas.destroy();
      this.agentsTab = null;
      if (on) this.activeId = null;
    }
    this.makeAgents();
    if (showing && this.homeTab) this.select(this.homeTab.id);
    else if (!this.activeId && this.homeTab) this.select(this.homeTab.id);
    else this.changed();
  }

  /** Home, Agents and then every tab, in the host's order. */
  all() {
    return [this.homeTab, this.agentsTab, ...this.tabs].filter(Boolean);
  }

  /** Home, Agents and then the tabs as the frame draws them: what ⌘1 to ⌘9
   *  and the next and previous tab go by. */
  shown() {
    const pins = [this.homeTab, this.agentsTab].filter(Boolean);
    const drawn = (this.drawn ?? []).map((id) => this.tabs.find((t) => t.id === id)).filter(Boolean);
    return [...pins, ...(drawn.length ? drawn : this.tabs)];
  }

  tab(id) {
    return this.all().find((t) => t.id === id) ?? null;
  }

  active() {
    return this.tab(this.activeId);
  }

  /** Opens a page in a new tab: after `after`, or at the end. Home's page
   *  and Agents' open their pinned tabs instead. */
  open(url, { after = null, activate = true, local = null } = {}) {
    const pin = local ? null : this.controller.isHome?.(url) ? this.makeHome() : this.controller.isAgents?.(url) ? this.makeAgents() : null;
    if (pin) {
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
    // Home and Agents never close; asked to, with nothing else open, their
    // window does.
    if ((this.homeTab && id === this.homeTab.id) || (this.agentsTab && id === this.agentsTab.id)) {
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
      // Back to the tab you were on before this one, as a page's Back would;
      // past Home, which is where you started the chat you are closing.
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
    const home = this.makeHome();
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

  /** The next or previous tab as the frame draws them, Home and Agents
   *  among them. The open tab may be folded in a group; then it counts from
   *  its group's place. */
  step(by) {
    const all = this.shown();
    if (all.length < 2) return;
    let i = all.findIndex((t) => t.id === this.activeId);
    if (i < 0) i = Math.max(0, all.findIndex((t) => t.group?.key === this.active()?.group?.key));
    this.select(all[(i + by + all.length) % all.length].id);
  }

  /** ⌘1 to ⌘9: Home is the first, Agents the second, then the tabs as they
   *  are drawn, a folded group as the tab it opens; -1 is the last. */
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

  /** Down the side or along the top. A window turns when its crossfade
   *  reaches the turn (main.js setTabsOnSide sets `sided`), not when the
   *  choice is made: a page that changes while the window is being
   *  photographed must not draw the column inside the strip. */
  get side() {
    return this.sided;
  }

  /** The column's width, with the tabs down the side. */
  get sideWidth() {
    const w = Number(this.controller.sideWidth?.()) || SIDE;
    const [width] = this.win.isDestroyed() ? [w * 3] : this.win.getContentSize();
    // The page keeps at least half the window.
    return Math.round(Math.max(SIDE_MIN, Math.min(w, SIDE_MAX, width / 2)));
  }

  layout() {
    const [width, height] = this.win.getContentSize();
    const tab = this.active();
    if (this.side) {
      const side = this.sideWidth;
      this.strip.setBounds({ x: 0, y: 0, width: side, height });
      if (tab) tab.view.setBounds({ x: side, y: 0, width: Math.max(0, width - side), height });
    } else {
      this.strip.setBounds({ x: 0, y: 0, width, height: STRIP });
      if (tab) tab.view.setBounds({ x: 0, y: STRIP, width, height: Math.max(0, height - STRIP) });
    }
    this.controller.saveSoon();
  }

  /** What the strip draws, sent whenever any of it changes. */
  changed() {
    // A page's icon or title can arrive after its window has closed.
    if (!this.strip?.webContents || this.strip.webContents.isDestroyed() || this.win.isDestroyed()) return;
    const tab = this.active();
    this.win.setTitle(tab ? tab.name : 'Marble');
    const kept = this.controller.offline?.cache;
    const agents = this.controller.agents;
    const history = tab?.view.webContents.navigationHistory;
    const home = this.homeTab;
    // Each project's tabs together (lib/groups.js), so the frame draws them
    // as one group and ⌘1 to ⌘9 and ⌃Tab go through them in that order.
    const groups = new Map(this.tabs.map((t) => [t, t.group]));
    this.tabs = grouped(this.tabs, (t) => groups.get(t).key);
    this.strip.webContents.send('tabs', {
      dark: nativeTheme.shouldUseDarkColors,
      status: this.controller.status?.() ?? null,
      inset: this.fullScreen ? INSET.full : INSET.normal,
      full: this.fullScreen,
      side: this.side,
      sideWidth: this.side ? this.sideWidth : null,
      closed: (this.controller.store?.recentClosed?.(8) ?? []).map((c) => ({ ...c, when: c.closedAt ? when(c.closedAt) : '' })),
      nav: {
        back: Boolean(history?.canGoBack()),
        forward: Boolean(history?.canGoForward()),
        reload: Boolean(tab && !tab.local),
      },
      home: home ? { id: home.id, active: home.id === this.activeId, tone: home.tone, loading: home.loading, waiting: 0 } : null,
      // Agents says what the chats open in no tab are doing: how many wait
      // on you, else whether any is at work.
      agents: this.agentsTab
        ? {
            id: this.agentsTab.id,
            active: this.agentsTab.id === this.activeId,
            tone: this.agentsTab.tone,
            loading: this.agentsTab.loading,
            ...(agents ? agents.elsewhere(this.controller.openDocs()) : { waiting: 0, working: 0, asking: [] }),
          }
        : null,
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
          tone: t.tone,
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
    const pinnedTab = [this.homeTab, this.agentsTab].find((t) => t && t.id === id);
    if (pinnedTab) {
      const home = pinnedTab;
      return [
        { label: 'Reload', click: () => (home.pending ? this.select(home.id) : home.view.webContents.reload()) },
        { type: 'separator' },
        ...this.frameMenuItems(),
      ];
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
      { label: 'Close Tabs to the Right', enabled: right.length > 0, click: () => right.forEach((t) => this.close(t.id)) },
    ];
  }

  /** A group's tabs, by their whole names, and what can be done to all of
   *  them: what pressing a group's name in the frame opens. */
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

  /** Every tab in its group, then the ones closed lately: what the frame's
   *  Tabs button opens, along the top, where the tabs of a folded group and
   *  any that didn't fit aren't drawn. */
  allMenuItems() {
    const items = [];
    if (this.homeTab) items.push({ label: 'Home', type: 'checkbox', checked: this.homeTab.id === this.activeId, click: () => this.select(this.homeTab.id) });
    if (this.agentsTab) items.push({ label: 'Agents', type: 'checkbox', checked: this.agentsTab.id === this.activeId, click: () => this.select(this.agentsTab.id) });
    let last = null;
    for (const t of this.tabs) {
      const g = t.group;
      if (g.key !== last) {
        items.push({ type: 'separator' }, { label: g.name, enabled: false });
        last = g.key;
      }
      items.push(this.tabItem(t));
    }
    const closed = this.controller.store?.recentClosed?.(20) ?? [];
    if (closed.length) {
      items.push({ type: 'separator' }, {
        label: 'Recently Closed',
        submenu: closed.map((c) => {
          const name = c.title || c.url;
          const said = c.closedAt ? `Closed ${when(c.closedAt)}` : null;
          return { label: said && !SUBLABELS ? `${name} — ${said.toLowerCase()}` : name, ...(said && SUBLABELS ? { sublabel: said } : {}), click: () => this.controller.reopenClosed(c.at) };
        }),
      });
    }
    return items;
  }

  allMenu() {
    Menu.buildFromTemplate(this.allMenuItems()).popup({ window: this.win });
  }

  /** What a right-click on the frame itself offers. */
  frameMenuItems() {
    const c = this.controller;
    return [{ label: 'Tabs on the Side', type: 'checkbox', checked: this.side, click: (item) => c.setTabsOnSide(item.checked) }];
  }

  frameMenu() {
    Menu.buildFromTemplate(this.frameMenuItems()).popup({ window: this.win });
  }

  /** How a menu names this window: its open tab, and how many more it holds. */
  label() {
    const open = this.active() ?? this.tabs[0];
    const more = this.tabs.length - 1;
    const name = open ? open.name : 'Marble';
    return more > 0 ? `${name} and ${more} more` : name;
  }

  // ---- a tab dragged from another window (lib/drag.js)

  /** Where this window's strip is on the screen, in screen points. */
  stripBounds() {
    const b = this.win.getContentBounds();
    return this.side ? { x: b.x, y: b.y, width: this.sideWidth, height: b.height, side: true } : { x: b.x, y: b.y, width: b.width, height: STRIP, side: false };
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
    const dark = nativeTheme.shouldUseDarkColors;
    this.win.setBackgroundColor(dark ? PAPER.dark : PAPER.light);
    this.strip.setBackgroundColor(dark ? PAPER.dark : PAPER.light);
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
      pinned: this.agentsTab && this.activeId === this.agentsTab.id ? 'agents' : this.homeTab && this.activeId === this.homeTab.id ? 'home' : null,
    };
  }
}

module.exports = { DriveWindow, STRIP, SIDE, SIDE_MIN, SIDE_MAX, INSET, FIRST };
