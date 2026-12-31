// Every document has a version, and every edit names the one it was made on.
//
// A document's version `v` is a whole number this host owns. Every batch that
// lands on it — a person's ops, an agent's, an outside write the watcher took
// in, a restore, a create — makes it one more, and a batch that changes
// nothing (all of it dropped, or a replay) leaves it alone. A page is served
// with the version its bytes are (`<meta name="marble-version">`), sends that
// version as the `base` of every batch it forms, and hears every other batch
// as a frame carrying the version it made. So when a batch arrives the host
// knows exactly which batches its sender had not seen: those after its base,
// from anybody else. Those are what it is rebased over (server/rebase.js).
//
// What is kept, per document:
//
//   - `v`, durable in the op log: every line of a batch carries it
//     (server/oplog.js), and on start a document's version is the newest line's.
//   - a ring of the last batches (RING_BATCHES, or RING_BYTES of them,
//     whichever is fewer): each one's version, who sent it, its canonical ops
//     and the change record the rebase needs. The records are also kept in
//     the op log (a `record` line per batch, server/oplog.js), so a batch
//     whose base is older than the ring (one made on a laptop days ago, or
//     any batch after a restart, which empties the ring) is rebased over the
//     records read back from the log (`gapFor`). Only where the log cannot
//     say (a record too big to keep, lines from before records were kept, a
//     restore in between) is the batch answered `stale: true` and applied
//     with what still exists: each op whose element is gone is dropped on its
//     own, and the rest land. The ring is also the first place catch-up
//     (`GET /ops?since`) looks; the op log the second.
//   - the document engine (`openDocument`), kept open between batches with
//     the bytes it was last written with and the file's fingerprint at that
//     moment: a batch costs no read and no parse while the file is still the
//     one this host wrote.
//
// Nothing here writes a file. server/app.js does that, inside each document's
// queue, and tells this module what landed.

import { ownIn } from './engine.js';
import { ownStrings } from './own-strings.js';

const RING_BATCHES = 2000;

/** What a batch says of itself beside its ops: whose it is by name (`who`) and
 *  by the name their browser keeps to itself (`me`, never sent to a page), what
 *  the sender was doing (`note`), the larger change it is part of (`change`),
 *  the versions it takes back (`back`), and the private version it came from
 *  (`draft`, server/together.js). */
const ABOUT = ['who', 'me', 'note', 'change', 'back', 'draft'];
export const aboutOf = (x) => {
  const out = {};
  for (const key of ABOUT) if (x?.[key] != null && !(Array.isArray(x[key]) && !x[key].length)) out[key] = x[key];
  return out;
};

/** A change record that changes nothing anyone can name. Passed as the one
 *  concurrent record when the real ones cannot be had, it puts the sync core
 *  in its rebasing mode (an op on an element that is gone is dropped by
 *  itself, not the whole batch refused) without making anything conflict. */
export const UNKNOWN_PAST = Object.freeze({
  client: '\u0000unknown',
  by: 'outside',
  changes: Object.freeze([Object.freeze({ op: 0, id: '\u0000unknown', kind: 'attr', name: 'data-marble-unknown-past', before: null })]),
});
const RING_BYTES = 64 * 1024 * 1024;
// Catch-ups read from the op log at once, at most.
const LOG_READS = 2;

const envNumber = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 && process.env[name] !== '' ? n : fallback;
};

/** What the sender's own batches in `entries` left behind that it had not
 *  heard of when it made its next one (`@bdhmin/marble/sync`, `own`): the
 *  names a fork gave its elements, and the text it had put in each by then,
 *  which is what its next words are typed on top of. */
const ownSince = (entries, client) => ownIn({ entries }, -1, (entry) => entry.client === client);

/** What kind of writer a client is, for frames and records. */
export function byOf(client) {
  const c = String(client ?? '');
  if (c.startsWith('agent:') || c.startsWith('agent-undo:') || c === 'agent') return 'agent';
  if (c === 'outside') return 'outside';
  if (c === 'restore') return 'restore';
  return 'person';
}

