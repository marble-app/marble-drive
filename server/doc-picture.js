// A picture of a document: what its page looks like, small, for a map of the
// drive that shows hundreds of them. Until now a map mounted the pages
// themselves, scaled down, and four or five of those are several megabytes of
// markup to lay out before the map settles.
//
// A headless Chromium draws the top of the page at a desktop width, with its
// scripts off and no way out to the network: only the document and the blobs
// it holds are handed to it. One page at a time, and one browser kept for a
// little while, since maps ask for several in a row.
//
// Documents change all day while agents write in them, so a picture that is a
// little old is served at once and drawn again behind it, no more than once
// in `freshMs`. No Chromium, or a machine short of memory, and there is no
// picture: the page that asked draws something else.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { loadChromium } from './agent/browser.js';

const VIEW = { width: 1200, height: 800 };
const WIDE = 640;
const ORIGIN = 'http://document.invalid';

export function createDocPictures({
  dir, read, blob, chromium = null, busy = () => false, log = null,
  freshMs = 10 * 60 * 1000, idleMs = 20 * 1000, most = 80, now = Date.now,
} = {}) {
  // Document path → { file, stamp, at }: its picture, the version it is of,
  // and when it was drawn. Read from the folder's names once.
  let known = null;
  const keyOf = (doc) => crypto.createHash('sha1').update(doc).digest('hex');
  const stampOf = (info) => `${Math.round(info.modified).toString(36)}-${info.bytes.toString(36)}`;
  async function load() {
    known = new Map();
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      const found = /^([0-9a-f]{40})\.([0-9a-z]+-[0-9a-z]+)\.jpg$/.exec(name);
      if (!found) continue;
      const info = await fsp.stat(path.join(dir, name)).catch(() => null);
      if (info) known.set(found[1], { file: path.join(dir, name), stamp: found[2], at: info.mtimeMs });
    }
  }
  let loading = null;

  let browser = null;
  let closing = null;
  async function engine() {
    clearTimeout(closing);
    if (!browser?.isConnected?.()) browser = await (chromium ?? await loadChromium()).launch();
    return browser;
  }
  async function close() {
    clearTimeout(closing);
    const was = browser;
    browser = null;
    await was?.close().catch(() => {});
  }

  async function take(doc) {
    if (busy()) return null;
    const source = await read(doc);
    if (source === null) return null;
    const context = await (await engine()).newContext({ viewport: VIEW, deviceScaleFactor: WIDE / VIEW.width, colorScheme: 'light', javaScriptEnabled: false });
    try {
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== ORIGIN) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: source });
        const hash = /^\/blob\/([\w.-]+)$/.exec(url.pathname)?.[1];
        const held = hash ? await blob(hash).catch(() => null) : null;
        return held ? route.fulfill({ contentType: held.type, body: held.data }) : route.abort();
      });
      const page = await context.newPage();
      await page.goto(`${ORIGIN}/`, { waitUntil: 'load', timeout: 15_000 });
      return await page.screenshot({ type: 'jpeg', quality: 80, animations: 'disabled', timeout: 10_000 });
    } finally {
      await context.close().catch(() => {});
      clearTimeout(closing);
      closing = setTimeout(close, idleMs);
      closing.unref?.();
    }
  }

  const waiting = new Map();
  let last = Promise.resolve();
  function draw(doc, info) {
    const key = keyOf(doc);
    if (waiting.has(key)) return waiting.get(key);
    if (waiting.size >= most) return Promise.resolve(null);
    const run = last.then(async () => {
      const bytes = await take(doc);
      if (!bytes) return null;
      const stamp = stampOf(info);
      const file = path.join(dir, `${key}.${stamp}.jpg`);
      await fsp.mkdir(dir, { recursive: true });
      const part = `${file}.${process.pid}.part`;
      await fsp.writeFile(part, bytes);
      await fsp.rename(part, file);
      const old = known.get(key);
      known.set(key, { file, stamp, at: now() });
      if (old && old.file !== file) await fsp.rm(old.file, { force: true });
      return file;
    }).catch((err) => { log?.error?.(`[drive] no picture of "${doc}": ${err.message.split('\n')[0]}`); return null; }).finally(() => waiting.delete(key));
    waiting.set(key, run);
    last = run;
    return run;
  }

  /** Where the picture of `doc` is, or null. `info` is its `{modified, bytes}`. */
  async function get(doc, info) {
    if (!known) await (loading ??= load());
    const have = known.get(keyOf(doc));
    if (!have) return draw(doc, info);
    if (have.stamp !== stampOf(info) && now() - have.at > freshMs) draw(doc, info);
    return have.file;
  }

  return { get, close };
}
