// A visual in the transcript: the card an agent's ```marble-visual block
// becomes.
//
// The transcript shows agent text and never interprets it. A visual is the one
// exception, and it is an exception only because it is not shown in the page at
// all — it is handed to a sandboxed frame with `allow-scripts` and nothing
// else, so it runs at an opaque origin that cannot read this document, its
// cookie, its storage, or navigate the tab. Interactive means script; this is
// the boundary that makes script safe on a drawer that sits on top of every
// document. Nor can it send anything to the web: see FRAME_CSP and `sealed`.
//
// The first half is pure, and the node suite imports it. `mountVisual` below is
// the DOM.

// ------------------------------------------------------------------ the fence

const INFO = /^marble-visual\b\s*/i;
// `marble-visual page`: the answer itself, set as a page (talk and parts
// together), not a card under the talk. Lowercase only, so a caption that
// starts with the word ("Page layouts") is still a caption.
const PAGE_WORD = /^page(?:\s+|$)/;

/** `marble-visual Three ways to lay it out` → { caption }, and
 *  `marble-visual page` → { caption: '', page: true }. null when the info
 *  string names something else, which is an ordinary code block. */
export function readVisualInfo(info) {
  const line = String(info ?? '').trim();
  if (!INFO.test(line)) return null;
  const rest = line.replace(INFO, '').trim();
  if (PAGE_WORD.test(rest)) return { caption: rest.replace(PAGE_WORD, '').trim(), page: true };
  return { caption: rest };
}

// A fence is three or more backticks (or tildes), as in any markdown; an
// agent that writes four so a block can hold three is writing a fence too. It
// closes on a bare run of the same mark at least as long.
export const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/;
export const closesFence = (line, opener) => {
  const m = /^\s*(`{3,}|~{3,})\s*$/.exec(String(line));
  return Boolean(m) && m[1][0] === opener[0] && m[1].length >= opener.length;
};

/** What the live message shows while a visual is still arriving: the text
 *  around the fences, and how many visuals are on their way. A half-written
 *  block must never reach the log as raw markup. */
export function maskStreamingVisuals(raw) {
  const lines = String(raw ?? '').replace(/\r\n/g, '\n').split('\n');
  const kept = [];
  let visuals = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const fence = FENCE_OPEN.exec(lines[i]);
    if (!fence || !readVisualInfo(fence[2])) {
      kept.push(lines[i]);
      continue;
    }
    visuals += 1;
    for (i += 1; i < lines.length && !closesFence(lines[i], fence[1]); i += 1);
  }
  return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), visuals };
}

// ------------------------------------------------------------------ the limits

export const LIMITS = {
  /** Past this a visual is a file, not a card: it is shown as code instead. */
  source: 120_000,
  /** What one card may put in the composer. */
  answer: 2000,
  /** Sends from one card, and the quiet between them. A widget that answers in
   *  a loop is a bug, and a bug must not be able to start twelve turns. */
  sends: 12,
  gapMs: 600,
  /** What one press of Copy in a page may put on the clipboard. */
  copy: 20_000,
};

// ------------------------------------------------------------------ the tokens

/** The palette the chrome is already wearing — the open document's, copied on
 *  by applyPageTheme — so a visual is in the accent of the app it is in. */
export const TOKEN_NAMES = [
  'ink', 'muted', 'faint', 'placeholder', 'line',
  'paper', 'paper-2', 'paper-3', 'card',
  'accent', 'accent-soft', 'accent-ink', 'danger', 'caution',
  'radius', 'ui-font', 'settle', 'snap',
  // Not a token the page declares: the size the transcript around the card is
  // being read at. A phone reads at seventeen, and a visual set at fourteen
  // beside it is a picture of a smaller app.
  'visual-font-size',
];

const SAFE_VALUE = /^[^;{}<>\\]{1,180}$/;

/** A computed custom property is a colour, a length or a font stack. Anything
 *  that could close the rule it is written into is dropped rather than escaped:
 *  a document declares these, and a document is not trusted markup. */
export const declarations = (tokens) =>
  TOKEN_NAMES.map((name) => [name, String(tokens?.[name] ?? '').trim()])
    .filter(([, value]) => value && SAFE_VALUE.test(value))
    .map(([name, value]) => `--${name}: ${value};`)
    .join(' ');

const CHANNEL = /^#([0-9a-f]{3,8})$|^rgba?\(([^)]+)\)$/i;

/** Roughly, is this paper unlit? Decides `color-scheme` inside the frame, which
 *  is what makes a scrollbar and a checkbox match the rest after dark. */
export function isDark(paper) {
  const value = String(paper ?? '').trim();
  const match = CHANNEL.exec(value);
  if (!match) return false;
  let rgb;
  if (match[1]) {
    let hex = match[1];
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
    rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  } else {
    rgb = match[2].split(/[,/\s]+/).slice(0, 3).map((n) => Number.parseFloat(n));
  }
  if (rgb.some((n) => !Number.isFinite(n))) return false;
  return (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) < 128;
}

// ------------------------------------------------------------------ the frame

/** The base sheet every visual is written against: the design system's own
 *  tokens, its type scale, and the handful of classes that keep a visual from
 *  having to reinvent a card, a grid and an option every time. An author's own
 *  <style> comes after this one, so it wins. */
const BASE = `
  *, *::before, *::after { box-sizing: border-box; }
  /* A visual sits on the chat's own surface, whatever it writes for itself: the
     frame is see-through, and nothing paints a sheet behind the whole of it.
     A browser paints an opaque canvas behind a frame whose root is in another
     colour scheme than the frame element, so both are held to light for good
     and the scheme that is showing starts at the body: controls, light-dark()
     and the rest follow it there, and a change of mode never flashes a slab. */
  html, body { margin: 0; padding: 0; background: transparent !important; }
  html { color-scheme: light !important; scrollbar-color: color-mix(in srgb, var(--muted) 45%, transparent) transparent; }
  :root[data-scheme="light"] body { color-scheme: light; }
  :root[data-scheme="dark"] body { color-scheme: dark; }
  body {
    font: var(--visual-font-size, 14px)/1.5 var(--ui-font, "Google Sans", Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    color: var(--ink); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
  }
  .marble-fit { padding: 12px; display: grid; gap: 10px; align-content: start; }
  /* A progress drawing sits in a card that already has its margins. */
  .marble-fit[data-flush] { padding: 2px 0; }
  h1, h2, h3, h4 { margin: 0; font-weight: 500; letter-spacing: -.01em; }
  h1 { font-size: 1.15rem; } h2 { font-size: 1rem; } h3 { font-size: .85rem; color: var(--muted); }
  p { margin: 0; } ul, ol { margin: 0; padding-left: 1.15em; }
  a { color: var(--accent-ink); }
  small, .meta { font-size: .78rem; color: var(--muted); line-height: 1.45; }
  .label { font-size: 13px; font-weight: 600; }
  .quiet { color: var(--faint); }
  hr { border: 0; border-top: 1px solid var(--line); margin: 2px 0; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  code { background: var(--paper-2); padding: 1px 4px; border-radius: 4px; }
  svg { display: block; max-width: 100%; height: auto; }
  img { max-width: 100%; }
  input, select, textarea, button { font: inherit; color: inherit; }
  /* The one blue a control is allowed is the app's own. */
  input, select, textarea, progress, meter { accent-color: var(--accent-ink); }
  button { background: none; border: 0; padding: 0; cursor: pointer; color: inherit; }
  :focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
  .stack { display: grid; gap: 8px; align-content: start; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); }
  .card {
    background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px;
    display: grid; gap: 6px; align-content: start;
  }
  /* An option: a whole card that is also a button. Pressed is a colour and a
     ring, never a scale — nothing here pops under the finger. */
  .pick {
    display: grid; gap: 4px; text-align: left; align-content: start;
    background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px;
    transition: border-color 200ms var(--settle, cubic-bezier(.22, 1, .36, 1)), background-color 200ms var(--settle, cubic-bezier(.22, 1, .36, 1)), box-shadow 200ms var(--settle, cubic-bezier(.22, 1, .36, 1));
  }
  .pick:hover { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); }
  .pick:active { background: var(--paper-2); }
  .pick[aria-pressed="true"] {
    border-color: var(--accent-ink);
    background: color-mix(in srgb, var(--accent) 10%, var(--card));
    box-shadow: inset 0 0 0 1px var(--accent-ink);
  }
  .pick > b { font-weight: 500; }
  .pill {
    display: inline-flex; align-items: center; gap: 5px; min-height: 26px; padding: 0 10px;
    font-size: .75rem; font-weight: 500; border: 1px solid var(--line); border-radius: 999px;
    transition: background-color 110ms var(--snap, cubic-bezier(.4, 0, .2, 1)), border-color 200ms var(--settle, cubic-bezier(.22, 1, .36, 1));
  }
  .pill:hover { background: var(--paper-2); }
  .pill[aria-pressed="true"] { border-color: var(--accent-ink); color: var(--accent-ink); background: var(--accent-soft); }
  .send {
    /* A filled pill is the loudest thing on a page: it is spent once, and it
       is never the width of the card. */
    display: inline-flex; width: fit-content; align-items: center; min-height: 30px; padding: 0 14px; border-radius: 999px;
    font-size: .8rem; font-weight: 500; background: var(--ink); color: var(--paper);
    transition: background-color 110ms var(--snap, cubic-bezier(.4, 0, .2, 1));
  }
  .send:hover { background: color-mix(in srgb, var(--ink) 84%, var(--paper)); }
  :root[data-answered] .send { background: var(--paper-3); color: var(--muted); }
  /* Under a finger. A field under 16px makes iOS zoom the whole page in
     when it is tapped, frame or no frame; the pills and the send button are
     the visual's answers, and an answer a thumb misses is one not given. */
  @media (pointer: coarse) {
    input, select, textarea { font-size: max(16px, 1em); }
    .pill, .send { min-height: 44px; }
    .pill:active { background: var(--paper-2); }
    .send:active { background: color-mix(in srgb, var(--ink) 70%, var(--paper)); }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`;

// The bridge. It measures, it carries a click back as a reply, and it takes a
// new palette when the page changes one. It is the only script the host writes.
const BRIDGE = `
  (() => {
    const fit = document.querySelector('.marble-fit');
    const post = (message) => { try { parent.postMessage({ marbleVisual: true, ...message }, '*'); } catch {} };
    const pictures = new Map();
    const showPictures = () => {
      for (const img of document.querySelectorAll('img[data-picture]')) {
        const u = img.getAttribute('data-picture');
        if (!pictures.has(u) || img.hasAttribute('src') || img.classList.contains('failed')) continue;
        const shown = pictures.get(u);
        if (shown) {
          img.src = shown;
          continue;
        }
        // Gone without the kit's help too: a page still arriving has no kit.
        img.classList.add('failed');
        const figure = img.closest('.photos > figure, figure.photo');
        if (figure) figure.classList.add('failed');
        img.dispatchEvent(new Event('error'));
      }
    };
    let last = -1;
    // The width the page would read best at, which the host may give it past
    // its own column (a host that has not opted in keeps it in the column).
    // A margin note asks for its margin beside a full reading measure, a wide
    // figure for the room, and anything that overflows for what it overflows
    // by. It only grows while the page is up, so a frame that was widened does
    // not then ask to be narrow because nothing overflows any more.
    // Notes alone hang the extra width to the right, so the reading column
    // stays in line with the rest of the chat; anything else is centred.
    let wanted = 0;
    let hang = false;
    let hung = false;
    // Told by its markup alone, so a page still arriving can be marked before
    // it is first painted.
    const markWide = () => {
      for (const table of fit.querySelectorAll('table:not(.marble-cols)')) {
        if (table.rows[0] && table.rows[0].cells.length > 3) table.classList.add('marble-cols');
      }
    };
    const wantOf = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const cs = getComputedStyle(fit);
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const notes = fit.querySelector('aside.note') ? Math.ceil(pad + (40 * rem) / 0.67) : 0;
      let want = 0;
      if (fit.querySelector('figure.wide')) want = Math.max(want, Math.ceil(68 * rem));
      // A table is set to the width it is given and wraps its cells to fit,
      // so ask it once how wide it would be unwrapped, up to a broad page.
      // Only one with columns to set apart: two or three wrap in the reading
      // column, however long the words in them.
      markWide();
      for (const table of fit.querySelectorAll('table.marble-cols')) {
        if (!table.clientWidth) continue;
        const was = table.style.width;
        table.style.width = 'max-content';
        const full = table.getBoundingClientRect().width;
        table.style.width = was;
        const over = Math.min(full, 72 * rem) - table.clientWidth;
        if (over > 2) want = Math.max(want, Math.ceil(innerWidth + over + 8));
      }
      for (const el of fit.querySelectorAll('pre, .row, figure')) {
        const over = el.scrollWidth - el.clientWidth;
        if (el.clientWidth > 0 && over > 2) want = Math.max(want, Math.ceil(innerWidth + over + 8));
      }
      const page = document.documentElement.scrollWidth - innerWidth;
      if (page > 2) want = Math.max(want, Math.ceil(innerWidth + page + 8));
      return { want: Math.max(want, notes), hang: notes > want };
    };
    const measure = () => {
      const height = Math.ceil(fit.getBoundingClientRect().height);
      const asked = wantOf();
      const want = Math.max(wanted, asked.want);
      if (asked.want >= wanted) hang = asked.hang;
      if (height > 0 && (height !== last || want !== wanted || hang !== hung)) {
        last = height;
        wanted = want;
        hung = hang;
        post({ what: 'size', height, want, hang });
      }
    };
    const send = (what, text) => post({ what, text: String(text == null ? '' : text) });
    window.marble = {
      answer: (text) => send('answer', text),
      draft: (text) => send('draft', text),
      resize: measure,
    };
    new ResizeObserver(measure).observe(fit);
    addEventListener('load', measure);
    addEventListener('click', (event) => {
      // A link (a source in a margin note) opens in a new tab through the host:
      // the frame itself may open nothing.
      const link = event.target && event.target.closest && event.target.closest('a[href]');
      if (link && /^https?:/i.test(link.href)) { event.preventDefault(); post({ what: 'open', href: link.href }); return; }
      const el = event.target && event.target.closest && event.target.closest('[data-answer], [data-draft]');
      if (!el) return;
      // aria-pressed is opt-in: an author who writes it gets the chosen look
      // and its siblings cleared, and one who does not is left alone.
      if (el.hasAttribute('aria-pressed') && el.parentElement) {
        for (const other of el.parentElement.querySelectorAll('[aria-pressed]')) other.setAttribute('aria-pressed', 'false');
        el.setAttribute('aria-pressed', 'true');
      }
      if (el.hasAttribute('data-answer')) send('answer', el.getAttribute('data-answer'));
      else send('draft', el.getAttribute('data-draft'));
    });
    addEventListener('message', (event) => {
      if (event.source !== parent || !event.data || event.data.marbleHost !== true) return;
      if (event.data.what === 'theme' && typeof event.data.css === 'string') {
        document.getElementById('marble-theme').textContent = ':root { ' + event.data.css + ' }';
        if (typeof event.data.dark === 'boolean') document.documentElement.dataset.scheme = event.data.dark ? 'dark' : 'light';
      }
      if (event.data.what === 'answered') document.documentElement.dataset.answered = '';
      // The host's answer to notes asking for room: a margin of its own beside
      // the column (px, with the column's width), or none, so the notes go in
      // between paragraphs and the column keeps its width either way.
      if (event.data.what === 'margin') {
        const root = document.documentElement;
        const px = Number(event.data.px) || 0;
        const col = Number(event.data.col) || 0;
        // Widened both ways for a table or a wide figure: how far in the
        // reading column starts, so the words stay in line with the chat and
        // only the wide part runs out past them.
        const left = Number(event.data.left) || 0;
        root.toggleAttribute('data-wide', left > 0);
        root.style.setProperty('--col-x', left + 'px');
        root.setAttribute('data-margin', px > 0 ? 'room' : 'inline');
        root.style.setProperty('--note-room', px + 'px');
        root.style.setProperty('--col-w', col + 'px');
        dispatchEvent(new Event('resize'));
        measure();
      }
      // A picture the host fetched through the drive (holdPictures): shown
      // from its bytes, or, when the drive would not give it, an error the
      // page kit answers by taking the empty box away. Kept by address, so a
      // page still arriving shows it again each time it is drawn.
      if (event.data.what === 'picture' && typeof event.data.u === 'string') {
        pictures.set(event.data.u, event.data.blob instanceof Blob ? URL.createObjectURL(event.data.blob) : null);
        showPictures();
      }
      // The host's own scripts, for a page that was put up before they came.
      if (event.data.what === 'run' && Array.isArray(event.data.scripts)) {
        // After the words that are here have been painted.
        requestAnimationFrame(() => setTimeout(() => {
          for (const text of event.data.scripts) {
            const run = document.createElement('script');
            run.setAttribute('data-rig', '');
            run.textContent = String(text);
            document.body.append(run);
          }
        }));
      }
      // A page still arriving: drawn as far as it has come, under the page
      // sheet. No script written in it runs; the finished page replaces it.
      if (event.data.what === 'stream' && typeof event.data.html === 'string') {
        const sheet = fit.querySelector(':scope > style[data-sheet]');
        const next = document.createElement('template');
        next.innerHTML = event.data.html;
        fit.replaceChildren(...(sheet ? [sheet] : []), next.content);
        for (const s of fit.querySelectorAll('svg[viewBox]')) {
          if (s.closest('.inline') || s.getAttribute('width')) continue;
          const w = s.viewBox.baseVal && s.viewBox.baseVal.width;
          if (w) s.style.maxWidth = Math.round(w * 1.5) + 'px';
        }
        markWide();
        showPictures();
        // After the kit has laid it out (it does on the next frame): measured
        // before, a page would be as tall as everything it is about to hide.
        requestAnimationFrame(() => setTimeout(measure));
      }
      // A progress drawing is redrawn in place: the new markup replaces the
      // old inside the same frame, so nothing reloads or flashes.
      // Its script runs again, each in a block of its own so a second
      // drawing's const does not collide with the first one's.
      if (event.data.what === 'source' && typeof event.data.html === 'string') {
        fit.innerHTML = event.data.html;
        for (const old of fit.querySelectorAll('script')) {
          const run = document.createElement('script');
          run.textContent = '{\\n' + old.textContent + '\\n}';
          old.replaceWith(run);
        }
        measure();
      }
    });
    requestAnimationFrame(measure);
    setTimeout(measure, 120);
  })();
`;

// What a visual may reach on the web: nothing. Its pictures come in from the
// host (holdPictures, below), its links open through the host, and anything
// else one might write that loads from an address (an <img> it was not given,
// a background image, a fetch, a font) is refused by the frame itself, so a
// visual that a web page talked an agent into writing cannot send anything off.
// Script runs inline only: the records runtime and the kit work out formulas
// with Function, so eval stays on inside the sandbox.
export const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-src 'none'; form-action 'none'";

// WebRTC answers to no policy, and its first packet can carry a name to a
// server of the visual's choosing. So it is taken out before anything in the
// visual runs, and a frame inside the visual, which would bring a fresh one,
// is taken out before it loads.
export const GUARD = `
  (() => {
    for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'WebTransport']) {
      try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }); } catch {}
    }
    const FRAMES = 'iframe, frame, object, embed';
    const drop = (records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          for (const inner of node.querySelectorAll(FRAMES)) inner.remove();
          if (node.matches(FRAMES)) node.remove();
        }
      }
    };
    const watch = (root) => new MutationObserver(drop).observe(root, { childList: true, subtree: true });
    watch(document);
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      watch(root);
      return root;
    };
  })();
