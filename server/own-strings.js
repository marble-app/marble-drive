// A string cut from a document is, to V8, a slice of it, and keeps the whole
// document alive for as long as the slice lives. An insert's html is cut from
// the bytes an outside write left (diffSources), a change record's `before`
// from the bytes the batch landed on, a fix's html from the document after it.
// Held for a moment that costs nothing. Held for thousands of edits, as the
// version ring and the replay cache hold them, each one is a whole old version
// of its document, while their budgets count only the slice. On the PC, with
// agents rewriting documents of 2 to 7 MB all day, that came to 4 GB, and the
// host died out of heap every day or two (2026-10-28 to 2026-12-04).
//
// So whatever is kept past the batch that made it is a copy of its own:
// strings copied, arrays and plain objects rebuilt around them, anything else
// (a Map, a class) left as it is. JSON gives back a fresh string with the same
// code units, lone surrogates included. Below 13 characters V8 copies anyway.

const SLICE_MIN = 13;

export function ownStrings(value, seen = new Map()) {
  if (typeof value === 'string') return value.length < SLICE_MIN ? value : JSON.parse(JSON.stringify(value));
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const out = [];
    seen.set(value, out);
    for (const item of value) out.push(ownStrings(item, seen));
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out = proto === null ? Object.create(null) : {};
  seen.set(value, out);
  for (const key of Object.keys(value)) out[key] = ownStrings(value[key], seen);
  return out;
}
