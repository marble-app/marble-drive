// The path grammar.
//
// Marble's own name check refuses a slash, and that single character is the
// only reason its namespace is flat. This is that check loosened to segments
// joined by slashes — and it is deliberately its own module with no filesystem
// in it, because a path is a name in the Drive before it is anywhere on a disk.
//
// Everything a request says about where something is passes through `parsePath`
// first. There is no second place that decides whether `../` is allowed.

import path from 'node:path';

export const DOC_EXT = '.mrbl';

// Per segment, and the same shape Marble accepts for a whole flat name — so a
// document that was addressable there is addressable here, at the root, with
// one addition: the apostrophe. It is in "Dora's Days" and in half the folder
// names a person would write for themselves, it is an ordinary character on
// every filesystem this runs on, and refusing it made a folder that exists on
// disk hold nothing the Drive could see. The straight quote only — a curly one
// is a different character that looks the same, and two names that look alike
// and address differently is worse than refusing one of them.
const SEGMENT = /^[a-z0-9][a-z0-9._' -]*$/i;

// Reserved because the store keeps its own bookkeeping under the drive root and
// a document called `.marble` would be indistinguishable from it.
const RESERVED = new Set(['.marble', '.trash', '.blobs']);

const MAX_SEGMENTS = 16;
const MAX_SEGMENT = 64;

export class PathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PathError';
    this.status = 400;
  }
}

/**
 * A path as the Drive understands it: no leading slash, no trailing slash, no
 * empty segment, no `.` or `..`, nothing reserved. The empty string is the root
 * folder and is legal — it is what "My Drive" is a name for.
 *
 * Returns the normalised path. Throws PathError, which the routes turn into a
 * 400, rather than returning null: every caller would have had to check, and
 * the one that forgot would be the one that reached the filesystem.
 */
export function parsePath(input, { allowRoot = true } = {}) {
  if (input === undefined || input === null) input = '';
  if (typeof input !== 'string') throw new PathError('a path has to be a string');

  // A path arrives from three places — a URL tail, a JSON body, a drag — and
  // only the first is guaranteed decoded. Trimming the slashes here means the
  // callers do not each have their own opinion about `/work/` versus `work`.
  const trimmed = input.trim().replace(/^\/+|\/+$/g, '');

  if (trimmed === '') {
    if (allowRoot) return '';
    throw new PathError('a name is required');
  }

  if (trimmed.includes('\0')) throw new PathError('a path cannot contain a null byte');
  if (trimmed.includes('\\')) throw new PathError('a path separator is /, not \\');

  const segments = trimmed.split('/');
  if (segments.length > MAX_SEGMENTS) {
    throw new PathError(`a path is at most ${MAX_SEGMENTS} folders deep`);
  }

  for (const segment of segments) {
    if (segment === '') throw new PathError('a path cannot have an empty segment');
    if (segment === '.' || segment === '..') throw new PathError(`"${segment}" is not a folder`);
    if (segment.length > MAX_SEGMENT) {
      throw new PathError(`"${segment.slice(0, 24)}…" is longer than ${MAX_SEGMENT} characters`);
    }
    if (!SEGMENT.test(segment)) throw new PathError(`"${segment}" is not a usable name`);
    // A trailing dot or space is legal in this grammar and unrepresentable on
    // Windows, and a name that round-trips on one machine and not another is a
    // sync bug waiting for G4.
    if (/[. ]$/.test(segment)) throw new PathError(`"${segment}" cannot end in a dot or a space`);
    if (RESERVED.has(segment.toLowerCase())) throw new PathError(`"${segment}" is reserved`);
  }

  return segments.join('/');
}

/**
 * A document, or somebody's own version of one: `work/notes~3f9ab2c1` is a
 * version of `work/notes` (server/together.js). `~` is in no document's name,
 * so the two cannot be taken for each other. Only the routes a page talks to
 * its own document through accept one; everywhere else it is refused.
 */
const OWN = /^([^~]*)~([a-z0-9]{4,16})$/;
export function parseKey(input) {
  const m = typeof input === 'string' ? OWN.exec(input.trim().replace(/^\/+|\/+$/g, '')) : null;
  const doc = parsePath(m ? m[1] : input, { allowRoot: false });
  return m ? `${doc}~${m[2]}` : doc;
}
export const documentOf = (key) => key.split('~')[0];
export const isOwn = (key) => key.includes('~');

