// DPML in the host: the kit served by version, a document's kit chosen by the
// version it declares, the kit put back into a file that leaves the drive, and
// the validator check_document runs.
//
// DPML (Research/Design Pattern Markup Language in the owner's drive) writes
// an app as design patterns and has a kit that draws them: a script and a
// stylesheet. A document made by DPML's own maker carries a copy of both. The
// ground truth analysis found 64 copies of the affordance script in 26
// versions, and a kit copied into every app would repeat that, so the host
// serves it instead and a copy in the document is only a fallback.
//
// A document asks for its kit by version: `<meta name="dpml" content="2.3">`.
// The host keeps every version it was given in `runtime/dpml/<version>/`
// (tools/dpml-sync.mjs brings one in) and never takes one out, since the
// documents that declare it lean on it. A version it does not have is left to
// the document's own copy.
//
// Serving a document that declares a version the host has (`withKit`):
//
//   - the kit's script goes in the <head>, first, beside runtime/phone.js and
//     for the same reason: it runs before anything the page runs itself. The
//     kit opens with `if (window.__dpmlKit) return;`, so the document's own
//     copy, further down, steps aside.
//   - the kit's stylesheet stands where the document's copy of it stands, so
//     the cascade is what the document was written against: the kit's
//     selectors are low on purpose, and a rule the document wrote after the
//     kit still wins a tie. Right after the document's copy, the host's wins
//     a tie with it. A copy in a <style data-dpml-kit> of its own is switched
//     off once the host's has loaded, so a rule the host's version dropped
//     does not linger; a copy that shares its <style> with the document's
//     tokens (DPML's make.mjs) cannot be, and is simply outranked. With no
//     copy in the document, the host's stylesheet comes first in the head,
//     before the document's own.
//
// Both tags are transient: nothing of them is ever saved into the file.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parse5Url } from './engine.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const KIT_DIR = path.resolve(HERE, '..', 'runtime', 'dpml');

/** What a version looks like: 2, 2.3, 2.3.1. Also what keeps a version in a
 *  URL from naming anything but a folder of runtime/dpml. */
const VERSION = /^\d+(?:\.\d+){0,2}$/;
/** The files a browser is given. The validator's modules stay on the host. */
export const SERVED = new Set(['dpml.js', 'dpml.built.css']);

// ------------------------------------------------------------------ versions

