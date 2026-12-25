// A part on its own: the page a shared part opens as, and the file it saves
// as. They are the same document, so what works behind a link works from a
// file on a desk, or in a frame in somebody else's app.
//
// Three layers, outside in:
//
//   the player   an ordinary page of ours: the part's name, "Start over",
//                "Save a copy". It keeps the copy this person has changed, in
//                their browser. Nothing the part wrote ever runs here.
//   the seal     runtime/chat-visual.js `sealed`: lets the frame inside it
//                go nowhere.
//   the part     its markup with its look, Marble's own carrier and records
//                runtime, and the script of the affordances it is marked with,
//                so typing, ticking, adding, sorting and undo work as they did
//                on the page it came from. It has no drive to file to: SHORE
//                answers the carrier's requests inside the frame, and the
//                changed part is handed out to the player to keep.
//
// The Share panel's preview is this page too, with one thing more: `edit` puts
// runtime/part-edit.js in with the part, so things in it can be picked, and
// opens the two frames' messages to the panel for that. A link's page and a
// saved file are built without it.
//
// Pure: server/part-shares.js builds with it and the node suite imports it.

import { FRAME_CSP, GUARD, innerDocument, pageInner, sealed } from './chat-visual.js';

export const LIMITS = { title: 120, html: 4_000_000, script: 600_000, scripts: 12 };

const START = '<template data-part-start></template>';
const END = '<template data-part-end></template>';
const PART = 'MARBLE-PART-GOES-HERE';
const FRAME = 'MARBLE-FRAME-GOES-HERE';

export const escapeText = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const script = (text, attrs = '') => {
  if (!text) return '';
  let js = String(text).replace(/<\/script/gi, '<\\/script');
  // The two together would leave the parser inside the script for good.
  if (/<!--/.test(js) && /<script/i.test(js)) js = js.replace(/<!--/g, '<\\!--');
  return `<script${attrs}>${js}</script>`;
};
/** JSON a <script type="application/json"> can hold whatever is in it. */
const data = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// ------------------------------------------------------------ what it needs

