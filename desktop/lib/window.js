// One Marble window: the tab strip across the title bar, and under it the page
// of the tab you are on, exactly as it is on the web (the drive's own sidebar,
// bar and drawer included). Each tab is a WebContentsView of its own, so a
// tab you leave keeps its place, its scroll and its unsaved typing.

const path = require('node:path');
const { BaseWindow, WebContentsView, Menu, nativeTheme } = require('electron');

// The strip's height: the traffic lights sit centred in it.
const STRIP = 40;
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
        win.open(url, { after: this, activate: disposition !== 'background-tab' });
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
      win.changed();
    });
    wc.on('page-favicon-updated', async (_event, icons) => {
      this.icon = await controller.iconData(icons?.[0]);
      win.changed();
    });
    wc.on('did-start-loading', () => {
      this.loading = true;
      win.changed();
    });
    wc.on('did-stop-loading', () => {
      this.loading = false;
      win.changed();
      this.readTone();
    });
    const moved = (_event, to) => {
      if (!to.startsWith('file:')) {
        this.url = to;
        this.failed = null;
      }
      win.changed();
    };
    wc.on('did-navigate', moved);
    wc.on('did-navigate-in-page', moved);
    wc.on('did-fail-load', (_event, code, description, url, isMain) => {
      // -3 is a load the page itself stopped (a redirect, a new navigation).
      if (!isMain || code === -3 || local) return;
      this.failed = description;
      this.loading = false;
      wc.loadFile(path.join(__dirname, '../ui/unreachable.html'), { query: { url, why: description } });
      win.changed();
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
  constructor(controller, { bounds = null, tabs = [], active = 0 } = {}) {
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
      this.active()?.view.webContents.focus();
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
    if (first) this.select(first.id);
    this.layout();
    controller.focused = this;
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

  select(id) {
    const next = this.tabs.find((t) => t.id === id);
    if (!next) return;
    const prev = this.active();
    if (prev && prev !== next) this.win.contentView.removeChildView(prev.view);
    this.activeId = id;
    this.win.contentView.addChildView(next.view);
    this.layout();
    next.view.webContents.focus();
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
    if (this.strip.webContents.isDestroyed()) return;
    const tab = this.active();
    this.win.setTitle(tab ? tab.name : 'Marble');
    const kept = this.controller.offline?.cache;
    this.strip.webContents.send('tabs', {
      dark: nativeTheme.shouldUseDarkColors,
      status: this.controller.status?.() ?? null,
      inset: this.fullScreen ? 12 : 84,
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
    this.controller.saveSoon();
  }

  tabMenu(id) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    const others = this.tabs.filter((t) => t !== tab);
    Menu.buildFromTemplate([
      { label: 'New Tab to the Right', click: () => this.open(this.controller.home(), { after: tab }) },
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
      { label: 'Close Tab', click: () => this.close(tab.id) },
      { label: 'Close Other Tabs', enabled: others.length > 0, click: () => others.forEach((t) => this.close(t.id)) },
    ]).popup({ window: this.win });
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

module.exports = { DriveWindow, STRIP };
