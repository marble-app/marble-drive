// A visual in the transcript: the card an agent's ```marble-visual block
// becomes.
//
// The transcript shows agent text and never interprets it. A visual is the one
// exception, and it is an exception only because it is not shown in the page at
// all — it is handed to a sandboxed frame with `allow-scripts` and nothing
// else, so it runs at an opaque origin that cannot read this document, its
// cookie, its storage, or navigate the tab. Interactive means script; this is
// the boundary that makes script safe on a drawer that sits on top of every
// document.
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
  html, body { margin: 0; padding: 0; background: transparent; }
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
    let last = -1;
    const measure = () => {
      const height = Math.ceil(fit.getBoundingClientRect().height);
      if (height > 0 && height !== last) { last = height; post({ what: 'size', height }); }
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
        if (typeof event.data.dark === 'boolean') document.documentElement.style.colorScheme = event.data.dark ? 'dark' : 'light';
      }
      if (event.data.what === 'answered') document.documentElement.dataset.answered = '';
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

/** The whole document a visual runs in. The fragment is written in as-is: this
 *  string never reaches the page, only the frame's own parser. */
export function visualDocument({ source = '', tokens = {}, dark = false, flush = false } = {}) {
  return `<!doctype html>
<html lang="en" style="color-scheme: ${dark ? 'dark' : 'light'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style id="marble-theme">:root { ${declarations(tokens)} }</style>
<style>${BASE}</style>
</head>
<body><div class="marble-fit"${flush ? ' data-flush' : ''}>${source}</div>
<script>${BRIDGE}</script>
</body></html>`;
}

// ------------------------------------------------------------------ the page

/** What a page answer is set in: the mockups' look (the agent's words as
 *  reading text, the parts in the interface's type) and the layout parts the
 *  answer guidance names (server/agent/answer-looks.js): the opening line, the
 *  answer as headline, beside, round, wide, margin notes, values inside
 *  sentences, rows, steps, a walk, cards, the pick, chips, checklists, the ask. */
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
figure.beside { float: right; width: 46%; margin: .25em 0 .9em 1.5em; }
figure.beside.left { float: left; margin: .25em 1.5em .9em 0; }
figure.round { shape-outside: circle(50%); shape-margin: .6em; }
figure.wide { clear: both; margin: .5em 0 1.1em; }
aside.note {
  float: right; clear: right; width: 31%; margin: .2em 0 .7em 1.3em; padding-top: .4em;
  border-top: 1px solid var(--line); font-size: .8em; line-height: 1.45; color: var(--muted);
}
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
.walk { clear: both; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 1.4em; align-items: start; margin: .5em 0 1.1em; }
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
@media (min-width: 720px) {
  /* With notes, the reading column leaves the margin they sit in. */
  .marble-fit:has(> aside.note) > :not(aside.note):not(figure.wide):not(.row):not(.walk):not(table) { margin-right: 33%; }
  .marble-fit:has(> aside.note) > aside.note { width: 29%; margin-left: 0; }
  /* Beside a column that already gives a third to the margin, a figure takes
     less of the frame, so the paragraph it explains keeps a readable measure. */
  .marble-fit:has(> aside.note) > figure.beside { width: 30%; }
  /* With the kit, notes may sit inside a part that wraps the whole page: the
     reading column leaves the same margin there. */
  .marble-fit[data-kit-notes] > :not(aside.note, figure.wide, .row, .walk, table, ol.line, .bars, .ask, nav.show-as, div.kit-page, style, script),
  .marble-fit[data-kit-notes] > div.kit-page > :not(aside.note, figure.wide, .row, .walk, table, ol.line, .bars, .ask, nav.show-as, style, script) { margin-right: 33%; }
  .marble-fit[data-kit-notes] figure.beside { width: 30%; }
}
@media (max-width: 560px) {
  figure.beside, figure.beside.left, aside.note { float: none; width: auto; margin: .4em 0 1em; }
  aside.note { padding: .45em .7em; border: 0; border-radius: 8px; background: var(--paper-2); }
  .walk { grid-template-columns: minmax(0, 1fr); }
  .walk > figure { position: static; }
  /* A table wider than a phone scrolls inside itself instead of crushing its columns. */
  table { display: block; overflow-x: auto; font-size: .86em; }
  th, td { min-width: 6.5em; }
}