// A rough size of what a ring entry holds, for the byte budget.
const sizeOf = (entry) => {
  let n = 64;
  try {
    n += JSON.stringify(entry.ops ?? []).length;
    n += JSON.stringify(entry.record ?? null).length;
    n += JSON.stringify(entry.own ?? null).length;
  } catch {
    n += 1024;
  }
  return n;
};

export function createVersions({ oplog, log = console, ringBatches = null, ringBytes = null } = {}) {
  const docs = new Map(); // docPath → state
  const maxBatches = () => ringBatches ?? envNumber('MARBLE_SYNC_RING_BATCHES', RING_BATCHES);
  const maxBytes = () => ringBytes ?? envNumber('MARBLE_SYNC_RING_BYTES', RING_BYTES);

  /** The state of a document, its version read from the op log the first
   *  time it is asked for. */
  async function stateOf(docPath) {
    let state = docs.get(docPath);
    if (state) {
      if (state.loading) await state.loading;
      return state;
    }
    state = { v: 0, ring: [], ringBytes: 0, floor: 0, source: null, doc: null, fp: null, loading: null };
    docs.set(docPath, state);
    state.loading = (async () => {
      try {
        state.v = await oplog.lastVersion(docPath);
      } catch (err) {
        log.error?.(`[versions] could not read the version of ${docPath}: ${err.message}`);
        state.v = 0;
      }
      // Nothing before this version is in the ring.
      state.floor = state.v;
      state.loading = null;
    })();
    await state.loading;
    return state;
  }

  /** The version a document is at now. */
  const current = async (docPath) => (await stateOf(docPath)).v;

  /** Is a version known to be in memory? Without loading. */
  const peek = (docPath) => {
    const state = docs.get(docPath);
    return state && !state.loading ? state.v : null;
  };

  /** Its state, if it is known already. */
  const peekState = (docPath) => docs.get(docPath) ?? null;

  /** A batch landed: version up by one, and its entry kept on the ring.
   *  Call only inside the document's queue. Returns the new version. */
  // `reload`: a batch with ops and a record (it is rebased over like any
  // other) that a copy can still only settle by reloading: catch-up across it
  // is a reset.
  function landed(state, { client, batch = null, by = byOf(client), ops = null, record = null, own = null, reset = false, reload = false, ...said }) {
    state.v += 1;
    const entry = { v: state.v, t: Date.now(), ...aboutOf(said), client: client ?? 'anon', batch, by, ops: reset ? null : ownStrings(ops ?? []), record: ownStrings(record), own: ownStrings(own), reset: Boolean(reset), reload: Boolean(reload) };
    entry.size = sizeOf(entry);
    state.ring.push(entry);
    state.ringBytes += entry.size;
    // A private version is open that began here: what came after it is kept for
    // it, within reason (server/together.js).
    const wanted = () => state.hold != null && state.ring[0].v > state.hold && state.ring.length <= maxBatches() * 5 && state.ringBytes <= maxBytes() * 2;
    while (state.ring.length > 1 && (state.ring.length > maxBatches() || state.ringBytes > maxBytes()) && !wanted()) {
      const old = state.ring.shift();
      state.ringBytes -= old.size;
      state.floor = old.v;
    }
    return state.v;
  }

  /** The batches after `base`, from the ring or, where it does not reach that
   *  far back, from the op log, with the version now: what Marble's `missedIn`
   *  and `ownIn` read (`@bdhmin/marble/ledger`). Fewer than there were when the
   *  log cannot say, which they take for a past that is not known. */
  async function entriesFrom(docPath, state, base) {
    if (base >= state.floor) return { v: state.v, entries: state.ring };
    const log_ = await versionsFromLog(docPath, base, state.floor).catch(() => null);
    return { v: state.v, entries: [...(log_ ?? []).map((e) => (e.reset ? { ...e, ops: null } : e)), ...state.ring] };
  }

  /** Keep everything after `v` in memory while a private version began there
   *  (null: no longer), read back from the log when it has been let go of. */
  async function hold(docPath, v) {
    const state = await stateOf(docPath);
    state.hold = v;
    if (v === null || v >= state.floor) return;
    const older = await versionsFromLog(docPath, v, state.floor).catch(() => null);
    if (!older?.length) return;
    for (const e of older.toReversed()) {
      const entry = { ...e, ops: e.reset ? null : e.ops, reset: Boolean(e.reset) };
      entry.size = sizeOf(entry);
      state.ring.unshift(entry);
      state.ringBytes += entry.size;
    }
    state.floor = v;
  }

  /** The change records a batch from `client` made on `base` has to be
   *  rebased over: everything after `base` from anybody else, oldest first.
   *  `{ concurrent, stale }`; `stale` when the ring no longer reaches back to
   *  `base` (then `concurrent` is empty: treated as made on the current
   *  version). A whole-document reset in the range (a restore, an outside
   *  write no op could say) is a new start: only what came after it counts. */
  function concurrentFor(state, base, client) {
    if (!Number.isInteger(base) || base >= state.v) return { concurrent: [], own: null, stale: false, ahead: Number.isInteger(base) && base > state.v };
    if (base < state.floor) return { concurrent: [], own: null, stale: true };
    let from = state.ring.findIndex((entry) => entry.v > base);
    if (from < 0) return { concurrent: [], own: null, stale: false };
    for (let i = state.ring.length - 1; i >= from; i -= 1) {
      if (state.ring[i].reset && state.ring[i].client !== client) {
        from = i + 1;
        break;
      }
    }
    const concurrent = [];
    for (let i = from; i < state.ring.length; i += 1) {
      const entry = state.ring[i];
      if (entry.client === client || !entry.record) continue;
      concurrent.push({ ...entry.record, v: entry.v });
    }
    return { concurrent, own: ownSince(state.ring.slice(from), client), stale: false };
  }

  /** What a batch made on `base` has to be rebased over, reaching past the
   *  ring into the op log when it must: `{ concurrent, stale, fromLog? }`.
   *  `stale` (with UNKNOWN_PAST as the one record) when not even the log can
   *  say what happened since `base`. */
  async function gapFor(docPath, state, base, client, { maxBytes = 128 * 1024 * 1024 } = {}) {
    const gap = concurrentFor(state, base, client);
    if (!gap.stale) return gap;
    const unknown = { concurrent: [UNKNOWN_PAST], own: null, stale: true };
    let entries = null;
    try {
      entries = await oplog.versionsSince(docPath, base, { upTo: state.v, maxBytes });
    } catch (err) {
      log.error?.(`[versions] reading ${docPath}'s records since v${base} failed: ${err.message}`);
    }
    if (!entries || entries.length !== state.v - base) return unknown;
    // A whole-document reset by somebody else is a new start, as on the ring.
    let from = 0;
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].reset && !entries[i].ops?.length && entries[i].client !== client) {
        from = i + 1;
        break;
      }
    }
    const concurrent = [];
    for (const entry of entries.slice(from)) {
      if (entry.client === client) continue;
      if (entry.record) concurrent.push({ ...entry.record, v: entry.v });
      // A batch that changed something and left no record: the past is not
      // known well enough to rebase over.
      else if (entry.ops?.length) return unknown;
    }
    return { concurrent, own: ownSince(entries.slice(from), client), stale: false, fromLog: true };
  }

  /** The batches after `since`, oldest first, for catch-up: from the ring
   *  when it reaches back that far, else from the op log. `{ v, batches }`,
   *  or `{ v, reset: true }` when the host can no longer produce them (or
   *  one of them was a whole-document reset, which has no ops to replay). */
  // A catch-up from the op log reads up to 64 MB of it and parses every line.
  // A page that leaks its streams reopens them by the thousand from the same
  // few versions: on 2026-12-08 one tab reopened its document's stream 6,500
  // times in two minutes, just after a restart had emptied the ring, and the
  // reads at once ran the host out of heap within a minute of every start.
  // So reads of the same stretch share one, and at most LOG_READS run at once.
  const reading = new Map(); // docPath, since, upTo → the read under way
  const waiting = [];
  let reads = 0;
  const logReads = () => envNumber('MARBLE_SYNC_LOG_READS', LOG_READS);

  async function readLog(docPath, since, upTo) {
    if (reads < logReads()) reads += 1;
    else await new Promise((resolve) => waiting.push(resolve));
    try {
      return await oplog.versionsSince(docPath, since, { upTo });
    } finally {
      // The slot passes to the next read waiting, if there is one.
      const next = waiting.shift();
      if (next) next();
      else reads -= 1;
    }
  }

  function versionsFromLog(docPath, since, upTo) {
    const key = JSON.stringify([docPath, since, upTo]);
    let read = reading.get(key);
    if (!read) {
      read = readLog(docPath, since, upTo).finally(() => {
        if (reading.get(key) === read) reading.delete(key);
      });
      reading.set(key, read);
    }
    return read;
  }

  // `me`: who is asking, so what they did on another of their pages says so.
  async function since(docPath, since, me = null) {
    const state = await stateOf(docPath);
    const v = state.v;
    if (!Number.isInteger(since) || since < 0 || since > v) return { v, reset: true };
    if (since === v) return { v, batches: [] };
    let batches = null;
    if (since >= state.floor) {
      batches = state.ring.filter((entry) => entry.v > since).map((entry) => ({ v: entry.v, client: entry.client, batch: entry.batch, by: entry.by, ops: entry.ops, ...aboutOf(entry), ...(entry.reset || entry.reload ? { reset: true } : {}) }));
    } else {
      // Shared with every catch-up asking for the same stretch: read, never changed.
      batches = await versionsFromLog(docPath, since, v).catch((err) => {
        log.error?.(`[versions] catch-up for ${docPath} from the op log failed: ${err.message}`);
        return null;
      });
    }
    if (!batches || batches.length !== v - since || batches.some((b) => b.reset || !Array.isArray(b.ops))) return { v, reset: true };
    // The records are the host's, for rebasing; a page catching up needs the ops.
    return { v, batches: batches.map(({ record, own, t, me: whose, ...b }) => ({ ...b, ...(me && whose === me ? { mine: true } : {}) })) };
  }

  /** A document or folder moved: the versions of what it held follow the
   *  name, as their op logs do. */
  function move(from, to) {
    for (const key of [...docs.keys()]) {
      const moved = key === from ? to : key.startsWith(`${from}/`) ? to + key.slice(from.length) : null;
      if (moved === null) continue;
      docs.set(moved, docs.get(key));
      docs.delete(key);
    }
  }

  /** A batch says it was made on a version this host has not reached: its
   *  versions went back (a log line lost in a crash, a restore of `.marble`
   *  from a backup). The version goes on from the page's, so no version is
   *  ever handed out twice; nothing is kept for the ones skipped, so catch-up
   *  across them is a reset. */
  function reach(state, base) {
    // Far past it is not a lost line but a page that is wrong: ignored.
    if (!Number.isInteger(base) || base <= state.v || base - state.v > 10_000) return false;
    state.v = base;
    state.floor = base;
    state.ring = [];
    state.ringBytes = 0;
    return true;
  }

  /** A document is gone: forget what is kept in memory (its log stays, so a
   *  document made again at this name goes on from its last version). */
  const forget = (docPath) => docs.delete(docPath);

  return { stateOf, current, peek, peekState, landed, entriesFrom, hold, concurrentFor, gapFor, since, move, reach, forget, byOf };
}
