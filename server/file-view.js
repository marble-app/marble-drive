// Opening a file that is not a document.
//
// The Drive used to hand these to the browser as plain text or a download,
// which is the safe answer and not a useful one. Now a visit to any of them
// lands on a page of the drive's own (runtime/file-view.js) that draws the
// file as what it is: a tree you can fold for JSON, a grid for a spreadsheet,
// a model to turn, a list of what an archive holds. Which one is decided in
// runtime/file-kinds.js, from the name and then the first bytes. Files that
// are words can be edited there and saved back.
//
// Three addresses:
//
//   /view/<path>                 the viewer, for the owner. A plain visit to
//                                /drive/file?path=<any file> comes
//                                here (wantsViewer), so every place that
//                                already opens a file opens the viewer too.
//   /drive/site/<token>/<scope>/<path>
//                                an HTML file and everything beside it, served
//                                so its relative links resolve, under a sandbox
//                                with no same-origin: its scripts run, but in
//                                an origin of their own that holds nothing of
//                                the drive's. The token is what lets the
//                                frame's own requests in without the drive's
//                                cookie (a sandboxed frame is a stranger to
//                                it), and it opens only `scope` and below.
//   POST /drive/file/save        the edited text, written over the file if it
//                                is still the version the viewer read.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { KINDS, isText, kindFrom, langOf } from '../runtime/file-kinds.js';
import { escapeHtml } from './http.js';
import { DOC_EXT, joinPath, splitPath } from './paths.js';

/** How much of a file is read to say what it is. */
const HEAD = 4096;

/** What a file is drawn as: its kind, from its name and its first bytes. */
export async function viewOf(file) {
  let head = Buffer.alloc(0);
  if (file.bytes > 0) {
    const chunks = [];
    for await (const chunk of file.open({ start: 0, end: Math.min(HEAD, file.bytes) - 1 })) chunks.push(chunk);
    head = Buffer.concat(chunks);
  }
  return kindFrom(file.name, head, file.bytes);
}

/** The most a viewer will take back as an edit. A file larger than this is
 *  still viewed, and saying it is too big to edit beats a tab that hangs. */
export const EDIT_MAX = 8 * 1024 * 1024;

/** A person opening the file, not a page reading it: a top-level visit that
 *  did not ask for the raw bytes. A fetch, an <img>, an <iframe> and an
 *  `<a download>` (Sec-Fetch-Dest `empty`) all still get the file itself. */
export function wantsViewer(req, url) {
  if (url.searchParams.has('raw') || url.searchParams.has('download')) return false;
  return req.headers['sec-fetch-dest'] === 'document' && req.headers['sec-fetch-mode'] === 'navigate';
}

const segmentsHref = (p) => p.split('/').map(encodeURIComponent).join('/');
export const viewerHref = (filePath) => `/view/${segmentsHref(filePath)}`;

/** The version a save is checked against: size and modified time, which any
 *  write anyone makes moves. */
export const fileVersion = (file) => `${file.bytes}-${Math.round(file.modified ?? 0)}`;

/** The viewer page. Its scripts carry a nonce and nothing else may run: a
 *  Markdown file's HTML is sanitised before it is drawn, and this is the
 *  second reason a `<script>` in a README cannot run on the drive's origin. */
export function viewerPage({ file, view, runtimeUrl, home, nonce, editable, site = null, converts = false }) {
  const attr = (name, value) => ` data-${name}="${escapeHtml(String(value ?? ''))}"`;
  const label = view === 'md' ? 'MD' : ((file.ext || KINDS[view].label).replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'FILE').toUpperCase();
  const size = { 1: 12, 2: 10.5, 3: 9.5, 4: 8.5, 5: 7 }[label.length];
  const icon =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect x='2' y='5' width='28' height='22' rx='6' fill='%23111'/>` +
    `<text x='16' y='20.5' font-family='ui-monospace,Menlo,monospace' font-size='${size}' font-weight='700' fill='%23fff' text-anchor='middle'>${label}</text></svg>`;
  return `<!doctype html>
<html lang="en" data-view="${view}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(file.name)}</title>
<link rel="icon" href="data:image/svg+xml,${icon.replace(/#/g, '%23')}">
<link rel="stylesheet" href="${runtimeUrl('file-view.css')}">
</head>
<body>
<main id="fv"${attr('path', file.path)}${attr('name', file.name)}${attr('ext', file.ext)}${attr('lang', langOf(file.name))}${attr('label', KINDS[view].label)}${attr('text', isText(view) ? '1' : '')}${attr('app', runtimeUrl('viewers/index.js'))}${attr('convert', converts ? '1' : '')}${attr('view', view)}${attr('bytes', file.bytes)}${attr('modified', Math.round(file.modified ?? 0))}${attr('version', fileVersion(file))}${attr('home', home)}${attr('editable', editable ? '1' : '')}${attr('max', EDIT_MAX)}${attr('site-base', site?.base ?? '')}${attr('site-scope', site?.scope ?? '')}></main>
<script nonce="${nonce}" src="${runtimeUrl('purify.js')}"></script>
<script nonce="${nonce}" src="${runtimeUrl('marked.js')}"></script>
<script nonce="${nonce}" src="${runtimeUrl('file-view.js')}"></script>
</body>
</html>`;
}

/** runtime/viewers/compiled-worker.js may turn text into code, which the page
 *  may not; it can load and ask for this drive's own files only. */
export const WORKER_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self'";

export function viewerHeaders(nonce) {
  return {
    'Cache-Control': 'no-store',
    'Content-Security-Policy': [
      "default-src 'self'",
      // The viewer's own script may load what draws a file (runtime/viewers,
      // and the libraries under /runtime/lib); a <script> or a handler that
      // came in with a file still may not run. WebAssembly is what reads a 7z,
      // a HEIC, a SQLite file.
      `script-src 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'`,
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' blob:",
      // A README's badges and pictures come from anywhere.
      'img-src * data: blob:',
      'media-src * data: blob:',
      "font-src 'self' data: blob:",
      "frame-src 'self' blob:",
      "connect-src 'self' data: blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  };
}