/* ======== v4: one serif throughout ========
   The owner's answers carry no sans serif. The talk reads as a page; the parts
   speak in the same face, a step smaller, with 13px labels at 600 and tabular
   figures, so the type still says who is speaking. */
:root { --read: ui-serif, "New York", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; --uix: var(--read); }
.marble-fit { font: 15px/1.6 var(--read); }
.marble-fit > p, .marble-fit > ul, .marble-fit > ol:not(.steps), .marble-fit li, .marble-fit blockquote { font-family: var(--read); }
p.say { margin: 0 0 1rem; font: 15.5px/1.55 var(--read); color: var(--ink); max-width: 42rem; }
h1 { margin: 0 0 .3rem; font: 400 1.6rem/1.2 var(--read); letter-spacing: -.012em; text-wrap: balance; }
p.dek { margin: -.05rem 0 1rem; font: 15px/1.5 var(--read); color: var(--muted); }
h2 { font: 600 14px/1.3 var(--uix); color: var(--ink); margin: 1.4em 0 .45em; letter-spacing: 0; }
.k { display: block; margin: 0 0 .4rem; font: 600 13px/1.3 var(--uix); color: var(--muted); }
figure, figcaption, table, .card, .pick, .row, .walk, ol.steps, aside.note, button, input, select, .chips, .checks, .ui { font-family: var(--uix); }
figcaption { font-style: italic; font-family: var(--read); }
ol.steps > li { font: 14px/1.5 var(--uix); }
aside.note { border-top: 0; padding-top: 0; font-size: 12.5px; }
aside.note b, aside.note strong { display: block; color: var(--ink); font-weight: 600; margin-bottom: .1rem; }
.card { margin: .4rem 0 .9rem; padding: .85rem .95rem; background: var(--card); border: 1px solid var(--line); border-radius: 12px; font-size: 14px; line-height: 1.5; }
.pick { margin: .4rem 0 .9rem; padding: .85rem .95rem; background: var(--accent-soft); border: 1px solid color-mix(in srgb, var(--accent) 70%, var(--line)); border-radius: 12px; font-size: 14px; line-height: 1.5; }
.card > :last-child, .pick > :last-child { margin-bottom: 0; }
/* A value inside a sentence: reads as text, changes like a control. */
input.token { display: inline-block; width: 4.6ch; min-width: 2.6ch; max-width: 14ch; field-sizing: content; font-variant-numeric: tabular-nums; padding: 0 .2rem; margin: 0 .1rem; border: 0; border-bottom: 1.5px dotted var(--accent-ink); border-radius: 4px 4px 0 0; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent-ink); font: 600 1em var(--uix); text-align: center; -moz-appearance: textfield; }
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
.ask p { margin: 0 0 .55rem; font: 15px/1.5 var(--read); font-weight: 400; }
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
@media (max-width: 560px) {
  h1 { font-size: 1.35rem; }
}

a { color: var(--accent-ink); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; text-decoration-color: color-mix(in srgb, var(--accent-ink) 45%, transparent); }

/* ======== The kit: parts that look like their subjects ========
   Each is plain markup the agent writes; the frame's kit script runs the
   timers and clocks and hands a part's values to its CSS as --field. */
