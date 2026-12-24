// The worker behind server/element-past.js: one question about one element of
// one document, answered from the copies and the op log on disk.
//
// Between two kept copies the document is played on: the older copy is opened
// and the logged batches are applied to it in turn. What that gives counts only
// if it ends at exactly the bytes of the next copy, so a stretch the log cannot
// say in full (a file rewritten outside, a lost line) is never guessed at: its
// two ends are still versions, and what was between them is not.

import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { parentPort, workerData } from 'node:worker_threads';

import { listCheckpoints, openDocument, planRewind, readCheckpoint, shaOf, sliceOf, versionsOf } from './engine.js';
import { createOpLog } from './oplog.js';
import { ownStrings } from './own-strings.js';
import { byOf } from './versions.js';

const { root, marbleDir, docPath, key, source, id, sha, plan, hint, ms } = workerData;
// What the slices held at once may come to, and the versions they may make.
const SLICES_MAX = 48 * 1024 * 1024;
const STATES_MAX = 1000;
const LOG_LINES = 100_000;
const LOG_BYTES = 64 * 1024 * 1024;

const until = Date.now() + ms;
const late = () => Date.now() > until;
const fail = (status, message) => Object.assign(new Error(message), { status });

const idsIn = (html) => new Set([...String(html ?? '').matchAll(/data-marble-id=["']([^"']+)["']/g)].map((m) => m[1]));
const slice = (doc) => {
  try {
    return sliceOf(doc, id).html;
  } catch {
    return null;
  }
};

const writerOf = (line) => {
  const client = String(line.client ?? '');
  if (client.startsWith('agent:')) return client;
  // Somebody put back a kept copy, or undid what an agent did.
  if (client === 'restore' || client.startsWith('agent-undo:')) return 'person';
  // A tool on this machine that said who it was (`marble parts --as`).
  if (/^agent:/.test(line.label ?? '')) return line.label;
  return byOf(client === 'host' ? 'outside' : client);
};

/** The logged batches since `after`, oldest first. */
async function readBatches(after) {
  const log = createOpLog({ dir: marbleDir });
  const lines = await log.since(docPath, { after: after - 1, limit: LOG_LINES, markers: true, maxBytes: LOG_BYTES });
  const out = [];
  for (const { t, doc, client, seq, batch, v, by, fixed, reload, label, ...op } of lines) {
    const last = out.at(-1);
    const same = last && last.client === client && (Number.isInteger(v) || Number.isInteger(last.v) ? last.v === v : last.t === t);
    const into = same ? last : { t, v, client, by: writerOf({ client, label }), ops: [], reset: false };
    if (!same) out.push(into);
    if (op.type === 'reset') into.reset = true;
    else if (op.type !== 'noop') into.ops.push(op);
  }
  return out;
}

/** The kept copies, newest first, each with the batches up to the one after
 *  it and the hash those have to come out at. */
async function stretches() {
  const kept = await listCheckpoints(key);
  const batches = kept.length ? await readBatches(kept.at(-1).t) : [];
  let to = batches.length;
  let end = shaOf(source);
  return kept.map((entry) => {
    let at = to;
    while (at > 0 && batches[at - 1].t >= entry.t) at -= 1;
    const own = { entry, batches: batches.slice(at, to), end };
    to = at;
    end = entry.sha;
    return own;
  });
}

/** Play a run of stretches, oldest first, on one open document: it is parsed
 *  once, and again only where the log does not come out at the next copy.
 *  `see(stretch, batch, doc)` for each copy (no batch) and after each batch;
 *  `settled(stretch, whole)` when a stretch ends. */