/** The affordances a part is marked with, by the names gallery.js composes. */
const MARKED = [
  ['editable', /\sdata-marble-editable\b/],
  ['removable', /\sdata-marble-removable\b/],
  ['sortable', /\sdata-marble-sortable\b/],
  ['canvas', /\sdata-marble-canvas\b/],
  ['resizable', /\sdata-marble-resizable\b/],
  ['add', /\sdata-marble-add\b/],
  ['alternatives', /<marble-alt\b/],
  ['state', /\sdata-marble-(?:toggle|choose|expand|step)\b/],
];
export function affordancesIn(html) {
  const names = MARKED.filter(([, at]) => at.test(html)).map(([name]) => name);
  return names.length ? [...names, 'reversal', 'history'] : [];
}
/** A part of the records language, in any of its spellings. */
export const usesRecords = (html) => /\sdata-marble-(?:records?|field|bind|do|calc|kind)\b|\sdata-marble-part="[^"]*\{/.test(html);
/** A script that already holds the affordances (a page carries them as one). */
export const wiresAffordances = (text) => /addressable\.push\(\s*'\[data-marble-/.test(text);

// ------------------------------------------------------------ in the frame

// Where the part is, there is no drive, no address and no storage. The carrier
// asks for all three before it will start.
const SHORE = `
  (() => {
    const shelf = () => {
      const m = new Map();
      return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); },
        key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, clear() { m.clear(); } };
    };
    for (const name of ['localStorage', 'sessionStorage']) {
      try { Object.defineProperty(window, name, { value: shelf(), configurable: true }); } catch {}
    }
    const Address = window.URL;
    window.URL = class extends Address {
      constructor(url, base) {
        const nowhere = base === undefined || /^about:|^null$/.test(String(base));
        super(url, nowhere ? (/^[a-z][a-z0-9+.-]*:/i.test(String(url)) ? undefined : 'https://part.invalid/') : base);
      }
    };
    const told = () => dispatchEvent(new Event('part:changed'));
    window.fetch = async (url, init = {}) => {
      const filed = /^(?:https:\\/\\/part\\.invalid)?\\/ops\\b/.test(String(url && url.url || url)) && init.method === 'POST';
      if (filed) told();
      return new Response(filed ? '{"ok":true}' : '{}', { status: filed ? 200 : 404, headers: { 'content-type': 'application/json' } });
    };
    navigator.sendBeacon = () => { told(); return true; };
    window.EventSource = class extends EventTarget {
      constructor(url) { super(); this.url = String(url); this.readyState = 0; }
      close() { this.readyState = 2; }
    };
    window.WebSocket = undefined;
  })();
`;

// A button that answers the chat has no chat here. Pressed, it gives its
// sentence to the clipboard, to be sent to whoever it is for, and says so.
const ANSWERS = `
  (() => {
    const back = new WeakMap();
    addEventListener('click', async (event) => {
      const el = event.target.closest && event.target.closest('[data-answer], [data-draft]');
      if (!el || back.has(el)) return;
      const words = el.getAttribute('data-answer') || el.getAttribute('data-draft') || el.textContent.trim();
      const field = document.createElement('textarea');
      field.value = words;
      field.setAttribute('data-marble-transient', '');
      field.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.append(field);
      field.select();
      let got = false;
      try { got = document.execCommand('copy'); } catch {}
      field.remove();
      el.focus({ preventScroll: true });
      if (!got) { try { await navigator.clipboard.writeText(words); got = true; } catch {} }
      const said = document.createElement('span');
      said.setAttribute('data-marble-transient', '');
      said.setAttribute('role', 'status');
      said.className = 'part-said';
      said.textContent = got ? 'Copied' : 'Could not copy';
      back.set(el, true);
      el.append(said);
      setTimeout(() => { said.remove(); back.delete(el); }, 1600);
    });
  })();
`;
const SAID = '.part-said { margin-left: .5em; font-size: .85em; opacity: .75; }';

// Hands the changed part out, as a file would hold it.
const KEEP = `
  (() => {
    const holder = document.querySelector('.marble-fit');
    const cut = /<template data-part-start[^>]*><\\/template>([\\s\\S]*)<template data-part-end[^>]*><\\/template>/;
    let timer = 0;
    const keep = () => {
      timer = 0;
      if (!window.marble || !window.marble.source) return;
      const held = cut.exec(window.marble.source.inner(holder));
      if (held) parent.postMessage({ marbleVisual: true, what: 'keep', html: held[1] }, '*');
    };
    addEventListener('part:changed', () => { clearTimeout(timer); timer = setTimeout(keep, 150); });
  })();
`;

// The page's own script comes with a part it works, and was written for the
// whole page. The Share panel tries it (runtime/share-part.js): as it is; then,
// if it stopped at something it could not find, with a stand-in handed to it
// for each thing left behind, only while it starts; and then not at all.
const BEGIN = (loose) => `
  (() => {
    let broke = false;
    const failed = (event) => { broke = true; };
    addEventListener('error', failed);
    const undo = [];
    // A script that draws a list anew empties the element first, and the look
    // the copy wears is in there. It goes back before anything is painted.
    for (const look of document.querySelectorAll('.marble-fit style[data-marble-look]')) {
      const wearer = look.parentElement;
      new MutationObserver(() => { if (look.parentElement !== wearer) wearer.prepend(look); }).observe(wearer, { childList: true });
    }
    ${loose ? `
    const stands = new Map();
    const made = new Set();
    const stand = (what) => {
      if (!stands.has(what)) {
        const el = document.createElement(/canvas/i.test(what) ? 'canvas' : /svg/i.test(what) ? 'svg' : /input|field|search/i.test(what) ? 'input' : 'div');
        stands.set(what, el);
        made.add(el);
      }
      return stands.get(what);
    };
    for (const [on, name] of [[Document.prototype, 'querySelector'], [Document.prototype, 'getElementById'], [Element.prototype, 'querySelector'], [Element.prototype, 'closest']]) {
      const real = on[name];
      on[name] = function (what) {
        const found = real.call(this, what);
        return found || (this === document || made.has(this) ? stand(String(what)) : null);
      };
      undo.push(() => { on[name] = real; });
    }` : ''}
    window.partBegun = () => {
      delete window.partBegun;
      for (const back of undo) back();
      removeEventListener('error', failed);
      // What it drew is counted once it has had a moment to draw.
      setTimeout(() => parent.postMessage({ marbleVisual: true, what: 'began', broke, words: document.querySelector('.marble-fit').innerText.trim().length }, '*'), 60);
    };
  })();
`;
const BEGUN = 'window.partBegun && window.partBegun();';

// How tall it is, and its links: the bridge every visual has, for a part that
// is not one.
const MEASURE = `
  (() => {
    const holder = document.querySelector('.marble-fit');
    let last = -1;
    const say = () => {
      const height = Math.ceil(holder.getBoundingClientRect().height);
      if (height > 0 && height !== last) { last = height; parent.postMessage({ marbleVisual: true, what: 'size', height }, '*'); }
    };
    new ResizeObserver(say).observe(holder);
    addEventListener('load', say);
    addEventListener('click', (event) => {
      const link = event.target && event.target.closest && event.target.closest('a[href]');
      if (link && /^https?:/i.test(link.href)) { event.preventDefault(); parent.postMessage({ marbleVisual: true, what: 'open', href: link.href }, '*'); }
    });
  })();
`;

// A visual follows the light its reader is in: its colours are pairs.
const SCHEME = `
  (() => {
    const night = matchMedia('(prefers-color-scheme: dark)');
    const set = () => { document.documentElement.dataset.scheme = night.matches ? 'dark' : 'light'; };
    set();
    night.addEventListener('change', set);
  })();
`;

// What only its owner's drive can answer is not offered here: a button that
// starts an agent, and an answer sent back to the chat it came from.
const NOT_HERE = '[data-marble-run], [data-marble-pause] { display: none !important; }';
const NOT_ASKED = '.marble-fit .ask, .marble-fit .send { display: none !important; }';

/** The palette of the drive's Design System, as pairs: what a chat's visual is
 *  drawn in when there is no chat around it. */
export const PALETTE = {
  ink: 'light-dark(#111111, #e8e6e1)', muted: 'light-dark(#5a5a5a, #a3a7ab)', faint: 'light-dark(#8a8a8a, #71767a)',
  placeholder: 'light-dark(#767676, #8d9296)', line: 'light-dark(#e6e2d8, #272c30)',
  paper: 'light-dark(#fafaf7, #16181a)', 'paper-2': 'light-dark(#f3f1ea, #1e2124)', 'paper-3': 'light-dark(#eceae1, #262a2e)',
  card: 'light-dark(#ffffff, #1c1f22)', accent: 'light-dark(#9bb6cf, #7fa8c9)', 'accent-soft': 'light-dark(#f1f5f8, #1d2932)',
  'accent-ink': 'light-dark(#738698, #9dc0dc)', danger: 'light-dark(#b4533e, #e08a74)', caution: 'light-dark(#a07a2c, #d9b25e)',
  'visual-font-size': '15px',
};

const COLOUR = /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([\w\s.,%/+-]{1,80}\)|transparent|white|black)$/i;
const colour = (v, or) => (COLOUR.test(String(v ?? '').trim()) ? String(v).trim() : or);

/** A share as it is kept, from whatever was sent. Throws what is wrong. */
export function readSpec(raw = {}) {
  const refuse = (words) => { throw Object.assign(new Error(words), { status: 400 }); };
  const kind = ['part', 'answer', 'card'].includes(raw.kind) ? raw.kind : 'part';
  const html = typeof raw.html === 'string' ? raw.html : '';
  if (!html.trim()) refuse('there is nothing in that to share');
  if (html.length > LIMITS.html) throw Object.assign(new Error('that part is too big to share'), { status: 413 });
  const scripts = (Array.isArray(raw.scripts) ? raw.scripts : []).filter((s) => typeof s === 'string' && s.trim());
  if (scripts.length > LIMITS.scripts || scripts.join('').length > LIMITS.script) throw Object.assign(new Error('the page’s script is too big to share'), { status: 413 });
  const num = (v, min, max) => (Number.isFinite(+v) && +v >= min && +v <= max ? Math.round(+v) : null);
  const names = String(raw.room?.name ?? '').split(/\s+/).filter((n) => /^[a-z][\w-]{0,40}$/i.test(n) && n !== 'none').slice(0, 4);
  return {
    kind,
    // A piece of a chat answer: drawn in the chat's palette, with its kit.
    chat: raw.chat === true,
    loose: raw.loose === true,
    title: String(raw.title ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.title) || 'Untitled',
    html,
    scripts,
    width: num(raw.width, 40, 4000),
    paper: raw.chat === true ? { light: '#fafaf7', dark: '#16181a' } : { light: colour(raw.paper?.light, '#ffffff'), dark: colour(raw.paper?.dark, '#171717') },
    scheme: raw.chat === true ? 'both' : ['light', 'dark', 'both'].includes(raw.scheme) ? raw.scheme : 'light',
    rem: num(raw.rem, 8, 40),
    room: names.length || raw.room?.sized ? { name: names.join(' '), sized: true } : null,
  };
}

/** The document the part itself runs in. */
export function partInner(spec, runtimes = {}) {
  const { carrier = '', records = '', ease = '', kit = '', affordances = '', edit = '' } = runtimes;
  const own = spec.scripts.map((text) => script(text)).join('\n');
  const wired = affordances && !spec.scripts.some(wiresAffordances) ? script(affordances) : '';
  const body = `${START}${PART}${END}`;
  if (spec.kind === 'card' || spec.kind === 'answer') {
    // A visual carries its own scripts in its markup, and the bridge it was
    // written against. Marble's carrier comes along when it holds anything a
    // carrier could file.
    const saves = Boolean(wired) || usesRecords(spec.html);
    const source = [
      `<style data-sheet>${NOT_HERE} ${NOT_ASKED} ${SAID}</style>`, script(ANSWERS), script(edit), script(SCHEME), saves ? script(SHORE) : '', body, saves ? wired : '', own,
      saves ? script(carrier, ' data-marble-app="part"') : '', saves ? script(KEEP) : '',
    ].join('\n');
    return spec.kind === 'answer'
      ? pageInner({ source, records, kit, tokens: PALETTE })
      : innerDocument({ source: `${source}${script(usesRecords(spec.html) ? records : ease)}`, tokens: PALETTE });
  }
  const scheme = spec.scheme === 'both' ? 'light dark' : spec.scheme;
  const paper = spec.scheme === 'both' ? `light-dark(${spec.paper.light}, ${spec.paper.dark})` : spec.paper[spec.scheme];
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script>${GUARD}</script><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  ${spec.chat ? `:root { ${Object.entries(PALETTE).map(([k, v]) => `--${k}: ${v};`).join(' ')} }` : ''}
  html { color-scheme: ${scheme}; background: ${paper};${spec.rem ? ` font-size: ${spec.rem}px;` : ''}${spec.room ? ` container-type: inline-size;${spec.room.name ? ` container-name: ${spec.room.name};` : ''}` : ''} }
  body { margin: 0; }
  .marble-fit { box-sizing: border-box; padding: 16px; margin: 0 auto; max-width: ${spec.width ? `${spec.width + 32}px` : 'none'}; overflow-x: auto; }
  .marble-fit img, .marble-fit video { max-width: 100%; }
  ${NOT_HERE}${spec.chat ? ` ${NOT_ASKED} ${SAID}` : ''}
</style>
${script(edit)}${script(SHORE)}${spec.chat ? script(ANSWERS) : ''}
</head>
<body><div class="marble-fit" data-marble-fit="each" data-marble-id="part-holder">${body}</div>
${wired}
${script(carrier, ' data-marble-app="part"')}
${script(usesRecords(spec.html) ? records : ease)}
${spec.chat ? script(kit) : ''}
${own ? `${script(BEGIN(spec.loose))}\n${own}\n${script(BEGUN)}` : ''}
${script(MEASURE)}
${script(KEEP)}
</body></html>`;
}

// ------------------------------------------------------------ the player

const PLAYER_CSS = `
  :root { color-scheme: light dark; --ink: light-dark(#111111, #e8e6e1); --muted: light-dark(#5a5a5a, #a3a7ab); --line: light-dark(#e6e2d8, #272c30); --paper-2: light-dark(#f3f1ea, #1e2124); --accent-ink: light-dark(#738698, #9dc0dc); }
  html, body { margin: 0; }
  body { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; color: var(--ink); background: var(--sheet); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  main { flex: 1; padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left); }
  iframe { display: block; width: 100%; max-width: var(--w, none); margin: 0 auto; height: 240px; border: 0; background: transparent; color-scheme: light; }
  footer { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px 16px calc(6px + env(safe-area-inset-bottom)); border-top: 1px solid var(--line); color: var(--muted); font-size: 12.5px; }
  footer p { flex: 1 1 14rem; margin: 0; padding: 6px 0; }
  footer button { font: inherit; font-weight: 500; color: var(--ink); background: none; border: 0; border-radius: 8px; min-height: 32px; padding: 0 10px; cursor: pointer; }
  footer button:hover { background: var(--paper-2); }
  footer button:active { color: var(--accent-ink); }
  footer button:focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 1px; }
  footer button[hidden] { display: none; }
  @media (pointer: coarse) { footer button { min-height: 44px; } }
  html[data-framed] body { min-height: 0; background: transparent; }
  html[data-framed] footer { display: none; }
`;

const PLAYER = `
  (() => {
    // Read before anything is drawn: "Save a copy" writes this same page with
    // the changed part in it.
    const page = '<!doctype html>\\n' + document.documentElement.outerHTML;
    const holder = document.getElementById('part-data');
    const part = JSON.parse(holder.textContent);
    const frame = document.querySelector('iframe');
    const over = document.getElementById('over');
    const words = document.querySelector('footer p');
    const framed = window.parent !== window;
    if (framed) document.documentElement.dataset.framed = '';
    const key = 'marble-part:' + part.id;
    const shelf = { get() { try { return localStorage.getItem(key); } catch { return null; } },
      set(v) { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); return true; } catch { return false; } } };
    let mine = shelf.get();
    const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const draw = () => {
      const inner = part.inner.replace('${PART}', () => mine ?? part.html);
      frame.srcdoc = part.shell.replace('${FRAME}', () => attr(inner));
      over.hidden = mine === null;
    };
    const tell = (height) => { if (framed) parent.postMessage({ marblePart: true, id: part.id, height }, '*'); };
    addEventListener('message', (event) => {
      if (event.source !== frame.contentWindow || !event.data || event.data.marbleVisual !== true) return;
      const said = event.data;
      if (said.what === 'size' && Number.isFinite(said.height)) {
        const height = Math.max(24, Math.min(20000, Math.ceil(said.height)));
        frame.style.height = height + 'px';
        tell(height);
      }
      if (said.what === 'began' && framed) parent.postMessage({ marblePart: true, id: part.id, broke: said.broke === true, words: Number(said.words) || 0 }, '*');
      if (said.what === 'edit' && framed && part.edit) parent.postMessage({ marblePart: true, id: part.id, edit: said }, '*');
      if (said.what === 'keep' && typeof said.html === 'string' && said.html.length < 8e6) {
        mine = said.html;
        over.hidden = false;
        if (!shelf.set(mine)) words.textContent = 'Your own copy. This browser won’t keep changes, so save a copy before you close it.';
      }
      if (said.what === 'open' && /^https?:\\/\\//i.test(String(said.href))) window.open(said.href, '_blank', 'noopener,noreferrer');
      if (said.what === 'copy' && typeof said.text === 'string' && said.text.length < 20000) navigator.clipboard?.writeText(said.text).catch(() => {});
    });
    if (framed && part.edit) addEventListener('message', (event) => {
      if (event.source === parent && event.data && event.data.marblePart === true && event.data.tell) frame.contentWindow.postMessage({ marbleHost: true, what: 'edit', ...event.data }, '*');
    });
    over.addEventListener('click', () => { mine = null; shelf.set(null); draw(); });
    document.getElementById('save').addEventListener('click', () => {
      const now = JSON.stringify({ ...part, id: part.id + '-' + Date.now().toString(36), html: mine ?? part.html }).replace(/</g, '\\\\u003c');
      const at = page.indexOf(holder.textContent);
      const file = at < 0 ? page : page.slice(0, at) + now + page.slice(at + holder.textContent.length);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([file + (/<\\/html>\\s*$/.test(file) ? '' : '</body></html>')], { type: 'text/html' }));
      link.download = part.file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    });
    draw();
  })();
`;

/** A name a file can have on any machine. */
export const fileName = (title) => `${String(title).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Part'}.html`;

/** The whole page: what a link opens and what a file holds.
 *  `about` is what a chat app shows of the link before anyone opens it. */
export function partPage(spec, runtimes = {}, { id = 'preview', about = null } = {}) {
  const inner = partInner(spec, runtimes);
  const sheet = spec.kind === 'part'
    ? (spec.scheme === 'both' ? `light-dark(${spec.paper.light}, ${spec.paper.dark})` : spec.paper[spec.scheme])
    : PALETTE.paper;
  // A visual is read in the column it was written for.
  const width = spec.kind === 'part' ? 'none' : `${Math.max(320, spec.width ?? 720)}px`;
  const title = escapeText(spec.title);
  const meta = (name, value, kind = 'property') => (value ? `<meta ${kind}="${name}" content="${escapeText(value)}">` : '');
  const card = about ? [
    meta('og:type', 'website'), meta('og:title', spec.title), meta('og:description', about.words), meta('og:url', about.url), meta('og:site_name', 'Marble'),
    meta('og:image', about.picture), meta('twitter:card', about.picture ? 'summary_large_image' : 'summary', 'name'),
    about.oembed ? `<link rel="alternate" type="application/json+oembed" href="${escapeText(about.oembed)}" title="${title}">` : '',
  ].filter(Boolean).join('\n') : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex">
<title>${title}</title>
${card}
<style>:root { --sheet: ${sheet}; --w: ${width}; }${PLAYER_CSS}</style>
</head>
<body><main><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="${title}"></iframe></main>
<footer><p>Your own copy. What you change stays in this browser.</p><button type="button" id="over" hidden>Start over</button><button type="button" id="save">Save a copy</button></footer>
<script type="application/json" id="part-data">${data({ id, file: fileName(spec.title), html: spec.html, inner, shell: sealed(FRAME), ...(runtimes.edit ? { edit: true } : {}) })}</script>
<script>${PLAYER}</script>
</body></html>`;
}