`;

// The outer frame's one script: it passes the host's messages in and the
// visual's out. What the host says before the visual is up waits for it.
const RELAY = `
  (() => {
    const inner = document.querySelector('iframe');
    let waiting = [];
    addEventListener('message', (event) => {
      if (event.source === inner.contentWindow) { parent.postMessage(event.data, '*'); return; }
      if (event.source !== parent) return;
      if (waiting) waiting.push(event.data);
      else inner.contentWindow.postMessage(event.data, '*');
    });
    inner.addEventListener('load', () => {
      const held = waiting || [];
      waiting = null;
      for (const data of held) inner.contentWindow.postMessage(data, '*');
    }, { once: true });
  })();
`;

/** A frame's own policy stops what it loads, not where it goes: a script in it
 *  could still set `location` to an address with the answer written in it. Only
 *  the page around a frame can refuse that. So a visual runs one frame further
 *  in, and the frame around it, which holds nothing of the agent's, lets it go
 *  nowhere. Setting the rule here and not on the page leaves a document free to
 *  show other sites in frames of its own. */
export const sealed = (html) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; color-scheme: light; } iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; color-scheme: light; }</style>
</head>
<body><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="Visual" srcdoc="${html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe>
<script>${RELAY}</script>
</body></html>`;

/** The document a visual is written into. The fragment goes in as-is: this
 *  string never reaches the page, only the inner frame's own parser. */
export function innerDocument({ source = '', tokens = {}, dark = false, flush = false } = {}) {
  return `<!doctype html>
<html lang="en" data-scheme="${dark ? 'dark' : 'light'}">
<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script>${GUARD}</script><meta name="viewport" content="width=device-width, initial-scale=1">
<style id="marble-theme">:root { ${declarations(tokens)} }</style>
<style>${BASE}</style>
</head>
<body><div class="marble-fit" data-marble-fit="each"${flush ? ' data-flush' : ''}>${source}</div>
<script>${BRIDGE}</script>
</body></html>`;
}

/** The whole document a visual's frame is given: a card, a drawing or a page,
 *  sealed in. */
export const visualDocument = (options) => sealed(innerDocument(options));

// ------------------------------------------------------------------ the page

/** What a page answer is set in: a chat's sans, its reading column, and the
 *  layout parts the answer guidance names (server/agent/answer-looks.js): the
 *  opening line, the answer as headline, beside, round, wide, margin notes,
 *  values inside sentences, rows, steps, a walk, cards, the pick, chips,
 *  checklists, the ask; the parts that look like their subjects (a forecast, a
 *  scoreboard, a flight, a receipt, a month…); places and products as items
 *  with their photo and their links out, photos in a gallery, and more of each
 *  thing folded one press away. Its margins follow what it holds. */