async function play(run, see, settled) {
  let doc = null;
  for (const stretch of run) {
    if (late()) return false;
    if (!doc) {
      const text = await readCheckpoint(key, stretch.entry.sha);
      if (text !== null) doc = openDocument(text);
    }
    if (!doc) {
      settled(stretch, false);
      continue;
    }
    see(stretch, null, doc);
    let whole = true;
    try {
      for (const batch of stretch.batches) {
        if (batch.reset) throw new Error('a batch with no ops');
        if (batch.ops.length) doc.apply(batch.ops);
        see(stretch, batch, doc);
      }
      whole = shaOf(doc.source) === stretch.end;
    } catch (err) {
      if (err.found) throw err;
      whole = false;
    }
    settled(stretch, whole);
    if (!whole) doc = null;
  }
  return true;
}

/** The stretches in runs, the newest first: one, then two, four … so the
 *  versions somebody is likeliest to want come first, and the whole of a long
 *  history costs a few parses rather than one a copy. */
function* runs(all) {
  for (let at = 0, size = 1; at < all.length; at += size, size *= 2) yield all.slice(at, at + size).reverse();
}

// The element alone, in a document of its own that the parser reads as it
// would where the element stands.
const SVG = /^<(a|circle|clipPath|defs|ellipse|filter|foreignObject|g|image|line|linearGradient|marker|mask|path|pattern|polygon|polyline|radialGradient|rect|stop|symbol|text|textPath|tspan|use)\b/;
function alone(html) {
  const tag = /^<([a-zA-Z][\w-]*)/.exec(html ?? '')?.[1]?.toLowerCase();
  if (tag === 'html') return `<!doctype html>${html}`;
  if (tag === 'head') return `<!doctype html><html>${html}<body></body></html>`;
  if (tag === 'body') return `<!doctype html><html><head></head>${html}</html>`;
  let inside = html ?? '';
  if (/^t[dh]$/.test(tag)) inside = `<table><tbody><tr>${inside}</tr></tbody></table>`;
  else if (tag === 'tr') inside = `<table><tbody>${inside}</tbody></table>`;
  else if (/^(tbody|thead|tfoot|caption|colgroup)$/.test(tag)) inside = `<table>${inside}</table>`;
  else if (tag === 'col') inside = `<table><colgroup>${inside}</colgroup></table>`;
  else if (SVG.test(inside) && tag !== 'a') inside = `<svg>${inside}</svg>`;
  return `<!doctype html><html><head></head><body>${inside}</body></html>`;
}

/** The element's versions. What was found is laid out as the two files
 *  Marble's `versionsOf` reads, a history of copies and an op log, with the
 *  element alone in each copy, and every moment numbered in the order it
 *  happened: two things in one millisecond are still one after the other. */
