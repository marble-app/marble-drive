// What the app remembers between launches, in its own folder in Library:
// which drive it opens, the key it signs in with (encrypted with the
// Keychain through safeStorage), and the windows and tabs that were open.
// Nothing of the drive itself is kept here.

const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');

class Store {
  constructor(dir = app.getPath('userData')) {
    this.file = path.join(dir, 'marble.json');
    this.data = { drive: null, key: null, windows: [], closed: [] };
    try {
      this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch {
      // A first launch, or a file that could not be read: start clean.
    }
    this.keepOld();
    this.timer = null;
  }

  /** The first launch of 0.4 on a Mac that had an earlier one: what that one
   *  saved is kept beside this as marble-before-0.4.json, so going back to it
   *  brings its windows and tabs back. Once; never written over. */
  keepOld() {
    if (this.data.layout === 'sidebar') return;
    this.data.layout = 'sidebar';
    if (!fs.existsSync(this.file)) return;
    try {
      fs.copyFileSync(this.file, path.join(path.dirname(this.file), 'marble-before-0.4.json'), fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') console.error('[marble] could not keep the earlier app state:', error.message);
    }
  }

  get drive() {
    return this.data.drive;
  }

  setDrive(origin) {
    if (origin !== this.data.drive) this.data.key = null;
    this.data.drive = origin;
    this.saveSoon();
  }

  /** The app key a passkey sign-in gave this Mac, or null. */
  key() {
    const stored = this.data.key;
    if (!stored) return null;
    try {
      if (stored.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
      return stored.startsWith('raw:') ? stored.slice(4) : null;
    } catch {
      return null;
    }
  }

  setKey(key) {
    if (!key) this.data.key = null;
    else if (safeStorage.isEncryptionAvailable()) this.data.key = 'enc:' + safeStorage.encryptString(key).toString('base64');
    // Only where the system offers no keychain (a test machine); never on a Mac.
    else this.data.key = 'raw:' + key;
    this.saveSoon();
  }

  get windows() {
    return this.data.windows ?? [];
  }

  setWindows(windows) {
    this.data.windows = windows;
    this.saveSoon();
  }

  /** Tabs closed lately, newest last, for Reopen Closed Tab and the
   *  frame's Recently closed: each its address and the name it had. */
  pushClosed(tab) {
    const item = typeof tab === 'string' ? { url: tab, title: '', closedAt: Date.now() } : { url: tab.url, title: tab.title ?? '', closedAt: Date.now() };
    // A page closed twice is listed once, where it was closed last.
    const kept = (this.data.closed ?? []).filter((c) => (typeof c === 'string' ? c : c?.url) !== item.url);
    this.data.closed = [...kept, item].slice(-20);
    this.saveSoon();
  }

  /** The `n` closed last, newest first; `at` says which to reopen. */
  recentClosed(n = 5) {
    const all = this.data.closed ?? [];
    const out = [];
    for (let i = all.length - 1; i >= 0 && out.length < n; i -= 1) {
      const c = all[i];
      const url = typeof c === 'string' ? c : c?.url;
      if (url) out.push({ at: i, url, title: (typeof c === 'string' ? '' : c.title) || '', closedAt: (typeof c === 'string' ? null : c.closedAt) ?? null });
    }
    return out;
  }

  /** Takes one closed tab off the list (the newest if `at` isn't said) and
   *  gives its address. */
  popClosed(at = null) {
    const all = this.data.closed ?? [];
    const i = at == null ? all.length - 1 : Number(at);
    if (!Number.isInteger(i) || i < 0 || i >= all.length) return null;
    const [c] = all.splice(i, 1);
    this.data.closed = all;
    this.saveSoon();
    return typeof c === 'string' ? c : c?.url ?? null;
  }

  saveSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 300);
  }

  saveNow() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (error) {
      console.error('[marble] could not save the app state:', error.message);
    }
  }
}

module.exports = { Store };
