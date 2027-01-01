// The store, backed by a directory.
//
// This is the implementation the seam exists to make replaceable. Everything in
// it is filesystem arithmetic; nothing above it knows that a document is a file
// or that a folder is a directory, which is the whole point — G2 wants a store
// per account and G4 wants one that syncs, and both should be a sibling of this
// file rather than a rewrite of the routes.
//
// Layout under the drive root:
//
//   <root>/…/<name>.mrbl        the documents. Folders are folders.
//   <root>/.marble/             the one bookkeeping tree (history, ops, blobs)
//   <root>/.marble/trash/       what was deleted, and the journal that says
//                               where each piece came from
//
// A document's identity is its path without the extension. `work/q3/notes` is
// the name in every API, in every log line, and in the URL.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import {
  bytesOf,
  checkpoint,
  listCheckpoints,
  prune,
  readCheckpoint,
  readIndex,
  shaOf,
  writeAtomic,
} from '../engine.js';
import {
  DOC_EXT,
  PathError,
  docKey,
  unKey,
  isValidPath,
  joinPath,
  parsePath,
  resolveUnder,
  splitPath,
  titleize,
} from '../paths.js';
import { createBlobs } from './blobs.js';
import { createLiveIndex } from './live-index.js';
import { HOST_MARKS, SPACE_META } from '../favicon.js';

const HIDDEN = /^\./;

// Folders, then documents, then everything else: the order a Drive shows a
// folder in, and the order a tile draws its cells in. One of these, because
// the trash draws the same cells from the same order.
const KIND_RANK = { folder: 0, doc: 1, file: 2 };

/** The extension, lowercased, without the dot. `''` for a name that has none —
 *  and for `Makefile`, whose only dot is nowhere, not at position zero. */
export const extOf = (name) => {
  const at = String(name).lastIndexOf('.');
  return at < 1 ? '' : name.slice(at + 1).toLowerCase().slice(0, 16);
};

const titleOf = (source, fallback) =>
  source.match(/<title>([^<]*)<\/title>/i)?.[1].trim() || fallback;

// The day a document says it is about, or null for the documents that are not
// about a day — which is most of them. A file name is the usual place to put a
// date, but a name is free to become a title instead, and then the date has
// nowhere else to live. So a document that cares states it in its own head and
// the Drive believes the document over the filename.
const dayOf = (source) =>
  source.match(
    /<meta[^>]+name="(?:day|newsletter):date"[^>]+content="(\d{4}-\d{2}-\d{2})"/i,
  )?.[1] ?? null;

// The icon a document draws for itself, when it is its own: a data URI in its
// head, because a .mrbl is one file (server/favicon.js). The marble the host
// hands out, flat or the glass one before it, says nothing about which
// document this is, so it is left out, and so is anything but a picture, or
// one too big to be an icon. A mark drawn from the drive's space is the
// document's own: no other document has it.
const ICON_MAX = 8 * 1024;
const iconOf = (source) => {
  const end = source.search(/<\/head>/i);
  const head = end < 0 ? source.slice(0, 65536) : source.slice(0, end);
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/\brel=["']?(?:shortcut )?icon\b/i.test(tag)) continue;
    const href = tag.match(/\bhref=(?:"([^"]*)"|'([^']*)')/i);
    const uri = href?.[1] ?? href?.[2] ?? '';
    if (uri.startsWith('data:image/') && uri.length <= ICON_MAX && !HOST_MARKS.has(uri)) return uri;
    return null;
  }
  return null;
};

// Whether this is the page a drive tunes its marks in (server/favicon.js),
// asked of the head alone, so a document that only quotes the tag is not one.
const isStudio = (source) => {
  const end = source.search(/<\/head>/i);
  return SPACE_META.test(end < 0 ? source.slice(0, 65536) : source.slice(0, end));
};

