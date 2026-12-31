// The one place in this repo that reaches into the Marble package.
//
// Marble is the format and the machinery: it knows how to splice a byte range
// addressed by node id, how to refuse a batch that would destroy something, how
// to keep a gzipped restore point, and how to turn a gesture into ops with a
// model. None of that is Drive work, and reimplementing it here would be two
// answers to the same question.
//
// What it does not know about is folders, so everything above this line is the
// Drive's and everything below it is Marble's. Keeping the import in one module
// means the boundary is a file you can read rather than a habit spread across
// twenty of them — and when Marble grows the subpath exports for these, this is
// the only file that changes.
//
// Resolved by file URL rather than by package specifier on purpose: the package
// exports `./patcher` and `./collab`, but the carrier, history, and doctor are
// still reached as files. `@bdhmin/marble/package.json` *is* exported, which is
// what gives us the package root to resolve against.

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = new URL('./', import.meta.resolve('@bdhmin/marble/package.json'));

const load = (relative) => import(new URL(relative, ROOT).href);

const [patcher, guard, history, ops, intent, providers, scaffold, doctor, collab, element, both, ledger, drafts, changes] = await Promise.all([
  load('server/patcher.js'),
  load('server/guard.js'),
  load('server/history.js'),
  load('server/ops-schema.js'),
  load('server/intent.js'),
  load('server/providers/index.js'),
  load('bin/scaffold.js'),
  load('scripts/doctor.js'),
  load('server/collab.js'),
  load('server/versions.js'),
  load('server/both.js'),
  load('server/ledger.js'),
  load('server/drafts.js'),
  load('server/changes.js'),
]);

/** Absolute path to a file inside the Marble package — the carrier, the
 *  affordance library, the starter template. Read, never imported: these are
 *  served to a browser or spliced into a new document as text. */
export const enginePath = (relative) => fileURLToPath(new URL(relative, ROOT)); // decoded: the Mac's app folder has a space in it

export const { applyOp, applyOps, indexIds, knownIds, openDocument, parseSource, sliceOf } = patcher;
export const { guardOps } = guard;
export const {
  bytesOf,
  checkpoint,
  listCheckpoints,
  prune,
  readCheckpoint,
  readIndex,
  shaOf,
  writeAtomic,
} = history;
export const { OP, OP_TYPES } = ops;
// The agent tools read and check with the same functions the intent layer
// does: an agent is a third writer, not a second opinion about what an op is.
export const { collectSlices, repairOps, resolveIntent, validateOps } = intent;
export const { chooseProvider, loadProvider } = providers;
// The cut-point reader for `lib/affordances.js`. The gallery composes starters
// out of those parts rather than keeping a fourth copy of them.
export const { readParts } = scaffold;
// The format's own invariants, asked of a document arriving from outside. The
// alternative was a second opinion written here, which would drift.
export const { examine } = doctor;
// parse5, as Marble has it: DPML's validator reads a document with it
// (server/dpml.js). Resolved from the package, never by a path into it, since
// npm hoists it beside marble on a sprite and a linked checkout keeps it inside.
export const parse5Url = pathToFileURL(createRequire(new URL('package.json', ROOT)).resolve('parse5')).href;
export const { classifyOverlap, createTouched, diffSources, forkAlt, idsOfOps, mergeOps, mergeWrite } = collab;
// What one element has been, and the ops that make it that again
// (server/element-past.js).
export const { authorOf, planRewind, versionsOf } = element;

// Several people in one document (server/together.js): both sides of a clash,
// private versions and held parts, and the list of what has changed.
export const { rebaseBoth } = both;
export const { createLedger, missedIn, ownIn } = ledger;
export const { createDrafts } = drafts;
export const { changesOf, planTakeBack } = changes;
