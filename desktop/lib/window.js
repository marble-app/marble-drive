// One Marble window: the tab strip across the title bar, and under it the page
// of the tab you are on, exactly as it is on the web (the drive's own sidebar,
// bar and drawer included). Each tab is a WebContentsView of its own, so a
// tab you leave keeps its place, its scroll and its unsaved typing.

const path = require('node:path');
const { BaseWindow, WebContentsView, Menu, nativeTheme } = require('electron');

// The strip's height: the traffic lights sit centred in it.
const STRIP = 40;
// Where the first tab starts: after the traffic lights, or near the edge in
// full screen, where they are hidden (ui/strip.css --inset).
const INSET = { normal: 84, full: 12 };
const PAPER = { light: '#f3f1ea', dark: '#1e2124' };

let seq = 0;

class Tab {
  constructor(win, { url, local = null }) {
    this.win = win;
    this.id = ++seq;
    this.url = url;
    this.local = local;
    this.title = '';
    this.icon = null;
    this.loading = true;
    this.failed = null;
    this.tone = null;
    // A tab can move to another window (lib/drag.js), so everything below
    // asks for its window when it happens, as this.win, never the one it
    // was opened in.
    const controller = win.controller;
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
        this.win.open(url, { after: this, activate: disposition !== 'background-tab' });
      } else if (/^(https?|mailto):/.test(url)) {
        controller.openExternal(url);
      }
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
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

    if (local) wc.loadFile(path.join(__dirname, `../ui/${local}.html`));
    else wc.loadURL(url);
  }

  /** The colour of the drive's own bar on this page, so the strip's tab for it
   *  reads as part of the same surface. Asked after every load. */
  async readTone() {
    if (this.local) return;
    try {
      this.tone = await this.view.webContents.executeJavaScript(`(() => {
        const bar = document.querySelector('marble-shell')?.shadowRoot?.querySelector('.bar');
        const of = (el) => el && getComputedStyle(el).backgroundColor;
        const shown = bar && getComputedStyle(bar).visibility !== 'hidden' && bar.getBoundingClientRect().height > 0;
        return (shown && of(bar)) || of(document.body) || null;
      })()`, true);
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

  get name() {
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
      this.view.webContents.close();
    } catch {
      // Already gone with its window.
    }
  }
}

class DriveWindow {
  /** `show: false` makes it hidden and leaves the focus where it is: a window
   *  a dragged tab is pulled out into appears under the pointer, and the one
   *  it came from keeps the pointer (lib/drag.js). */
  constructor(controller, { bounds = null, tabs = [], active = 0, show = true } = {}) {
    this.controller = controller;
    this.tabs = [];
    this.activeId = null;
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
      for (const tab of this.tabs) tab.destroy();
      try {
        this.strip.webContents.close();
      } catch {
        // Gone with the window.
      }
      controller.windowClosed(this);
    });

    for (const url of tabs) this.open(url, { activate: false });
    const first = this.tabs[Math.min(Math.max(0, active), this.tabs.length - 1)];
    if (first) this.select(first.id, { focus: show });
    this.layout();
    if (show) {
      controller.focused = this;
      controller.raised?.(this);
    }
  }

  active() {
    return this.tabs.find((t) => t.id === this.activeId) ?? null;
  }

  /** Opens a page in a new tab: after `after`, or at the end. */
  open(url, { after = null, activate = true, local = null } = {}) {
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
  select(id, { focus = true } = {}) {
    const next = this.tabs.find((t) => t.id === id);
    if (!next) return;
    const prev = this.active();
    if (prev && prev !== next) this.win.contentView.removeChildView(prev.view);
    this.activeId = id;
    this.win.contentView.addChildView(next.view);
    this.layout();
    if (focus) next.view.webContents.focus();
    this.changed();
    this.controller.syncMenu?.();
  }

  close(id) {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [tab] = this.tabs.splice(i, 1);
    if (!tab.local && tab.url) this.controller.store.pushClosed(tab.url);
    if (this.activeId === id) {
      this.win.contentView.removeChildView(tab.view);
      this.activeId = null;
      const next = this.tabs[Math.min(i, this.tabs.length - 1)];
      if (next) this.select(next.id);
    }
    tab.destroy();
    if (!this.tabs.length) this.win.close();
    else this.changed();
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
      const next = this.tabs[Math.min(i, this.tabs.length - 1)];
      if (next) this.select(next.id, { focus });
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

  step(by) {
    if (this.tabs.length < 2) return;
    const i = this.tabs.findIndex((t) => t.id === this.activeId);
    this.select(this.tabs[(i + by + this.tabs.length) % this.tabs.length].id);
  }

  selectIndex(n) {
    const tab = n === -1 ? this.tabs.at(-1) : this.tabs[n];
    if (tab) this.select(tab.id);
  }

  layout() {
    const [width, height] = this.win.getContentSize();
    this.strip.setBounds({ x: 0, y: 0, width, height: STRIP });
    const tab = this.active();
    if (tab) tab.view.setBounds({ x: 0, y: STRIP, width, height: Math.max(0, height - STRIP) });
    this.controller.saveSoon();
  }

  /** What the strip draws, sent whenever any of it changes. */
  changed() {
    if (this.strip.webContents.isDestroyed() || this.win.isDestroyed()) return;
    const tab = this.active();
    this.win.setTitle(tab ? tab.name : 'Marble');
    const kept = this.controller.offline?.cache;
    this.strip.webContents.send('tabs', {
      dark: nativeTheme.shouldUseDarkColors,
      status: this.controller.status?.() ?? null,
      inset: this.fullScreen ? INSET.full : INSET.normal,
      full: this.fullScreen,
      tabs: this.tabs.map((t) => ({
        id: t.id,
        title: t.name,
        icon: t.icon,
        loading: t.loading,
        failed: Boolean(t.failed),
        local: t.local ?? null,
        active: t.id === this.activeId,
        tone: t.tone,
        kept: Boolean(kept && t.doc && kept.isKeptDoc(t.doc)),
      })),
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
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return null;
    const c = this.controller;
    const others = this.tabs.filter((t) => t !== tab);
    const right = this.tabs.slice(this.tabs.indexOf(tab) + 1);
    const windows = [...c.windows].filter((w) => w !== this && !w.win.isDestroyed() && w.tabs.length);
    return [
      { label: 'New Tab to the Right', click: () => this.open(c.home(), { after: tab }) },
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
    return { x: b.x, y: b.y, width: b.width, height: STRIP };
  }

  /** A tab held over this strip: the strip makes room for it where it would
   *  land and draws it under the pointer. */
  dragOver(point, drag) {
    if (this.strip.webContents.isDestroyed()) return;
    const b = this.win.getContentBounds();
    const t = drag.tab;
    this.strip.webContents.send('drag:over', {
      x: point.x - b.x,
      grabX: drag.grab.x,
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
    for (const tab of this.tabs) tab.readTone();
  }

  /** What is saved of this window between launches. */
  snapshot() {
    const kept = this.tabs.filter((t) => !t.local && t.url);
    return {
      bounds: this.win.isDestroyed() ? null : this.win.getNormalBounds(),
      tabs: kept.map((t) => t.url),
      active: Math.max(0, kept.findIndex((t) => t.id === this.activeId)),
    };
  }
}

module.exports = { DriveWindow, STRIP, INSET };
