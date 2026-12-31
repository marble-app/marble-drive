// Several people in one document: versions of their own, and parts they hold.
//
// The rules are the package's (`@bdhmin/marble/drafts`): a version of your own
// is a second copy of the document, `name~id`, kept in step with it, and a held
// part is one whose changes by others become such a copy, offered to whoever
// holds it. This file is where the drive keeps those copies and how the package
// reaches the drive's documents: its files, its version ring and op log
// (server/versions.js), its one write path. A copy itself is the package's to
// number and log.
//
//   .marble/drafts/<docKey>~<id>.mrbl     the copy
//   .marble/<docKey>~<id>.batches.jsonl   what was done in it
//   .marble/<docKey>.together.json        who holds what, and whose copies there are
//
// Whose something is (`me`) is the host's to say. Everybody signed in to the
// drive is its owner, on every device of theirs, so their phone and their
// computer are one person. Somebody with a share link is told apart by a name
// their browser made up, which goes to nobody else. They can keep a version of
// their own, and see no version but theirs; holding a part, which turns the
// owner's changes to it into something offered, is not theirs to do.

import fsp from 'node:fs/promises';
import path from 'node:path';

import { changesOf, createDrafts, createLedger, missedIn, openDocument, ownIn, planTakeBack, rebaseBoth, shaOf } from './engine.js';
import { docKey, documentOf, isOwn, unKey } from './paths.js';
import { settleFixes } from './rebase.js';

export const OWNER = 'owner';
const NONE = Object.freeze({ areas: [], drafts: [] });

/** Whose a request is. `visit` is a share link's; `by` an agent's name for
 *  itself, which only a tool on this machine can give. */