/* A timer: pressed, it counts down; pressed again, it pauses; at zero it says so. */
button.timer { font-variant-numeric: tabular-nums; }
button.timer::before { content: ''; flex: none; width: 1em; height: 1em; background: currentColor; -webkit-mask: var(--tm-icon) center / contain no-repeat; mask: var(--tm-icon) center / contain no-repeat; }
:root { --tm-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round'%3E%3Ccircle cx='8' cy='9' r='5.6'/%3E%3Cpath d='M8 6.2V9l1.8 1.3M6.4 1.6h3.2'/%3E%3C/svg%3E"); }
:is(p, li, dd, td) > button.timer { min-height: 1.75em; margin: 0 .12em; padding: 0 .55em; font-size: .9em; vertical-align: .04em; }
button.timer.running { border-color: var(--accent-ink); background: var(--accent-soft); color: var(--accent-ink); }
button.timer.done { border-color: var(--ink); background: var(--ink); color: var(--paper); }
/* A live clock in a sentence. */
time[data-clock] { font-weight: 600; font-variant-numeric: tabular-nums; }
/* Keys, the way a keyboard draws them. */
kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 1.9em; height: 1.7em; padding: 0 .45em; margin: 0 .08em; border: 1px solid var(--line); border-radius: 6px; background: var(--card); box-shadow: 0 1.5px 0 var(--line); font: 600 .82em var(--uix); color: var(--ink); vertical-align: .08em; white-space: nowrap; }
/* A settings group, the way a phone draws one: rows, a chevron, a switch. */
ul.settings { list-style: none; margin: .3rem 0 1rem; padding: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--card); font: 14px/1.35 var(--uix); overflow: hidden; }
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
.cal li.mark { box-shadow: inset 0 0 0 1.5px var(--accent-ink); color: var(--accent-ink); font-weight: 600; }
.cal li.off { background: var(--accent-soft); color: var(--accent-ink); }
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
figure.beside > .facts { margin-left: auto; }
.facts > h4 { margin: 0 0 .1rem; font: 800 1.9em/1.05 var(--uix); letter-spacing: -.01em; }
.facts > p { display: flex; justify-content: space-between; gap: .5rem; margin: 0; padding: .2rem 0; border-top: 1px solid var(--ink); }
.facts > p.thick { border-top-width: 8px; }
.facts > p.mid { border-top-width: 4px; }
.facts > p.big { font: 800 1.55em/1.1 var(--uix); }
.facts > p.sub { padding-left: 1em; }
.facts > p.note { display: block; font-size: 11.5px; line-height: 1.35; }
/* Dates in order: across the column on a desk, down it on a phone. */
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
.bars { display: grid; grid-template-columns: max-content minmax(4rem, 1fr) max-content; gap: .5rem .75rem; align-items: center; margin: .5rem 0 1.1rem; font: 13.5px/1.3 var(--uix); font-variant-numeric: tabular-nums; clear: both; }
.bars > i { display: block; height: .72rem; min-width: 2px; width: calc(min(var(--v, 0), var(--max, 100)) / var(--max, 100) * 100%); border-radius: 3px; background: var(--accent); transition: width 260ms var(--settle); }
.bars > i.on { background: var(--accent-ink); }
.bars > b { font-weight: 600; }
@media (max-width: 560px) {
  ol.line { grid-auto-flow: row; gap: .6rem; }
  ol.line::before { top: .35rem; bottom: .35rem; left: .3rem; right: auto; border-top: 0; border-left: 1.5px solid var(--line); }
  ol.line > li { padding: 0 0 0 1.5rem; }
  ol.line > li::before { top: .3rem; }
  .bars { grid-template-columns: minmax(3rem, 1fr) max-content; gap: .15rem .7rem; }
  .bars > span { grid-column: 1 / -1; margin-top: .3rem; }
  figure.beside > .facts { margin-left: 0; }
}

