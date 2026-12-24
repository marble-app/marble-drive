// What every viewer is handed, and the few things more than one of them needs.
import { KINDS, extOf, kindFrom, langOf } from '../file-kinds.js';

export { KINDS, extOf, kindFrom, langOf };

export const LIB = '/runtime/lib/';
export const lib = (name) => import(LIB + name);

/** Work done by a library that may not run on this page (compiled-worker.js). */
export function inWorker(work, message) {
  return new Promise((done, fail) => {
    const worker = new Worker('/runtime/viewers/compiled-worker.js');
    worker.onmessage = ({ data }) => { worker.terminate(); if (data.error) fail(new Error(data.error)); else done(data.ok); };
    worker.onerror = (e) => { worker.terminate(); fail(new Error(e.message || 'the reader stopped')); };
    worker.postMessage({ work, ...message });
  });
}

/** A library that is a plain script and leaves a global behind. */
const scripts = new Map();
export function script(name, global) {
  if (!scripts.has(name)) {
    scripts.set(name, new Promise((done, fail) => {
      const tag = document.createElement('script');
      tag.src = LIB + name;
      tag.onload = () => done(globalThis[global]);
      tag.onerror = () => { scripts.delete(name); fail(new Error(`${name} did not load`)); };
      document.head.append(tag);
    }));
  }
  return scripts.get(name);
}

/** An error whose words are meant for the person, not the console. */
export const plain = (words) => Object.assign(new Error(words), { plain: words });

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** One character per byte. (TextDecoder's latin1 is windows-1252, which moves some.) */
export function latin1(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return s;
}
export const parseXml = (text) => new DOMParser().parseFromString(text, 'application/xml');
/** Elements by local name, whatever prefix the file gave its namespace. */
export const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
export const kids = (node, name) => [...(node?.children ?? [])].filter((k) => !name || k.localName === name);
/** Markup from a file, with anything that could run or reach out taken off.
 *  The page's policy would stop a script anyway; this is the first of two. */
export const clean = (html, opts = {}) => globalThis.DOMPurify.sanitize(html, { FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'base', 'meta', 'link', 'iframe', 'object', 'embed'], ...opts });

const MIME = {
  png: 'image/png', apng: 'image/apng', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', cur: 'image/x-icon',
  svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', jxl: 'image/jxl', tif: 'image/tiff', tiff: 'image/tiff', pdf: 'application/pdf',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
};
export const mimeOf = (name) => MIME[extOf(name)] ?? 'application/octet-stream';

/** The most of a file a viewer holds in memory at once. */
const HOLD = 700 * 1024 * 1024;

/** A file on the drive, read by range where a viewer needs only some of it. */
function driveSource(page) {
  let whole = null;
  const get = async (headers) => {
    const r = await fetch(page.url, { headers, cache: 'no-store' });
    if (!r.ok) throw plain('The drive did not send this file. Reload the page to try again.');
    return r;
  };
  const src = {
    size: page.size,
    url: async () => page.url,
    async bytes() {
      if (page.size > HOLD) throw plain(`At ${page.bytes(page.size)}, this file is too large to open in a browser tab. Download it instead.`);
      whole ??= get({}).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b));
      return whole;
    },
    async range(from, to) {
      if (whole) return (await whole).subarray(from, to);
      if (!page.size || from >= to) return new Uint8Array(0);
      return new Uint8Array(await (await get({ Range: `bytes=${from}-${Math.min(to, page.size) - 1}` })).arrayBuffer());
    },
    blob: async (type = mimeOf(page.name)) => new Blob([await src.bytes()], { type }),
  };
  return src;
}

/** A file already in hand: an entry of an archive, an attachment. */
function blobSource(blob, name, onClose) {
  let url = null;
  let whole = null;
  const src = {
    size: blob.size,
    async url() {
      if (!url) {
        url = URL.createObjectURL(new Blob([blob], { type: mimeOf(name) }));
        onClose(() => URL.revokeObjectURL(url));
      }
      return url;
    },
    bytes: () => (whole ??= blob.arrayBuffer().then((b) => new Uint8Array(b))),
    range: async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer()),
    blob: async (type = mimeOf(name)) => new Blob([blob], { type }),
  };
  return src;
}

