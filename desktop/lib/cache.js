// What this Mac keeps of the drive, on its own disk, in the app's folder in
// Library (left out of Time Machine: the PC has the drive).
//
// Two kinds of copy, both of exactly what the drive served:
//   cached  what you opened lately. Kept so it opens and reads with no
//           connection, and thrown away oldest first past a size.
//   kept    what you chose to keep offline: pages, and every page in a folder
//           you chose. Never thrown away to make room; brought current while
//           the PC answers; removed only when you say so.
//
// Beside them, the outbox: edits made to a page while the PC could not be
// reached, in the order they were made, until the PC has them.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const LIMIT = 2 * 1024 ** 3; // the cache's size, kept copies apart
const ENTRY_MAX = 25 * 1024 ** 2;

class Cache {
  constructor(dir) {
    this.dir = dir;
    this.files = path.join(dir, 'files');
    this.indexFile = path.join(dir, 'index.json');
    fs.mkdirSync(this.files, { recursive: true });
    this.index = { entries: {}, keptDocs: [], keptFolders: [], folderDocs: {}, outbox: [], notSent: [], refreshedAt: 0 };
    try {
      this.index = { ...this.index, ...JSON.parse(fs.readFileSync(this.indexFile, 'utf8')) };
    } catch {
      // A first launch: nothing kept yet.
    }
    this.timer = null;
    if (process.platform === 'darwin') {
      // Time Machine leaves this folder out; the PC already has the drive.
      execFile('tmutil', ['addexclusion', dir], () => {});
    }
  }

  // ---- keys

  /** The key for a URL on the drive: its path, decoded, and its query. */
  static keyOf(url) {
    const u = new URL(url);
    let p = u.pathname;
    try {
      p = decodeURIComponent(p);
    } catch {
      // A path that does not decode is its own key.
    }
    return p + u.search;
  }

  static pageKey(docPath) {
    return `/a/${docPath}`;
  }

  static docOf(key) {
    return key.startsWith('/a/') && !key.includes('?') ? key.slice(3) : null;
  }

  fileOf(key) {
    return path.join(this.files, crypto.createHash('sha256').update(key).digest('hex').slice(0, 40));
  }

  // ---- entries

  get(key) {
    const entry = this.index.entries[key];
    if (!entry) return null;
    try {
      const body = fs.readFileSync(this.fileOf(key));
      entry.used = Date.now();
      this.saveSoon();
      return { ...entry, body };
    } catch {
      delete this.index.entries[key];
      return null;
    }
  }

  has(key) {
    return Boolean(this.index.entries[key]);
  }

  put(key, { status = 200, type = '', version = null, body }) {
    if (body.length > ENTRY_MAX) return;
    const tmp = this.fileOf(key) + '.tmp';
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, this.fileOf(key));
    const old = this.index.entries[key];
    // A page's own title, for the Offline tab to call it by.
    const title = Cache.docOf(key) ? (/<title[^>]*>([^<]*)<\/title>/i.exec(body.subarray(0, 64 * 1024).toString('utf8'))?.[1] ?? '').trim() || null : null;
    this.index.entries[key] = { status, type, version, title, bytes: body.length, at: Date.now(), used: Date.now(), kept: Boolean(old?.kept) || this.isKept(key) };
    this.saveSoon();
    this.trim();
  }

  drop(key) {
    delete this.index.entries[key];
    fs.rm(this.fileOf(key), { force: true }, () => {});
    this.saveSoon();
  }

  /** Throws away the oldest-used cached copies past the limit; kept ones stay. */
  trim() {
    const loose = Object.entries(this.index.entries).filter(([, e]) => !e.kept);
    let total = loose.reduce((n, [, e]) => n + e.bytes, 0);
    if (total <= LIMIT) return;
    loose.sort((a, b) => a[1].used - b[1].used);
    for (const [key, e] of loose) {
      if (total <= LIMIT * 0.9) break;
      this.drop(key);
      total -= e.bytes;
    }
  }

  emptyCache() {
    for (const [key, e] of Object.entries(this.index.entries)) if (!e.kept) this.drop(key);
  }

  sizes() {
    let cached = 0;
    let kept = 0;
    for (const e of Object.values(this.index.entries)) e.kept ? (kept += e.bytes) : (cached += e.bytes);
    return { cached, kept, limit: LIMIT };
  }

  // ---- what is kept offline

  /** Every page kept offline: chosen one by one, or inside a chosen folder. */
  keptDocs() {
    const docs = new Set(this.index.keptDocs);
    for (const folder of this.index.keptFolders) for (const d of this.index.folderDocs[folder] ?? []) docs.add(d);
    return [...docs];
  }

  isKeptDoc(docPath) {
    return this.keptDocs().includes(docPath);
  }

  isKept(key) {
    const doc = Cache.docOf(key);
    if (doc) return this.isKeptDoc(doc);
    return Boolean(this.index.entries[key]?.kept);
  }

  setKeptDoc(docPath, on) {
    const list = new Set(this.index.keptDocs);
    on ? list.add(docPath) : list.delete(docPath);
    this.index.keptDocs = [...list].sort();
    this.markKept();
  }

  setKeptFolder(folder, on, docs = []) {
    const list = new Set(this.index.keptFolders);
    on ? list.add(folder) : list.delete(folder);
    this.index.keptFolders = [...list].sort();
    if (on) this.index.folderDocs[folder] = docs;
    else delete this.index.folderDocs[folder];
    this.markKept();
  }

  /** A kept page's own files (scripts, pictures) are kept with it. */
  keepAsset(key) {
    if (this.index.entries[key]) {
      this.index.entries[key].kept = true;
      this.saveSoon();
    }
  }

  /** After the lists change: pages follow them; a page no longer kept, and
   *  the files only it needed, go back to being cached. */
  markKept() {
    const docs = new Set(this.keptDocs());
    for (const [key, e] of Object.entries(this.index.entries)) {
      const doc = Cache.docOf(key);
      if (doc) e.kept = docs.has(doc);
      else if (e.kept && !docs.size) e.kept = false;
    }
    this.saveSoon();
  }

  // ---- the outbox

  hasBatch(id) {
    return this.index.outbox.some((b) => b.batch === id) || this.index.notSent.some((b) => b.batch === id);
  }

  queue(entry) {
    this.index.outbox.push({ ...entry, at: Date.now() });
    this.saveSoon();
  }

  // ---- saving

  saveSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 250);
  }

  saveNow() {
    clearTimeout(this.timer);
    try {
      const tmp = this.indexFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.index));
      fs.renameSync(tmp, this.indexFile);
    } catch (error) {
      console.error('[marble] could not save the offline index:', error.message);
    }
  }
}

module.exports = { Cache };