const numeric = (v) => v.split('.').map(Number);
const newer = (a, b) => {
  const [x, y] = [numeric(a), numeric(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

/** Every version the host has, oldest first. */
export function versions() {
  let names = [];
  try {
    names = fs.readdirSync(KIT_DIR);
  } catch {
    return [];
  }
  return names.filter((name) => VERSION.test(name) && has(name)).sort(newer);
}

export const has = (version) =>
  typeof version === 'string' && VERSION.test(version) && [...SERVED].every((file) => fs.existsSync(path.join(KIT_DIR, version, file)));

/** Where a served kit file is, for `/runtime/dpml/<version>/<file>`; null for
 *  anything else. */
export function kitPath(rest) {
  const [version, file, ...more] = String(rest).split('/');
  if (more.length || !SERVED.has(file) || !has(version)) return null;
  return path.join(KIT_DIR, version, file);
}

// Each file's bytes and hash, remembered against its size and mtime as the
// runtime's are (server/app.js, runtimeVersion): a resync while the host runs
// is a new address, and an unchanged file is not read twice.
const kept = new Map();
function read(version, file) {
  const where = path.join(KIT_DIR, version, file);
  const stat = fs.statSync(where);
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  const was = kept.get(where);
  if (was?.stamp === stamp) return was;
  const text = fs.readFileSync(where, 'utf8');
  // The same hash the /runtime/ route answers with, so `?v=` pins it.
  const hash = crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
  const now = { stamp, text, hash };
  kept.set(where, now);
  return now;
}

/** Every kit this host serves, as one hash: part of what a page runs, so a
 *  change to any kit is a new page release (server/app.js, pageRelease). */
export function fingerprint() {
  const parts = [];
  for (const version of versions()) {
    for (const file of [...SERVED].sort()) {
      try {
        parts.push(`${version}/${file}:${read(version, file).hash}`);
      } catch {
        parts.push(`${version}/${file}:-`);
      }
    }
  }
  return parts.join('\n');
}

/** The address a page names a kit file at: kept for good, since new bytes are
 *  a new address. */
export const kitUrl = (version, file) => `/runtime/dpml/${version}/${file}?v=${read(version, file).hash}`;

// ------------------------------------------------------------------- reading

const attrsOf = (tag) => {
  const out = {};
  for (const m of tag.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return out;
};

const headOf = (source) => {
  const end = source.search(/<\/head>|<body[\s>]/i);
  return source.slice(0, end < 0 ? Math.min(source.length, 65536) : end);
};

/** The DPML version a document declares in its head, or null. */
export function declaredVersion(source) {
  for (const [tag] of headOf(String(source ?? '')).matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrsOf(tag.slice(5, -1));
    if (a.name?.toLowerCase() === 'dpml' && a.content?.trim()) return a.content.trim();
  }
  return null;
}

/** Matches of `re` (global, case-insensitive) that are not inside a comment. */
function* outsideComments(source, re) {
  const scan = new RegExp(`<!--[\\s\\S]*?-->|${re.source}`, 'gi');
  for (const m of source.matchAll(scan)) if (!m[0].startsWith('<!--')) yield m;
}

const KIT_CSS = /DPML \d+(?:\.\d+)* kit, web half/;

/** The <style> holding the document's own copy of the kit's stylesheet:
 *  where it ends, and whether it holds nothing else (`data-dpml-kit`). */
function styleCopy(source) {
  for (const m of outsideComments(source, /<style\b([^>]*)>([\s\S]*?)<\/style\s*>/)) {
    const own = 'data-dpml-kit' in attrsOf(m[1] ?? '');
    if (own || KIT_CSS.test(m[2] ?? '')) return { end: m.index + m[0].length, own };
  }
  return null;
}

/** Whether a document carries its own copy of the kit's script. */
export const carriesKit = (source) => /\bwindow\.__dpmlKit\b/.test(String(source ?? ''));

/** Whether a document is written in DPML: a dp- element outside its scripts,
 *  styles and comments. */
export function usesDpml(source) {
  const markup = String(source ?? '').replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  return /<dp-[a-z]/i.test(markup);
}

// ------------------------------------------------------------------- serving

// Switches the document's own copy off once the host's has loaded. A page
// property, not an attribute, so nothing is filed.
const OFF = "for(const s of document.querySelectorAll('style[data-dpml-kit]'))s.disabled=true";

/** A document as it is served: with the host's kit for the version it
 *  declares, when the host has that version. Otherwise as it is. */
export function withKit(source) {
  const version = declaredVersion(source);
  if (!version || !has(version)) return source;
  const script = `<script src="${kitUrl(version, 'dpml.js')}" data-dpml-host="${version}" data-marble-transient></script>`;
  const link = (own) =>
    `<link rel="stylesheet" href="${kitUrl(version, 'dpml.built.css')}" data-dpml-host="${version}"${own ? ` onload="${OFF}"` : ''} data-marble-transient>`;

  let out = source;
  const copy = styleCopy(source);
  if (copy) out = `${out.slice(0, copy.end)}\n${link(copy.own)}${out.slice(copy.end)}`;
  const first = copy ? script : `${script}\n${link(false)}`;
  const head = /<head\b[^>]*>/i;
  return head.test(out) ? out.replace(head, (open) => `${open}\n${first}`) : `${first}\n${out}`;
}

// ----------------------------------------------------------------- exporting

/** Before the first match of `re` outside a comment, else before `fallback`,
 *  else at the end. */
function before(source, re, fallback, text) {
  const hit = outsideComments(source, re).next().value;
  const at = hit ? hit.index : source.search(fallback);
  return at < 0 ? `${source}\n${text}` : `${source.slice(0, at)}${text}\n${source.slice(at)}`;
}

/**
 * A document as it leaves the drive (Download, Download my drive): one that
 * declares a version the host has and carries no kit of its own gets a copy
 * put in, since a file opened from a disk has no host to ask. Its stylesheet
 * goes before the document's first, and its script before the document's
 * first, where the host would have put them. Anything else is as it was.
 */
export function inlineKit(source) {
  const version = declaredVersion(source);
  if (!version || !has(version) || carriesKit(source)) return source;
  const css = read(version, 'dpml.built.css').text.replace(/<\/style/gi, '<\\/style');
  const js = read(version, 'dpml.js').text.replace(/<\/script/gi, '<\\/script');
  const said = `DPML ${version} kit, web half, put in by Marble when this file left the drive.`;
  let out = before(source, /<style\b|<link\b[^>]*\brel=["']?stylesheet/, /<\/head>|<body[\s>]/i,
    `<style data-dpml-kit="${version}">\n/* ${said} */\n${css}\n</style>`);
  out = before(out, /<script\b/, /<\/body>/i, `<script data-dpml-kit="${version}">\n/* ${said} */\n${js}\n</script>`);
  return out;
}

// ------------------------------------------------------------------ checking

const validators = new Map();
const validatorFor = (version) => {
  if (!validators.has(version)) validators.set(version, import(pathToFileURL(path.join(KIT_DIR, version, 'tree.mjs')).href));
  return validators.get(version);
};

const lineAt = (source, index) => (index < 0 ? 1 : source.slice(0, index).split('\n').length);

/**
 * check_document's findings for a document written in DPML, in the doctor's
 * shape (`{ level, line, message }`), with `id` when the validator names an
 * element by its data-marble-id. The document is read with the validator of
 * the version it declares, or the newest the host has when it declares none
 * or one the host lacks, and that is said too: a document nothing will draw
 * is an error, one that runs on its own copy a warning.
 */
export async function dpmlFindings(source) {
  source = String(source ?? '');
  if (!usesDpml(source)) return [];
  const have = versions();
  if (!have.length) return [];
  const newest = have.at(-1);
  const declared = declaredVersion(source);
  const version = declared && have.includes(declared) ? declared : newest;
  const carries = carriesKit(source);
  const found = [];
  const firstDp = lineAt(source, source.search(/<dp-[a-z]/i));
  const meta = `<meta name="dpml" content="${newest}">`;

  if (!declared) {
    found.push(carries
      ? { level: 'warning', line: firstDp, message: `DPML: this document uses DPML but declares no version, so Marble does not serve its kit and it runs on the copy it carries. Add ${meta} to its head.` }
      : { level: 'error', line: firstDp, message: `DPML: this document uses DPML but declares no version and carries no kit, so nothing draws its patterns. Add ${meta} to its head.` });
  } else if (!have.includes(declared)) {
    const line = lineAt(source, source.search(/<meta\b[^>]*\bdpml\b/i));
    found.push(carries
      ? { level: 'warning', line, message: `DPML: this document declares DPML ${declared}, which this host does not serve (it has ${have.join(', ')}), so it runs on the copy of the kit it carries. It was checked against ${version}.` }
      : { level: 'error', line, message: `DPML: this document declares DPML ${declared}, which this host does not serve (it has ${have.join(', ')}), and carries no kit, so nothing draws its patterns. It was checked against ${version}.` });
  }

  let result;
  try {
    const { parseHTML, readTree, validate } = await validatorFor(version);
    result = validate(readTree(await parseHTML(source, parse5Url)));
  } catch (err) {
    found.push({ level: 'error', line: firstDp, message: `DPML ${version}: the validator could not read this document: ${err.message}` });
    return found;
  }

  // The validator names an element by its data-marble-id, or by its html id
  // when it has none; only the first is an address an op can use.
  const where = (id) => {
    if (!id) return { line: firstDp, id: null };
    const quoted = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const addressed = source.search(new RegExp(`\\sdata-marble-id="${quoted}"`));
    if (addressed >= 0) return { line: lineAt(source, addressed), id };
    const named = source.search(new RegExp(`\\sid="${quoted}"`));
    return { line: named >= 0 ? lineAt(source, named) : firstDp, id: null };
  };
  for (const [level, list] of [['error', result.errors], ['warning', result.warnings]]) {
    for (const finding of list ?? []) {
      const { line, id } = where(finding.id);
      found.push({
        level,
        line,
        message: `DPML ${version}: ${finding.msg}${id ? ` (data-marble-id="${id}")` : ''}`,
        ...(id ? { id } : {}),
      });
    }
  }
  return found;
}