export function whoIs(url, { visit = null, client = null, agent = null } = {}) {
  if (agent) return { me: `by:${agent}`, who: null };
  const who = (url.searchParams.get('who') ?? '').replace(/[\s<>"]+/g, ' ').trim().slice(0, 40) || null;
  if (!visit) return { me: OWNER, who };
  const said = url.searchParams.get('me') ?? '';
  return { me: `v:${/^[\w:-]{1,64}$/.test(said) ? said : client ?? 'anon'}`, who };
}

/** What a page has heard of and not shown: { version: [the ops of it] }. */
export function unseenIn(said) {
  if (!said) return null;
  try {
    const out = Object.entries(JSON.parse(said)).filter(([v, l]) => /^\d+$/.test(v) && Array.isArray(l) && l.every(Number.isInteger));
    return out.length ? Object.fromEntries(out) : null;
  } catch {
    return null;
  }
}

/** What the sender says about a batch: in words, as part of a larger change,
 *  or as the taking back of earlier ones. */
export const saidIn = (url) => ({
  note: (url.searchParams.get('note') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || null,
  change: /^[\w:.-]{1,64}$/.test(url.searchParams.get('change') ?? '') ? url.searchParams.get('change') : null,
  back: (url.searchParams.get('back') ?? '').split(',').filter((x) => /^\d+$/.test(x)).map(Number).slice(0, 2000),
});

/**
 * `doc` is the drive's side of a document, every call of it made inside that
 * document's queue: `take(name)` → { source, v }, `write(name, source)`,
 * `landed(name, fields)` → its entry, `mark(name, source, label)`.
 * `heard(key, entry)` tells the pages a batch landed; `tell(name, seenBy)` tells
 * them who holds what. `here(name)` is who has the document open.
 */
export function createTogether({ marbleDir, versions, enqueue, doc, heard, tell, here, log = console, tick = Number(process.env.MARBLE_TOGETHER_TICK) || 1000 }) {
  const files = {
    logDir: () => marbleDir,
    noteName: docKey,
    documentOf,
    appPath: (key) => path.join(marbleDir, 'drafts', `${docKey(key)}.mrbl`),
  };
  const copies = createLedger({ files }); // the copies' own
  const lit = new Set(); // documents with somebody's version or a held part
  const holding = new Map(); // docPath → how far back its versions are wanted

  // The document's ledger, as the package reads one, over the drive's ring.
  const faces = new Map();
  async function face(name) {
    const state = await versions.stateOf(name);
    if (holding.has(name) && state.floor > holding.get(name)) await versions.hold(name, holding.get(name));
    const had = faces.get(name);
    if (had?.state === state) return had;
    const f = { state, get v() { return state.v; }, get entries() { return state.ring; } };
    faces.set(name, f);
    return f;
  }
  const ledger = {
    of: (key) => (isOwn(key) ? copies.of(key) : face(key)),
    begin: (key, source, v) => copies.begin(key, source, v),
    drop: (key) => copies.drop(key),
    hold(key, v) {
      if (isOwn(key)) return copies.hold(key, v);
      if (v === null) holding.delete(key); else holding.set(key, v);
      const state = versions.peekState(key);
      if (state) state.hold = v;
    },
    async landed(key, { source, ...said }, save = null) {
      if (isOwn(key)) return copies.landed(key, { source, ...said }, save || null);
      if (save) await save();
      return doc.landed(key, said);
    },
  };

  const readCopy = async (key) => {
    const source = await fsp.readFile(files.appPath(key), 'utf8').catch(() => null);
    return { source, v: source === null ? 0 : (await copies.of(key)).v };
  };
  async function writeCopy(key, source) {
    const file = files.appPath(key);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.tmp`, source);
    await fsp.rename(`${file}.tmp`, file);
  }
  const take = (key) => (isOwn(key) ? readCopy(key) : doc.take(key));

  const make = () => createDrafts({
    ledger,
    files,
    take,
    write: (key, source) => (isOwn(key) ? writeCopy(key, source) : doc.write(key, source)),
    checkpoint: (name, source) => doc.mark(name, source, 'shared').catch((err) => log.error(`[together] no restore point for ${name}: ${err.message}`)),
    heard,
    changed: (name, soon) => news(name, soon),
  });
  let drafts = make();

  async function of(name) {
    const s = await drafts.of(name);
    if (s.areas.length || s.drafts.length) lit.add(name); else lit.delete(name);
    return s;
  }
  /** Is there anything at all to keep in step? Asked before every write. */
  const busy = async (name) => { await of(name); return lit.has(name); };

  // ------------------------------------------------------------ who is told

  const told = new Map();
  function news(name, soon = false) {
    if (soon && told.has(name)) return;
    clearTimeout(told.get(name));
    const t = setTimeout(() => {
      told.delete(name);
      enqueue(name, () => stateOf(name)).then((state) => tell(name, (listener) => seenBy(state, listener))).catch((err) => log.error(`[together] ${name}: ${err.message}`));
    }, soon ? 400 : 0);
    t.unref?.();
    told.set(name, t);
  }
  const stateOf = async (name) => ((await busy(name)) ? drafts.state(name) : NONE);
  /** As one page may hear it: which are its own, and to somebody with a share
   *  link nothing of anybody else's versions. */
  function seenBy(state, { me, visitor = false }) {
    const one = ({ me: whose, ...x }) => ({ ...x, mine: whose === me });
    return { areas: state.areas.map(one), drafts: state.drafts.filter((d) => !visitor || d.me === me).map(one) };
  }

  // What nobody is there to do: offer what somebody left behind in a held part,
  // and let go of a part whose holder has gone.
  const AWAY = { offer: 3 * tick, part: 120 * tick, agent: 600 * tick };
  const goneSince = new Map();
  const timer = setInterval(() => {
    for (const name of [...lit]) {
      enqueue(name, async () => {
        const s = await of(name);
        const now = Date.now();
        const isHere = (me) => here(name).some((l) => l.me === me);
        if ((await take(name)).source === null) return; // in the bin: as it was, if it comes back
        for (const d of [...s.drafts]) if (d.kind === 'area' && !d.offered && !d.kept && !d.left && now - d.touched > AWAY.offer && !isHere(d.me)) await drafts.offer(d);
        for (const a of [...s.areas]) {
          if (isHere(a.me)) { goneSince.delete(a.id); continue; }
          if (!goneSince.has(a.id)) goneSince.set(a.id, now);
          if (now - goneSince.get(a.id) > (a.by === 'person' ? AWAY.part : AWAY.agent)) { goneSince.delete(a.id); await drafts.release(name, a.id); }
        }
      }).catch((err) => log.error(`[together] ${name}: ${err.message}`));
    }
  }, tick);
  timer.unref?.();
  // What was open when the host stopped goes on being looked after.
  fsp.readdir(marbleDir).then((names) => { for (const n of names) if (n.endsWith('.together.json')) lit.add(unKey(n.slice(0, -'.together.json'.length))); }).catch(() => {});

  // -------------------------------------------------------- writing in a copy

  const answerOf = (next, ops, { v, fixes, reload }) => ({ v, sha: shaOf(next.source), bytes: Buffer.byteLength(next.source), applied: next.ops.length, ops: next.ops, forks: [], dropped: next.dropped ?? [], fixes, ...(next.lww?.length ? { over: [...new Set(next.lww)] } : {}), ...(next.sides?.length ? { sides: next.sides } : {}), ...(reload ? { reset: true } : {}) });

  /** A batch made in somebody's own version, inside the document's queue.
   *  `refuse(source)` says why it may not be, or null. */
  async function edit(key, ops, ask, refuse = null) {
    const name = documentOf(key);
    const already = await copies.seen(key, ask.batch);
    if (already) return already;
    await of(name);
    const d = await drafts.draftOf(key);
    if (!d) {
      // It has been shared, or let go of, since this was made. What was made in
      // it after that goes on in the document, which has the rest.
      const was = await drafts.closedAs(key);
      const { source, v } = await take(name);
      if (source === null) throw Object.assign(new Error(`no document "${name}"`), { status: 404 });
      if (!was || was.how !== 'landed') return { v, sha: shaOf(source), bytes: Buffer.byteLength(source), applied: 0, ops: [], forks: [], dropped: ops.map((_, index) => ({ index, reason: 'let go' })), fixes: [], reset: true, moved: name };
      const no = refuse?.(source);
      if (no) return { refused: no, applied: 0, v };
      const past = await versions.entriesFrom(name, await versions.stateOf(name), was.v);
      const mine = (e) => e.client === ask.client;
      const [after, own] = [await drafts.after(was), ownIn(past, was.v, mine)];
      const next = rebaseBoth(openDocument(source), ops, { client: ask.client, by: ask.by, who: ask.who, batch: ask.batch ?? undefined, concurrent: missedIn({ ...past }, was.v, (e) => !mine(e)), own: { ...own, names: { ...after.names, ...own.names }, aside: { ...after.aside, ...own.aside } } });
      const entry = await ledger.landed(name, { ...ask, base: undefined, source: next.source, ops: next.ops, record: next.record, own: next.own }, next.source !== source && (() => doc.write(name, next.source)));
      heard(name, entry);
      await drafts.catchUpAll(name);
      const answer = { ...answerOf(next, ops, { v: entry.v, fixes: [], reload: true }), moved: name };
      await copies.answered(key, ask.batch, answer);
      return answer;
    }
    if (d.me !== ask.me) return { refused: 'That version is somebody else’s', applied: 0, v: 0 };
    const at = await take(key);
    if (at.source === null) throw new Error('that version could not be read');
    const no = refuse?.(at.source);
    if (no) return { refused: no, applied: 0, v: at.v };
    const { next, doc: after, entry } = await drafts.edit(d, ops, ask);
    const { fixes, reload } = ask.base === null ? { fixes: [], reload: false } : settleFixes(after, next.fixIds ?? [], next.forks);
    const answer = answerOf(next, ops, { v: entry.v, fixes, reload: reload || next.reload });
    await copies.answered(key, ask.batch, answer);
    return answer;
  }

  /** A batch on its way to the document that is to a part somebody else holds:
   *  it goes into a version of its writer's own, and this is their answer. Null
   *  when it is not. `past` says what the sender had not seen. */
  async function divert(name, ops, ask, past) {
    if (!(await busy(name)) || !(await of(name)).areas.some((a) => a.me !== ask.me)) return null;
    const to = await drafts.divert(name, ops, ask, past);
    if (!to) return null;
    lit.add(name);
    const { source, v } = await take(name);
    return { v, sha: shaOf(source), bytes: Buffer.byteLength(source), applied: 0, kept: to.ops.length, ops: [], forks: [], dropped: to.dropped, fixes: [], reset: true, drafted: { id: to.d.id, key: to.d.key, v: to.entry.v, part: to.area.id, by: to.area.who } };
  }

  /** Is this a change to a part somebody holds, made by nobody in the page? */
  const touches = async (name, source, ops) => (await busy(name)) && (await of(name)).areas.length > 0 && drafts.touches(name, source, ops);

  // ------------------------------------------------------ what a page can ask

  async function ask(name, { do: what, draft: id = null, part = null, ids = [], label = null, pieces = null }, me, { visitor = false } = {}) {
    const refuse = (says, status = 409) => { throw Object.assign(new Error(says), { status }); };
    if ((await take(name)).source === null) refuse(`no document "${name}"`, 404);
    const s = await of(name);
    const d = id === null ? null : s.drafts.find((x) => x.id === id) ?? null;
    const only = Array.isArray(pieces) ? pieces.map(String) : null;
    const done = async (out) => { await of(name); return out; };
    if (what === 'hold') {
      if (visitor) refuse('Only the owner of this page can keep a part of it for themselves.', 403);
      return done(await drafts.hold(name, { ...me, ids: ids.map(String).slice(0, 200), label: label ? String(label).slice(0, 80) : null }));
    }
    if (what === 'let go') {
      const a = (await drafts.areaOf(name, part)) ?? s.areas.find((x) => x.me === me.me);
      if (a && a.me !== me.me) refuse('Only whoever holds a part can let go of it.');
      if (a) await drafts.release(name, a.id);
      return done({});
    }
    if (what === 'keep mine') { const n = await drafts.open(name, { ...me, kind: 'mine' }); return done({ draft: { id: n.id, key: n.key } }); }
    if (!d) return { gone: true };
    const own = d.me === me.me;
    const holds = Boolean(d.offered) && s.areas.some((a) => a.me === me.me);
    if (what === 'take') return done(holds || own ? await drafts.takeIn(d, only) : refuse('That version was not offered to you.'));
    if (what === 'leave') return done(holds || own ? await drafts.leave(d) : refuse('That version was not offered to you.'));
    if (!own) refuse('That version is somebody else’s.');
    if (what === 'offer') return done(await drafts.offer(d));
    if (what === 'share') return done(await drafts.share(d));
    if (what === 'withdraw') return done(await drafts.withdraw(d));
    if (what === 'drop') { await drafts.close(name, d, 'dropped'); return done({}); }
    return refuse(`There is nothing called "${what}" to ask for.`, 422);
  }

  /** What is in one version, in pieces, and what taking it in would come to. */
  async function see(name, id, only, { me, visitor = false }) {
    const d = (await of(name)).drafts.find((x) => x.id === id);
    if (!d || (visitor && d.me !== me)) return { pieces: [], gone: true };
    return { ...(await drafts.plan(d, only)), pieces: (await drafts.pieces(d)).map(({ id: at, what, picks }) => ({ id: at, what, ops: picks.flatMap(({ e, ops }) => ops.map((i) => e.ops[i])) })) };
  }

  // ---------------------------------------------------------- what has changed

  /** The batches of a document or a copy, oldest first, as far back as `want`
   *  of them (or to where one of `vs` needs). */
  async function entriesOf(key, want) {
    const name = documentOf(key);
    const state = await versions.stateOf(name);
    const past = (await versions.entriesFrom(name, state, Math.max(0, state.v - want))).entries;
    const whole = past.length ? past : state.ring;
    if (!isOwn(key)) return whole;
    const d = await drafts.draftOf(key);
    return [...whole.filter((e) => !d || e.v <= d.start), ...(await copies.all(key)).filter((e) => !d || e.v > d.start)];
  }
  // The package says who by one word; the drive's agents go by the kind of writer.
  const plain = (entries) => entries.map((e) => (e.by ? e : { ...e, by: 'person' }));
  async function changes(key, { limit = 100, within = null }) {
    const { source, v } = await take(key);
    if (source === null) return null;
    let ids = null;
    if (within !== null) ids = new Set([within, ...[...(openDocument(source).outerOf(within) ?? '').matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1])]);
    return { v, changes: changesOf(plain(await entriesOf(key, 500)), { source, limit, within: ids }) };
  }
  async function takeBack(key, vs) {
    const { source, v } = await take(key);
    if (source === null) return null;
    const { source: _, ...plan } = planTakeBack(source, plain(await entriesOf(key, Math.max(500, v - Math.min(...vs) + 1))), vs);
    return { v, ...plan };
  }

  // ---------------------------------------------------------- names and ends

  /** A document or a folder has a new name: its versions follow it. Called with
   *  the files already moved and nothing queued. */
  async function moved(from, to) {
    let any = false;
    for (const file of await fsp.readdir(marbleDir).catch(() => [])) {
      if (!file.endsWith('.together.json')) continue;
      const name = unKey(file.slice(0, -'.together.json'.length));
      const now = name === from ? to : name.startsWith(`${from}/`) ? to + name.slice(from.length) : null;
      if (now === null) continue;
      any = true;
      const kept = JSON.parse(await fsp.readFile(path.join(marbleDir, file), 'utf8'));
      const rekey = (d) => ({ ...d, key: `${now}~${d.id}` });
      for (const d of kept.drafts ?? []) {
        const next = rekey(d);
        await fsp.rename(files.appPath(d.key), files.appPath(next.key)).catch(() => {});
        await fsp.rename(path.join(marbleDir, `${docKey(d.key)}.batches.jsonl`), path.join(marbleDir, `${docKey(next.key)}.batches.jsonl`)).catch(() => {});
      }
      await fsp.writeFile(path.join(marbleDir, `${docKey(now)}.together.json`), JSON.stringify({ ...kept, drafts: (kept.drafts ?? []).map(rekey), closed: (kept.closed ?? []).map(rekey) }));
      await fsp.rm(path.join(marbleDir, file), { force: true });
      lit.delete(name); holding.delete(name); faces.delete(name);
      lit.add(now);
    }
    // Read again from what was written: the package keeps them by name.
    if (any) drafts = make();
  }

  return {
    of, busy, edit, divert, touches, ask, see, changes, takeBack, moved, take, stateOf, seenBy, news,
    since: (key, v, me) => copies.since(key, v, me),
    closedAs: async (key) => { await of(documentOf(key)); return drafts.closedAs(key); },
    catchUp: async (name) => { if (await busy(name)) await drafts.catchUpAll(name); },
    get lit() { return [...lit]; },
    close() { clearInterval(timer); for (const t of told.values()) clearTimeout(t); },
  };
}