// What a .mrbl document is worth measuring in — how much of it a hand or a model
// can address. Kept identical to Marble's own count so two hosts agree.
const nodesOf = (source) => (source.match(/data-marble-id="/g) ?? []).length;

// Restore points at a human pace: a write that asks to be paced (a keystroke's
// batch, server/app.js) takes one only when the document's newest is older
// than this. Gzipping an 11 MB page on every setAttr made 90 × 1.3 MB
// snapshots in a minute; one every five minutes of typing is what anybody
// could want back. Everything else — a labelled write — always takes one.
const MIN_INTERVAL = 5 * 60 * 1000;

const minInterval = () => {
  const n = Number(process.env.MARBLE_HISTORY_MIN_INTERVAL_MS);
  return Number.isFinite(n) && n >= 0 && process.env.MARBLE_HISTORY_MIN_INTERVAL_MS !== '' ? n : MIN_INTERVAL;
};

export function createFsStore({ root, historyMinInterval = null }) {
  const abs = (docPath) => resolveUnder(root, docPath);
  const fileOf = (docPath) => `${abs(docPath)}${DOC_EXT}`;
  const marbleDir = path.join(root, '.marble');
  const trashDir = path.join(marbleDir, 'trash');
  const trashLog = path.join(marbleDir, 'trash.jsonl');

  const blobs = createBlobs({ dir: path.join(marbleDir, 'blobs') });

  const exists = (file) =>
    fsp
      .access(file)
      .then(() => true)
      .catch(() => false);

  // ------------------------------------------------------------------ reading

  async function read(docPath) {
    return fsp.readFile(fileOf(parsePath(docPath, { allowRoot: false })), 'utf8').catch(() => null);
  }

  /** A cheap fingerprint of a document's file — inode, size, change time —
   *  that moves whenever anyone writes it, in place or by rename. Lets a
   *  writer ask "is the file still the one I read?" without reading it. */
  async function version(docPath) {
    const info = await fsp.stat(fileOf(parsePath(docPath, { allowRoot: false }))).catch(() => null);
    return info ? `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}` : null;
  }

  async function has(docPath) {
    return exists(fileOf(parsePath(docPath, { allowRoot: false })));
  }

  /**
   * The bytes of a file that is not a document — what `list({files:true})`
   * turned up. Its path carries its extension, so unlike every other read here
   * nothing is appended to it.
   *
   * Refuses a `.mrbl`: a document is served as the app it is, and a second way
   * to get at its source would be a second answer to what opening it means.
   *
   * `open()` rather than the bytes, because a drive is allowed to hold a 400 MB
   * video and a store that reads one into a Buffer to answer a GET is a store
   * that falls over on the file it was asked for.
   */
  async function readRaw(filePath) {
    const clean = parsePath(filePath, { allowRoot: false });
    if (clean.endsWith(DOC_EXT)) throw new PathError('a .mrbl is a document, not a file');
    const at = abs(clean);
    const info = await fsp.stat(at).catch(() => null);
    if (!info || !info.isFile()) return null;
    const { name } = splitPath(clean);
    return {
      path: clean,
      name,
      ext: extOf(name),
      bytes: info.size,
      modified: info.mtimeMs,
      // Where it is on this disk, for the one reader that needs a path rather
      // than a stream: the thumbnailer hands the file to the system's own.
      at,
      // `{start, end}` is a byte range, inclusive, the way HTTP says it — a
      // song is played by seeking into it, not by reading it from the top.
      open: (range) => fs.createReadStream(at, range),
    };
  }

  /**
   * A file that is not a document, written from a stream — the song dropped
   * beside the mashup, the cover image beside the zine. The body is streamed to
   * disk rather than collected, for the same reason `readRaw` answers with
   * `open()`: an album of WAVs is a normal thing to drag in.
   *
   * Written beside its destination under a hidden name and then linked into
   * place, so a half-arrived upload is never listed, and linked rather than
   * renamed so that a name somebody took in the meantime is refused instead of
   * replaced. Picking a free name is the caller's job.
   */
  async function putFile(filePath, input, { limit = Infinity } = {}) {
    const clean = parsePath(filePath, { allowRoot: false });
    if (clean.endsWith(DOC_EXT)) throw new PathError('a .mrbl is a document, not a file');
    const at = abs(clean);
    const dir = path.dirname(at);
    await fsp.mkdir(dir, { recursive: true });
    const part = path.join(dir, `.${path.basename(at)}.${process.pid}.${Date.now()}.part`);
    let bytes = 0;
    try {
      await pipeline(
        input,
        async function* (source) {
          for await (const chunk of source) {
            bytes += chunk.length;
            if (bytes > limit) {
              const err = new Error(`that file is larger than ${limit} bytes`);
              err.status = 413;
              throw err;
            }
            yield chunk;
          }
        },
        fs.createWriteStream(part, { flags: 'wx' }),
      );
      await fsp.link(part, at);
      wrote(clean);
    } catch (err) {
      if (err.code === 'EEXIST') throw new PathError(`"${clean}" is already there`);
      throw err;
    } finally {
      await fsp.rm(part, { force: true });
    }
    return { path: clean, bytes };
  }

  /**
   * A file that arrived somewhere else on this volume (an upload assembled in
   * `.marble/uploads/`), linked into place. The same rules as `putFile`: not a
   * document, and a name somebody took in the meantime is refused, never
   * replaced. The source is removed once the file is in place.
   */
  async function placeFile(filePath, from) {
    const clean = parsePath(filePath, { allowRoot: false });
    if (clean.endsWith(DOC_EXT)) throw new PathError('a .mrbl is a document, not a file');
    const at = abs(clean);
    await fsp.mkdir(path.dirname(at), { recursive: true });
    try {
      await fsp.link(from, at);
    } catch (err) {
      if (err.code === 'EEXIST') throw new PathError(`"${clean}" is already there`);
      throw err;
    }
    wrote(clean);
    await fsp.rm(from, { force: true });
    const info = await fsp.stat(at);
    return { path: clean, bytes: info.size };
  }

  /**
   * A file that is not a document, written over with new text: an edit made
   * in the file viewer (server/file-view.js). The only write here that
   * replaces a file, so it asks two things first: that the file is still
   * there and still a file, and, when `was` is given, that it is still the
   * version the editor read (`${bytes}-${mtime}`), so an edit made against a
   * copy somebody has since changed is refused rather than laid over theirs.
   *
   * The copy it replaces is kept under `.marble/file-versions/`, the last
   * twenty per file, because a file has no restore points of its own and an
   * edit is the one thing here a person may want back. The new text is
   * written beside the file under a hidden name and renamed into place, so
   * nobody ever reads half of it, and keeps the old file's mode.
   */
  const FILE_VERSIONS_KEPT = 20;
  async function replaceFile(filePath, text, { was = null } = {}) {
    const clean = parsePath(filePath, { allowRoot: false });
    if (clean.endsWith(DOC_EXT)) throw new PathError('a .mrbl is a document, not a file');
    const at = abs(clean);
    const info = await fsp.stat(at).catch(() => null);
    if (!info || !info.isFile()) {
      const err = new Error(`no file "${clean}"`);
      err.status = 404;
      throw err;
    }
    const now = `${info.size}-${Math.round(info.mtimeMs)}`;
    if (was && was !== now) {
      const err = new Error('the file changed since it was opened');
      err.status = 409;
      err.version = now;
      throw err;
    }
    const kept = path.join(marbleDir, 'file-versions', ...clean.split('/'));
    await fsp.mkdir(kept, { recursive: true });
    const stamp = new Date(info.mtimeMs).toISOString().replace(/[:.]/g, '-');
    await fsp.copyFile(at, path.join(kept, `${stamp}.${extOf(clean) || 'txt'}`));
    const old = (await fsp.readdir(kept)).sort();
    for (const name of old.slice(0, Math.max(0, old.length - FILE_VERSIONS_KEPT))) {
      await fsp.rm(path.join(kept, name), { force: true });
    }
    const part = path.join(path.dirname(at), `.${path.basename(at)}.${process.pid}.${Date.now()}.part`);
    try {
      await fsp.writeFile(part, text, { flag: 'wx', mode: info.mode & 0o777 });
      await fsp.rename(part, at);
    } finally {
      await fsp.rm(part, { force: true });
    }
    wrote(clean);
    const after = await fsp.stat(at);
    return { path: clean, bytes: after.size, modified: after.mtimeMs, version: `${after.size}-${Math.round(after.mtimeMs)}` };
  }

  async function hasFolder(folderPath) {
    const at = abs(parsePath(folderPath));
    return fsp
      .stat(at)
      .then((s) => s.isDirectory())
      .catch(() => false);
  }

  /** Something is there and it is neither a document nor a folder — the third
   *  kind, whose path carries its own extension. Answers false rather than
   *  throwing for a path the grammar refuses, because every caller is asking
   *  "is this one of those" and not "is this legal". */
  async function hasFile(filePath) {
    try {
      const clean = parsePath(filePath, { allowRoot: false });
      if (clean.endsWith(DOC_EXT)) return false;
      const info = await fsp.stat(abs(clean)).catch(() => null);
      return Boolean(info?.isFile());
    } catch {
      return false;
    }
  }

  // What a document says about itself (its title, its day, how many nodes it
  // has, its own icon) costs reading all of it, and a tree asks for every document each time
  // a page draws its sidebar: fifty megabytes for a drive of a hundred
  // documents. So it is kept per file until the file changes. The stat is
  // still taken every time and is what says so: a write through the host, an
  // agent's editor or a copy from Finder each move the change time.
  const facts = new Map();
  // A match V8 hands back is a slice of the string it came from, and keeps all
  // of it alive: a title held here held its whole document, twice its size on
  // disk for a document past Latin-1 (most of them). On the PC that was 315 MB
  // of a 1.2 GB idle heap (2026-11-10). So what is kept is a copy of its own.
  const own = (text) => (typeof text === 'string' ? Buffer.from(text, 'utf8').toString('utf8') : text);

  async function factsOf(file, info) {
    const was = facts.get(file);
    if (was && was.mtimeMs === info.mtimeMs && was.ctimeMs === info.ctimeMs && was.size === info.size) return was;
    const source = await fsp.readFile(file, 'utf8').catch(() => null);
    if (source === null) {
      facts.delete(file);
      return null;
    }
    const next = { mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, size: info.size, title: own(titleOf(source, null)), day: own(dayOf(source)), nodes: nodesOf(source), icon: own(iconOf(source)), favicons: isStudio(source) };
    facts.set(file, next);
    return next;
  }

  async function stat(docPath) {
    const clean = parsePath(docPath, { allowRoot: false });
    const file = fileOf(clean);
    const info = await fsp.stat(file).catch(() => null);
    const known = info?.isFile() ? await factsOf(file, info) : null;
    if (!known) {
      facts.delete(file);
      return null;
    }
    const { parent, name } = splitPath(clean);
    const { icon, favicons } = known;
    return {
      kind: 'doc',
      path: clean,
      name,
      folder: parent,
      title: known.title ?? titleize(name),
      day: known.day,
      nodes: known.nodes,
      bytes: info.size,
      modified: info.mtimeMs,
      created: info.birthtimeMs || info.ctimeMs,
      ...(icon ? { icon } : {}),
      ...(favicons ? { favicons: true } : {}),
    };
  }

  // One name in a folder that is not itself a folder, as a listing shows it:
  // a document's stat, a file's size and time. The same whether the folder
  // is being walked or kept (./live-index.js), so the two cannot disagree.
  async function entryOf(relative, name) {
    const child = joinPath(relative, name);
    // A name the grammar refuses is a file somebody put there by hand. It
    // is not addressable, so it is not listed — but it is not deleted or
    // complained about either, because it is their folder.
    if (!name.endsWith(DOC_EXT)) {
      if (!isValidPath(child)) return null;
      const info = await fsp.stat(path.join(abs(relative), name)).catch(() => null);
      if (!info) return null;
      // The path of a file keeps its extension, because that *is* its
      // address — `atlas.json` and `atlas.md` are two files, and a
      // document's path drops `.mrbl` only because every document has it.
      return {
        kind: 'file',
        path: child,
        name,
        folder: relative,
        title: name,
        ext: extOf(name),
        bytes: info.size,
        modified: info.mtimeMs,
      };
    }
    const docPath = child.slice(0, -DOC_EXT.length);
    if (!isValidPath(docPath)) return null;
    return stat(docPath);
  }

  // The listing kept in memory while a watcher tells it what changed. Paths
  // reaching it come off the disk or through the grammar, so a join is
  // enough to find them.
  const index = createLiveIndex({
    abs: (relative) => (relative === '' ? root : path.join(root, ...relative.split('/'))),
    entryOf,
  });

  // A write of this store's own, said to the index before whoever made it
  // tells anybody: the watcher hears it too, but a beat later. Every level,
  // because a write may have made the folders it is in.
  const wrote = (relative) => {
    const parts = relative.split('/');
    for (let i = parts.length; i > 0; i--) index.saw(parts.slice(0, i).join('/'));
  };
  const wroteDoc = (docPath) => wrote(`${docPath}${DOC_EXT}`);

  /**
   * Every document and every folder under `folder`, newest first. Flat by
   * design: the tree is composed from this rather than walked twice, so there
   * is one traversal and one place that decides what is hidden.
   *
   * `files` adds the third kind: everything in the folder that is not a
   * Marble document and not a folder — the bibliography beside the paper, the
   * cover images, the JSON a script reads. They are off by default because
   * every caller that says "documents" means documents, and on for `tree()`,
   * which is what a Drive draws a folder from. A folder that holds them and
   * says nothing about them is a folder that loses them.
   */
  async function list({ folder = '', recursive = true, files = false } = {}) {
    const base = parsePath(folder);
    if (index.live) {
      await index.ensure(base, { deep: recursive });
      return index.entries(base, { recursive, files }).sort((a, b) => b.modified - a.modified);
    }

    // Every entry of a folder at once, and every folder under it at once: a
    // drive of two thousand files is two thousand stats, and one after the
    // other they were most of what a tree cost. Each folder's entries come
    // back in the order it read them, so the result is the same as walking
    // one at a time.
    async function walk(relative) {
      const here = abs(relative);
      const entries = await fsp.readdir(here, { withFileTypes: true }).catch(() => []);
      // Before the dotfiles are dropped: a folder with its own `.git` (a
      // directory, or a file in a worktree) is a repository, and the tree says
      // so here because the entries are already in hand (server/git.js).
      const repo = entries.some((entry) => entry.name === '.git');
      const each = await Promise.all(entries.map(async (entry) => {
        if (HIDDEN.test(entry.name)) return [];
        const child = joinPath(relative, entry.name);
        if (entry.isDirectory()) {
          const [info, inside] = await Promise.all([
            fsp.stat(path.join(here, entry.name)).catch(() => null),
            recursive ? walk(child) : [],
          ]);
          return [{
            kind: 'folder',
            path: child,
            name: entry.name,
            folder: relative,
            title: titleize(entry.name),
            modified: info?.mtimeMs ?? 0,
            ...(inside.repo ? { repo: true } : {}),
          }, ...inside];
        }
        if (!files && !entry.name.endsWith(DOC_EXT)) return [];
        const info = await entryOf(relative, entry.name);
        return info ? [info] : [];
      }));
      const found = each.flat();
      if (repo) found.repo = true;
      return found;
    }

    const out = await walk(base);
    return out.sort((a, b) => b.modified - a.modified);
  }

  /** The same entries, nested. Folders carry `children`; documents and files
   *  are leaves. `files: false` leaves the files out, for a caller that only
   *  draws folders and documents (the shell's sidebar). */
  async function tree({ folder = '', files = true } = {}) {
    const base = parsePath(folder);
    if (index.live) {
      await index.ensure(base);
      return index.tree(base, { files });
    }
    const flat = await list({ folder: base, recursive: true, files });

    const folders = new Map();
    folders.set(base, { kind: 'folder', path: base, name: splitPath(base).name, folder: splitPath(base).parent, title: base === '' ? 'My Drive' : titleize(splitPath(base).name), children: [] });

    for (const entry of flat) {
      if (entry.kind !== 'folder') continue;
      folders.set(entry.path, { ...entry, children: [] });
    }
    for (const entry of flat) {
      const parent = folders.get(entry.folder) ?? folders.get(base);
      parent.children.push(entry.kind === 'folder' ? folders.get(entry.path) : entry);
    }
    // Folders, then documents, then everything else, each newest first — the
    // order a Drive shows, and the order of how much the folder is about them.
    const order = (node) => {
      node.children.sort((a, b) =>
        a.kind === b.kind ? b.modified - a.modified : KIND_RANK[a.kind] - KIND_RANK[b.kind],
      );
      for (const child of node.children) if (child.kind === 'folder') order(child);
    };
    const rootNode = folders.get(base);
    order(rootNode);
    return rootNode;
  }

  /** The tree, or what changed in it since a page last had it. `since` is
   *  the `v` a previous answer carried; the answer is `{v, same: true}`,
   *  `{v, patch}` (./live-index.js, `changesSince`) or `{v, tree}`. `v` is
   *  null, and the answer always the tree, while nothing watches the drive.
   *  `unless` is a `v` the caller already holds the whole tree at: then
   *  `{v, kept: true}`, and nothing is assembled. */
  async function treeSince({ folder = '', files = true, since = null, unless = null } = {}) {
    const base = parsePath(folder);
    if (!index.live) return { v: null, tree: await tree({ folder: base, files }) };
    await index.ensure(base);
    const v = index.token();
    // The caller already holds the whole answer at this number.
    if (unless && unless === v && !since) return { v, kept: true };
    const delta = since ? index.changesSince(since, base, { files }) : null;
    return delta ? { v, ...delta } : { v, tree: index.tree(base, { files }) };
  }

  // ------------------------------------------------------------------ writing

  /**
   * The write every other write goes through. A restore point is taken of what
   * is being replaced *before* the bytes move, and the write itself is atomic —
   * a crash in the middle leaves the old file, never half of a new one.
   */
  //
  // `paced` writes (ops filed while someone works) take that restore point only
  // when the document's newest one is older than MARBLE_HISTORY_MIN_INTERVAL_MS
  // — and then skip reading the prior file at all. `checkpointed` in the
  // answer says whether one was taken.
  async function write(docPath, source, { label = 'ops', ops = [], paced = false } = {}) {
    const clean = parsePath(docPath, { allowRoot: false });
    const file = fileOf(clean);
    await fsp.mkdir(path.dirname(file), { recursive: true });

    let checkpointed = false;
    if (!paced || (await due(clean))) {
      const prior = await fsp.readFile(file, 'utf8').catch(() => null);
      if (prior !== null) {
        // A failure here must cost the restore point, never the edit.
        checkpointed = Boolean((await keep(clean, prior, { label, ops }))?.saved);
      }
    }
    await writeAtomic(file, source);
    wroteDoc(clean);
    return { path: clean, bytes: bytesOf(source), sha: shaOf(source), checkpointed };
  }

  // docKey → when its newest restore point was taken (or found to exist).
  const lastPoint = new Map();

  async function due(clean) {
    const key = docKey(clean);
    if (!lastPoint.has(key)) {
      const newest = (await readIndex(key).catch(() => [])).at(-1);
      lastPoint.set(key, newest?.t ?? 0);
    }
    return Date.now() - lastPoint.get(key) >= (historyMinInterval ?? minInterval());
  }

  async function keep(clean, source, options) {
    const made = await checkpoint(docKey(clean), source, options).catch(() => null);
    if (made) lastPoint.set(docKey(clean), Date.now());
    return made;
  }

  /** A restore point for a state nobody is replacing — opening, first sight,
   *  an agent's turn starting, an edit from outside. Never paced. */
  async function mark(docPath, source, label) {
    return keep(parsePath(docPath, { allowRoot: false }), source, { label });
  }

  async function create(docPath, source) {
    const clean = parsePath(docPath, { allowRoot: false });
    if (await has(clean)) throw new PathError(`"${clean}" already exists`);
    return write(clean, source, { label: 'created' });
  }

  async function mkdir(folderPath) {
    const clean = parsePath(folderPath, { allowRoot: false });
    if (await has(clean)) throw new PathError(`"${clean}" is a document, not a folder`);
    await fsp.mkdir(abs(clean), { recursive: true });
    wrote(clean);
    return { path: clean };
  }

  /**
   * Move or rename, for a document or a folder — one operation, because on a
   * filesystem they are one operation and pretending otherwise would give the
   * Drive two code paths that can disagree.
   *
   * The history follows the document. It is keyed by path, so a move that left
   * the snapshots behind would be a rename that quietly costs you your undo.
   * A file that is not a document has no history to follow — the drive is not
   * its editor — so for that kind this is only the rename.
   */
  async function move(fromPath, toPath) {
    const from = parsePath(fromPath, { allowRoot: false });
    const to = parsePath(toPath, { allowRoot: false });
    if (from === to) return { from, to, moved: false };
    if (to.startsWith(`${from}/`)) throw new PathError('a folder cannot be moved inside itself');

    const isDoc = await has(from);
    const isFolder = !isDoc && (await hasFolder(from));
    const isFile = !isDoc && !isFolder && (await hasFile(from));
    if (!isDoc && !isFolder && !isFile) throw new PathError(`nothing at "${from}"`);
    // A document's file is `name.mrbl`, so it and a folder called `name` sit side
    // by side: a folder may join a document of its name, and the other way
    // about, as they do in a drive where an app keeps its files beside it.
    const taken = isDoc ? await has(to) : isFolder ? (await hasFolder(to)) || (await hasFile(to)) : (await has(to)) || (await hasFolder(to)) || (await hasFile(to));
    if (taken) {
      throw new PathError(`"${to}" already exists`);
    }

    const source = isDoc ? fileOf(from) : abs(from);
    const target = isDoc ? fileOf(to) : abs(to);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.rename(source, target);
    if (isDoc) {
      wroteDoc(from);
      wroteDoc(to);
    } else {
      wrote(from);
      wrote(to);
    }

    if (isDoc) await renameHistory(from, to);
    else if (isFolder) await renameHistories(from, to);
    return { from, to, moved: true, kind: isDoc ? 'doc' : isFolder ? 'folder' : 'file' };
  }

  // Every document under a folder moved with it, and so does its history. Which
  // ones have any is read from the histories' own names, never from a listing
  // of the folder: a listing is what other readers share, and one taken just as
  // the folder lands can miss it, leaving the pasts of everything in it behind.
  // A history whose document is not in the folder (deleted, and waiting in the
  // trash under its old path) stays where it is.
  async function renameHistories(from, to) {
    const under = `${docKey(from)}%2F`;
    for (const key of [...lastPoint.keys()]) if (key.startsWith(under)) lastPoint.delete(key);
    const keys = new Set();
    for (const name of await fsp.readdir(marbleDir).catch(() => [])) {
      if (!name.startsWith(under)) continue;
      const key = name.replace(/\.(ops|history|intents)\.jsonl$/, '');
      if (key === name) continue;
      keys.add(key);
      // A sealed segment of an op log is `<docKey>@<first>-<last>`.
      keys.add(key.replace(/@\d+-\d+$/, ''));
    }
    for (const name of await fsp.readdir(path.join(marbleDir, 'history')).catch(() => [])) {
      if (name.startsWith(under)) keys.add(name);
    }
    for (const key of keys) {
      const now = `${to}/${unKey(key.slice(under.length))}`;
      if (await exists(fileOf(now))) await renameHistory(unKey(key), now);
    }
  }

  // The history of a document is an index file and a directory of blobs, both
  // named after it. Renaming them is the whole of "history follows the file".
  async function renameHistory(from, to) {
    lastPoint.delete(docKey(from));
    lastPoint.delete(docKey(to));
    const pairs = [
      [`${docKey(from)}.history.jsonl`, `${docKey(to)}.history.jsonl`],
      [`${docKey(from)}.ops.jsonl`, `${docKey(to)}.ops.jsonl`],
      [`${docKey(from)}.intents.jsonl`, `${docKey(to)}.intents.jsonl`],
      [path.join('history', docKey(from)), path.join('history', docKey(to))],
    ];
    // The op log's sealed segments (server/oplog.js): `<docKey>@<first>-<last>.ops.jsonl`.
    for (const name of await fsp.readdir(marbleDir).catch(() => [])) {
      if (name.startsWith(`${docKey(from)}@`) && name.endsWith('.ops.jsonl')) {
        pairs.push([name, `${docKey(to)}${name.slice(docKey(from).length)}`]);
      }
    }
    for (const [was, now] of pairs) {
      const source = path.join(marbleDir, was);
      if (!(await exists(source))) continue;
      const target = path.join(marbleDir, now);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.rename(source, target).catch(() => {});
    }
  }

  // -------------------------------------------------------------------- trash

  /**
   * Deleting moves the bytes somewhere they are still readable and writes down
   * where they came from. A Drive whose delete is `rm` is a Drive you cannot
   * hand to anybody, and the history tree is no help for a file that is gone —
   * it is keyed by a path that no longer resolves.
   */
  async function trash(docPath) {
    const clean = parsePath(docPath, { allowRoot: false });
    const isDoc = await has(clean);
    const isFolder = !isDoc && (await hasFolder(clean));
    const isFile = !isDoc && !isFolder && (await hasFile(clean));
    if (!isDoc && !isFolder && !isFile) throw new PathError(`nothing at "${clean}"`);

    const id = `${Date.now().toString(36)}-${shaOf(clean).slice(0, 8)}`;
    await fsp.mkdir(trashDir, { recursive: true });
    // A folder and a plain file both keep their bytes under the bare id; only a
    // document gets an extension, because `.mrbl` is the one this store adds
    // back on the way in. The journal is what says which is which.
    const target = path.join(trashDir, isDoc ? `${id}${DOC_EXT}` : id);
    await fsp.rename(isDoc ? fileOf(clean) : abs(clean), target);
    if (isDoc) wroteDoc(clean);
    else wrote(clean);

    const entry = { id, t: Date.now(), path: clean, kind: isDoc ? 'doc' : isFolder ? 'folder' : 'file' };
    await fsp.appendFile(trashLog, `${JSON.stringify(entry)}\n`);
    return entry;
  }

  async function listTrash() {
    const log = await fsp.readFile(trashLog, 'utf8').catch(() => '');
    const entries = new Map();
    for (const line of log.split('\n')) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        // Later lines win: a restore appends `{id, restored:true}` rather than
        // rewriting the log, so the journal stays append-only.
        if (entry.restored) entries.delete(entry.id);
        else entries.set(entry.id, entry);
      } catch {
        // A truncated last line is what an interrupted append looks like.
      }
    }
    return Promise.all([...entries.values()].reverse().map(describe));
  }

  /**
   * A journal line says where something came from. A row also has to say what
   * it *is* — how big, how many nodes, what is inside — and until it did, a
   * trashed folder drew as "empty", which reads as "restoring this gives you
   * back nothing". The bytes are still sitting under `.marble/trash/<id>`, so
   * this is a question the store can answer; it just has to walk a tree that
   * is deliberately outside the addressable one.
   *
   * A folder reports kinds and a count rather than children, on purpose.
   * Nothing in the trash has an address, so handing back child paths would be
   * handing the Drive a list of links to nowhere. Nine kinds, because nine is
   * what a tile has room for.
   */
  async function describe(entry) {
    const at = path.join(trashDir, entry.kind === 'doc' ? `${entry.id}${DOC_EXT}` : entry.id);
    const { name } = splitPath(entry.path);

    if (entry.kind === 'doc') {
      const [info, source] = await Promise.all([
        fsp.stat(at).catch(() => null),
        fsp.readFile(at, 'utf8').catch(() => null),
      ]);
      return {
        ...entry,
        bytes: info?.size ?? 0,
        nodes: source === null ? 0 : nodesOf(source),
        title: source === null ? titleize(name) : titleOf(source, titleize(name)),
      };
    }

    if (entry.kind === 'file') {
      const info = await fsp.stat(at).catch(() => null);
      return { ...entry, bytes: info?.size ?? 0, ext: extOf(name) };
    }

    const inside = await fsp.readdir(at, { withFileTypes: true }).catch(() => []);
    const kinds = inside
      .filter((child) => !HIDDEN.test(child.name))
      .map((child) =>
        child.isDirectory() ? 'folder' : child.name.endsWith(DOC_EXT) ? 'doc' : 'file',
      )
      .sort((a, b) => KIND_RANK[a] - KIND_RANK[b]);
    return { ...entry, items: kinds.length, kinds: kinds.slice(0, 9) };
  }

  async function untrash(id, { to = null } = {}) {
    const entry = (await listTrash()).find((item) => item.id === id);
    if (!entry) throw new PathError(`nothing in the trash with id "${id}"`);

    let target = parsePath(to ?? entry.path, { allowRoot: false });
    // Something else may have taken the name in the meantime. Restoring beside
    // it beats refusing, and beats overwriting by a very long way.
    if ((await has(target)) || (await hasFolder(target)) || (await hasFile(target))) {
      const { parent, name } = splitPath(target);
      target = joinPath(parent, `${name} restored ${new Date(entry.t).toISOString().slice(0, 10)}`);
    }

    const source = path.join(trashDir, entry.kind === 'doc' ? `${entry.id}${DOC_EXT}` : entry.id);
    const destination = entry.kind === 'doc' ? fileOf(target) : abs(target);
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.rename(source, destination);
    if (entry.kind === 'doc') wroteDoc(target);
    else wrote(target);
    await fsp.appendFile(trashLog, `${JSON.stringify({ id: entry.id, restored: true, t: Date.now() })}\n`);
    return { ...entry, path: target };
  }

  // ------------------------------------------------------------------ history

  const history = (docPath) => listCheckpoints(docKey(parsePath(docPath, { allowRoot: false })));

  const snapshot = (docPath, sha) =>
    readCheckpoint(docKey(parsePath(docPath, { allowRoot: false })), sha);

  const thinHistory = (docPath) => prune(docKey(parsePath(docPath, { allowRoot: false })));

  // ------------------------------------------------------------------- bounds

  async function ready() {
    await fsp.mkdir(root, { recursive: true });
    await fsp.mkdir(marbleDir, { recursive: true });
    await fsp.mkdir(trashDir, { recursive: true });
    await blobs.ready();
  }

  return {
    kind: 'fs',
    root,
    marbleDir,
    blobs,
    ready,
    read,
    version,
    readRaw,
    putFile,
    placeFile,
    replaceFile,
    has,
    hasFolder,
    hasFile,
    stat,
    list,
    tree,
    treeSince,
    write,
    mark,
    create,
    mkdir,
    move,
    trash,
    listTrash,
    untrash,
    history,
    snapshot,
    thinHistory,
    // The escape hatch, named so it is obvious at a call site that something is
    // reaching past the seam. Only the watcher uses it, because `fs.watch`
    // takes a real directory and there is no honest way around that.
    _fsPath: (docPath = '') => abs(parsePath(docPath)),
    _fsFile: (docPath) => fileOf(parsePath(docPath, { allowRoot: false })),
    // What the watcher tells about the drive, so a listing need not walk it.
    _fsIndex: index,
    _fsWatchRoot: () => {
      fs.mkdirSync(root, { recursive: true });
      return root;
    },
  };
}
