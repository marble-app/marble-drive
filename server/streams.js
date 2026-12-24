// Which live streams this host keeps open.
//
// On a Fly Sprite an open connection is activity, so a tab left open in a
// forgotten window would keep the sprite awake, and billing, forever. Every
// page carries runtime/tab-rest.js, which tags its streams with a tab id and
// reports (POST /tab/alive) while someone is using it. Here, a stream whose tab
// has gone `unusedMs` without a report is closed, and that tab's reconnect is
// answered 204 No Content, which tells EventSource to stop trying. The tab
// reopens its streams by itself once someone uses it again.
//
// A stream with no tab id comes from a page loaded before this rule. It counts
// as unused: closed `unusedMs` after it opened, with a last frame that gives
// EventSource an id to reconnect with, and a reconnect carrying that id gets
// the 204.
//
// Time here is wall time: it measures people, and a sprite with a stream open
// is not frozen.
//
// A tab holds at most `copiesMax` of the same stream (its address, less where
// it resumes from). A page that works never holds two: more are streams its
// code let go of without closing, which nobody hears. Each one is a request
// the browser keeps open, and a browser has room for about 256 at once to a
// host, shared by every tab of the drive, so one such page stalls them all (on
// 2026-12-08 one page held 256). When a tab opens one copy too many, the
// oldest is closed with the same last frame as above, so its reconnect gets
// the 204. Only streams on their own connection count: one over the tab's
// socket takes no room in the browser.

// The host also keeps a list of the tabs it has heard from (`tabs`, GET /tabs):
// where each is, when it was loaded, the code it runs, when it was last used,
// and what it holds and has opened. A tab at rest opens nothing, so it shows
// as holding no streams; one the host has not heard from in a day is dropped.

const RESTED = 'marble-rested';
const TAB = /^[A-Za-z0-9_-]{1,64}$/;
const FORGET_MS = 24 * 60 * 60 * 1000;