export const PAGE_CSS = `
/* The answer page: what a marble-page block (and a placed card) is set in.
   The frame's base sheet is the chat's; this adds the reading column and the
   layout parts the spec names: beside, round, wide, margin notes, inline,
   rows, steps, a walk, the ask and Show it as. */
.marble-fit { display: block !important; padding: 0 !important; }
.marble-fit::after { content: ''; display: block; clear: both; }
body { line-height: 1.6; }
.marble-fit > :first-child { margin-top: 0; }
p { margin: 0 0 .8em; }
h1 { font-size: 1.35em; font-weight: 500; letter-spacing: -.015em; line-height: 1.25; margin: 0 0 .45em; }
h2 { font-size: 1.02em; font-weight: 600; color: var(--ink); margin: 1.3em 0 .4em; }
h3 { font-size: .92em; font-weight: 600; color: var(--muted); margin: 1em 0 .3em; }
ul, ol { margin: 0 0 .8em; padding-left: 1.25em; }
li + li { margin-top: .25em; }
strong, b { font-weight: 600; }
figure { margin: 0; }
figure > svg, figure > img { display: block; width: 100%; height: auto; }
figcaption { font-size: .82em; line-height: 1.45; color: var(--muted); margin-top: .45em; }
/* Beside its paragraph where what holds both is wide enough for two, on a line
   of its own where it is not: 100% is the room it is in, so the sum is either
   far below nothing or far past everything, and clamp picks an end. */
figure.beside { float: right; width: clamp(46%, (30rem - 100%) * 9999, 100%); margin: .25em 0 .9em clamp(0px, (100% - 30rem) * 9999, 1.5em); }
figure.beside.left { float: left; margin: .25em clamp(0px, (100% - 30rem) * 9999, 1.5em) .9em 0; }
/* What follows it goes under it when the line has no room left: a grid would
   otherwise take the nothing that is over. */
:where(figure.beside) ~ :is(div, ol, ul, dl, table, section, article, form, fieldset, details, figure) { min-width: min(100%, 14rem); }
figure.round { shape-outside: circle(50%); shape-margin: .6em; }
figure.wide { clear: both; margin: .5em 0 1.1em; }
/* A note is a small line under what it is about. It is set in a margin only
   where there is one: beside the column in a chat with room to spare (the host
   says, data-margin), or on a page wide enough for a margin and a full
   measure of words (the kit measures the page, data-kit-notes). */
aside.note { margin: -.35em 0 .9em; font-size: 12.5px; line-height: 1.45; color: var(--muted); }
.inline { display: inline-flex; align-items: center; gap: .3em; vertical-align: -.2em; }
.inline > svg { display: inline-block; height: 1.25em; width: auto; }
input[type="range"] { vertical-align: middle; width: 7.5em; }
input[type="number"] { width: 4.2em; padding: 1px 4px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); }
output { font-weight: 600; font-variant-numeric: tabular-nums; }
.row { clear: both; display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); margin: .5em 0 1.1em; }
ol.steps { list-style: none; padding: 0; counter-reset: step; display: grid; gap: .7em; margin: .3em 0 1em; }
/* A step's words flow as one block beside its number, whatever they hold. */
ol.steps > li { counter-increment: step; position: relative; padding-left: 2.3em; margin: 0; }
ol.steps > li::before {
  content: counter(step); position: absolute; left: 0; top: .15em; width: 1.6em; height: 1.6em; border-radius: 50%; background: var(--paper-2);
  display: grid; place-items: center; font-size: .78em; font-weight: 600; color: var(--muted);
}
.walk { clear: both; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: 1.4em; align-items: start; margin: .5em 0 1.1em; }
.walk > figure { position: sticky; top: 0; }
.ask { clear: both; margin: 1.1em 0 .4em; }
.ask p { font-weight: 500; margin-bottom: .5em; }
.ask button, nav.show-as button {
  display: inline-flex; align-items: center; min-height: 32px; margin: 0 .4em .4em 0; padding: 0 .85em;
  border: 1px solid var(--line); border-radius: 999px; background: var(--card); font-size: .85em; font-weight: 500;
  transition: background-color 110ms var(--snap), border-color 200ms var(--settle);
}
.ask button:hover, nav.show-as button:hover { background: var(--paper-2); }
.ask button[aria-pressed="true"] { border-color: var(--accent-ink); background: var(--accent-soft); color: var(--accent-ink); }
nav.show-as { clear: both; display: flex; flex-wrap: wrap; align-items: center; gap: 0; margin-top: 1.3em; font-size: .85em; color: var(--faint); }
nav.show-as::before { content: 'Show it as'; margin: 0 .6em .4em 0; }
nav.show-as button { min-height: 28px; font-size: 1em; color: var(--muted); background: none; }
table { width: 100%; border-collapse: collapse; font-size: .92em; margin: .3em 0 1em; clear: both; font-variant-numeric: tabular-nums; }
sup, sub { line-height: 0; }
th, td { text-align: left; padding: .45em .6em .45em 0; border-bottom: 1px solid var(--line); vertical-align: top; }
th { font-size: .85em; font-weight: 600; color: var(--muted); }
[data-marble-field][contenteditable] { outline: none; }
/* A checklist's box is its marker. */
ul[data-marble-records], ol[data-marble-records] { list-style: none; padding-left: 0; }
[data-marble-records] > li { display: block; position: relative; padding-left: 1.65rem; }

/* ======== v6 sheet (v8 answers): a normal chat answer's type ========
   The chat's own sans throughout, the way answers read in any chatbot: talk at
   15px, headings a step larger and bolder, parts a step smaller in the same
   face, tabular figures where numbers line up. */
:root { --read: var(--ui-font, "Google Sans", Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); --uix: var(--read); }
.marble-fit { font: 15px/1.6 var(--read); -webkit-font-smoothing: antialiased; }
.marble-fit > p, .marble-fit > ul, .marble-fit > ol:not(.steps), .marble-fit li, .marble-fit blockquote { font-family: var(--read); }
p.say { margin: 0 0 .8rem; font: 15px/1.6 var(--read); color: var(--ink); max-width: 42rem; }
h1 { margin: 0 0 .3rem; font: 600 1.3rem/1.3 var(--read); letter-spacing: -.012em; text-wrap: balance; }
p.dek { margin: 0 0 1rem; font: 14px/1.5 var(--read); color: var(--muted); }
h2 { font: 600 15px/1.35 var(--uix); color: var(--ink); margin: 1.4em 0 .45em; letter-spacing: -.005em; }
.k { display: block; margin: 0 0 .4rem; font: 600 13px/1.3 var(--uix); color: var(--muted); }
figure, figcaption, table, .card, .pick, .row, .walk, ol.steps, aside.note, button, input, select, .chips, .checks, .ui { font-family: var(--uix); }
figcaption { font-family: var(--read); }
ol.steps > li { font: 14px/1.5 var(--uix); }
aside.note :is(b, strong) { color: var(--ink); font-weight: 600; margin-right: .2em; }
.card { margin: .4rem 0 .9rem; padding: .85rem .95rem; background: var(--card); border: 1px solid var(--line); border-radius: 12px; font-size: 14px; line-height: 1.5; }
.pick { margin: .4rem 0 .9rem; padding: .85rem .95rem; background: var(--accent-soft); border: 1px solid color-mix(in srgb, var(--accent) 70%, var(--line)); border-radius: 12px; font-size: 14px; line-height: 1.5; }
.card > :last-child, .pick > :last-child { margin-bottom: 0; }
/* A value inside a sentence: reads as text, changes like a control. */
input.token { display: inline-block; width: 4.6ch; min-width: 2.6ch; max-width: 16ch; font-variant-numeric: tabular-nums; padding: 0 .2rem; margin: 0 .1rem; border: 0; border-bottom: 1.5px dotted var(--accent-ink); border-radius: 4px 4px 0 0; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent-ink); font: 600 1em var(--uix); text-align: center; -moz-appearance: textfield; }
input.token::-webkit-inner-spin-button, input.token::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
input.token:focus { outline: 2px solid var(--accent-ink); outline-offset: 1px; }
input.token.wide { width: 7ch; }
select.token { display: inline; width: auto; padding: 0 .15rem; margin: 0 .1rem; border: 0; border-bottom: 1.5px dotted var(--accent-ink); border-radius: 4px 4px 0 0; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent-ink); font: 600 1em var(--uix); }
.swatch { display: inline-block; width: .95em; height: .95em; border-radius: 3px; vertical-align: -.12em; box-shadow: inset 0 0 0 1px rgba(0,0,0,.12); }
.chip { padding: 0 .2em; border-radius: 3px; background: var(--paper-2); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ink); white-space: nowrap; }
/* Buttons: outlined; the one main action filled. */
button, .ask button, nav.show-as button { display: inline-flex; align-items: center; gap: .4em; min-height: 32px; margin: 0 .35rem .35rem 0; padding: 0 .85rem; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--ink); font: 500 13.5px var(--uix); cursor: pointer; }
button:hover { background: var(--paper-2); }
button.primary { background: var(--ink); color: var(--paper); border-color: var(--ink); }
button.primary:hover { background: color-mix(in srgb, var(--ink) 85%, var(--paper)); }
button[aria-pressed="true"], button.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.chips { display: flex; flex-wrap: wrap; gap: .3rem; margin: .2rem 0 .7rem; }
.chips button { margin: 0; }
.ask { margin-top: 1.2rem; padding-top: .9rem; border-top: 1px solid var(--line); }
.ask p { margin: 0 0 .55rem; font: 15px/1.5 var(--read); font-weight: 500; }
/* A checklist: round marks, ticked in the accent. */
.checks { list-style: none; padding: 0; margin: .2rem 0 1rem; }
.checks > li { display: block; position: relative; padding: .38rem 0 .38rem 1.65rem; border-bottom: 1px solid var(--line); font: 14px/1.45 var(--uix); margin: 0; }
.checks > li > input[type="checkbox"]:first-child, [data-marble-records] > li > input[type="checkbox"]:first-child { position: absolute; left: 0; top: .5rem; margin: 0; }
[data-marble-records]:not(.checks) > li > input[type="checkbox"]:first-child { top: .3rem; }
.checks input[type="checkbox"], [data-marble-records] input[type="checkbox"] { appearance: none; -webkit-appearance: none; flex: none; width: 16px; height: 16px; margin: 2px 0 0; border: 1.5px solid var(--faint); border-radius: 50%; cursor: pointer; display: grid; place-items: center; }
.checks input[type="checkbox"]:checked, [data-marble-records] input[type="checkbox"]:checked { background: var(--accent-ink); border-color: var(--accent-ink); }
.checks input[type="checkbox"]:checked::after, [data-marble-records] input[type="checkbox"]:checked::after { content: ''; width: 7px; height: 4px; margin-top: -2px; border: solid var(--card); border-width: 0 0 1.6px 1.6px; transform: rotate(-45deg); }
.checks li:has(input:checked) span, [data-marble-records] li:has(input:checked) [data-marble-field] { color: var(--muted); }
pre, code { font-family: ui-monospace, "SF Mono", Menlo, monospace; }
pre { margin: .3rem 0 1rem; padding: .8rem .9rem; background: var(--paper-2); border-radius: 12px; font-size: 12.5px; line-height: 1.6; overflow-x: auto; }

a { color: var(--accent-ink); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; text-decoration-color: color-mix(in srgb, var(--accent-ink) 45%, transparent); }

/* ======== The kit: parts that look like their subjects ========
   Each is plain markup the agent writes; the frame's kit script runs the
   timers and clocks and hands a part's values to its CSS as --field. */
/* A timer: pressed, it counts down; pressed again, it pauses; at zero it says so. */
button.timer { font-variant-numeric: tabular-nums; }
button.timer::before { content: ''; flex: none; width: 1em; height: 1em; background: currentColor; -webkit-mask: var(--tm-icon) center / contain no-repeat; mask: var(--tm-icon) center / contain no-repeat; }
:root { --tm-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round'%3E%3Ccircle cx='8' cy='9' r='5.6'/%3E%3Cpath d='M8 6.2V9l1.8 1.3M6.4 1.6h3.2'/%3E%3C/svg%3E"); }
:is(p, li, dd, td) > button.timer, :is(p, li, dd, td) > :is(span, b, strong, em) > button.timer { min-height: 1.75em; margin: 0 .12em; padding: 0 .55em; font-size: .9em; vertical-align: .04em; }
button.timer.running { border-color: var(--accent-ink); background: var(--accent-soft); color: var(--accent-ink); }
button.timer.done { border-color: var(--ink); background: var(--ink); color: var(--paper); }
/* A live clock in a sentence. */
time[data-clock] { font-weight: 600; font-variant-numeric: tabular-nums; }
/* Keys, the way a keyboard draws them. */
kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 1.9em; height: 1.7em; padding: 0 .45em; margin: 0 .08em; border: 1px solid var(--line); border-radius: 6px; background: var(--card); box-shadow: 0 1.5px 0 var(--line); font: 600 .82em var(--uix); color: var(--ink); vertical-align: .08em; white-space: nowrap; }
/* A settings group, the way a phone draws one: rows, a chevron, a switch. */
ul.settings { list-style: none; margin: .3rem 0 1rem; padding: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--card); font: 14px/1.35 var(--uix); overflow: hidden; }
ul.settings { max-width: 42rem; }
.marble-fit ul.settings > li { max-width: none; }
ul.settings > li { display: flex; align-items: center; gap: .65rem; min-height: 44px; margin: 0; padding: .35rem .9rem; }
ul.settings > li + li { box-shadow: inset 0 1px 0 var(--line); }
ul.settings > li > :last-child:not(:first-child) { margin-left: auto; color: var(--muted); }
ul.settings > li.go::after { content: ''; flex: none; width: .42em; height: .42em; margin-left: auto; border: solid var(--faint); border-width: 1.5px 1.5px 0 0; transform: rotate(45deg); }
ul.settings > li.go > :last-child:not(:first-child) { margin-left: auto; }
ul.settings > li.go > :last-child:not(:first-child) + * { margin-left: 0; }
ul.settings > li.here { background: var(--accent-soft); }
input.switch { appearance: none; -webkit-appearance: none; flex: none; position: relative; width: 40px; height: 24px; margin: 0 0 0 auto; border-radius: 999px; background: var(--paper-3); cursor: pointer; transition: background-color 160ms var(--snap); }
input.switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform 200ms var(--settle); }
input.switch:checked { background: #34c759; }
input.switch:checked::after { transform: translateX(16px); }
span.switch { display: inline-block; flex: none; position: relative; width: 40px; height: 24px; margin-left: auto; border-radius: 999px; background: var(--paper-3); vertical-align: middle; }
span.switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); }
span.switch.on { background: #34c759; }
span.switch.on::after { left: 18px; }
/* A month, the way a calendar draws one. --start on the .cal is the column of the 1st (1 = Sunday). */
.cal { display: inline-block; width: min(100%, 16rem); margin: .2rem 0 1rem; font: 13px/1 var(--uix); font-variant-numeric: tabular-nums; vertical-align: top; }
.cal > b { display: block; margin: 0 0 .5rem; font-weight: 600; }
.cal ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px 2px; text-align: center; }
.cal li { margin: 0; aspect-ratio: 1; display: grid; place-items: center; border-radius: 50%; }
.cal li.wd { aspect-ratio: auto; padding-bottom: .3rem; font-size: 11.5px; color: var(--faint); }
.cal li.wd + li:not(.wd) { grid-column-start: var(--start, 1); }
.cal li.today { background: var(--ink); color: var(--paper); font-weight: 600; }
.cal li.mark { box-shadow: inset 0 0 0 2px var(--accent-ink); color: var(--ink); font-weight: 700; }
.cal li.off { background: var(--accent); color: var(--ink); font-weight: 600; }
.cal li.past { color: var(--faint); }
/* A bill, the way a receipt sets one: names, dotted leaders, figures on the right. */
dl.receipt { display: grid; grid-template-columns: minmax(0, 1fr) auto; max-width: 26rem; margin: .3rem 0 1rem; font: 14px/1.4 var(--uix); font-variant-numeric: tabular-nums; }
dl.receipt dt { display: flex; align-items: baseline; gap: .4rem; margin: 0; padding: .22rem 0; }
dl.receipt dt::after { content: ''; flex: 1; min-width: 1rem; border-bottom: 1px dotted var(--faint); }
dl.receipt dd { margin: 0; padding: .22rem 0 .22rem .4rem; text-align: right; }
dl.receipt dt.total, dl.receipt dt.total + dd { margin-top: .25rem; padding-top: .45rem; border-top: 1px solid var(--ink); font-weight: 600; }
dl.receipt dt.total::after { border: 0; }
/* A nutrition label, the way the label is ruled. */
.facts { width: min(100%, 15.5rem); padding: .3rem .55rem .45rem; border: 1px solid var(--ink); background: var(--card); color: var(--ink); font: 13px/1.25 var(--uix); font-variant-numeric: tabular-nums; }
figure.beside > .facts { margin-inline: auto; }
.facts > h4 { margin: 0 0 .1rem; font: 800 1.9em/1.05 var(--uix); letter-spacing: -.01em; }
.facts > p { display: flex; justify-content: space-between; gap: .5rem; margin: 0; padding: .2rem 0; border-top: 1px solid var(--ink); }
.facts > p.thick { border-top-width: 8px; }
.facts > p.mid { border-top-width: 4px; }
.facts > p.big { font: 800 1.55em/1.1 var(--uix); }
.facts > p.sub { padding-left: 1em; }
.facts > p.note { display: block; font-size: 11.5px; line-height: 1.35; }
/* Dates in order: across where each has the width of a few words, down where
   it does not. */
ol.line { list-style: none; position: relative; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: .9rem; margin: .6rem 0 1.2rem; padding: 0; font: 13.5px/1.4 var(--uix); clear: both; }
ol.line::before { content: ''; position: absolute; top: .42rem; left: 0; right: 0; border-top: 1.5px solid var(--line); }
ol.line > li { position: relative; margin: 0; padding-top: 1.3rem; }
ol.line > li::before { content: ''; position: absolute; top: .08rem; left: 0; width: .72rem; height: .72rem; border-radius: 50%; border: 1.5px solid var(--faint); background: var(--card); box-sizing: border-box; }
ol.line > li > b:first-child { display: block; font-weight: 600; }
ol.line > li.past { color: var(--muted); }
ol.line > li.past::before { background: var(--faint); }
ol.line > li.now::before { border-color: var(--ink); background: var(--ink); }
ol.line > li.mark::before { border-color: var(--accent-ink); background: var(--accent); }
/* Amounts side by side as bars, labels kept as text so they read on a phone.
   A bar's length is --v over the part's --max; --v can be a value of the part. */
.bars { display: grid; grid-template-columns: minmax(min-content, max-content) minmax(4rem, 1fr) max-content; gap: .5rem .75rem; align-items: center; margin: .5rem 0 1.1rem; font: 13.5px/1.3 var(--uix); font-variant-numeric: tabular-nums; clear: both; }
.bars > div, .bars > li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; margin: 0; }
:is(.bars, .bars > div, .bars > li) > i { display: block; height: .72rem; min-width: 2px; width: calc(min(var(--v, 0), var(--max, 100)) / var(--max, 100) * 100%); border-radius: 3px; background: var(--accent); transition: width 260ms var(--settle); }
:is(.bars, .bars > div, .bars > li) > i.on { background: var(--accent-ink); }
:is(.bars, .bars > div, .bars > li) > b { font-weight: 600; }
/* Each of these answers to its own width, wherever it is put: in the column, a
   card, half of a row, another page. A part that asks how wide it is cannot
   take its width from what it holds, so it says the least it can be. */
ol.line, .bars, .item { container-type: inline-size; min-width: min(100%, 12rem); }
.item { min-width: min(100%, 15rem); }
@container (max-width: 26rem) {
  ol.line::before { top: .35rem; bottom: .35rem; left: .3rem; right: auto; border-top: 0; border-left: 1.5px solid var(--line); }
  ol.line > li { grid-column: 1; padding: 0 0 0 1.5rem; }
  ol.line > li::before { top: .3rem; }
}
@container (max-width: 38rem) {
  ol.line:has(> li:nth-child(5))::before { top: .35rem; bottom: .35rem; left: .3rem; right: auto; border-top: 0; border-left: 1.5px solid var(--line); }
  ol.line:has(> li:nth-child(5)) > li { grid-column: 1; padding: 0 0 0 1.5rem; }
  ol.line:has(> li:nth-child(5)) > li::before { top: .3rem; }
}
/* A name goes over its bar, and the bar keeps a length worth comparing. */
@container (max-width: 24rem) {
  :is(.bars, .bars > div, .bars > li) > span { grid-column: 1 / -1; margin: .3rem 0 -.3rem; }
  :is(.bars > div, .bars > li) > span { margin: 0 0 .15rem; }
  :is(.bars, .bars > div, .bars > li) > i { grid-column: 1 / span 2; }
}

/* ======== v5 additions ======== */
[hidden] { display: none !important; }
/* A command or code block copies in one press. */
pre { position: relative; padding-right: 4.2rem; white-space: pre-wrap; word-break: break-word; }
button.kit-copy { position: absolute; top: .45rem; right: .45rem; min-height: 26px; margin: 0; padding: 0 .6rem; font-size: 12px; background: var(--card); }
button.kit-copy.done { color: var(--accent-ink); border-color: var(--accent-ink); }
code { font-size: .88em; }
:not(pre) > code { padding: .05em .35em; border-radius: 5px; background: var(--paper-2); }
code.copy { cursor: copy; box-shadow: inset 0 -1px 0 var(--line); }
code.copy.done { color: var(--accent-ink); }
/* A rewrite shows what changed. */
del { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); text-decoration: line-through; text-decoration-thickness: 1px; border-radius: 3px; }
ins { color: #2e7d4a; background: color-mix(in srgb, #2e7d4a 12%, transparent); text-decoration: none; border-radius: 3px; }
:root[data-scheme="dark"] ins { color: #7fd19b; }
.versions { display: flex; flex-wrap: wrap; gap: .3rem; margin: .2rem 0 .6rem; }
.versions button { margin: 0; min-height: 28px; }
/* A countdown reads like the clock it is. */
time[data-until] { font-weight: 600; font-variant-numeric: tabular-nums; }
/* Drawings stay in proportion: never taller than a screen's worth, and on a
   phone no wider than they were drawn to be read. */
figure > svg { max-height: 420px; }
figure.beside > svg { max-height: 360px; }
figure.beside > svg, figure.beside > img { max-width: min(100%, 22rem); margin-inline: auto; }
/* The clean text of a draft: what they take away, with a Copy button. */
.draft { position: relative; margin: .3rem 0 .9rem; padding: .8rem 4.6rem .8rem .95rem; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
.draft > button.kit-copy { top: .55rem; right: .55rem; }
.versions-side { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: .7rem; margin: .3rem 0 1rem; }
.versions-side > div { padding: .7rem .8rem; border: 1px solid var(--line); border-radius: 10px; font-size: 14px; }

/* ======== v6 additions ======== */
/* A link that is the next action looks like the buttons beside it. */
a.button { display: inline-flex; align-items: center; gap: .4em; min-height: 32px; margin: 0 .35rem .35rem 0; padding: 0 .85rem; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--ink); font: 500 13.5px var(--uix); text-decoration: none; }
a.button.primary { background: var(--ink); color: var(--paper); border-color: var(--ink); }
button[data-copy].done, button[data-copy-from].done { color: var(--accent-ink); border-color: var(--accent-ink); }
/* A paper, the way a scholar search lists one. */
.cite { margin: .2rem 0 .9rem; }
.cite > a:first-child { display: block; font-weight: 600; font-size: 15px; line-height: 1.35; text-decoration: none; }
.cite > a:first-child:hover { text-decoration: underline; }
.cite .who { display: block; font-size: 13px; color: #2e7d4a; margin: .1rem 0 .15rem; }
.cite .gist { display: block; font-size: 13.5px; color: var(--muted); margin: 0 0 .35rem; }
.cite button, .cite a.button { min-height: 26px; font-size: 12px; padding: 0 .6rem; }
/* An event, the way a calendar previews one. */
.event { display: grid; grid-template-columns: auto 1fr; gap: .1rem .8rem; align-items: start; margin: .3rem 0 .9rem; padding: .75rem .9rem; border: 1px solid var(--line); border-radius: 12px; background: var(--card); max-width: 30rem; }
.event .date { grid-row: span 3; display: grid; place-items: center; width: 3.1rem; padding: .3rem 0; border-radius: 8px; background: var(--paper-2); font: 600 11px/1.2 var(--uix); color: var(--danger); text-transform: uppercase; text-align: center; }
.event .date b { display: block; font-size: 20px; color: var(--ink); text-transform: none; }
.event .what { font-weight: 600; font-size: 15px; }
.event .when, .event .where { font-size: 13px; color: var(--muted); }
.event .acts { grid-column: 2; margin-top: .4rem; }

/* ======== v8 sheet (v10 answers) ======== */
/* A worked-out value reads in the weight of its sentence; bold the whole phrase when it should stand out. */
output { font-weight: inherit; }
h1 output, .facts output, dl.receipt dt.total + dd output { font-weight: inherit; }

/* ======== v9 sheet (v12 answers): parts that look like their subjects ======== */
i.ico { display: inline-block; width: 1.1em; height: 1.1em; vertical-align: -.18em; background: currentColor; -webkit-mask: var(--i) center / contain no-repeat; mask: var(--i) center / contain no-repeat; }
i.ico.sun { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='4'/%3E%3Cpath d='M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'/%3E%3C/svg%3E"); }
i.ico.cloud { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 18z'/%3E%3C/svg%3E"); }
i.ico.partly { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='8' cy='8' r='3'/%3E%3Cpath d='M8 2v1M3 8H2M4.5 4.5l.7.7M13 4.5l-.7.7'/%3E%3Cpath d='M9 19h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 9 19z'/%3E%3C/svg%3E"); }
i.ico.rain { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 15h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 15z'/%3E%3Cpath d='M8 18l-1 3M12 18l-1 3M16 18l-1 3'/%3E%3C/svg%3E"); }
i.ico.storm { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 14h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 14z'/%3E%3Cpath d='M12 15l-2 4h3l-2 4'/%3E%3C/svg%3E"); }
i.ico.snow { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 14h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 14z'/%3E%3Cpath d='M8 18v.1M12 20v.1M16 18v.1M10 22v.1M14 22v.1'/%3E%3C/svg%3E"); }
i.ico.fog { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 10h16M3 14h18M5 18h14'/%3E%3C/svg%3E"); }
i.ico.wind { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3'/%3E%3C/svg%3E"); }
i.ico.bus { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='3' width='14' height='15' rx='2'/%3E%3Cpath d='M5 11h14M8 18v2M16 18v2'/%3E%3Ccircle cx='8.5' cy='14.5' r='.6'/%3E%3Ccircle cx='15.5' cy='14.5' r='.6'/%3E%3C/svg%3E"); }
i.ico.train { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='6' y='3' width='12' height='14' rx='3'/%3E%3Cpath d='M6 10h12M9 17l-2 4M15 17l2 4'/%3E%3Ccircle cx='9.5' cy='13.5' r='.6'/%3E%3Ccircle cx='14.5' cy='13.5' r='.6'/%3E%3C/svg%3E"); }
i.ico.walk { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='13' cy='4' r='1.6'/%3E%3Cpath d='M10 21l2-6 3 3v3M9 12l2-4 3 2 3 1M11 8l-2 4'/%3E%3C/svg%3E"); }
i.ico.car { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 16h14v-4l-2-5H7l-2 5z'/%3E%3Ccircle cx='8' cy='17' r='1.6'/%3E%3Ccircle cx='16' cy='17' r='1.6'/%3E%3C/svg%3E"); }
i.ico.bike { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='6' cy='16' r='3.5'/%3E%3Ccircle cx='18' cy='16' r='3.5'/%3E%3Cpath d='M6 16l4-8h5l3 8M10 8l4 8'/%3E%3C/svg%3E"); }
i.ico.plane { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2 15l20-6-3 9-6-3-3 4v-5l8-6-10 5z'/%3E%3C/svg%3E"); }
i.ico.pin { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z'/%3E%3Ccircle cx='12' cy='9' r='2.5'/%3E%3C/svg%3E"); }
i.ico.clock { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M12 7v5l3 2'/%3E%3C/svg%3E"); }
i.ico.check { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7'/%3E%3C/svg%3E"); }
i.ico.x { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 6l12 12M18 6L6 18'/%3E%3C/svg%3E"); }
i.ico.star { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.3l1.1-6.2L3 9.7l6.2-.9z'/%3E%3C/svg%3E"); }
i.ico.warn { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3l10 18H2z'/%3E%3Cpath d='M12 10v5M12 18v.1'/%3E%3C/svg%3E"); }
i.ico.info { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M12 11v6M12 7.5v.1'/%3E%3C/svg%3E"); }
i.ico.phone { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='7' y='2' width='10' height='20' rx='2.5'/%3E%3Cpath d='M11 18h2'/%3E%3C/svg%3E"); }
i.ico.mail { --i: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='5' width='18' height='14' rx='2'/%3E%3Cpath d='M3 7l9 6 9-6'/%3E%3C/svg%3E"); }
i.ico.sun, i.ico.partly { color: #e8a317; } i.ico.rain, i.ico.storm { color: #3b7dd8; } i.ico.check { color: #2e7d4a; } i.ico.x, i.ico.warn { color: var(--danger); } i.ico.star { color: #e8a317; }
/* A forecast, the way a weather app lists days. */
.forecast { display: grid; grid-template-columns: repeat(auto-fit, minmax(74px, 1fr)); gap: .4rem; margin: .4rem 0 1rem; }
.forecast > div { display: grid; justify-items: center; gap: .15rem; padding: .55rem .3rem; border-radius: 12px; background: var(--paper-2); font: 13px/1.25 var(--uix); text-align: center; }
.forecast > div.now { background: var(--accent-soft); box-shadow: inset 0 0 0 1.5px var(--accent-ink); }
.forecast i.ico { width: 26px; height: 26px; }
.forecast b { font-size: 15px; } .forecast small { color: var(--muted); }
.forecast .pop { color: #3b7dd8; font-weight: 600; }
/* A score, the way a scoreboard sets it: team colours, the score large. */
.score { display: grid; grid-template-columns: 1fr auto; gap: .35rem 1rem; align-items: center; max-width: 26rem; margin: .4rem 0 1rem; padding: .8rem 1rem; border-radius: 14px; background: var(--card); border: 1px solid var(--line); font: 14px/1.3 var(--uix); }
.score .team { display: flex; align-items: center; gap: .55rem; font-weight: 600; }
.score .team::before { content: ''; width: 1.6rem; height: 1.6rem; border-radius: 50%; background: var(--c, var(--paper-3)); box-shadow: inset 0 0 0 3px var(--c2, transparent); flex: none; }
.score .team small { font-weight: 400; color: var(--muted); }
.score .pts { font: 700 26px/1 var(--uix); font-variant-numeric: tabular-nums; text-align: right; }
.score .team.won + .pts { color: var(--ink); } .score .team.lost, .score .team.lost + .pts { opacity: .55; }
.score .state { grid-column: 1 / -1; padding-top: .45rem; border-top: 1px solid var(--line); font-size: 12.5px; color: var(--muted); }
.score .state b { color: var(--danger); }
/* A flight, the way a flight tracker shows one. */
.flight { max-width: 30rem; margin: .4rem 0 1rem; padding: .85rem 1rem; border-radius: 14px; border: 1px solid var(--line); background: var(--card); font: 13.5px/1.35 var(--uix); }
.flight .legs { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: .6rem; }
.flight .code { font: 700 24px/1 var(--uix); letter-spacing: .01em; }
.flight .legs small { display: block; color: var(--muted); font-size: 12px; }
.flight .track { position: relative; height: 2px; background: var(--line); }
.flight .track::after { content: ''; position: absolute; left: 0; top: 0; height: 2px; width: calc(var(--progress, 0) * 1%); background: var(--accent-ink); }
.flight .status { display: inline-block; margin-top: .55rem; padding: 2px 8px; border-radius: 6px; font-weight: 600; font-size: 12.5px; background: color-mix(in srgb, #2e7d4a 14%, transparent); color: #2e7d4a; }
.flight .status.late { background: color-mix(in srgb, var(--danger) 12%, transparent); color: var(--danger); }
/* A quote, the way a finance page heads one. */
.quote { display: grid; grid-template-columns: 1fr auto; align-items: end; gap: .2rem 1rem; max-width: 24rem; margin: .4rem 0 1rem; font: 13px/1.3 var(--uix); }
.quote .sym { color: var(--muted); font-weight: 600; }
.quote .px { font: 600 26px/1.1 var(--uix); font-variant-numeric: tabular-nums; }
.quote .chg { font-weight: 600; color: #2e7d4a; } .quote .chg.down { color: var(--danger); }
.quote .spark { grid-row: span 3; align-self: center; }
.spark { display: inline-block; vertical-align: middle; } .spark svg { display: block; width: 120px; height: 32px; }
/* A place, the way a map card lists one. */
.place { max-width: 26rem; margin: .4rem 0 1rem; padding: .8rem .95rem; border-radius: 14px; border: 1px solid var(--line); background: var(--card); font: 13.5px/1.4 var(--uix); }
.place .name { display: block; font-size: 15.5px; font-weight: 600; }
.place .rating { color: #b06000; font-weight: 600; } .place .meta { color: var(--muted); }
.place .open { color: #2e7d4a; font-weight: 600; } .place .closed { color: var(--danger); font-weight: 600; }
.place .acts { margin-top: .5rem; }
/* A word, the way a dictionary box sets it. */
.dict { max-width: 32rem; margin: .4rem 0 1rem; font: 14px/1.5 var(--uix); }
.dict .word { font: 600 24px/1.2 var(--uix); }
.dict .ipa { color: var(--muted); margin-left: .4rem; }
.dict .pos { display: block; margin-top: .35rem; font-style: italic; color: var(--muted); }
.dict ol { margin: .2rem 0 0; padding-left: 1.3em; }
.dict .ex { display: block; color: var(--muted); }
button.say::before { content: ''; width: 1em; height: 1em; background: currentColor; -webkit-mask: var(--say) center / contain no-repeat; mask: var(--say) center / contain no-repeat; }
:root { --say: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 9v6h4l5 4V5L8 9z'/%3E%3Cpath d='M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11'/%3E%3C/svg%3E"); }
/* Work along a time line, bars by week. --start and --len in units; --n units across. */
ol.gantt { list-style: none; margin: .4rem 0 1.1rem; padding: 0; display: grid; gap: .3rem; font: 13px/1.3 var(--uix); }
ol.gantt > li { display: grid; grid-template-columns: minmax(6rem, 30%) 1fr; align-items: center; gap: .6rem; margin: 0; }
ol.gantt > li > b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
ol.gantt > li > i { display: block; height: .9rem; border-radius: 4px; background: var(--accent); margin-left: calc((var(--start, 0)) / var(--n, 10) * 100%); width: calc(var(--len, 1) / var(--n, 10) * 100%); }
ol.gantt > li.done > i { background: var(--faint); } ol.gantt > li.now > i { background: var(--accent-ink); }
/* A comparison, the way a review site lines products up: the winner in each row lit. */
table.compare td.best { background: color-mix(in srgb, #2e7d4a 12%, transparent); font-weight: 600; }
table.compare tr.same td { color: var(--muted); }
table.compare th.lead { color: var(--ink); background: color-mix(in srgb, #2e7d4a 12%, transparent); }
/* Flashcards: a card that turns over. */
details.flash { margin: .3rem 0 .6rem; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
details.flash > summary { list-style: none; padding: 1rem; font: 600 20px/1.3 var(--uix); text-align: center; cursor: pointer; }
details.flash > summary::-webkit-details-marker { display: none; }
details.flash > :not(summary) { padding: 0 1rem .9rem; text-align: center; color: var(--muted); }
details.flash[open] > summary { color: var(--muted); font-size: 15px; }
/* Drawn from data by the kit. */
.chord { display: inline-grid; justify-items: center; gap: .1rem; margin: 0 .5rem .5rem 0; font: 600 13px var(--uix); vertical-align: top; }
.chord svg { width: 64px; height: 78px; color: var(--ink); }
.chords { display: flex; flex-wrap: wrap; margin: .3rem 0 .8rem; }
.chess { max-width: 360px; margin: .4rem 0 1rem; color: var(--ink); }
.chess svg { display: block; width: 100%; height: auto; }
figure.plot { color: var(--ink); } figure.plot svg { display: block; width: 100%; height: auto; max-width: 420px; }
.tzstrip { margin: .4rem 0 1rem; overflow-x: auto; font: 12px/1 var(--uix); scroll-behavior: auto; }
.tz-row > .tz-name { position: sticky; left: 0; z-index: 1; background: var(--paper); }
.tz-row { display: grid; grid-template-columns: clamp(4.6rem, 20%, 6.2rem) repeat(24, minmax(1.5rem, 1fr)); gap: 2px; margin-bottom: 2px; }
.tz-name { align-self: center; font-weight: 600; font-size: 12.5px; padding-right: .4rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tz-h { display: grid; place-items: center; height: 1.8rem; border-radius: 4px; background: var(--paper-2); color: var(--muted); font-variant-numeric: tabular-nums; font-size: 11px; }
.tz-h.work { background: var(--accent-soft); color: var(--ink); }
.tz-h.all { background: color-mix(in srgb, #2e7d4a 22%, transparent); color: var(--ink); font-weight: 600; }
.tz-h.pick { background: var(--ink); color: var(--paper); font-weight: 600; }
.regex { margin: .4rem 0 1rem; font: 13.5px/1.4 var(--uix); }
.regex input.re { width: 100%; padding: .45rem .6rem; border: 1px solid var(--line); border-radius: 8px; background: var(--card); font: 13px ui-monospace, Menlo, monospace; color: var(--ink); }
.regex.bad input.re { border-color: var(--danger); }
.regex ul { list-style: none; margin: .5rem 0 0; padding: 0; }
.regex li { display: flex; gap: .5rem; align-items: baseline; padding: .3rem 0; border-bottom: 1px solid var(--line); font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
.regex mark { background: color-mix(in srgb, #e8a317 35%, transparent); color: inherit; border-radius: 3px; }
.regex .rx-tag { margin-left: auto; font: 600 11.5px var(--uix); color: var(--muted); } .regex .rx-tag.yes { color: #2e7d4a; }
.cron { margin: .4rem 0 1rem; } .cron-runs { margin: .3rem 0 0; padding-left: 1.3em; font: 13px/1.6 var(--uix); font-variant-numeric: tabular-nums; }
.random ul { list-style: none; display: flex; flex-wrap: wrap; gap: .35rem; margin: .4rem 0 .6rem; padding: 0; }
.random li { margin: 0; padding: .35rem .7rem; border: 1px solid var(--line); border-radius: 999px; font: 13.5px var(--uix); transition: background-color 80ms; }
.random li.lit { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.palette { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(130px, 100%), 1fr)); gap: .6rem; margin: .4rem 0 1rem; }
.palette [data-color] { display: grid; gap: .15rem; font: 13px/1.3 var(--uix); }
.palette [data-color] > i { display: block; height: 64px; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.palette [data-color] small { color: var(--muted); font-size: 11.5px; }
.metronome { display: flex; align-items: center; gap: .8rem; margin: .4rem 0 1rem; }
.metronome .mt-dots { display: flex; gap: .45rem; }
.metronome .mt-dots i { width: 14px; height: 14px; border-radius: 50%; background: var(--paper-3); transition: background-color 60ms; }
.metronome .mt-dots i:first-child { width: 18px; height: 18px; }
.metronome .mt-dots i.on { background: var(--accent-ink); }

/* ======== v10 sheet (v13 answers): pictures with their words, links out, more one press away, margins that fit ======== */
:root { --i-map: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z'/%3E%3Ccircle cx='12' cy='9' r='2.5'/%3E%3C/svg%3E"); --i-web: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18'/%3E%3C/svg%3E"); --i-photos: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='5' width='18' height='14' rx='2'/%3E%3Ccircle cx='9' cy='10' r='1.6'/%3E%3Cpath d='M21 16l-5-5-8 8'/%3E%3C/svg%3E"); --i-search: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='6.5'/%3E%3Cpath d='M16 16l5 5'/%3E%3C/svg%3E"); --i-menu: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 3v18M10 3v6a2 2 0 0 1-4 0M16 3c-1.7 1-3 3.5-3 6.5V13h3v8'/%3E%3C/svg%3E"); --i-chev: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 6l6 6-6 6'/%3E%3C/svg%3E"); }
/* Margins follow the content: reading text keeps a measure with room around it; wide parts use the width. */
/* The page is the reply: its words start where any reply's do, in line with
   the composer. The two pixels are a focus ring's. */
.marble-fit { padding: 4px 2px 10px !important; }
.marble-fit p, .marble-fit li, p.say, p.dek, h1, h2, h3, .marble-fit > ul, .marble-fit > ol:not(.line):not(.gantt) { max-width: 42rem; }
h2 { margin-top: 1.7em; }
.marble-fit > * + .items, .marble-fit > * + .photos { margin-top: .9rem; }
/* Photos with their words: a gallery of labelled pictures, each one a press to its source. */
.photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(200px, 46%), 1fr)); gap: .8rem; margin: .5rem 0 1.2rem; }
.photos figure { margin: 0; }
.photos img, .item > img.thumb, figure.photo img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 12px; background: var(--paper-2); }
.photos figcaption, figure.photo figcaption { margin-top: .35rem; font: 13px/1.35 var(--uix); color: var(--ink); font-style: normal; }
.photos figcaption small, figure.photo figcaption small { display: block; color: var(--muted); font-size: 11.5px; }
.photos figcaption small a, figure.photo figcaption small a { color: var(--muted); }
figure.photo { margin: .4rem 0 1rem; max-width: 30rem; }
/* Things, one card each: a picture, the words, the links out, and more behind a press. */
.items { display: grid; gap: .8rem; margin: .4rem 0 1.2rem; }
.item { display: grid; grid-template-columns: clamp(84px, 24%, 132px) minmax(0, 1fr); gap: 0 1rem; align-items: start; padding: .8rem; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
/* A card whose picture did not come keeps no empty column for it. */
.item:not(:has(> img.thumb:not(.failed))) { grid-template-columns: minmax(0, 1fr); }
.item > img.thumb { grid-column: 1; grid-row: 1 / span 8; aspect-ratio: 1; border-radius: 10px; }
.item:has(> img.thumb:not(.failed)) > :not(img.thumb) { grid-column: 2; }
.item > * + * { margin-top: .3rem; }
.item > h3 { margin: 0; font: 600 15.5px/1.3 var(--uix); color: var(--ink); }
.item > h3 small { font-weight: 400; color: var(--muted); font-size: 13px; margin-left: .3rem; }
.item > p { margin: .1rem 0 .25rem; font-size: 14px; line-height: 1.5; max-width: none; }
.item .tag { display: inline-block; margin-right: .3rem; padding: 1px 7px; border-radius: 6px; background: var(--paper-2); font: 500 11.5px var(--uix); color: var(--muted); }
@container (max-width: 30rem) { .item > img.thumb { grid-row: 1 / span 2; } .item:has(> img.thumb:not(.failed)) > :not(img.thumb, h3, h3 + p) { grid-column: 1 / -1; } }
/* Links out: drawn by the kit from data-q (and data-site). */
nav.out { display: flex; flex-wrap: wrap; gap: .25rem .4rem; margin: .2rem 0 .1rem; }
nav.out a { display: inline-flex; align-items: center; gap: .3em; padding: 2px 9px 2px 7px; border: 1px solid var(--line); border-radius: 999px; font: 500 12.5px var(--uix); color: var(--ink); text-decoration: none; background: var(--card); }
nav.out a:hover { background: var(--paper-2); }
nav.out a::before { content: ''; width: 1em; height: 1em; background: var(--muted); -webkit-mask: var(--i) center / contain no-repeat; mask: var(--i) center / contain no-repeat; }
nav.out a.map { --i: var(--i-map); } nav.out a.web { --i: var(--i-web); } nav.out a.pics { --i: var(--i-photos); } nav.out a.find { --i: var(--i-search); } nav.out a.menu { --i: var(--i-menu); }
/* More, one press away. */
details.more { margin: .15rem 0 0; }
details.more > summary { display: inline-flex; align-items: center; gap: .25em; cursor: pointer; list-style: none; font: 500 13px var(--uix); color: var(--accent-ink); }
details.more > summary::-webkit-details-marker { display: none; }
details.more > summary::before { content: ''; width: .9em; height: .9em; background: currentColor; -webkit-mask: var(--i-chev) center / contain no-repeat; mask: var(--i-chev) center / contain no-repeat; transition: transform 160ms var(--settle); }
details.more[open] > summary::before { transform: rotate(90deg); }
details.more > :not(summary) { margin: .45rem 0 .2rem; font-size: 14px; }
details.more dl { display: grid; grid-template-columns: fit-content(40%) minmax(0, 1fr); gap: .2rem .8rem; margin: .4rem 0; font-size: 13.5px; }
details.more dt { color: var(--muted); } details.more dd { margin: 0; }
details.rest > summary { display: inline-flex; margin: .2rem 0 .6rem; padding: 0 .85rem; min-height: 32px; align-items: center; border: 1px solid var(--line); border-radius: 8px; background: var(--card); font: 500 13.5px var(--uix); cursor: pointer; list-style: none; }
details.rest > summary::-webkit-details-marker { display: none; }
details.rest[open] > summary { display: none; }
img.failed, figure.failed { display: none !important; }
.item > .acts { margin-top: .3rem; }
figure img:not(.thumb) { display: block; max-width: 100%; height: auto; border-radius: 12px; }
figure.beside > figure.photo, figure.beside figure.photo { margin: 0; }
/* A report of finished work (the reporting-back skill). */
.marble-fit > h2, [data-marble-part] > h2 { font: 600 15.5px/1.35 var(--uix); letter-spacing: -.005em; margin: 1.35em 0 .5em; text-wrap: balance; }
.marble-fit > h2:first-child, .marble-fit > style + h2, [data-marble-part] > script + h2 { margin-top: 0; }
figure + p, figcaption + p, [data-marble-part] + :is(p, .route) { margin-top: .8em; }
/* What to press, in order, by the names on screen. Marked text, not buttons. */
.route { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .3rem; margin: .5rem 0 .8rem; font: 500 13.5px/1.4 var(--uix); }
.route > * { padding: .15rem .55rem; border-radius: 6px; background: var(--paper-2); color: var(--ink); }
.route > :not(:last-child) { position: relative; margin-right: 1.05rem; }
.route > :not(:last-child)::after { content: ''; position: absolute; left: calc(100% + .22rem); top: 50%; width: .85em; height: .85em; margin-top: -.425em; background: var(--muted); -webkit-mask: var(--i-chev) center / contain no-repeat; mask: var(--i-chev) center / contain no-repeat; }
/* What was checked, partly checked, and not. */
ul.checked { list-style: none; margin: .3rem 0 1rem; padding: 0; display: grid; gap: .45rem; font-size: 14px; line-height: 1.5; }
ul.checked > li { position: relative; margin: 0; padding-left: 1.75rem; }
ul.checked > li::before { content: ''; position: absolute; left: 0; top: .18em; width: 1.15rem; height: 1.15rem; box-sizing: border-box; border-radius: 50%; border: 1.5px solid var(--muted); }
ul.checked > li.ok::before { border: 0; background: var(--accent-ink); -webkit-mask: var(--i-okay) center / contain no-repeat; mask: var(--i-okay) center / contain no-repeat; }
ul.checked > li.part::before { border-color: var(--caution); background: linear-gradient(90deg, var(--caution) 50%, transparent 50%); }
ul.checked > li.not::before { border-color: var(--danger); border-style: dashed; }
:root { --i-okay: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 0a12 12 0 1 1 0 24 12 12 0 0 1 0-24zM17.2 7.1 10.4 14l-3.1-3.1-1.7 1.7 4.8 4.8 8.5-8.6z'/%3E%3C/svg%3E"); }
/* Stages to press through, one track: the one shown is filled. */
.stages { counter-reset: stage; display: flex; flex-wrap: wrap; gap: .3rem; margin: .3rem 0 .7rem; }
.stages > button { counter-increment: stage; margin: 0; min-height: 32px; padding: 0 .75rem 0 .6rem; }
.stages > button::before { content: counter(stage); font-size: 12px; font-variant-numeric: tabular-nums; opacity: .6; }
/* A picture of the finished thing, with numbers where the caption points. */
figure.shot { clear: both; margin: .4rem 0 1rem; }
figure.shot img { border: 1px solid var(--line); border-radius: 10px; width: auto; max-width: 100%; }
.row > figure.shot { margin: 0; }
.pinned { position: relative; display: inline-block; max-width: 100%; vertical-align: top; }
.pinned > i { position: absolute; left: calc(var(--x) * 1%); top: calc(var(--y) * 1%); display: grid; place-items: center; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%; background: var(--accent-ink); color: var(--paper); box-shadow: 0 0 0 2px var(--paper); font: 600 12px/1 var(--uix); font-style: normal; }
.pinned:has(> img.failed) { display: none; }
figure.shot:has(img.failed) { display: none; }
/* Notes in a margin. On a page wide enough for both, the words leave 15.5rem at
   the right; with data-margin="room" the host has widened the frame by
   --note-room past the column (--col-w), and the column keeps the width and
   the left edge it had. A figure beside its paragraph keeps clear of both. */
.marble-fit[data-kit-notes] { --margin: 15.5rem; }
:root[data-margin="room"] .marble-fit { --margin: calc(var(--note-room) + 2px); padding-left: 2px !important; padding-right: 0 !important; }
:is(.marble-fit[data-kit-notes], :root[data-margin="room"] .marble-fit) aside.note { float: right; clear: right; width: calc(var(--margin) - 1.25rem); margin: .2em 0 .7em; }
:is(.marble-fit[data-kit-notes], :root[data-margin="room"] .marble-fit) aside.note :is(b, strong) { display: block; margin: 0 0 .1rem; }
/* On a page only the words leave the margin, which costs them nothing: a line
   is no longer than this anyway. A chart, a table or a row of cards has the
   whole width, and the kit moves it down past a note. In a chat's own margin
   nothing runs under it. A plain section is only its own contents,
   and one that has been given less room than the page has no margin to leave. */
:root:not([data-margin="room"]) .marble-fit[data-kit-notes] :is(p, h1, h2, h3, h4, ul, ol:not(.line), dl, blockquote, details, figure.beside:not(.left)):is(.marble-fit > *, .marble-fit > div.kit-page > *, .marble-fit > section:not([class]) > *, .marble-fit > div.kit-page > section:not([class]) > *) { margin-right: clamp(0px, (100% - 50rem) * 999, var(--margin)) !important; }
:root[data-margin="room"] .marble-fit > :not(aside.note, figure.beside.left, div.kit-page, style, script),
:root[data-margin="room"] .marble-fit > div.kit-page > :not(aside.note, figure.beside.left, style, script) { margin-right: var(--margin) !important; }
/* A table is as wide as it is told, whatever its margins say. */
:root[data-margin="room"] .marble-fit > table, :root[data-margin="room"] .marble-fit > div.kit-page > table { width: calc(100% - var(--margin)) !important; }
:is(.marble-fit[data-kit-notes], :root[data-margin="room"] .marble-fit) > figure.beside, :is(.marble-fit[data-kit-notes], :root[data-margin="room"] .marble-fit) > div.kit-page > figure.beside { width: calc((100% - var(--margin)) * .46); }
/* Widened for a table or a wide figure: that part has the frame, and the words
   keep the column they would have had, --col-x in from its edge. */
:root[data-wide] .marble-fit > :not(aside.note, figure.beside, figure.wide, table.marble-cols, div.kit-page, style, script),
:root[data-wide] .marble-fit > div.kit-page > :not(aside.note, figure.beside, figure.wide, table.marble-cols, style, script) { margin-left: calc(var(--col-x) + 0px) !important; margin-right: calc(var(--col-x) + 0px) !important; }
:root[data-wide] .marble-fit > table:not(.marble-cols), :root[data-wide] .marble-fit > div.kit-page > table:not(.marble-cols) { width: calc(var(--col-w) - 4px) !important; }
:root[data-wide] .marble-fit > :is(figure.wide, table.marble-cols), :root[data-wide] .marble-fit > div.kit-page > :is(figure.wide, table.marble-cols) { width: 100% !important; margin-left: 0 !important; margin-right: 0 !important; }
:root[data-wide] .marble-fit > figure.beside, :root[data-wide] .marble-fit > div.kit-page > figure.beside { width: calc(var(--col-w) * .46) !important; }
:root[data-wide] .marble-fit > figure.beside:not(.left), :root[data-wide] .marble-fit > div.kit-page > figure.beside:not(.left) { margin-right: var(--col-x) !important; }
:root[data-wide] .marble-fit > figure.beside.left, :root[data-wide] .marble-fit > div.kit-page > figure.beside.left { margin-left: var(--col-x) !important; }
:root[data-wide][data-margin="inline"] .marble-fit aside.note { margin-left: var(--col-x) !important; margin-right: var(--col-x) !important; }
`;