async function versions() {
  const now = slice(source);
  // In the order they happened; each run found is older than the last, and goes
  // in front. { state: { sha, t, html } } or { batch }.
  let moments = [];
  const hints = {};
  let held = now?.length ?? 0;
  let more = false;
  for (const run of runs(await stretches())) {
    if (late() || held > SLICES_MAX || moments.length > STATES_MAX) {
      more = true;
      break;
    }
    const found = [];
    let here = [];
    let raw = null;
    let html = null;
    const done = await play(run, ({ entry, batches }, batch, doc) => {
      const is = doc.has(id) ? doc.slice(id).html : null;
      const changed = is !== raw;
      // A copy of its own: a slice would keep its whole document in memory.
      if (changed) html = ownStrings(is);
      raw = is === null ? null : html;
      if (!batch) here.push({ state: { sha: entry.sha, t: entry.t, html } });
      else if (changed) {
        here.push({ batch });
        // After the last batch of a stretch comes the next copy itself.
        if (batch !== batches.at(-1)) here.push({ state: { sha: shaOf(doc.source), t: batch.t, html }, from: entry.sha });
      } else return;
      held += changed ? (html?.length ?? 0) : 0;
    }, ({ batches }, whole) => {
      // What does not come out at the next copy was not what happened: only
      // the copy itself is known, and who wrote after it.
      if (!whole) {
        here = [...here.slice(0, 1).filter((m) => m.state), ...batches.map((batch) => ({ batch }))];
        raw = null;
      }
      found.push(...here);
      here = [];
    });
    if (!done) {
      more = true;
      break;
    }
    moments = [...found, ...moments];
  }
  for (const { state, from } of moments) if (from) hints[state.sha] = from;

  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-element-'));
  try {
    const at = path.join(dir, '.marble');
    await fsp.mkdir(path.join(at, 'history', 'it'), { recursive: true });
    const index = [];
    const log = [];
    const when = new Map();
    moments.forEach(({ state, batch }, n) => {
      when.set(n, state ? state.t : batch.t);
      if (state) {
        index.push({ t: n, sha: state.sha, html: state.html });
        return;
      }
      // Who made a change no op could say: the copy before it carries that.
      if (batch.reset && index.length) index.at(-1).by ??= batch.by;
      for (const op of batch.ops) log.push({ t: n, by: batch.by, type: op.type, id: op.id, parentId: op.parentId, ...(op.html?.includes(id) ? { html: op.html } : {}) });
    });
    const wrote = new Set();
    for (const { sha: name, html } of index) {
      if (wrote.has(name)) continue;
      wrote.add(name);
      await fsp.writeFile(path.join(at, 'history', 'it', `${name}.mrbl.gz`), gzipSync(alone(html), { level: 1 }));
    }
    await fsp.writeFile(path.join(at, 'it.history.jsonl'), index.map(({ html, ...entry }) => `${JSON.stringify(entry)}\n`).join(''));
    await fsp.writeFile(path.join(at, 'it.ops.jsonl'), log.map((op) => `${JSON.stringify(op)}\n`).join(''));
    process.env.MARBLE_APPS = dir;
    const found = await versionsOf('it', alone(now), id);
    return { versions: found.map((v) => ({ ...v, t: when.get(v.t) ?? v.t, bytes: v.gone ? 0 : v.bytes })), hints, more };
  } finally {
    process.env.MARBLE_APPS = root;
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** The whole document as it was at a version that was listed. */
async function documentAt(wanted) {
  if (wanted === 'now') return source;
  const kept = await readCheckpoint(key, wanted);
  if (kept !== null) return kept;
  const all = await stretches();
  const from = hint ? all.filter(({ entry }) => entry.sha === hint) : all;
  try {
    for (const run of runs(from)) {
      if (late()) break;
      await play(run, (stretch, batch, doc) => {
        if (batch && shaOf(doc.source) === wanted) throw Object.assign(new Error('found'), { found: doc.source });
      }, () => {});
    }
  } catch (err) {
    if (!err.found) throw err;
    return err.found;
  }
  throw fail(404, 'that version is no longer kept');
}

/** The ops that make the element what it was. Read out of the element alone
 *  when nothing has moved between it and the rest of the page since, which is
 *  nearly always and costs nothing beside the page; out of the whole page
 *  otherwise. */
function planFrom(old) {
  const here = slice(source);
  const then = slice(old);
  if (here !== null && here === then) return { ops: [], undo: [], returned: [], kept: [] };
  if (here !== null && then !== null) {
    const [a, b] = [idsIn(here), idsIn(then)];
    const strayed = (inside, outside, doc) => {
      const out = [...inside].filter((x) => !outside.has(x));
      if (!out.length) return false;
      const all = idsIn(doc);
      return out.some((x) => all.has(x));
    };
    if (!strayed(b, a, source) && !strayed(a, b, old)) {
      const known = new Set([...a, ...b]);
      try {
        const said = planRewind(alone(here), alone(then), id);
        const own = [...said.ops, ...said.undo].every((op) => (op.id ?? op.parentId) && [op.id, op.parentId, op.beforeId].every((x) => !x || known.has(x)) && !(op.type === 'remove' && op.id === id));
        if (own) return said;
      } catch {
        // The whole page, then.
      }
    }
  }
  return planRewind(source, old, id);
}

async function answer() {
  if (!sha) return versions();
  const old = await documentAt(sha);
  return plan ? planFrom(old) : { html: slice(old) };
}

answer().then(
  (said) => parentPort.postMessage({ answer: said }),
  (err) => parentPort.postMessage({ error: err.message, status: err.status }),
);