// ------------------------------------------------------------------ the site

/** What a page's own files are served as, so a stylesheet styles and a script
 *  runs. Only inside the sandbox below; /drive/file keeps its allowlist. */
export const SITE_TYPES = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  cjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json',
  xml: 'application/xml; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  csv: 'text/plain; charset=utf-8',
  tsv: 'text/plain; charset=utf-8',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
};

/** Everything the page may do but be this drive: run, fill forms, open a
 *  link in a new tab (which leaves the sandbox), alert. No `allow-same-origin`
 *  and no `allow-top-navigation`. Set as a header, so the address opened in a
 *  tab of its own is just as sandboxed as the frame. */
export const SITE_SANDBOX =
  'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock allow-presentation';

const SITE_TTL = 12 * 60 * 60;

export function createSiteLinks({ root }) {
  // Kept for the life of the process: a restart makes the open viewers' links
  // stale, and a reload mints new ones.
  const key = crypto.randomBytes(32);
  const sign = (scope, exp) =>
    crypto.createHmac('sha256', key).update(`${scope}\n${exp}`).digest('base64url').slice(0, 32);

  /** The folder a page may reach into: the nearest folder above it that is a
   *  project of its own (a git repository or a package), so `../assets`
   *  resolves; else the page's own folder. */
  async function scopeOf(filePath) {
    const { parent } = splitPath(filePath);
    let at = parent;
    while (at) {
      for (const mark of ['.git', 'package.json']) {
        if (await fsp.stat(path.join(root, ...at.split('/'), mark)).catch(() => null)) return at;
      }
      at = splitPath(at).parent;
    }
    return parent;
  }

  /** Where the folder a file may reach is served: `base` + a path from
   *  `scope` is a file in it. The viewer resolves a Markdown file's pictures
   *  against it too, so an SVG beside a README is drawn. */
  async function link(filePath) {
    const scope = await scopeOf(filePath);
    const exp = Math.floor(Date.now() / 1000) + SITE_TTL;
    return { scope, base: `/drive/site/${exp.toString(36)}.${sign(scope, exp)}/${encodeURIComponent(scope || '~')}/` };
  }

  async function href(filePath) {
    const { scope, base } = await link(filePath);
    return base + segmentsHref(scope ? filePath.slice(scope.length + 1) : filePath);
  }

  /** The drive path a /drive/site address names, or null for one this drive
   *  did not hand out, one that has run out, or one that climbs out of its
   *  scope. Hidden names (.git, .env, .marble) are never served. */
  function resolve(route) {
    const m = /^\/drive\/site\/([0-9a-z]+)\.([A-Za-z0-9_-]{32})\/([^/]+)\/(.*)$/.exec(route);
    if (!m) return null;
    const exp = parseInt(m[1], 36);
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
    let scope;
    try {
      scope = decodeURIComponent(m[3]);
    } catch {
      return null;
    }
    if (scope === '~') scope = '';
    const want = Buffer.from(sign(scope, exp));
    const got = Buffer.from(m[2]);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    let rest = m[4];
    if (rest === '' || rest.endsWith('/')) rest += 'index.html';
    const segments = [];
    for (const raw of rest.split('/')) {
      let seg;
      try {
        seg = decodeURIComponent(raw);
      } catch {
        return null;
      }
      if (!seg || seg === '.' || seg === '..' || seg.startsWith('.') || /[\0/\\]/.test(seg)) return null;
      segments.push(seg);
    }
    const rel = joinPath(scope, ...segments);
    if (rel.endsWith(DOC_EXT)) return null;
    const abs = path.resolve(root, ...rel.split('/'));
    const base = path.resolve(root);
    if (!abs.startsWith(base + path.sep)) return null;
    if (scope.split('/').some((s) => s.startsWith('.'))) return null;
    return { rel, abs };
  }

  return { link, href, resolve, scopeOf };
}