// A drawing is never blown up past half again the size it was drawn at: a
// timeline drawn 300 wide would otherwise set its labels at twice their size.
const SVG_CAP = `for (const s of document.querySelectorAll('svg[viewBox]')) { if (s.closest('.inline') || s.getAttribute('width')) continue; const w = s.viewBox.baseVal && s.viewBox.baseVal.width; if (w) s.style.maxWidth = Math.round(w * 1.5) + 'px'; }`;

/** A page answer's whole frame: the page sheet, the answer, and Marble's
 *  records runtime, which is what makes its sliders, steps and checklists
 *  work without a line of the agent's own script. */
export const pageDocument = (options) => sealed(pageInner(options));

/** What pageDocument seals in. */
export function pageInner({ source = '', records = '', kit = '', tokens = {}, dark = false } = {}) {
  const runtime = String(records ?? '').replace(/<\/script/gi, '<\\/script');
  const kitScript = String(kit ?? '').replace(/<\/script/gi, '<\\/script');
  return innerDocument({
    source: `<style data-sheet>${PAGE_CSS}</style>${source}${runtime ? `<script data-rig>${runtime}</script>` : ''}<script data-rig>${SVG_CAP}</script>${kitScript ? `<script data-rig>${kitScript}</script>` : ''}`,
    tokens,
    dark,
    flush: true,
  });
}

