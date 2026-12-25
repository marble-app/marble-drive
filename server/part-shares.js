// Shared parts: one part of a page, or one answer in a chat, for someone who
// has no Marble at all.
//
// A page's share link (server/shares.js) opens the page itself, live, on this
// drive. A shared part is a copy. It is taken when it is shared, it never
// changes afterwards, and whoever opens it changes their own copy in their own
// browser. So nothing they do comes back here, and nothing in the drive is
// reachable from it: `/p/<token>` answers with one self-contained page
// (runtime/part-player.js) and reads nothing but what was shared.
//
// Under `.marble/parts/`: `<id>.json` is what was shared, `<id>.png` its
// picture for a chat app to show, and `index.json` the list the owner turns
// links off from. The page is built when it is opened, not when it is shared,
// so a fix to the seal reaches the links already out there. The token is an id
// and a MAC of it, as a page's link is, under the same key.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { affordancesIn, partPage, readSpec } from '../runtime/part-player.js';

const ID = /^[A-Za-z0-9_-]{16}$/;

export function createPartShares({ dir, seal, runtimes, picture = null, log = console }) {
  const home = path.join(dir, 'parts');
  const indexFile = path.join(home, 'index.json');
  let loading = null;
  const load = () => (loading ??= fsp.readFile(indexFile, 'utf8').then(JSON.parse).then((l) => (Array.isArray(l) ? l.filter((s) => ID.test(s?.id)) : [])).catch(() => []));

  let writing = Promise.resolve();
  const write = (file, body) => {
    const run = async () => {
      await fsp.mkdir(home, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, body);
      await fsp.rename(tmp, file);
    };
    const done = writing.then(run, run);
    writing = done.catch(() => {});
    return done;
  };
  const save = async () => write(indexFile, `${JSON.stringify(await load(), null, 2)}\n`);

  const shape = async (s) => ({ id: s.id, title: s.title, kind: s.kind, from: s.from ?? null, made: s.made, opened: s.opened ?? null, href: `/p/${await seal.tokenOf('part', s.id)}` });

  /** What a spec needs to run, read from the runtimes this host serves. */
  async function needs(spec) {
    const [carrier, records, ease, kit, affordances] = await Promise.all([
      runtimes.carrier(), runtimes.records(), Promise.resolve(runtimes.ease?.()).catch(() => ''), runtimes.kit(), runtimes.affordances(affordancesIn(spec.html)),
    ]);
    return { carrier, records, ease: ease || '', kit, affordances };
  }

  /** The page for something not shared yet: the preview, and a saved file.
   *  Only the preview is built with `edit`, to be picked at in the panel. */
  async function build(raw, { edit = false, ...options } = {}) {
    const spec = readSpec(raw);
    return { spec, html: await partPage(spec, { ...await needs(spec), edit: edit ? await runtimes.edit() : '' }, { id: `file-${crypto.randomBytes(9).toString('base64url')}`, ...options }) };
  }

  async function make(raw, from = null) {
    const spec = readSpec(raw);
    const share = { id: crypto.randomBytes(12).toString('base64url'), title: spec.title, kind: spec.kind, from: from ? String(from).slice(0, 400) : null, made: new Date().toISOString() };
    await write(path.join(home, `${share.id}.json`), JSON.stringify(spec));
    (await load()).push(share);
    await save();
    // Its picture is taken after the link is handed over: it can take a few
    // seconds, and the link works without it.
    if (picture) photograph(share.id, spec).catch((err) => log.error?.(`[parts] no picture of ${share.id}: ${err.message}`));
    return shape(share);
  }
  const taking = new Map();
  function photograph(id, spec) {
    const work = (async () => {
      const png = await picture(partPage(spec, await needs(spec), { id }));
      if (png?.length && (await load()).some((s) => s.id === id)) await write(path.join(home, `${id}.png`), png);
    })().finally(() => taking.delete(id));
    taking.set(id, work);
    return work;
  }

  async function resolve(token) {
    const id = await seal.idOf('part', token);
    return id ? (await load()).find((s) => s.id === id) ?? null : null;
  }
  const specOf = async (share) => readSpec(JSON.parse(await fsp.readFile(path.join(home, `${share.id}.json`), 'utf8')));
  /** Its picture, waiting a little for one being taken: a chat app asks once,
   *  the moment the link is sent. */
  async function pictureOf(share, { wait = 0 } = {}) {
    const work = taking.get(share.id);
    if (work && wait) await Promise.race([work.catch(() => {}), new Promise((done) => setTimeout(done, wait).unref?.())]);
    return fsp.readFile(path.join(home, `${share.id}.png`)).catch(() => null);
  }

  async function page(share, about) {
    const spec = await specOf(share);
    return partPage(spec, await needs(spec), { id: share.id, about });
  }

  const list = async (from = null) => Promise.all((await load()).filter((s) => from === null || s.from === from).map(shape));

  /** Turn a link off: what was shared is deleted, not hidden. A copy someone
   *  saved, or has open, is theirs. */
  async function off(id) {
    const all = await load();
    const at = all.findIndex((s) => s.id === id);
    if (at < 0) return false;
    all.splice(at, 1);
    await save();
    await Promise.all(['json', 'png'].map((ext) => fsp.rm(path.join(home, `${id}.${ext}`), { force: true })));
    return true;
  }

  /** At most one write a minute for each. */
  async function opened(share) {
    const now = Date.now();
    if (share.opened && now - Date.parse(share.opened) < 60_000) return;
    share.opened = new Date(now).toISOString();
    await save();
  }

  async function moved(at) {
    let changed = false;
    for (const share of await load()) {
      const next = share.from && at(share.from);
      if (next && next !== share.from) { share.from = next; changed = true; }
    }
    if (changed) await save();
  }

  return { build, make, resolve, page, pictureOf, list, off, opened, moved, tokenOf: (id) => seal.tokenOf('part', id) };
}