export function createStreams({ unusedMs = 15 * 60_000, checkMs = 60_000, copiesMax = 3, now = Date.now, schedule = setInterval, log = null } = {}) {
  const lastUse = new Map(); // tab → time it last reported use
  const open = new Set(); // { tab, since, res, key, own }
  const told = new Set(); // tab + key, said once in the log
  const known = new Map(); // tab → what it said of itself, and what it did

  // A page makes one id per load; a list this long is someone making them
  // up (a share link may ping too), so past it a new tab is not written down.
  const KNOWN_MAX = 5000;
  const noteOf = (tab) => {
    let note = known.get(tab);
    if (!note) {
      note = { firstSeen: now(), release: null, page: null, visitor: false, opened: 0, closed: 0 };
      if (known.size < KNOWN_MAX) known.set(tab, note);
    }
    return note;
  };

  // What a stream is, whatever point it resumes from.
  const keyOf = (url) => {
    const params = [...url.searchParams].filter(([name]) => name !== 'tab' && name !== 'since' && name !== 'after');
    params.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `${url.pathname}?${new URLSearchParams(params)}`;
  };

  // Close a stream so that EventSource does not come back with it.
  const end = (stream) => {
    open.delete(stream);
    try {
      stream.res.write(`id: ${RESTED}\n\n`);
      stream.res.end();
    } catch {
      // Already gone.
    }
  };

  const tabOf = (url) => {
    const tab = url.searchParams.get('tab');
    return tab && TAB.test(tab) ? tab : null;
  };

  /** Someone is using this tab; it may say which code it runs and where. */
  function alive(tab, { release = null, page = null, visitor = false } = {}) {
    if (typeof tab !== 'string' || !TAB.test(tab)) return;
    lastUse.set(tab, now());
    const note = noteOf(tab);
    if (typeof release === 'string' && release && release.length <= 64) note.release = release;
    if (typeof page === 'string' && page) note.page = pageOf(page);
    if (visitor) note.visitor = true;
  }

  /** May this stream open? A tab never seen before is being used now; one
   *  that has gone unused is not let back in until it says it is used. */
  // A stream carried over the tab's socket (server/socket.js) may not name
  // its tab; the socket knows it, and is asked each time.
  const tabFor = (stream) => stream.tab ?? stream.inherit?.() ?? null;

  function admit(req, url) {
    if (req.headers?.['last-event-id'] === RESTED) return false;
    const tab = tabOf(url) ?? req.marbleTab?.() ?? null;
    if (!tab) return true;
    const last = lastUse.get(tab);
    if (last === undefined) {
      lastUse.set(tab, now());
      return true;
    }
    return now() - last < unusedMs;
  }

  function track(req, res, url) {
    // Over the tab's socket (server/socket.js) a stream is no request of the
    // browser's own.
    const own = typeof req.marbleTab !== 'function';
    const stream = { tab: tabOf(url), inherit: own ? null : req.marbleTab, since: now(), res, key: keyOf(url), own };
    open.add(stream);
    const tab = tabFor(stream);
    if (tab) {
      const note = noteOf(tab);
      note.opened += 1;
      // Where it is, for a tab that has not said: the page its stream is for.
      const docPath = url.searchParams.get('app') ?? url.searchParams.get('path');
      if (!note.page && docPath) note.page = docPath.slice(0, 300);
    }
    res.on('close', () => open.delete(stream));
    if (own && stream.tab) trim(stream);
  }

  /** Close the oldest copies past `copiesMax` of the stream just opened. */
  function trim(stream) {
    const copies = [...open].filter((s) => s.own && s.tab === stream.tab && s.key === stream.key);
    if (copies.length <= copiesMax) return;
    const extra = copies.slice(0, copies.length - copiesMax);
    for (const old of extra) end(old);
    noteOf(stream.tab).closed += extra.length;
    const said = `${stream.tab} ${stream.key}`;
    if (!told.has(said)) {
      told.add(said);
      log?.log?.(`[streams] tab ${stream.tab} opened ${copies.length} copies of ${stream.key}; closed the oldest ${extra.length} (a page holding streams it no longer hears: reload it)`);
    }
  }

  function sweep() {
    const t = now();
    for (const stream of [...open]) {
      const tab = tabFor(stream);
      const used = tab ? lastUse.get(tab) ?? stream.since : stream.since;
      if (t - used < unusedMs) continue;
      if (!tab) {
        end(stream);
        continue;
      }
      open.delete(stream);
      try {
        stream.res.end();
      } catch {
        // Already gone.
      }
    }
    const live = new Set([...open].map(tabFor));
    for (const [tab, last] of lastUse) if (!live.has(tab) && t - last > FORGET_MS) lastUse.delete(tab);
    for (const [tab, note] of known) if (!live.has(tab) && t - (lastUse.get(tab) ?? note.firstSeen) > FORGET_MS) known.delete(tab);
    for (const said of told) if (!live.has(said.slice(0, said.indexOf(' ')))) told.delete(said);
  }

  const timer = schedule ? schedule(sweep, checkMs) : null;
  timer?.unref?.();

  return {
    alive,
    admit,
    track,
    sweep,
    get count() {
      return open.size;
    },
    /** The most streams one tab holds on connections of their own: what a
     *  page leaking streams shows as, long before it stalls. */
    get mostInOneTab() {
      const per = new Map();
      for (const stream of open) if (stream.own && stream.tab) per.set(stream.tab, (per.get(stream.tab) ?? 0) + 1);
      return Math.max(0, ...per.values());
    },
    /** Open tabs someone reported using within the last `ms`. */
    looking(ms) {
      const t = now();
      const tabs = new Set();
      for (const stream of open) {
        const tab = tabFor(stream);
        if (tab && t - (lastUse.get(tab) ?? 0) < ms) tabs.add(tab);
      }
      return tabs.size;
    },
    /** Every tab heard from in the last day, last used first. `live` is the
     *  page code being served now; a tab that said it runs other code is
     *  `stale`, and reloads itself once nobody is using it. */
    tabs(live = null) {
      const held = new Map();
      for (const stream of open) {
        const tab = tabFor(stream);
        if (tab) held.set(tab, (held.get(tab) ?? 0) + 1);
      }
      const at = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
      return [...known].map(([tab, note]) => ({
        tab,
        page: note.page,
        loaded: at(loadedAt(tab)),
        lastUsed: at(lastUse.get(tab)),
        release: note.release,
        stale: Boolean(live && note.release && note.release !== live),
        streams: held.get(tab) ?? 0,
        opened: note.opened,
        closed: note.closed,
        ...(note.visitor ? { visitor: true } : {}),
      })).sort((a, b) => String(b.lastUsed ?? '').localeCompare(String(a.lastUsed ?? '')));
    },
    /** How many tabs: heard from in the last day, holding streams, and
     *  running code that is not `live`. */
    tabCounts(live = null) {
      const list = this.tabs(live);
      return { known: list.length, open: list.filter((t) => t.streams > 0).length, stale: list.filter((t) => t.stale).length };
    },
    close() {
      if (timer) clearInterval(timer);
    },
  };
}

// Where a tab says it is: its address, or the document for one under /a/.
function pageOf(address) {
  let page = String(address).slice(0, 600);
  if (page.startsWith('/a/')) {
    try {
      page = decodeURIComponent(page.slice(3));
    } catch {
      page = page.slice(3);
    }
  }
  return page.slice(0, 300);
}

// When a tab's page was loaded: runtime/tab-rest.js ends a tab's id with
// Date.now() in base 36 (eight digits until 2059). Null for any other id.
export function loadedAt(tab) {
  const ms = parseInt(String(tab).slice(-8), 36);
  return Number.isFinite(ms) && ms > Date.UTC(2020, 0, 1) && ms < Date.UTC(2100, 0, 1) ? ms : null;
}