// A picture in a page is one find_images found: the agent writes
// <img src="https://…">, and the frame must not load it from there (pictures.js
// in the server says why). So the address moves to data-picture before the
// page is drawn, the host fetches the picture through the drive
// (/agent/picture, which serves only pictures find_images recorded, and the
// screenshots an agent took of its work, `shot:…`), and hands the frame the
// bytes. A picture the drive did not find never arrives, and the
// kit takes its empty box away.
const IMG_TAG = /<img\b[^>]*>/gi;
// An unquoted value runs to the next space or >, as a browser reads it.
const SRC_ATTR = /\s(src|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const decodeAttr = (value) => String(value)
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&');
const encodeAttr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The page with each picture's address held back as data-picture, and the
 *  addresses to fetch for it. A data: picture stays as it is; any other
 *  address, and every srcset, comes off. */
export function holdPictures(source) {
  const pictures = [];
  const held = String(source ?? '').replace(IMG_TAG, (tag) => {
    let picture = null;
    const rest = tag.replace(SRC_ATTR, (whole, name, dq, sq, bare) => {
      const value = decodeAttr(dq ?? sq ?? bare ?? '').trim();
      if (name.toLowerCase() === 'src' && /^data:image\//i.test(value)) return whole;
      if (name.toLowerCase() === 'src' && /^(?:https:\/\/|shot:)/i.test(value) && !picture) picture = value;
      return '';
    });
    if (!picture) return rest;
    if (!pictures.includes(picture)) pictures.push(picture);
    return rest.replace(/^<img\b/i, `<img data-picture="${encodeAttr(picture)}"`);
  });
  return { source: held, pictures };
}

// Each picture once per load of the chat, kept as its bytes. A picture the
// drive says it never found (404) stays refused; one that could not be fetched
// just now is asked for again the next time a page shows it.
const pictureBytes = new Map();
const pictureBlob = (url) => {
  if (!pictureBytes.has(url)) {
    pictureBytes.set(url, fetch(`/agent/picture?u=${encodeURIComponent(url)}`, { credentials: 'same-origin' })
      .then((r) => {
        if (r.ok && /^image\//i.test(r.headers.get('content-type') || '')) return r.blob();
        if (r.status !== 404) pictureBytes.delete(url);
        return null;
      })
      .catch(() => {
        pictureBytes.delete(url);
        return null;
      }));
  }
  return pictureBytes.get(url);
};

/** Hands a visual the pictures held back from it, once it can hear. */
const bringPictures = (frame, pictures) => {
  if (!pictures.length) return;
  frame.addEventListener('load', () => {
    for (const url of pictures) {
      pictureBlob(url).then((blob) => frame.contentWindow?.postMessage({ marbleHost: true, what: 'picture', u: url, blob }, '*'));
    }
  });
};

/** A page that opens with the paragraph the chat already showed above it
 *  (an agent sometimes says its answer, then writes the page that starts
 *  with the same words) drops its copy, so nothing is read twice. `before`
 *  is the text just above the block. */
export function withoutRepeat(source, before) {
  const flat = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/[*_`]/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const said = flat(before);
  if (said.length < 24) return source;
  const m = /^\s*<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(String(source));
  if (!m) return source;
  const first = flat(m[1]);
  const n = Math.min(said.length, first.length, 120);
  if (n < 24 || said.slice(0, n) !== first.slice(0, n)) return source;
  return String(source).slice(m[0].length);
}

// The records runtime, read once from the host that serves it to pages.
let recordsText = null;
const recordsRuntime = () => {
  recordsText ??= fetch('/runtime/marble-records.js').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  return recordsText;
};

// The page kit (runtime/page-kit.js): timers, live clocks, values sized to
// what they hold, a part's values as --field, margin notes level with their
// line. Read once, like the records runtime.
let kitText = null;
let easeText = null;
// Marble's easing on its own: what a card needs for each thing in it to fit the
// room it has. A page has it in the records runtime.
const easing = () => {
  easeText ??= fetch('/runtime/marble-ease.js').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  return easeText;
};
const pageKit = () => {
  kitText ??= fetch('/runtime/page-kit.js').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  return kitText;
};

/** A message from a frame, or null. Shape and size are checked here so the
 *  caller only ever sees something it can act on. */
export function readVisualMessage(data) {
  if (!data || data.marbleVisual !== true) return null;
  if (data.what === 'size') {
    const height = Number(data.height);
    if (!Number.isFinite(height) || height < 0) return null;
    const want = Number(data.want);
    return {
      what: 'size',
      height: Math.min(Math.round(height), 20_000),
      want: Number.isFinite(want) && want > 0 ? Math.min(Math.round(want), 4000) : 0,
      hang: data.hang === true,
    };
  }
  if (data.what === 'open') {
    let url;
    try { url = new URL(String(data.href ?? '')); } catch { return null; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return { what: 'open', href: url.href };
  }
  if (data.what === 'copy') {
    // A Copy button in a page (a command, a draft, a code): the frame may not
    // touch the clipboard, so it asks the host to.
    const text = String(data.text ?? '');
    if (!text.trim() || text.length > LIMITS.copy) return null;
    return { what: 'copy', text };
  }
  if (data.what === 'picked') {
    // What is selected in the visual, by where it is: null when nothing whole.
    const r = data.rect;
    if (!r || !['left', 'top', 'right', 'bottom'].every((k) => Number.isFinite(r[k]))) return { what: 'picked', rect: null };
    return { what: 'picked', rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
  }
  if (data.what === 'part') {
    const part = data.part;
    return part && typeof part.html === 'string' && part.html.length < 8_000_000 ? { what: 'part', part } : { what: 'part', part: null };
  }
  if (data.what === 'answer' || data.what === 'draft') {
    const text = String(data.text ?? '').trim().slice(0, LIMITS.answer);
    if (!text) return null;
    return { what: data.what, text };
  }
  return null;
}

// ------------------------------------------------------------------ taking a piece of one

// Selecting in a visual is Marble's own (lib/records/select.js): a drag marks
// the things it went over, ⌥-click picks the thing under the pointer and again
// what holds it, ⌥↑ and ⌥↓ go wider and back, Esc lets go. It works on a page
// that holds a part, so while a visual is being selected in, the whole of it is
// one. Nothing is drawn differently for that.
const PICK = `
  (() => {
    if (window.marblePick) return;
    window.marblePick = true;
    const fit = document.querySelector('.marble-fit');
    const post = (message) => parent.postMessage({ marbleVisual: true, ...message }, '*');
    const own = fit.hasAttribute('data-marble-part');
    const on = () => { if (!own) fit.setAttribute('data-marble-part', 'answer {}'); };
    const off = () => { if (!own) fit.removeAttribute('data-marble-part'); };
    on();
    // A drag that starts on a drawing is the drawing's when something could be
    // listening: a slider, a map, a simulation. A drawing in an answer with no
    // script only sits there, so a drag over it selects. ⌥-click always picks.
    const scripted = [...fit.querySelectorAll('script')].some((s) => !/json/.test(s.type));
    const works = (el) => el.closest('canvas, video, [role="slider"], [draggable="true"]') || (el.closest('svg') && (scripted || el.closest('[data-marble-part]') !== fit));
    addEventListener('pointerdown', (event) => {
      if (!event.altKey && event.target.closest && works(event.target)) off();
      else on();
    }, true);
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => setTimeout(on), true);
    let held = [];
    document.addEventListener('marble:select', (event) => {
      const d = event.detail;
      held = d && d.level !== 'text' ? (d.over || d.things.map((t) => t.element)) : [];
      if (d && d.level === 'page') held = [fit];
      if (!held.length) { post({ what: 'picked', rect: null }); return; }
      const all = held.map((el) => el.getBoundingClientRect());
      const edge = (side, of) => of(...all.map((r) => r[side]));
      post({ what: 'picked', rect: { left: edge('left', Math.min), top: edge('top', Math.min), right: edge('right', Math.max), bottom: edge('bottom', Math.max) } });
    });
    // ⌘C in an answer is still the words of it.
    addEventListener('copy', (event) => {
      const said = window.marbleRecords && window.marbleRecords.selection && window.marbleRecords.selection();
      const words = said ? said.text : String(getSelection());
      if (!words || (event.target.closest && event.target.closest('input, textarea'))) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      event.clipboardData.setData('text/plain', words);
    }, true);
    addEventListener('message', (event) => {
      if (event.source !== parent || !event.data || event.data.marbleHost !== true) return;
      if (event.data.what === 'unpick' && window.marbleRecords) window.marbleRecords.select(null);
      if (event.data.what === 'take') {
        // Copied without the marks of being selected, or of being selectable.
        const els = held;
        let part = null;
        off();
        try { part = window.marbleTakePart(els, { code: event.data.code !== false, chat: true }); } catch (err) { console.error(err); }
        on();
        post({ what: 'part', part });
      }
    });
  })();
`;
let takeText = null;
const takeTools = () => {
  takeText ??= Promise.all(['marble-parts.js', 'part-take.js'].map((name) => fetch(`/runtime/${name}`).then((r) => {
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.text();
  }))).catch((err) => { takeText = null; throw err; });
  return takeText;
};
/** The Share and Copy this page offers for a part (runtime/parts.js): the
 *  owner's, so there is none on a page somebody else was sent. */
const sharer = () => (window.marbleDriveParts?.offer ? window.marbleDriveParts : null);

/** Let pieces of this visual be selected, copied and shared. */
function pickable({ card, frame, records }) {
  let ready = false;
  let waiting = null;
  let offer = null;
  const say = (message) => frame.contentWindow?.postMessage({ marbleHost: true, ...message }, '*');
  // Nothing is sent to a visual nobody points at.
  frame.addEventListener('pointerenter', async (event) => {
    if (ready || event.pointerType === 'touch' || !sharer()) return;
    ready = true;
    const runtime = records ? '' : await recordsRuntime();
    say({ what: 'run', scripts: [runtime, PICK].filter(Boolean) });
  });
  let sent = null;
  const take = async ({ code = true } = {}) => {
    sent ??= takeTools().then((scripts) => say({ what: 'run', scripts }));
    try { await sent; } catch (err) { sent = null; throw err; }
    // The scripts run a frame after they arrive; the question waits its turn.
    await new Promise((done) => setTimeout(done, 120));
    return new Promise((done, fail) => {
      const late = setTimeout(() => { waiting = null; fail(new Error('the visual did not answer')); }, 8000);
      waiting = (part) => { clearTimeout(late); waiting = null; if (part) done(part); else fail(new Error('that part could not be copied')); };
      say({ what: 'take', code });
    });
  };
  return (message) => {
    if (message.what === 'part') { waiting?.(message.part); return true; }
    if (message.what !== 'picked') return false;
    offer?.close();
    offer = message.rect && sharer()?.offer({
      at: () => {
        const f = frame.getBoundingClientRect();
        const r = message.rect;
        return card.isConnected ? { left: f.left + r.left, right: f.left + r.right, top: f.top + r.top, bottom: f.top + r.bottom } : null;
      },
      take,
      inside: frame,
      onClose: () => say({ what: 'unpick' }),
    });
    return true;
  };
}

// ------------------------------------------------------------------ the card

export const VISUAL_CSS = `
  .visual[data-page][data-taking] { height: 0; margin: 0; overflow: hidden; opacity: 0; }
  .visual { display: block; margin: 6px 0 12px; }
  .visual-head { display: flex; align-items: center; gap: 8px; min-height: 18px; margin: 0 2px 5px; font-size: 11.5px; color: var(--faint); }
  .visual-title { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .visual-sent { color: var(--accent-ink); font-weight: 500; }
  .visual-sent[hidden] { display: none; }
  .visual-acts { margin-left: auto; display: flex; gap: 2px; flex: none; }
  .visual-act {
    font: inherit; font-size: 11px; color: var(--faint); background: none; border: 0; border-radius: 6px;
    padding: 2px 6px; cursor: pointer;
    transition: background-color 200ms var(--settle), color 200ms var(--settle);
  }
  .visual-act:hover, .visual-act:focus-visible { background: var(--paper-2); color: var(--ink); outline: none; }
  .visual-act[aria-pressed="true"] { color: var(--accent-ink); }
  .visual-act[hidden] { display: none; }
  /* A page has no head to put Share in: it waits under the page's corner. */
  .visual[data-page] { position: relative; }
  .visual-under { position: absolute; right: 0; top: calc(100% - 2px); opacity: 0; transition: opacity 200ms var(--settle); }
  .visual:hover > .visual-under, .visual-under:focus-within { opacity: 1; }
  @media (hover: none) { .visual-under { opacity: 1; } }
  /* The card's own words (Code, Open) keep their size and get a thumb's reach. */
  @media (pointer: coarse) {
    .visual-act { position: relative; }
    .visual-act::after { content: ''; position: absolute; inset: -13px -3px; }
    .visual-act:active { background: var(--paper-2); color: var(--ink); }
  }
  .visual-frame {
    display: block; width: 100%; height: 108px; border: 1px solid var(--line); border-radius: 12px;
    /* See-through, not card: what a visual puts on it — an option, a node, a
       field — is the card, and what is behind it is the chat. Light here is
       the frame element's half of what keeps it see-through (see BASE). */
    background: transparent; color-scheme: light; max-height: min(70vh, 560px);
    transition: height 300ms var(--settle);
  }
  .visual[data-wide] .visual-frame { max-height: 85vh; }
  /* A page answer is the reply itself: no card, no caption, no cap. */
  .visual[data-page] { margin: 2px 0 10px; }
  .visual[data-page] .visual-head { display: none; }
  .visual[data-page] .visual-frame { border: 0; border-radius: 0; max-height: none; }
  .visual[data-page] .visual-pending { height: 64px; border: 0; background: none; place-items: center start; }
  /* A page that asks for more than the column (margin notes, a wide figure, a
     table) is given it, centred on the column, up to the transcript's width
     less the host's --visual-gutter (set as --visual-room by giveWidth). A
     host that names no gutter keeps it in the column. */
  .visual[data-page][data-want] {
    --visual-w: min(var(--visual-want), var(--visual-room, 100%));
    width: max(100%, var(--visual-w)); max-width: none;
    margin-inline: min(0px, calc((100% - var(--visual-w)) / 2));
  }
  /* Margin notes alone: the column stays where it is and the page grows to
     the right by the margin fitRoom found in the whitespace there. */
  .visual[data-page][data-want="hang"][data-margin] { width: var(--visual-want); margin-inline: 0; }
  .visual-code {
    display: none; margin: 6px 0 0; max-height: 320px; overflow: auto;
    background: var(--paper-2); border-radius: 8px; padding: 10px 12px;
    font: 11.5px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .visual[data-code] .visual-code { display: block; }
  .visual-pending {
    height: 108px; border: 1px solid var(--line); border-radius: 12px;
    display: grid; place-items: center; font-size: 11.5px; color: var(--faint);
  }
  .visual-pending::after { content: "Drawing…"; animation: visual-breathe 1.6s ease-in-out infinite; }
  @keyframes visual-breathe { 0%, 100% { opacity: .45; } 50% { opacity: .9; } }
  @media (prefers-reduced-motion: reduce) {
    .visual-frame { transition: none; }
    .visual-pending::after { animation: none; }
  }
`;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// A drive's palette is written as light-dark(day, night) pairs. Inside the
// frame those would resolve against the frame's own scheme, which is chosen
// from --paper — and a pair is neither light nor dark until it is resolved.
// So a colour is read back as the chrome is showing it, then sent.
// All of them in one go: each separate look would restyle the page again.
const resolveColors = (view, values) => {
  const box = document.createElement('span');
  box.setAttribute('data-marble-transient', '');
  box.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  const probes = values.map((value) => {
    const probe = document.createElement('span');
    probe.style.color = value;
    box.append(probe);
    return probe;
  });
  (view.shadowRoot ?? view).append(box);
  const colors = probes.map((probe, i) => getComputedStyle(probe).color || values[i]);
  box.remove();
  return colors;
};

const tokensOf = (view) => {
  const style = getComputedStyle(view);
  const out = {};
  const pairs = [];
  for (const name of TOKEN_NAMES) {
    const value = style.getPropertyValue(`--${name}`).trim();
    if (!value) continue;
    out[name] = value;
    if (/light-dark\(/i.test(value) || (name === 'paper' && !/^(#|rgb)/i.test(value))) pairs.push(name);
  }
  if (pairs.length) {
    const colors = resolveColors(view, pairs.map((name) => out[name]));
    pairs.forEach((name, i) => { out[name] = colors[i]; });
  }
  const log = view?.shadowRoot?.querySelector('.log');
  if (log) out['visual-font-size'] = getComputedStyle(log).fontSize;
  return out;
};

let dot = null;
/** The colour actually behind a node: every background from it up to the first
 *  solid one, laid over each other as the browser would. */
const surfaceBehind = (node) => {
  const layers = [];
  for (let at = node; at; at = at.assignedSlot ?? at.parentElement ?? at.getRootNode?.().host ?? null) {
    const color = getComputedStyle(at).backgroundColor;
    if (!color || color === 'transparent' || /[,/]\s*0(\.0+)?\s*\)$/.test(color) && /^(rgba|color|oklch|oklab|lab|lch|hsla)\(/.test(color)) continue;
    layers.push(color);
    if (/^#|^rgb\(/.test(color) && !color.includes('/')) break;
  }
  if (!layers.length) return '';
  dot ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!dot) return '';
  dot.clearRect(0, 0, 1, 1);
  for (const color of layers.reverse()) {
    dot.fillStyle = color;
    dot.fillRect(0, 0, 1, 1);
  }
  const [red, green, blue, alpha] = dot.getImageData(0, 0, 1, 1).data;
  return alpha > 250 ? `rgb(${red}, ${green}, ${blue})` : '';
};

/** The palette for one card. `--paper` is the surface the card is on, not the
 *  page's token of that name: a room, a tinted pane and a drawer are each a
 *  shade of their own, and a mark a visual paints in paper (a gap in a line, a
 *  label's halo) has to vanish into the one it is on. While a pane is still
 *  fading from one mode to the other its surface is the old one, so a surface
 *  that disagrees with the token about night and day is left out. */
const dressFor = (view, node, base = tokensOf(view)) => {
  const tokens = { ...base };
  const dark = isDark(tokens.paper);
  const surface = surfaceBehind(node);
  if (surface && isDark(surface) === dark) tokens.paper = surface;
  return { tokens, dark, css: declarations(tokens) };
};

const dress = (entry, { again = false, seen = null } = {}) => {
  const { frame } = entry;
  if (!frame.isConnected || !frame.srcdoc) return;
  const view = entry.view ?? entry.card;
  const base = seen?.get(view) ?? tokensOf(view);
  seen?.set(view, base);
  const next = dressFor(view, entry.card, base);
  if (!again && next.css === entry.css && next.dark === entry.dark) return;
  entry.css = next.css;
  entry.dark = next.dark;
  frame.contentWindow?.postMessage({ marbleHost: true, what: 'theme', css: next.css, dark: next.dark }, '*');
};

/** Re-send the palette to every frame in a view. Called when the page the
 *  chrome is copying changes colour; nothing reloads. */
export function paintVisuals(view) {
  const seen = new Map();
  for (const entry of live) if (entry.view === view) dress(entry, { seen });
}

// Every host gets this without asking: a frame does not inherit, so when the
// page goes from light to dark, or takes another palette, its visuals are told.
// Once now, and once after a surface that fades has got where it is going.
let repaint = 0;
let settle = 0;
function repaintAll() {
  if (repaint) return;
  repaint = requestAnimationFrame(() => {
    repaint = 0;
    const all = () => {
      const seen = new Map();
      for (const entry of live) dress(entry, { seen });
    };
    all();
    clearTimeout(settle);
    settle = setTimeout(all, 320);
  });
}
function watchPalette() {
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', repaintAll);
  const seen = new MutationObserver(repaintAll);
  for (const node of [document.documentElement, document.body]) {
    if (node) seen.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-scheme'] });
  }
}

/** Put a frame among the live ones: heard, dressed again once it has loaded
 *  (whatever it was sent while loading it never heard), and kept in step. */
function join(entry) {
  entry.frame.style.colorScheme = 'light';
  entry.frame.addEventListener('load', () => {
    dress(entry, { again: true });
    if (entry.card.dataset.want !== undefined) {
      delete entry.card.dataset.marginTold;
      fitRoom(entry.card);
    }
  });
  live.add(entry);
  listen();
}

// One listener for every card on the page, pruning itself as cards leave. A
// listener per card would outlive the transcript it was rendered into, and the
// transcript is rebuilt whole on every load.
const live = new Set();
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  watchPalette();
  addEventListener('message', (event) => {
    for (const entry of [...live]) {
      if (!entry.card.isConnected) {
        live.delete(entry);
        continue;
      }
      if (event.source && event.source === entry.frame.contentWindow) {
        entry.handle(event.data);
        return;
      }
    }
  });
}

/** Fill the shell the transcript made: a caption, the frame, the code behind
 *  it, and the wires between the frame and the composer. `view` is the
 *  <marble-conversation> the card is in. */
/** Give a page card the width its frame asked for (see the bridge). The room
 *  it may take is the transcript's own width less the gutter the host keeps
 *  at each side (--visual-gutter). A host that names no gutter keeps every
 *  answer in its column. */
const scrollers = new WeakSet();
let roomWatch = null;
const scrollerOf = (node) => {
  for (let at = node.parentElement; at; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
};
const lengthPx = (value) => {
  const m = /^(-?[\d.]+)(px|rem)?$/.exec(String(value).trim());
  if (!m) return 0;
  const n = Number.parseFloat(m[1]);
  return m[2] === 'rem' ? n * (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) : n;
};
// Notes are given a margin between these two widths, in rem; with less
// whitespace than the narrower one they go between the paragraphs instead.
const NOTE_ROOM = { most: 17, least: 11 };
/** Margin notes: room for them in the whitespace right of the column, so the
 *  column itself keeps its width and its place. The frame is told the margin
 *  (or that there is none) and lays its notes out in it. */
const giveMargin = (card, scroller, gutter) => {
  const parent = card.parentElement;
  if (!parent) return;
  const ps = getComputedStyle(parent);
  const pr = parent.getBoundingClientRect();
  const colLeft = pr.left + (Number.parseFloat(ps.borderLeftWidth) || 0) + (Number.parseFloat(ps.paddingLeft) || 0);
  const colRight = pr.right - (Number.parseFloat(ps.borderRightWidth) || 0) - (Number.parseFloat(ps.paddingRight) || 0);
  const sr = scroller.getBoundingClientRect();
  const roomRight = sr.left + scroller.clientLeft + scroller.clientWidth - gutter;
  const rem = lengthPx('1rem') || 16;
  const space = Math.floor(Math.min(roomRight - colRight, NOTE_ROOM.most * rem));
  const px = space >= NOTE_ROOM.least * rem ? space : 0;
  const col = Math.round(colRight - colLeft);
  if (px) {
    card.style.setProperty('--visual-want', `${col + px}px`);
    card.dataset.margin = '';
  } else delete card.dataset.margin;
  tellRoom(card, { px, col, left: 0 });
};
const tellRoom = (card, { px, col, left }) => {
  const told = `${px}:${col}:${left}`;
  if (card.dataset.marginTold === told) return;
  card.dataset.marginTold = told;
  card.querySelector('iframe.visual-frame')?.contentWindow?.postMessage({ marbleHost: true, what: 'margin', px, col, left }, '*');
};
/** A table or a wide figure: the frame grows both ways, and is told where the
 *  column is in it, so only that part leaves the column. Notes have the space
 *  on the right if there is enough of it. */
const giveBoth = (card, scroller, gutter) => {
  delete card.dataset.margin;
  const room = scroller.clientWidth - 2 * gutter;
  card.style.setProperty('--visual-room', `${room}px`);
  const cs = getComputedStyle(card.parentElement);
  const col = Math.round(card.parentElement.clientWidth - (Number.parseFloat(cs.paddingLeft) || 0) - (Number.parseFloat(cs.paddingRight) || 0));
  const width = Math.min(Number.parseFloat(card.style.getPropertyValue('--visual-want')) || 0, room);
  const left = Math.max(0, Math.floor((width - col) / 2));
  tellRoom(card, { px: left >= NOTE_ROOM.least * (lengthPx('1rem') || 16) ? left : 0, col, left });
};
const fitRoom = (card) => {
  const gutterValue = getComputedStyle(card).getPropertyValue('--visual-gutter').trim();
  if (!gutterValue) return;
  const scroller = scrollerOf(card);
  if (!scroller) return;
  if (card.dataset.want === 'hang') giveMargin(card, scroller, lengthPx(gutterValue));
  else giveBoth(card, scroller, lengthPx(gutterValue));
  if (scrollers.has(scroller) || typeof ResizeObserver !== 'function') return;
  scrollers.add(scroller);
  roomWatch ??= new ResizeObserver((entries) => {
    for (const { target } of entries) for (const wide of target.querySelectorAll('.visual[data-want]')) fitRoom(wide);
  });
  roomWatch.observe(scroller);
};
function giveWidth(card, want, hang = false) {
  if (!card.hasAttribute('data-page')) return;
  if (want > 0) {
    card.style.setProperty('--visual-want', `${want}px`);
    card.dataset.want = hang ? 'hang' : '';
    fitRoom(card);
  } else {
    card.style.removeProperty('--visual-want');
    card.style.removeProperty('--visual-room');
    delete card.dataset.want;
    delete card.dataset.margin;
  }
}

export function mountVisual(card, { info = '', body = '', view = null } = {}) {
  if (!card || card.dataset.mounted) return;
  card.dataset.mounted = '';
  const read = readVisualInfo(info);
  const pending = card.querySelector('.visual-pending');
  const source = String(body ?? '');

  // Not a visual after all, or a visual the size of a file: show the code.
  if (!read || source.length > LIMITS.source) {
    const pre = el('pre', 'visual-code');
    pre.append(el('code', '', source));
    card.dataset.code = '';
    pending?.replaceWith(pre);
    return;
  }

  const caption = read.caption || (read.page ? 'Answer' : 'Visual');
  if (read.page) card.dataset.page = '';
  card.setAttribute('aria-label', caption);
  const head = el('div', 'visual-head');
  const sent = el('span', 'visual-sent', 'Sent');
  sent.hidden = true;
  const acts = el('div', 'visual-acts');
  head.append(el('span', 'visual-title', read.caption), sent, acts);
  card.prepend(head);

  const frame = document.createElement('iframe');
  frame.className = 'visual-frame';
  // allow-scripts, and nothing else. No allow-same-origin: the frame must not
  // be able to reach back through this document.
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('title', caption);
  const { tokens, dark } = dressFor(view ?? card, card);
  if (read.page) {
    let above = card.previousElementSibling;
    while (above && !above.textContent.trim()) above = above.previousElementSibling;
    const { source: page, pictures } = holdPictures(withoutRepeat(source, above?.textContent ?? ''));
    // The page that was drawn as it arrived stays up until this one has
    // drawn, then gives way: no blank frame between the two.
    const grew = claimArriving(view);
    if (grew) {
      card.dataset.taking = '';
      frame.style.height = grew.frame.style.height;
      giveWidth(card, Number.parseFloat(grew.card.style.getPropertyValue('--visual-want')) || 0, grew.card.dataset.want === 'hang');
      let done = false;
      const takeOver = () => {
        if (done) return;
        done = true;
        delete card.dataset.taking;
        retire(grew);
      };
      card.addEventListener('marble-drawn', takeOver, { once: true });
      setTimeout(takeOver, 4000);
    }
    bringPictures(frame, pictures);
    Promise.all([recordsRuntime(), pageKit()]).then(([records, kit]) => {
      const now = dressFor(view ?? card, card);
      frame.srcdoc = pageDocument({ source: page, records, kit, tokens: now.tokens, dark: now.dark });
    });
  } else {
    const { source: held, pictures } = holdPictures(source);
    bringPictures(frame, pictures);
    frame.addEventListener('load', () => {
      easing().then((text) => { if (text) frame.contentWindow?.postMessage({ marbleHost: true, what: 'run', scripts: [text] }, '*'); });
    }, { once: true });
    frame.srcdoc = visualDocument({ source: held, tokens, dark });
  }

  const act = (label, title) => {
    const button = el('button', 'visual-act', label);
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-pressed', 'false');
    return button;
  };
  const expand = act('Expand', 'Show the whole visual');
  expand.hidden = true;
  const showCode = act('Code', 'Show the markup behind this');
  acts.append(expand, showCode);
  if (sharer()) {
    // The whole of it, with the script it was written with.
    const share = act('Share', 'Send this, working, to someone else');
    share.removeAttribute('aria-pressed');
    share.addEventListener('click', () => {
      const { source: html, pictures } = holdPictures(source);
      const heading = /<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(source)?.[1] ?? '';
      const said = new DOMParser().parseFromString(heading, 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
      sharer()?.share({ kind: read.page ? 'answer' : 'card', title: read.caption || said || (read.page ? 'Answer' : 'Visual'), html, pictures, width: Math.round(frame.getBoundingClientRect().width) });
    });
    if (read.page) {
      const under = el('div', 'visual-under');
      under.append(share);
      card.append(under);
    } else acts.append(share);
  }

  // The one honest reason to offer Expand is that the card is holding
  // something back. That is the cap against the content's height, and not the
  // height the frame happens to be at — it is still easing towards it.
  let tall = 0;
  const syncExpand = () => {
    const cap = Number.parseFloat(getComputedStyle(frame).maxHeight);
    const over = Number.isFinite(cap) && tall > cap + 1;
    expand.hidden = !over && !card.hasAttribute('data-wide');
  };

  expand.addEventListener('click', () => {
    const wide = card.hasAttribute('data-wide');
    card.toggleAttribute('data-wide', !wide);
    expand.setAttribute('aria-pressed', String(!wide));
    expand.textContent = wide ? 'Expand' : 'Collapse';
    syncExpand();
  });
  showCode.addEventListener('click', () => {
    const open = card.hasAttribute('data-code');
    // Written the first time it is asked for. A <pre> nobody has opened is
    // still text in the log — it would land in the callout's one line, and in
    // anything else that reads a message back.
    if (!open && !card.querySelector('.visual-code')) {
      const pre = el('pre', 'visual-code');
      pre.append(el('code', '', source));
      card.append(pre);
    }
    card.toggleAttribute('data-code', !open);
    showCode.setAttribute('aria-pressed', String(!open));
  });

  let sends = 0;
  let lastSend = 0;
  let drafting = 0;
  // A slider drafts on every input event, and filling the composer rebuilds
  // its editor. One fill a frame, with the latest words. The caret is never
  // taken: the person is looking at the widget, not at the box.
  const draft = (text) => {
    if (drafting) cancelAnimationFrame(drafting);
    drafting = requestAnimationFrame(() => {
      drafting = 0;
      view.input.value = text;
      view.autosize?.();
      view.updateSendable?.();
    });
  };

  const answer = async (text, send) => {
    if (!view?.input) return;
    if (!send) {
      draft(text);
      return;
    }
    const now = Date.now();
    if (sends >= LIMITS.sends || now - lastSend < LIMITS.gapMs) return;
    sends += 1;
    lastSend = now;
    if (drafting) {
      cancelAnimationFrame(drafting);
      drafting = 0;
    }
    view.input.value = text;
    sent.hidden = false;
    card.dataset.answered = '';
    frame.contentWindow?.postMessage({ marbleHost: true, what: 'answered' }, '*');
    await view.submit?.();
  };

  // A frame reports the height of its content; the box that holds it may be
  // measured with its border in or out. Asking for the wrong one crops the
  // last two pixels of every visual and makes it scroll.
  const chrome = () => {
    const style = getComputedStyle(frame);
    if (style.boxSizing !== 'border-box') return 0;
    return (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
  };

  const piece = pickable({ card, frame, records: read.page });
  const handle = (data) => {
    const message = readVisualMessage(data);
    if (!message || piece(message)) return;
    if (message.what === 'size') {
      tall = message.height;
      giveWidth(card, message.want, message.hang);
      frame.style.height = `${message.height + chrome()}px`;
      syncExpand();
      card.dispatchEvent(new Event('marble-drawn'));
      return;
    }
    if (message.what === 'open') { window.open(message.href, '_blank', 'noopener,noreferrer'); return; }
    if (message.what === 'copy') { navigator.clipboard?.writeText(message.text).catch(() => {}); return; }
    answer(message.text, message.what === 'answer');
  };

  pending?.replaceWith(frame);
  join({ card, frame, handle, view });
}

// ------------------------------------------------------------------ a page still arriving

/** As much of a page still being written as can be drawn: no half tag at the
 *  end, no half entity, and no style or script that has not closed (a style
 *  half written would restyle the page as it arrives; nothing runs anyway). */
export function partialPage(body) {
  let html = String(body ?? '');
  const lastOpen = html.lastIndexOf('<');
  if (lastOpen > html.lastIndexOf('>')) html = html.slice(0, lastOpen);
  for (const tag of ['script', 'style']) {
    const open = html.search(new RegExp(`<${tag}\\b(?![\\s\\S]*<\\/${tag}>)`, 'i'));
    if (open >= 0) html = html.slice(0, open);
  }
  return html.replace(/&[#a-z0-9]*$/i, '');
}

/** The fence, its info and its body so far, from text that starts at the
 *  fence: what a reply still arriving holds of a visual. */
export function readArriving(raw) {
  const lines = String(raw ?? '').replace(/\r\n/g, '\n').split('\n');
  const open = FENCE_OPEN.exec(lines[0] ?? '');
  if (!open) return null;
  const read = readVisualInfo(open[2]);
  if (!read) return null;
  const body = [];
  let closed = false;
  for (const line of lines.slice(1)) {
    if (closesFence(line, open[1])) {
      closed = true;
      break;
    }
    body.push(line);
  }
  return { ...read, info: open[2].trim(), body: body.join('\n'), closed };
}

// Pages still arriving, by the view they are in: the finished page claims the
// one it grew from (mountVisual) and takes its place once it has drawn.
const arriving = new Map();
const STREAM_MS = 90;

/** A page being written, drawn as it arrives. `key` is the reply it belongs to
 *  (the same card comes back on every call), `raw` its text from the fence on.
 *  A card that is not a page, or a host that has not drawn one yet, is null:
 *  the caller keeps its placeholder. The caller puts the card in the
 *  transcript once and leaves it there; it goes when the finished page has
 *  drawn. */
export function streamPage(key, { raw = '', view = null } = {}) {
  const read = readArriving(raw);
  if (!read?.page || read.body.length > LIMITS.source) return null;
  let entry = arriving.get(view)?.find((e) => e.key === key);
  if (!entry) {
    const card = el('figure', 'visual');
    card.dataset.page = '';
    card.dataset.arriving = '';
    card.dataset.mounted = '';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Answer');
    card.setAttribute('aria-busy', 'true');
    const frame = document.createElement('iframe');
    frame.className = 'visual-frame';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', 'Answer');
    entry = { key, view, card, frame, loaded: false, html: null, posted: 0, timer: 0, asked: new Set(), claimed: false };
    frame.addEventListener('load', () => {
      entry.loaded = true;
      draw(entry);
    }, { once: true });
    const { tokens, dark } = dressFor(view ?? card, view ?? card);
    frame.srcdoc = pageDocument({ source: '', tokens, dark });
    card.append(frame);
    const list = arriving.get(view) ?? [];
    list.push(entry);
    arriving.set(view, list);
    join({
      card,
      frame,
      view,
      handle: (data) => {
        const message = readVisualMessage(data);
        if (message?.what === 'size') {
          giveWidth(card, message.want, message.hang);
          frame.style.height = `${message.height}px`;
        } else if (message?.what === 'open') window.open(message.href, '_blank', 'noopener,noreferrer');
      },
    });
  }
  const { source, pictures } = holdPictures(partialPage(read.body));
  entry.html = source;
  for (const url of pictures) {
    if (entry.asked.has(url)) continue;
    entry.asked.add(url);
    pictureBlob(url).then((blob) => entry.frame.contentWindow?.postMessage({ marbleHost: true, what: 'picture', u: url, blob }, '*'));
  }
  draw(entry);
  return entry.card;
}

// At most one redraw a beat: a reply arrives in dozens of pieces a second.
function draw(entry) {
  if (!entry.loaded || entry.timer) return;
  const wait = Math.max(0, STREAM_MS - (Date.now() - entry.posted));
  entry.timer = setTimeout(() => {
    entry.timer = 0;
    entry.posted = Date.now();
    entry.frame.contentWindow?.postMessage({ marbleHost: true, what: 'stream', html: entry.html }, '*');
    // The first words are up. Now the kit and the records runtime, so the page
    // is as it will be when it is done: its values filled in, only the words
    // that hold now, notes in their margin, drawings at their size. Nothing
    // moves when the finished page takes over.
    if (entry.running) return;
    entry.running = true;
    Promise.all([recordsRuntime(), pageKit()]).then((scripts) => {
      entry.frame.contentWindow?.postMessage({ marbleHost: true, what: 'run', scripts: scripts.filter(Boolean) }, '*');
    });
  }, wait);
}

/** The page still arriving in this view that a finished page takes over, if any. */
function claimArriving(view) {
  const list = arriving.get(view) ?? [];
  for (const entry of [...list]) {
    if (!entry.card.isConnected) {
      list.splice(list.indexOf(entry), 1);
      continue;
    }
    if (entry.claimed) continue;
    entry.claimed = true;
    return entry;
  }
  return null;
}

function retire(entry) {
  clearTimeout(entry.timer);
  entry.card.remove();
  const list = arriving.get(entry.view) ?? [];
  const at = list.indexOf(entry);
  if (at >= 0) list.splice(at, 1);
  if (!list.length) arriving.delete(entry.view);
}

// ------------------------------------------------------------------ a progress drawing

/** The widget a turn's progress is drawn as (server/agent/drawer.js), in the
 *  same sandbox as a visual. The first drawing makes the frame; every later
 *  one is posted into it and swapped in place. `box` is the card's slot. */
export function mountDrawing(box, { html = '', view = null } = {}) {
  const source = String(html ?? '');
  if (!box || !source || source.length > LIMITS.source) return;
  const had = box.querySelector('.visual-frame');
  if (had?.dataset.ready != null) {
    had.contentWindow?.postMessage({ marbleHost: true, what: 'source', html: source }, '*');
    return;
  }
  const { tokens, dark } = dressFor(view ?? box, box);
  if (had) {
    had.srcdoc = visualDocument({ source, tokens, dark, flush: true });
    return;
  }
  const frame = document.createElement('iframe');
  frame.className = 'visual-frame';
  frame.setAttribute('data-drawing', '');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('title', 'Progress');
  frame.addEventListener('load', () => { frame.dataset.ready = ''; });
  frame.srcdoc = visualDocument({ source, tokens, dark, flush: true });

  let sends = 0;
  let lastSend = 0;
  const handle = (data) => {
    const message = readVisualMessage(data);
    if (!message) return;
    if (message.what === 'size') {
      frame.style.height = `${message.height}px`;
      return;
    }
    if (message.what === 'open') { window.open(message.href, '_blank', 'noopener,noreferrer'); return; }
    if (message.what === 'copy') return;
    if (!view?.input) return;
    view.input.value = message.text;
    view.autosize?.();
    view.updateSendable?.();
    if (message.what !== 'answer') return;
    const now = Date.now();
    if (sends >= LIMITS.sends || now - lastSend < LIMITS.gapMs) return;
    sends += 1;
    lastSend = now;
    view.submit?.();
  };
  box.replaceChildren(frame);
  join({ card: box, frame, handle, view });
}