`;

// A drawing is never blown up past half again the size it was drawn at: a
// timeline drawn 300 wide would otherwise set its labels at twice their size.
const SVG_CAP = `for (const s of document.querySelectorAll('svg[viewBox]')) { if (s.closest('.inline') || s.getAttribute('width')) continue; const w = s.viewBox.baseVal && s.viewBox.baseVal.width; if (w) s.style.maxWidth = Math.round(w * 1.5) + 'px'; }`;

/** A page answer's whole frame: the page sheet, the answer, and Marble's
 *  records runtime, which is what makes its sliders, steps and checklists
 *  work without a line of the agent's own script. */
export function pageDocument({ source = '', records = '', kit = '', tokens = {}, dark = false } = {}) {
  const runtime = String(records ?? '').replace(/<\/script/gi, '<\\/script');
  const kitScript = String(kit ?? '').replace(/<\/script/gi, '<\\/script');
  return visualDocument({
    source: `<style>${PAGE_CSS}</style>${source}${runtime ? `<script>${runtime}</script>` : ''}<script>${SVG_CAP}</script>${kitScript ? `<script>${kitScript}</script>` : ''}`,
    tokens,
    dark,
    flush: true,
  });
}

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
    return { what: 'size', height: Math.min(Math.round(height), 20_000) };
  }
  if (data.what === 'open') {
    let url;
    try { url = new URL(String(data.href ?? '')); } catch { return null; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return { what: 'open', href: url.href };
  }
  if (data.what === 'answer' || data.what === 'draft') {
    const text = String(data.text ?? '').trim().slice(0, LIMITS.answer);
    if (!text) return null;
    return { what: data.what, text };
  }
  return null;
}

// ------------------------------------------------------------------ the card

export const VISUAL_CSS = `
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
  /* The card's own words (Code, Open) keep their size and get a thumb's reach. */
  @media (pointer: coarse) {
    .visual-act { position: relative; }
    .visual-act::after { content: ''; position: absolute; inset: -13px -3px; }
    .visual-act:active { background: var(--paper-2); color: var(--ink); }
  }
  .visual-frame {
    display: block; width: 100%; height: 108px; border: 1px solid var(--line); border-radius: 12px;
    /* Paper, not card: what a visual puts on it — an option, a node, a field —
       is the card, and a card on a card is two things saying one. */
    background: var(--paper); color-scheme: normal; max-height: min(70vh, 560px);
    transition: height 300ms var(--settle);
  }
  .visual[data-wide] .visual-frame { max-height: 85vh; }
  /* A page answer is the reply itself: no card, no caption, no cap. */
  .visual[data-page] { margin: 2px 0 10px; }
  .visual[data-page] .visual-head { display: none; }
  .visual[data-page] .visual-frame { border: 0; border-radius: 0; background: transparent; max-height: none; }
  .visual[data-page] .visual-pending { height: 64px; border: 0; background: none; place-items: center start; }
  .visual-code {
    display: none; margin: 6px 0 0; max-height: 320px; overflow: auto;
    background: var(--paper-2); border-radius: 8px; padding: 10px 12px;
    font: 11.5px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .visual[data-code] .visual-code { display: block; }
  .visual-pending {
    height: 108px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper);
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
const resolveColor = (view, value) => {
  const probe = document.createElement('span');
  probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;color:${value}`;
  (view.shadowRoot ?? view).append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color || value;
};

const tokensOf = (view) => {
  const style = getComputedStyle(view);
  const out = {};
  for (const name of TOKEN_NAMES) {
    const value = style.getPropertyValue(`--${name}`).trim();
    if (value) out[name] = /light-dark\(/i.test(value) ? resolveColor(view, value) : value;
  }
  const log = view?.shadowRoot?.querySelector('.log');
  if (log) out['visual-font-size'] = getComputedStyle(log).fontSize;
  return out;
};

/** Re-send the palette to every frame in a view. Called when the page the
 *  chrome is copying changes colour; nothing reloads. */
export function paintVisuals(view) {
  const frames = view?.shadowRoot?.querySelectorAll('.visual-frame');
  if (!frames?.length) return;
  const tokens = tokensOf(view);
  const message = { marbleHost: true, what: 'theme', css: declarations(tokens), dark: isDark(tokens.paper) };
  for (const frame of frames) {
    // A drawing's frame is see-through, which it only is while the frame and
    // its document agree on the scheme.
    if (frame.hasAttribute('data-drawing')) frame.style.colorScheme = message.dark ? 'dark' : 'light';
    frame.contentWindow?.postMessage(message, '*');
  }
}

// One listener for every card on the page, pruning itself as cards leave. A
// listener per card would outlive the transcript it was rendered into, and the
// transcript is rebuilt whole on every load.
const live = new Set();
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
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
  const tokens = tokensOf(view ?? card);
  if (read.page) {
    let above = card.previousElementSibling;
    while (above && !above.textContent.trim()) above = above.previousElementSibling;
    const page = withoutRepeat(source, above?.textContent ?? '');
    Promise.all([recordsRuntime(), pageKit()]).then(([records, kit]) => {
      frame.srcdoc = pageDocument({ source: page, records, kit, tokens, dark: isDark(tokens.paper) });
    });
  } else frame.srcdoc = visualDocument({ source, tokens, dark: isDark(tokens.paper) });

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

  const handle = (data) => {
    const message = readVisualMessage(data);
    if (!message) return;
    if (message.what === 'size') {
      tall = message.height;
      frame.style.height = `${message.height + chrome()}px`;
      syncExpand();
      return;
    }
    if (message.what === 'open') { window.open(message.href, '_blank', 'noopener,noreferrer'); return; }
    answer(message.text, message.what === 'answer');
  };

  pending?.replaceWith(frame);
  live.add({ card, frame, handle });
  listen();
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
  const tokens = tokensOf(view ?? box);
  const dark = isDark(tokens.paper);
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
  frame.style.colorScheme = dark ? 'dark' : 'light';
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
  live.add({ card: box, frame, handle });
  listen();
}
