// Between your pages and your PC, on the drive's own address.
//
// Every request a page makes to the drive comes through here
// (session.protocol.handle). While the PC answers, it goes to the PC, and what
// comes back is kept on this Mac (lib/cache.js). When the PC does not answer
// (the Mac is offline, or the PC is asleep, restarting or off its network),
// the page is answered from what was kept: a page you opened, or kept
// offline, opens and reads as it did.
//
// An edit made then is kept here too. The page's runtime posts it as always;
// this records it in the outbox, applies it to the kept copy with the drive's
// own engine (@bdhmin/marble/sync, the code the PC runs), so the page
// reopens as you left it, and answers "not saved yet", so the runtime keeps
// it as well. When the PC answers again the outbox goes to it in order, each
// batch under the id it was made with (the PC applies a batch once, however
// many times it is sent), and every tab showing a kept copy loads the PC's.
//
// WebSockets do not pass through here; a page's live updates go straight to
// the PC, and fall back as they do in a browser when it is away.

const { EventEmitter } = require('node:events');
const { net } = require('electron');
const { Cache } = require('./cache');

const DOWN = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);
const NEVER = [/^\/events/, /^\/sync\//, /^\/gate/, /^\/presence/, /^\/tab\//, /^\/health/, /^\/ops(\?|$)/, /^\/element/, /^\/source/];
const PROBE_EVERY = 20_000;
const REFRESH_EVERY = 15 * 60_000;

let engine = null;
async function loadEngine() {
  if (!engine) {
    const [sync, patcher] = await Promise.all([import('@bdhmin/marble/sync'), import('@bdhmin/marble/patcher')]);
    engine = { applyBatch: sync.applyBatch, openDocument: patcher.openDocument };
  }
  return engine;
}

class Offline extends EventEmitter {
  constructor({ session, origin, dir }) {
    super();
    this.session = session;
    this.origin = origin; // a function: the drive's origin now
    this.cache = new Cache(dir);
    this.online = true;
    this.lastHeard = 0;
    this.probe = null;
    this.flushing = null;
    this.refreshing = null;
    this.fromCache = new Set(); // page keys served from a kept copy since the PC went quiet
    // How long the PC has to answer before a page is answered from this Mac:
    // opening a page, any other read, and a change.
    this.wait = { page: 8000, read: 15000, change: 120000 };
  }

  start() {
    const handle = (request) => this.handle(request);
    this.session.protocol.handle('https', handle);
    this.session.protocol.handle('http', handle);
    this.refreshTimer = setInterval(() => this.online && this.refreshKept(), REFRESH_EVERY);
    setTimeout(() => this.refreshKept(), 5000);
  }

  // ---- the network, with nothing of ours in the way

  fetch(input, init = {}) {
    return this.session.fetch(input, { ...init, bypassCustomProtocolHandlers: true });
  }

  /** Where a redirect points. Electron's fetch, asked not to follow one,
   *  throws instead of answering it, so the redirect is asked about again with
   *  a request that reports it; the page is then sent there as it would be.
   *  It goes with the page's own headers: the drive sends a page load that
   *  asks for HTML on to sign in, and answers anything else with a 401. */
  redirectOf(url, method = 'GET', headers = new Headers()) {
    return new Promise((resolve, reject) => {
      const req = net.request({ url, method, session: this.session, redirect: 'manual', useSessionCookies: true, bypassCustomProtocolHandlers: true });
      for (const [name, value] of headers) {
        try {
          req.setHeader(name, value);
        } catch {
          // One the network sets itself (Host, Content-Length …): it does.
        }
      }
      req.on('redirect', (status, _method, location) => {
        req.abort();
        resolve(new Response(null, { status, headers: { Location: location, 'Cache-Control': 'no-store' } }));
      });
      req.on('response', (res) => {
        res.resume?.();
        reject(new Error(`no redirect (${res.statusCode})`));
      });
      req.on('error', reject);
      req.end();
    });
  }

  isDrive(url) {
    const origin = this.origin();
    if (!origin) return false;
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  }

  // ---- every request

  async handle(request) {
    if (!this.isDrive(request.url)) return this.fetch(request);
    const url = new URL(request.url);
    const key = Cache.keyOf(request.url);
    const keep = request.method === 'GET' && !NEVER.some((re) => re.test(url.pathname + url.search));

    if (request.method === 'POST' && url.pathname === '/ops') return this.ops(request, url);

    // A file named by its contents never changes: the kept one will do.
    if (keep && /^\/blob\/[0-9a-f]{64}/.test(url.pathname)) {
      const hit = this.cache.get(key);
      if (hit) return this.answer(hit);
    }

    const page = url.pathname.startsWith('/a/');
    const timeout = page ? this.wait.page : request.method === 'GET' ? this.wait.read : this.wait.change;
    // The wait is for the PC's answer to begin, and ends when it does. An
    // answer can run on for as long as the page reads it: a live stream (an
    // agent at work, the drive's changes) is one answer that lasts as long as
    // the page is open. A limit on the whole of it cut every stream at the
    // wait, and the page was not told: it went on showing what it had.
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(new DOMException('The PC did not answer in time.', 'TimeoutError')), timeout);
    let res;
    try {
      const [input, init = {}] = await this.forwarded(request);
      res = await this.fetch(input, { ...init, redirect: 'manual', signal: late.signal });
    } catch (error) {
      if (/redirect/i.test(error.message)) {
        this.heard();
        return this.redirectOf(request.url, request.method, request.headers).catch(() => this.fallback(key, keep, error));
      }
      return this.fallback(key, keep, error);
    } finally {
      clearTimeout(timer);
    }
    if (DOWN.has(res.status)) return this.fallback(key, keep, null, res);
    this.heard();
    if (keep && res.status === 200 && !/event-stream/.test(res.headers.get('content-type') ?? '')) {
      const body = Buffer.from(await res.arrayBuffer());
      this.cache.put(key, { status: 200, type: res.headers.get('content-type') ?? '', version: res.headers.get('x-marble-version'), body });
      if (page) this.fromCache.delete(key);
      // The body is decoded already; its old length and encoding no longer describe it.
      const headers = new Headers(res.headers);
      for (const name of ['content-encoding', 'content-length', 'transfer-encoding']) headers.delete(name);
      return new Response(body, { status: res.status, statusText: res.statusText, headers });
    }
    return res;
  }

  /** The PC did not answer: the kept copy, or the failure as it was. */
  fallback(key, keep, error, res = null) {
    this.unheard();
    const hit = keep ? this.cache.get(key) : null;
    if (hit) {
      if (key.startsWith('/a/')) this.fromCache.add(key);
      return this.answer(hit, true);
    }
    if (res) return res;
    return Response.error();
  }

  answer(hit, offline = false) {
    const headers = { 'Content-Type': hit.type || 'application/octet-stream', 'Cache-Control': 'no-store' };
    if (hit.version) headers['X-Marble-Version'] = hit.version;
    if (offline) headers['X-Marble-Kept'] = new Date(hit.at).toISOString();
    return new Response(hit.body, { status: hit.status || 200, headers });
  }

  // ---- edits

  /** A page's request as it goes on to the PC. A change (anything but a read)
   *  carries the drive's origin, as it would from a browser: the PC takes
   *  changes only from its own pages. */
  async forwarded(request) {
    if (request.method === 'GET' || request.method === 'HEAD') return [request];
    const headers = new Headers(request.headers);
    headers.set('Origin', this.origin());
    return [request.url, { method: request.method, headers, body: await request.arrayBuffer() }];
  }

  /** The headers a change goes to the PC with: the page's own, and always the
   *  drive's origin, which is how the PC knows a change comes from one of its
   *  own pages (server/sessions.js, fromOwnPage). */
  changeHeaders(from = null) {
    const headers = new Headers(from ?? undefined);
    headers.set('Content-Type', 'application/json');
    headers.set('Origin', this.origin());
    return headers;
  }

  async ops(request, url) {
    const body = await request.text();
    let res = null;
    try {
      res = await this.fetch(request.url, {
        method: 'POST',
        headers: this.changeHeaders(request.headers),
        body,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      res = null;
    }
    if (res && !DOWN.has(res.status)) {
      this.heard();
      return res;
    }
    this.unheard();
    const batch = url.searchParams.get('batch');
    const doc = url.searchParams.get('app');
    if (batch && doc && !this.cache.hasBatch(batch)) {
      this.cache.queue({ url: url.pathname + url.search, body, doc, batch });
      await this.applyLocally(doc, body, url).catch((error) => console.warn('[marble] kept copy not updated:', error.message));
      this.emit('changed');
    }
    return new Response(JSON.stringify({ error: 'kept on this Mac until your PC answers', kept: true }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Retry-After': '20' },
    });
  }

  /** Your edit, on the kept copy, so the page reopens with it. */
  async applyLocally(doc, body, url) {
    const key = Cache.pageKey(doc);
    const hit = this.cache.get(key);
    if (!hit) return;
    const { applyBatch, openDocument } = await loadEngine();
    const out = applyBatch(openDocument(hit.body.toString('utf8')), JSON.parse(body), {
      client: url.searchParams.get('client') ?? 'mac',
      by: 'person',
      batch: url.searchParams.get('batch'),
    });
    this.cache.put(key, { status: 200, type: hit.type, version: hit.version, body: Buffer.from(out.source, 'utf8') });
  }

  /** Sends the outbox in order. Stops at the first batch the PC can't take now. */
  flush() {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      const origin = this.origin();
      const box = this.cache.index;
      while (box.outbox.length && origin) {
        const item = box.outbox[0];
        let res;
        try {
          res = await this.fetch(origin + item.url, { method: 'POST', headers: this.changeHeaders(), body: item.body, signal: AbortSignal.timeout(20000) });
        } catch {
          this.unheard();
          break;
        }
        if (DOWN.has(res.status) || res.status === 408 || res.status === 429 || res.status === 401) {
          if (DOWN.has(res.status)) this.unheard();
          break;
        }
        box.outbox.shift();
        if (!res.ok) {
          const said = await res.json().catch(() => ({}));
          box.notSent.push({ ...item, reason: said.error || `The drive answered ${res.status}.`, refusedAt: Date.now() });
        }
        this.cache.saveSoon();
        this.emit('changed');
      }
    })().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  retry(batch) {
    const i = this.cache.index.notSent.findIndex((b) => b.batch === batch);
    if (i < 0) return;
    const [item] = this.cache.index.notSent.splice(i, 1);
    delete item.reason;
    this.cache.index.outbox.push(item);
    this.cache.saveSoon();
    this.emit('changed');
    if (this.online) this.flush();
  }

  discard(batch) {
    this.cache.index.notSent = this.cache.index.notSent.filter((b) => b.batch !== batch);
    this.cache.saveSoon();
    this.emit('changed');
  }

  // ---- whether the PC answers

  heard() {
    this.lastHeard = Date.now();
    if (this.online) return;
    this.online = true;
    clearInterval(this.probe);
    this.probe = null;
    this.back();
  }

  unheard() {
    if (!this.online) return;
    this.online = false;
    this.emit('changed');
    clearInterval(this.probe);
    this.probe = setInterval(() => this.check(), PROBE_EVERY);
  }

  /** Asks the PC if it is there: after a wake, a network change, and every
   *  20 seconds while it is quiet. */
  async check() {
    const origin = this.origin();
    if (!origin) return false;
    try {
      const res = await this.fetch(origin + '/health', { signal: AbortSignal.timeout(6000) });
      if (!DOWN.has(res.status)) {
        this.heard();
        return true;
      }
    } catch {
      // Still quiet.
    }
    this.unheard();
    return false;
  }

  /** The PC answers again: edits go first, then the pages shown from kept
   *  copies load the PC's, then kept pages are brought current. */
  async back() {
    this.emit('changed');
    await this.flush();
    const shown = [...this.fromCache];
    this.fromCache.clear();
    this.emit('online', shown);
    this.refreshKept();
  }

  // ---- keeping pages offline

  async keepDoc(docPath, on) {
    this.cache.setKeptDoc(docPath, on);
    this.emit('changed');
    if (on) await this.refreshKept([docPath]);
  }

  async keepFolder(folder, on) {
    const docs = on ? await this.docsIn(folder) : [];
    this.cache.setKeptFolder(folder, on, docs);
    this.emit('changed');
    if (on) await this.refreshKept(docs);
  }

  /** Every page in a folder and the folders inside it, from the PC. */
  async docsIn(folder, out = [], depth = 0) {
    if (depth > 12 || out.length > 2000) return out;
    const tree = await this.tree(folder);
    for (const item of tree?.children ?? []) {
      if (item.kind === 'doc') out.push(item.path.replace(/\.mrbl$/, ''));
      else if (item.kind === 'folder') await this.docsIn(item.path, out, depth + 1);
    }
    return out;
  }

  async tree(folder) {
    const origin = this.origin();
    const res = await this.fetch(`${origin}/docs?tree=1&files=0&folder=${encodeURIComponent(folder)}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`The drive answered ${res.status}.`);
    return res.json();
  }

  /** Brings kept pages current, and the scripts and pictures they need. */
  refreshKept(only = null) {
    if (this.refreshing && !only) return this.refreshing;
    const run = (async () => {
      const origin = this.origin();
      if (!origin) return;
      if (!only) {
        for (const folder of this.cache.index.keptFolders) {
          try {
            this.cache.index.folderDocs[folder] = await this.docsIn(folder);
          } catch {
            // The folder's list stays as it was.
          }
        }
        this.cache.markKept();
      }
      for (const doc of only ?? this.cache.keptDocs()) {
        try {
          await this.keepPage(origin, doc);
        } catch {
          this.unheard();
          break;
        }
      }
      if (!only) this.cache.index.refreshedAt = Date.now();
      this.cache.saveSoon();
      this.emit('changed');
    })();
    if (!only) this.refreshing = run.finally(() => (this.refreshing = null));
    return run;
  }

  async keepPage(origin, doc) {
    const url = `${origin}/a/${doc.split('/').map(encodeURIComponent).join('/')}`;
    // Read as a preview, so the drive does not count it as the page opened.
    const res = await this.fetch(url, { headers: { Accept: 'text/html', 'Sec-Fetch-Dest': 'empty' }, signal: AbortSignal.timeout(20000) });
    if (DOWN.has(res.status)) throw new Error('down');
    if (!res.ok) return;
    this.heard();
    const html = Buffer.from(await res.arrayBuffer());
    const key = Cache.pageKey(doc);
    // An edit still waiting for the PC stays on the kept copy.
    if (this.cache.index.outbox.some((b) => b.doc === doc)) return;
    this.cache.put(key, { status: 200, type: res.headers.get('content-type') ?? 'text/html; charset=utf-8', version: res.headers.get('x-marble-version'), body: html });
    for (const asset of assetsIn(html.toString('utf8'))) {
      const assetKey = Cache.keyOf(origin + asset);
      if (!this.cache.has(assetKey) || !/^\/(runtime|blob)\//.test(asset)) {
        try {
          const a = await this.fetch(origin + asset, { signal: AbortSignal.timeout(20000) });
          if (a.ok) this.cache.put(assetKey, { status: 200, type: a.headers.get('content-type') ?? '', body: Buffer.from(await a.arrayBuffer()) });
        } catch {
          continue;
        }
      }
      this.cache.keepAsset(assetKey);
    }
  }

  // ---- what the Offline page and the strip show

  state() {
    const box = this.cache.index;
    const entries = box.entries;
    const pages = (docs) =>
      docs.map((doc) => {
        const e = entries[Cache.pageKey(doc)];
        return { path: doc, title: e?.title ?? null, bytes: e?.bytes ?? 0, at: e?.at ?? 0, ready: Boolean(e) };
      });
    return {
      online: this.online,
      lastHeard: this.lastHeard,
      origin: this.origin(),
      keptDocs: pages(box.keptDocs),
      keptFolders: box.keptFolders.map((f) => ({ path: f, docs: pages(box.folderDocs[f] ?? []) })),
      waiting: box.outbox.map(({ doc, batch, at }) => ({ doc, batch, at, title: entries[Cache.pageKey(doc)]?.title ?? null })),
      notSent: box.notSent.map(({ doc, batch, at, reason }) => ({ doc, batch, at, reason, title: entries[Cache.pageKey(doc)]?.title ?? null })),
      sizes: this.cache.sizes(),
      refreshedAt: box.refreshedAt,
    };
  }
}

/** The drive's own files a page names: its runtime, pictures and files. */
function assetsIn(html) {
  const found = new Set();
  const re = /(?:src|href)=["'](\/(?:runtime\/[^"'?#]+(?:\?v=[\w-]+)?|blob\/[0-9a-f]{64}[^"']*|drive\/file\?path=[^"']+))["']/g;
  let m;
  while ((m = re.exec(html))) found.add(m[1].replace(/&amp;/g, '&'));
  const css = /url\(\s*["']?(\/(?:blob\/[0-9a-f]{64}|drive\/file\?path=[^"')]+))["']?\s*\)/g;
  while ((m = css.exec(html))) found.add(m[1].replace(/&amp;/g, '&'));
  return [...found];
}

module.exports = { Offline, assetsIn };