export function context(page, box, open) {
  const closers = [];
  const { el, svg, ICON } = page;
  const onClose = (fn) => closers.push(fn);
  const src = page.blob ? blobSource(page.blob, page.name, onClose) : driveSource(page);
  const ctx = {
    ...page, box, src, onClose, icon: svg,
    closed: false,
    close() {
      ctx.closed = true;
      for (const fn of closers.splice(0)) { try { fn(); } catch (err) { console.error(err); } }
    },
    /** Listens for as long as the file is open. */
    on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      onClose(() => target.removeEventListener(type, fn, opts));
    },
    async words() {
      if (page.text !== null && page.text !== undefined) return page.text;
      const b = await src.bytes();
      try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'windows-1252').decode(b); }
    },

    // ---- controls, all the drive's own
    bar: (...parts) => el('div', { class: 'fa-bar' }, ...parts),
    grow: () => el('span', { class: 'grow' }),
    count: (text = '') => el('span', { class: 'fa-count', text }),
    btn: (label, onclick, more = {}) => el('button', { type: 'button', class: 'btn-quiet', onclick, ...more }, label),
    icons: (d, label, onclick, key) => el('button', { type: 'button', class: 'btn-icon', html: svg(d), 'aria-label': label, 'data-tip': label, 'data-key': key, onclick }),
    pick(options, value, onpick, label) {
      const seg = el('div', { class: 'seg', role: 'group', 'aria-label': label });
      const paint = (v) => { for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
      for (const [v, words] of options) seg.append(el('button', { type: 'button', 'data-v': v, onclick: () => { paint(v); onpick(v); } }, words));
      paint(value);
      seg.paint = paint;
      return seg;
    },
    choose(options, value, onpick, label) {
      const s = el('select', { class: 'fa-select', 'aria-label': label, onchange: () => onpick(s.value) }, ...options.map(([v, words]) => el('option', { value: v }, words)));
      s.value = value;
      return s;
    },
    find(placeholder, oninput) {
      let timer = 0;
      const input = el('input', { type: 'search', placeholder, 'aria-label': placeholder, oninput: () => { clearTimeout(timer); timer = setTimeout(() => oninput(input.value), 140); } });
      return el('label', { class: 'field', html: ICON.search }, input);
    },
    note: (words, ...more) => el('div', { class: 'src-hint' }, el('span', { text: words }), ...more),
    empty: (title, words) => el('div', { class: 'fv-empty' }, el('strong', { text: title }), words ?? ''),
    facts: (pairs) => el('dl', { class: 'fa-facts' }, ...pairs.filter(([, v]) => v !== null && v !== undefined && v !== '').flatMap(([k, v]) => [el('dt', { text: k }), el('dd', {}, v)])),

    // ---- what comes out of a file
    download(blob, name) {
      const url = URL.createObjectURL(blob);
      el('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    /** Puts `blob` in the drive as `name`, in this file's folder or one under it. */
    async keep(blob, name, under = '') {
      const folder = [page.folder, under].filter(Boolean).join('/');
      const r = await fetch(`/drive/upload-file?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}`, { method: 'POST', body: blob, headers: { 'Content-Type': 'application/octet-stream' } });
      const answer = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(answer.error ?? `the drive answered ${r.status}`);
      return answer;
    },
    /** Opens a file held in memory the way it would open from the drive. */
    async inside(target, name, blob) {
      const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
      const kind = kindFrom(name, head, blob.size);
      const child = { ...page, name, ext: extOf(name), kind, size: blob.size, blob, url: null, path: null, version: null, text: null, cut: false, converts: false, write: () => false };
      const draw = async () => {
        if (kind === 'text' || kind === 'html') {
          const text = new TextDecoder().decode(await blob.slice(0, 4 * 1024 * 1024).arrayBuffer());
          target.replaceChildren(page.sourceView(text, kind === 'html' ? 'html' : langOf(name), { wrap: !langOf(name) && kind === 'text' }));
          return () => {};
        }
        if (kind === 'json' || kind === 'md') {
          const text = await blob.text();
          target.replaceChildren(kind === 'json' ? page.jsonTree(JSON.parse(text)) : el('div', { class: 'md-wrap' }, page.mdArticle(text, { live: false })));
          return () => {};
        }
        const inner = el('div', { class: 'fa' });
        const close = await open(inner, child);
        target.replaceChildren(inner);
        return close;
      };
      let close;
      try {
        close = await draw();
      } catch (err) {
        console.error(err);
        const inner = el('div', { class: 'fa' });
        close = await open(inner, { ...child, kind: 'bytes' });
        target.replaceChildren(ctx.note('This one could not be drawn. Here are its bytes.'), inner);
      }
      onClose(() => close?.());
      return close;
    },
    /** The files beside this one, for stepping from a photo to the next. */
    async beside(kinds) {
      if (!page.path) return [];
      const r = await fetch(`/docs?tree=1&folder=${encodeURIComponent(page.folder)}`).catch(() => null);
      if (!r?.ok) return [];
      const tree = await r.json();
      return (Array.isArray(tree) ? tree : tree.children ?? [])
        .filter((f) => f.kind === 'file' && kinds.includes(kindFrom(f.path, null)))
        .map((f) => f.path)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    },
  };
  return ctx;
}

/** A canvas that is sharp on this screen and redrawn when its box changes. */
export function surface(ctx, draw, attrs = {}) {
  const canvas = ctx.el('canvas', attrs);
  let queued = 0;
  const paint = () => {
    queued = 0;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    draw(g, w, h);
  };
  canvas.redraw = () => { queued ||= requestAnimationFrame(paint); };
  const seen = new ResizeObserver(canvas.redraw);
  seen.observe(canvas);
  ctx.onClose(() => { seen.disconnect(); cancelAnimationFrame(queued); });
  ctx.on(matchMedia('(prefers-color-scheme: dark)'), 'change', canvas.redraw);
  return canvas;
}
/** One of the page's colour tokens, as this scheme has it. */
export function colour(node, token) {
  const probe = document.createElement('i');
  probe.style.color = `var(${token})`;
  (node.isConnected ? node : document.body).append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}
export const isDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

// ------------------------------------------------------------------- zips
//
// A zip read from its directory at the end, and then only the entries asked
// for: the list of a 4 GB one is a few KB away.

const nameDecoder = () => {
  const by = { ko: 'euc-kr', ja: 'shift_jis', zh: 'gb18030', ru: 'ibm866' }[(navigator.language || '').slice(0, 2)] ?? 'windows-1252';
  return (b, utf8) => {
    if (!utf8) try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder(by).decode(b); }
    return new TextDecoder().decode(b);
  };
};

