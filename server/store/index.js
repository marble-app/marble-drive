// The seam.
//
// This is the fifty-line change the vision calls the highest-leverage one in the
// plan, and it is a seam rather than a refactor because of what it makes cheap
// later: a store per account at G2, a store that syncs at G4, a store over
// object storage the first time somebody's drive outgrows a disk. Each of those
// is a sibling of `fs-store.js`. None of them is a change to a route.
//
// The contract, in full. Every path is a Drive path — segments joined by
// slashes, no extension, `''` for the root — and every method that takes one
// validates it through `../paths.js`.
//
//   ready()                          make whatever the store needs to exist
//   read(path)          → string|null
//   readRaw(path)       → {path,name,ext,bytes,open()}|null   a file that is not a document
//   putFile(path, stream, {limit}) → {path, bytes}   refuses to overwrite
//   placeFile(path, from) → {path, bytes}  link a file already on this volume into place, refusing to overwrite
//   replaceFile(path, text, {was}) → {path, bytes, modified, version}  an edited file over the one it was; 409 if `was` is stale
//   has(path)           → boolean          a document is there
//   hasFolder(path)     → boolean          a folder is there
//   hasFile(path)       → boolean          something that is neither is there
//   stat(path)          → entry|null       {kind,path,name,folder,title,day,nodes,bytes,modified,created,icon?,favicons?}
//                                          icon: the document's own favicon, a data URI, when not the marble
//                                          favicons: the page a drive tunes new apps' marks in
//   list({folder,recursive,files}) → entry[]  flat, newest first, folders included;
//                                            `files` adds kind:'file' for what is
//                                            in the folder but is not a document
//   tree({folder,files}) → folder node with `children`; files included unless
//                          `files` is false
//                          a folder that is its own git repository carries
//                          `repo: true`
//   treeSince({folder,files,since,unless}) → {v, tree} | {v, patch} | {v, same: true}
//                          what changed since an earlier answer's `v`
//                          (live-index.js); `v` is null while nothing watches
//   write(path, source, {label, ops}) → {path, bytes, sha}
//   mark(path, source, label)              a restore point for a state nobody replaced
//   create(path, source)                   refuses to overwrite
//   mkdir(path)
//   move(from, to)                         all three kinds, history follows a document
//   trash(path)         → {id, path, kind} recoverable, all three kinds
//   listTrash()         → entry[]
//   untrash(id, {to})
//   history(path)       → checkpoint[]     newest first
//   snapshot(path, sha) → string|null
//   thinHistory(path)
//   blobs               → {put, get, head}
//
// Anything prefixed `_fs` is not part of the contract. It exists because
// `fs.watch` needs a real directory, and a store that cannot be watched would
// have to be polled. `_fsIndex` is how the watcher tells the store's kept
// listing what changed (live-index.js).

import { createFsStore } from './fs-store.js';

export function createStore({ root, kind = 'fs' }) {
  if (kind !== 'fs') throw new Error(`no store named "${kind}" — there is: fs`);
  return createFsStore({ root });
}

export { createFsStore };