export const isValidPath = (input) => {
  try {
    parsePath(input, { allowRoot: false });
    return true;
  } catch {
    return false;
  }
};

/** The folder a path is in, and the last segment. `''` and the name, at the root. */
export function splitPath(docPath) {
  const at = docPath.lastIndexOf('/');
  return at < 0
    ? { parent: '', name: docPath }
    : { parent: docPath.slice(0, at), name: docPath.slice(at + 1) };
}

export const joinPath = (...parts) =>
  parts
    .filter((part) => part !== '' && part !== undefined && part !== null)
    .join('/')
    .replace(/\/+/g, '/');

/** `work/notes` is inside `work`, and inside ``. Nothing is inside itself. */
export const isInside = (docPath, folder) =>
  folder === '' ? docPath !== '' : docPath.startsWith(`${folder}/`);

/**
 * A path as one filesystem-safe token, for the places that need a flat key:
 * Marble's history index writes `<key>.history.jsonl` into one directory, and a
 * key with a slash in it would be a write into a folder nobody made. `%2F` is
 * reversible and is already what a URL would have called it.
 */
export const docKey = (docPath) => docPath.split('/').join('%2F');
export const unKey = (key) => key.split('%2F').join('/');

/**
 * Resolve a Drive path to a location under a root. The grammar above already
 * refuses `..`, and this checks the answer anyway: two independent reasons a
 * traversal cannot happen is the right number for the function that turns a
 * stranger's string into a filesystem call.
 */
export function resolveUnder(root, docPath) {
  const absolute = path.resolve(root, docPath);
  const base = path.resolve(root);
  if (absolute !== base && !absolute.startsWith(base + path.sep)) {
    throw new PathError('that path is outside the drive');
  }
  return absolute;
}

/** A path as it should read to a person: `work/q3/notes` → `Notes`. */
export const titleize = (name) =>
  name
    .replace(new RegExp(`\\${DOC_EXT}$`), '')
    .replace(/[-_]+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

/**
 * An OS filename as a legal segment. A drop comes from a filesystem with a
 * different grammar — `Q3 Resume (final).mrbl` is an ordinary name there and
 * three separate refusals here — and refusing a drop that could have worked is
 * worse than a name with the brackets taken out of it.
 *
 * The result is run back through `parsePath`, so a "safe" name that is not one
 * throws here rather than three frames further in.
 */
export function safeSegment(input) {
  const flattened = String(input ?? '')
    // e-acute becomes e rather than a dash. The bytes of a name are not what a
    // person means by it, and a folder of documents off a Mac is mostly this.
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    // The apostrophe a word processor types is not the one the grammar takes.
    // Folded rather than dropped, so "Dora\u2019s Days" arrives as "Dora's Days"
    // instead of "Dora s Days".
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9._' -]+/gi, ' ')
    .replace(/\s+/g, ' ')
    // A leading dot is how the store hides its own bookkeeping, and the grammar
    // wants an alphanumeric first anyway — which is the same rule twice, so a
    // name can never sanitise its way into `.marble`.
    .replace(/^[^a-z0-9]+/i, '')
    .slice(0, MAX_SEGMENT)
    .replace(/[. ]+$/, '')
    .trim();

  return parsePath(flattened || 'document', { allowRoot: false });
}

/** The same, for a path — what a folder dragged in off the desktop arrives as.
 *  Segments that sanitise away to nothing are dropped rather than replaced by
 *  a placeholder folder nobody asked for. */
export const safePath = (input) =>
  String(input ?? '')
    .split('/')
    .filter((segment) => segment.trim() !== '')
    .map((segment) => safeSegment(segment))
    .join('/');

/** `Notes.mrbl` and `Notes.html` are both a document called `Notes`. A .mrbl is
 *  HTML, so somebody's browser having saved one under the other extension is
 *  not a different file. */
export const withoutDocExt = (filename) =>
  String(filename ?? '').replace(/\.(mrbl|html?)$/i, '');