export async function openZip(src) {
  const tailAt = Math.max(0, src.size - 66_000);
  const tail = await src.range(tailAt, src.size);
  const v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('no zip directory at the end of the file');
  let count = v.getUint16(end + 10, true);
  let size = v.getUint32(end + 12, true);
  let at = v.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) {
    const loc = end - 20;
    if (loc >= 0 && v.getUint32(loc, true) === 0x07064b50) {
      const where = Number(v.getBigUint64(loc + 8, true));
      const rec = await src.range(where, where + 56);
      const r = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
      count = Number(r.getBigUint64(32, true));
      size = Number(r.getBigUint64(40, true));
      at = Number(r.getBigUint64(48, true));
    }
  } else {
    // Something in front of the zip (a .crx's header, a self-extractor).
    const real = tailAt + end - size;
    if (real !== at && real >= 0) at = real;
  }
  const shift = await src.range(at, at + size);
  const base = count ? at - v.getUint32(end + 16, true) : 0;
  const d = new DataView(shift.buffer, shift.byteOffset, shift.byteLength);
  const decode = nameDecoder();
  const entries = [];
  for (let p = 0; p + 46 <= shift.length && d.getUint32(p, true) === 0x02014b50;) {
    const flags = d.getUint16(p + 8, true);
    const [nameLen, extraLen, noteLen] = [d.getUint16(p + 28, true), d.getUint16(p + 30, true), d.getUint16(p + 32, true)];
    const time = d.getUint16(p + 12, true);
    const date = d.getUint16(p + 14, true);
    const e = {
      name: decode(shift.subarray(p + 46, p + 46 + nameLen), flags & 0x800).replaceAll('\\', '/'),
      method: d.getUint16(p + 10, true), packed: d.getUint32(p + 20, true), size: d.getUint32(p + 24, true), offset: d.getUint32(p + 42, true),
      locked: Boolean(flags & 1),
      modified: date ? new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime() : null,
    };
    for (let x = p + 46 + nameLen, stop = x + extraLen; x + 4 <= stop;) {
      const len = d.getUint16(x + 2, true);
      if (d.getUint16(x, true) === 1) {
        let q = x + 4;
        for (const key of ['size', 'packed', 'offset']) if (e[key] === 0xffffffff) { e[key] = Number(d.getBigUint64(q, true)); q += 8; }
      }
      x += 4 + len;
    }
    e.offset += Math.max(0, base);
    e.dir = e.name.endsWith('/');
    entries.push(e);
    p += 46 + nameLen + extraLen + noteLen;
  }
  const by = new Map(entries.map((e) => [e.name, e]));
  const zip = {
    entries,
    has: (name) => by.has(name),
    async bytes(which) {
      const e = typeof which === 'string' ? by.get(which) : which;
      if (!e) return null;
      if (e.locked) throw plain('This file is locked with a password.');
      if (e.method !== 0 && e.method !== 8) throw Object.assign(new Error(`packed in a way this reader does not know (${e.method})`), { method: e.method });
      if (e.size > HOLD) throw plain('This file is too large to open in a browser tab.');
      const head = await src.range(e.offset, e.offset + 30);
      const h = new DataView(head.buffer, head.byteOffset, head.byteLength);
      const from = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const packed = await src.range(from, from + e.packed);
      if (e.method === 0) return packed;
      return new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    },
    blob: async (which, type) => new Blob([await zip.bytes(which)], { type: type ?? mimeOf(typeof which === 'string' ? which : which.name) }),
    text: async (which) => { const b = await zip.bytes(which); return b && new TextDecoder().decode(b); },
    xml: async (which) => { const t = await zip.text(which); return t && parseXml(t); },
  };
  return zip;
}

export const gunzip = async (bytes, how = 'gzip') => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(how))).arrayBuffer());
