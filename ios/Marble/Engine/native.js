// The native face of a live page.
//
// Marble for iPhone opens every document twice at once: as its own web page,
// running its own script against the host exactly as it does in a browser,
// and as a SwiftUI interface drawn from that page. This script is the bridge.
// It runs inside the page, reads what is on screen there (what is shown, what
// is a heading, a list, a card, a field, a switch, a choice) and posts it to
// the app as a small tree. When the person taps a native control, the app
// hands the gesture back here and it lands on the page's own element: a click
// on its button, typing in its field, a tick on its toggle. The page's own
// wiring files the op, so an edit made on the phone is the same edit the web
// would have made, saved the same way, and undone the same way.
//
// A page you write in (a note: one editable area holding lines) is the one
// place the app does not press the page's controls: it types into the page,
// keystroke by keystroke, the way a browser does, and the page's own editor
// files what it typed. See "a page you write in" below.
//
// Nothing here writes to the file by itself except where the page offers no
// control to press (a swipe to delete a removable row, a drag to reorder a
// sortable list): those file the same op the drive's affordances would.
//
// The tree is re-read whenever the page changes (an agent's edit arriving,
// another tab, the page's own script), so the native view follows the page
// live. Keys are the elements' data-marble-id where they have one, so SwiftUI
// keeps a row's identity across reads and animates what moved.

(() => {
  if (window.__marbleNative) return;

  const post = (message) => {
    try {
      window.webkit?.messageHandlers?.marbleNative?.postMessage(message);
    } catch {
      /* not in the app */
    }
  };

  // ------------------------------------------------------------------ keys

  const keys = new WeakMap();
  const byKey = new Map();
  let seq = 0;
  // A part a script draws again has new elements each time. One that stands
  // where a gone one stood and says the same is the same part to the app, so
  // the page is not faded in again under a person's eyes.
  const places = new Map();
  const placeOf = (el) => {
    const path = [];
    let n = el;
    for (; n.parentElement && n !== document.body && !n.hasAttribute('data-marble-id'); n = n.parentElement) {
      let at = 0;
      for (let b = n.previousElementSibling; b; b = b.previousElementSibling) if ((at += 1) > 120) return null;
      path.push(at);
      if (path.length > 12) return null;
    }
    const words = el.textContent ?? '';
    return words.length > 2000 ? null : `${n.getAttribute('data-marble-id') ?? ''}/${path.join('.')}/${el.tagName}.${el.getAttribute('class') ?? ''}/${words.replace(/\s+/g, ' ')}`;
  };
  const againOf = (el) => {
    if (!el.isConnected || el.nodeType !== 1) return null;
    const place = placeOf(el);
    if (!place) return null;
    const was = places.get(place);
    if (was && !byKey.get(was)?.deref()?.isConnected) return was;
    places.set(place, `n${seq + 1}`);
    if (places.size > 8000) places.clear();
    return null;
  };
  const keyOf = (el) => {
    let key = keys.get(el);
    const id = el.getAttribute?.('data-marble-id');
    if (key && (!id || key === `m:${id}`)) return key;
    key = id ? `m:${id}` : againOf(el) ?? `n${(seq += 1)}`;
    keys.set(el, key);
    byKey.set(key, new WeakRef(el));
    return key;
  };
  const elementOf = (key) => {
    const el = byKey.get(key)?.deref();
    if (el?.isConnected) return el;
    if (key?.startsWith('m:')) return document.querySelector(`[data-marble-id="${CSS.escape(key.slice(2))}"]`);
    return null;
  };

  // ------------------------------------------------------------------ reading styles

  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'META', 'LINK', 'TITLE', 'BASE', 'PARAM', 'SOURCE', 'TRACK', 'MAP', 'AREA', 'DATALIST', 'OPTION', 'OPTGROUP']);
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DFN', 'EM', 'I', 'KBD', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR', 'DEL', 'INS', 'FONT', 'LABEL', 'OUTPUT']);
  const MEDIA = new Set(['CANVAS', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED', 'svg', 'SVG', 'AUDIO']);

  let base = 16;
  let inkColour = '';

  // The drive's own layers in a page (work marks, callouts, other people's
  // carets) are transient and named in its namespace. A page's own transient
  // parts, such as the list of notes its script draws, are the page.
  const hostChrome = (el) => {
    const tag = el.tagName;
    // <marble-alt> is not the drive's layer: it holds the page's own words, in
    // the versions someone kept, one of which shows.
    if ((tag && tag.startsWith('MARBLE-') && tag !== 'MARBLE-ALT') || el.hasAttribute('data-marble-native-skip')) return true;
    if (setApart.size && setApart.has(el)) return true;
    if (!el.hasAttribute('data-marble-transient')) return false;
    // A deck's context is drawn by the page's own script into unnamed
    // transient wrappers; while it is read, those wrappers are the page.
    // Anywhere in the page's own flow an unnamed one is the page's drawing (a
    // count, a list its script keeps); only one laid over the window is not.
    if (!el.classList.length && !el.id) return !deckReading && (el.parentElement === document.body || el.parentElement === document.documentElement) && /^(fixed|absolute)$/.test(getComputedStyle(el).position);
    // The button that adds a line is the one piece of the drive's own layer a
    // person on a phone needs.
    // So is the box that ticks a line, where the drive draws it.
    if (el.classList.contains('marble-add') || el.classList.contains('marble-check')) return false;
    // A layer has a box of its own. A wrapper without one only groups what the
    // page's script drew in place (an icon redrawn as its settings change).
    if (getComputedStyle(el).display === 'contents') return false;
    for (const name of el.classList) if (name.startsWith('marble-') && name !== 'marble-on') return true;
    return false;
  };
  let deckReading = false;
  /** Layers the page stands open, while the page under them is read. */
  let setApart = new Set();
  const inChrome = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (hostChrome(n)) return true;
    return false;
  };

  const shown = (el, cs) => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (cs.display === 'contents') return true;
    if (Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 && r.height <= 1) {
      // A zero box with nothing overflowing it is not on screen; a zero box
      // that lets its children out (a positioned wrapper) still might be.
      if (cs.overflow !== 'visible' || !el.firstElementChild) return false;
    }
    // Pushed off the page on purpose: the screen-reader-only pattern.
    if (r.right + scrollX < -200 || r.bottom + scrollY < -200) return false;
    if (cs.clipPath === 'inset(50%)' || (cs.clip && cs.clip.startsWith('rect(0') && r.width <= 2)) return false;
    return true;
  };

  const weightOf = (cs) => Number(cs.fontWeight) || (cs.fontWeight === 'bold' ? 700 : 400);
  const serifOf = (cs) => {
    const f = cs.fontFamily.toLowerCase();
    if (/mono|courier|menlo|consolas/.test(f)) return 'mono';
    if (/sans-serif|system-ui|-apple-system|helvetica|inter\b|arial|roboto/.test(f.split(',')[0]) || /^\s*(system-ui|-apple-system)/.test(f)) return 'sans';
    if (/serif|georgia|iowan|times|palatino|charter|new york|garamond|baskerville/.test(f)) return 'serif';
    return 'sans';
  };
  const muted = (cs) => cs.color !== inkColour && (alphaOf(cs.color) < 0.9 || lumaGap(cs.color, inkColour) > 0.18);

  // A computed colour in any form a browser hands back, as [r, g, b, a] with
  // the channels 0–255: rgb(), the color(srgb …) a color-mix() resolves to,
  // oklch() and oklab(), lab() and lch(). A page that mixes its tokens was
  // unreadable here before, so its tints and its paper went missing.
  const toByte = (v) => 255 * Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  const fromOklab = (L, a, b) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(toByte);
  };
  const fromLab = (L, a, b) => {
    const fy = (L + 16) / 116;
    const f = (t) => (t ** 3 > 0.008856 ? t ** 3 : (116 * t - 16) / 903.3);
    const [x, y, z] = [0.96422 * f(fy + a / 500), f(fy), 0.82521 * f(fy - b / 200)];
    return [3.1338561 * x - 1.6168667 * y - 0.4906146 * z, -0.9787684 * x + 1.9161415 * y + 0.033454 * z, 0.0719453 * x - 0.2289914 * y + 1.4052427 * z].map(toByte);
  };
  const rgbaOf = (c) => {
    if (!c) return null;
    c = String(c).trim();
    const hx = /^#([0-9a-f]{3,8})$/i.exec(c);
    if (hx) {
      let h = hx[1];
      if (h.length <= 4) h = [...h].map((x) => x + x).join('');
      const n = parseInt(h.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
    }
    const m = /^(rgba?|color|oklch|oklab|lab|lch)\(([^)]*)\)/i.exec(c);
    if (!m) return null;
    const fn = m[1].toLowerCase();
    let body = m[2].trim();
    let space = null;
    if (fn === 'color') [space, body] = [body.split(/\s+/)[0], body.slice(body.split(/\s+/)[0].length)];
    const [main, alpha] = body.split('/');
    const num = (v, scale = 1) => (v === undefined || v === 'none' ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * scale : parseFloat(v));
    const p = main.trim().split(/[\s,]+/).filter(Boolean);
    let a = alpha !== undefined ? num(alpha.trim(), 1) : p.length > 3 ? num(p[3], 1) : 1;
    let rgb;
    if (fn === 'rgb' || fn === 'rgba') rgb = p.slice(0, 3).map((v) => num(v, 255));
    else if (fn === 'color') {
      const v = p.slice(0, 3).map((x) => num(x, 1));
      rgb = /linear/.test(space) ? v.map(toByte) : v.map((x) => 255 * Math.max(0, Math.min(1, x)));
    } else if (fn === 'oklab') rgb = fromOklab(num(p[0], 1), num(p[1], 0.4), num(p[2], 0.4));
    else if (fn === 'oklch') {
      const [L, C, H] = [num(p[0], 1), num(p[1], 0.4), (num(p[2]) * Math.PI) / 180];
      rgb = fromOklab(L, C * Math.cos(H), C * Math.sin(H));
    } else if (fn === 'lab') rgb = fromLab(num(p[0], 100), num(p[1], 125), num(p[2], 125));
    else if (fn === 'lch') {
      const [L, C, H] = [num(p[0], 100), num(p[1], 150), (num(p[2]) * Math.PI) / 180];
      rgb = fromLab(L, C * Math.cos(H), C * Math.sin(H));
    }
    if (!rgb || rgb.some((v) => !Number.isFinite(v))) return null;
    if (!Number.isFinite(a)) a = 1;
    return [...rgb.map((v) => Math.max(0, Math.min(255, v))), Math.max(0, Math.min(1, a))];
  };
  const alphaOf = (c) => rgbaOf(c)?.[3] ?? 1;
  const lumaOf = (c) => {
    const v = rgbaOf(c);
    return v ? (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255 : 0;
  };
  const lumaGap = (a, b) => Math.abs(lumaOf(a) - lumaOf(b));

  const hex = (c) => {
    const v = rgbaOf(c);
    if (!v || v[3] === 0) return null;
    return `#${v.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
  };
  /** A colour with its alpha kept, as #rrggbbaa when it is see-through. */
  const hexa = (c) => {
    const v = rgbaOf(c);
    if (!v || v[3] < 0.02) return null;
    const out = `#${v.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
    return v[3] >= 0.99 ? out : out + Math.round(v[3] * 255).toString(16).padStart(2, '0');
  };
  /** How far a colour is from grey: 0 for a grey, toward 1 for a vivid one. */
  const chromaOf = (c) => {
    const v = rgbaOf(c);
    if (!v) return 0;
    return (Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2])) / 255;
  };

  // ------------------------------------------------------------------ text

  const md = (s) => s.replace(/([\\`*_[\]<>#~|])/g, '\\$1');
  const collapse = (s, cs) => (/pre/.test(cs?.whiteSpace ?? '') ? s : s.replace(/\s+/g, ' '));

  /** True when everything under el reads as one run of text. */
  const textLeaf = (el) => {
    for (const child of el.childNodes) {
      if (child.nodeType === 3) continue;
      if (child.nodeType !== 1) continue;
      if (hostChrome(child)) continue;
      if (!INLINE.has(child.tagName)) {
        if (child.tagName === 'IMG' || child.tagName === 'svg') {
          const r = child.getBoundingClientRect();
          if (r.width <= 24 && r.height <= 24) continue; // an icon in a line
        }
        return false;
      }
      const cs = getComputedStyle(child);
      if (cs.display === 'none') continue;
      if (cs.display !== 'inline' && cs.display !== 'contents') return false;
      if (interactive(child) && child.tagName !== 'A') return false;
      if (child.tagName === 'LABEL' && child.querySelector('input,select,textarea')) return false;
      if (!textLeaf(child)) return false;
    }
    return true;
  };

  /** Words with a margin after them: a gap on the page, a space here. */
  const standsOff = (n) => n?.nodeType === 1 && parseFloat(getComputedStyle(n).marginRight) >= 3;

  /** The text of a leaf as Markdown the app reads with AttributedString. */
  const runs = (el, cs = getComputedStyle(el)) => {
    let out = '';
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
        if (out && !/\s$/.test(out) && /^\S/.test(child.data) && standsOff(child.previousSibling)) out += ' ';
        out += md(collapse(child.data, cs));
        continue;
      }
      if (child.nodeType !== 1 || hostChrome(child)) continue;
      const ccs = getComputedStyle(child);
      if (ccs.display === 'none' || ccs.visibility === 'hidden') continue;
      if (child.tagName === 'BR') {
        out += '\n';
        continue;
      }
      if (child.tagName === 'IMG' || child.tagName === 'svg') continue;
      const inner = runs(child, ccs);
      if (!inner.trim()) {
        out += inner;
        continue;
      }
      const lead = inner.match(/^\s*/)[0];
      const tail = inner.match(/\s*$/)[0];
      let core = inner.trim();
      const tag = child.tagName;
      // A box of its own starts a line, or stands off by its margin: on the
      // page a gap keeps it from the words before, here a space has to.
      if (out && !/\s$/.test(out) && !lead) {
        if (!/^(inline|contents|ruby)/.test(ccs.display)) out += /(flex|grid)/.test(cs.display) ? ' ' : '\n';
        else if (ccs.display !== 'contents' && parseFloat(ccs.marginLeft) + (ccs.display === 'inline' ? 0 : parseFloat(ccs.paddingLeft)) >= 3) out += ' ';
        else if (standsOff(child.previousSibling)) out += ' ';
      }
      if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') core = `\`${core.replace(/\\([\\`*_[\]<>#~|])/g, '$1').replace(/`/g, "'")}\``;
      else {
        if (tag === 'A' && child.href) {
          const href = linkFor(child);
          core = `[${core}](${href})`;
        }
        if ((tag === 'B' || tag === 'STRONG' || weightOf(ccs) >= 600) && weightOf(ccs) > weightOf(cs)) core = `**${core}**`;
        if ((tag === 'I' || tag === 'EM' || ccs.fontStyle === 'italic') && ccs.fontStyle !== cs.fontStyle) core = `*${core}*`;
        if (tag === 'S' || tag === 'DEL' || /line-through/.test(ccs.textDecorationLine)) core = `~~${core}~~`;
      }
      out += lead + core + tail;
    }
    return out;
  };

  // What the drive lays over a row (the handle that drags it, the cross that
  // deletes it, the switch between versions) is not the row's words.
  const LAID = '.marble-grip, .marble-handle, .marble-remove, .marble-alts, [data-marble-native-skip]';
  const wordsBut = (el) => {
    let out = '';
    const own = getComputedStyle(el);
    const apart = /(flex|grid)/.test(own.display);
    for (const c of el.childNodes) {
      if (c.nodeType === 3) { out += c.data; continue; }
      if (c.nodeType !== 1 || SKIP.has(c.tagName) || c.matches(LAID)) continue;
      if (c.tagName === 'BR') { out += ' '; continue; }
      const cs = getComputedStyle(c);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const inner = wordsBut(c);
      // Boxes in a row stand apart by the gap between them, not by a space.
      if (apart || !(cs.display === 'inline' || cs.display === 'contents')) out += ` ${inner} `;
      else out += `${parseFloat(cs.marginLeft) >= 3 ? ' ' : ''}${inner}${parseFloat(cs.marginRight) >= 3 ? ' ' : ''}`;
    }
    return out;
  };
  /** The letters either side of each place where one element's words meet the
   * next with no space between. */
  const joints = (el) => {
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let out = '';
    let last = '';
    while (tw.nextNode()) {
      const d = tw.currentNode.data;
      if (!d) continue;
      if (last && /\S/.test(last) && /^\S/.test(d)) out += `${last}${d[0]}\n`;
      last = d.at(-1);
    }
    return out;
  };
  // A part folded away (a closed <details>) has words but no innerText.
  const folded = (el) => !el.innerText && Boolean(el.textContent?.trim());
  // Asked of the same element many times in one reading, and never changed by
  // it: kept until the reading is done.
  let said_ = null;
  const plain = (el) => {
    const was = said_?.get(el);
    if (was !== undefined) return was;
    let t = el.textContent ?? '';
    if (t.trim()) {
      const shownWords = el.innerText;
      // A count set off by a margin ("Everything  33 h") runs into the word
      // before it in innerText, so words that touch are read box by box.
      const touch = t.length < 240 && el.childElementCount && /[\p{L}\p{N}.)%][\p{L}\p{N}(]/u.test(joints(el));
      t = el.querySelector?.(LAID) || shownWords === '' || touch ? wordsBut(el) : shownWords ?? t;
    }
    t = t.replace(/\s+/g, ' ').trim();
    said_?.set(el, t);
    return t;
  };
  /** What an editable place holds now, as it was typed. */
  const wrote = (el) => (folded(el) ? el.textContent : el.innerText ?? '').replace(/\n$/, '');

  // A link to another page of this drive opens natively; any other opens in
  // Safari; a link that is really a button (a "#" or javascript:) is pressed.
  const linkFor = (a) => {
    const raw = a.getAttribute('href') || '';
    if (!raw || raw === '#' || raw.startsWith('javascript:') || (raw.startsWith('#') && a.closest('[data-marble-choose]'))) return `marble-act://press?k=${encodeURIComponent(keyOf(a))}`;
    try {
      const url = new URL(a.href, location.href);
      if (url.origin === location.origin && url.pathname === location.pathname && url.hash) return `marble-act://press?k=${encodeURIComponent(keyOf(a))}`;
      return url.href;
    } catch {
      return `marble-act://press?k=${encodeURIComponent(keyOf(a))}`;
    }
  };

  const labelOf = (el) => {
    // The key that does the same ("Week  0") is no use on a phone.
    if (el.childElementCount && el.querySelector('kbd')) {
      const bare = el.cloneNode(true);
      for (const k of bare.querySelectorAll('kbd')) k.remove();
      const t = bare.textContent.replace(/\s+/g, ' ').trim();
      if (/[\p{L}\p{N}]/u.test(t) && t.length <= 80) return t;
    }
    const said = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-marble-instruction');
    const text = el.childElementCount ? wordsBut(el).replace(/\s+/g, ' ').trim() : plain(el);
    if (text && text.length <= 80) return text;
    return (said || text || '').slice(0, 80);
  };

  // ------------------------------------------------------------------ what a thing is

  const interactive = (el) => {
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY') return true;
    if (tag === 'INPUT') return el.type !== 'hidden';
    if (tag === 'A' && el.hasAttribute('href')) return true;
    const role = el.getAttribute('role');
    if (role && /^(button|tab|switch|checkbox|menuitem|option|link|radio)$/.test(role)) return true;
    return el.hasAttribute('data-marble-toggle') || el.hasAttribute('data-marble-run') || el.hasAttribute('data-marble-add') || el.hasAttribute('data-marble-step') || el.hasAttribute('data-marble-expand');
  };

  const writable = (el) => el.isContentEditable && !el.parentElement?.isContentEditable;

  const toggleState = (el) => {
    const spec = el.getAttribute('data-marble-toggle') || '';
    const cut = spec.indexOf(':');
    if (cut < 0) return el.getAttribute('aria-pressed') === 'true';
    const name = spec.slice(0, cut).trim();
    const [on] = spec.slice(cut + 1).split('|').map((v) => v.trim());
    const of = el.getAttribute('data-marble-of');
    const target = of ? el.closest(of) : el;
    return target?.getAttribute(name) === on;
  };

  const bigBox = (el) => {
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  };

  // The control a person presses, as the app should draw it.
  const control = (el, cs) => {
    const tag = el.tagName;
    const key = keyOf(el);
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      if (type === 'checkbox' || el.getAttribute('role') === 'switch') return { k: 'toggle', key, t: labelFor(el), on: el.checked };
      if (type === 'radio') return { k: 'toggle', key, t: labelFor(el), on: el.checked, radio: true };
      if (type === 'range') return { k: 'slider', key, t: labelFor(el), seen: seenLabel(el), num: Number(el.value), min: Number(el.min || 0), max: Number(el.max || 100), step: Number(el.step) || 1 };
      if (type === 'button' || type === 'submit' || type === 'reset') return { k: 'button', key, t: el.value || labelOf(el) };
      if (type === 'color' || type === 'file' || type === 'image') return null;
      return { k: 'field', key, t: labelFor(el), seen: seenLabel(el), note: hintFor(el), req: el.required || undefined, val: el.value, ph: el.placeholder || '', type, multi: false };
    }
    if (tag === 'TEXTAREA') return { k: 'field', key, t: labelFor(el), seen: seenLabel(el), note: hintFor(el), val: el.value, ph: el.placeholder || '', type: 'text', multi: true };
    if (tag === 'SELECT') {
      return {
        k: 'menu', key, t: labelFor(el), seen: seenLabel(el), note: hintFor(el), sel: el.value,
        opts: [...el.options].map((o) => ({ v: o.value, t: o.text.trim() })),
      };
    }
    if (el.hasAttribute('data-marble-toggle') || el.getAttribute('role') === 'switch' || el.getAttribute('role') === 'checkbox') {
      const on = el.hasAttribute('data-marble-toggle') ? toggleState(el) : el.getAttribute('aria-checked') === 'true';
      return { k: 'check', key, t: labelOf(el), on, plainLabel: !plain(el) };
    }
    // A small box with nothing in it that says whether it is pressed is a tick.
    if (el.hasAttribute('aria-pressed') && !plain(el) && !el.closest('[role=toolbar]') && (/\b(check|tick|done|box)/i.test(el.className) || /\b(done|finish|got it|complete)/i.test(el.getAttribute('aria-label') || '')) && bigBox(el).w <= 56) {
      return { k: 'check', key, t: labelOf(el), on: el.getAttribute('aria-pressed') === 'true', plainLabel: true };
    }
    // So is one named for what it does, whose row says whether it is done.
    if (tag === 'BUTTON' && !plain(el) && bigBox(el).w <= 40 && /^(toggle|tick|untick|check|uncheck|mark)\b/i.test(el.getAttribute('aria-label') || el.getAttribute('title') || '') && !el.closest('[role=toolbar]')) {
      const on = el.hasAttribute('aria-pressed') ? el.getAttribute('aria-pressed') === 'true' : Boolean(el.closest('[data-done], [data-checked], .done, .is-done, .checked, [aria-checked=true]')) || /^(untick|uncheck)/i.test(el.getAttribute('aria-label') || '');
      return { k: 'check', key, t: labelOf(el), on, plainLabel: true };
    }
    const label = labelOf(el);
    if (!label) return null;
    const node = { k: 'button', key, t: label };
    const face = el.querySelector('img');
    if (face && bigBox(face).w >= 28) node.img = { key: keyOf(face), src: face.currentSrc || face.src, ar: bigBox(face).w / Math.max(1, bigBox(face).h) };
    const said = el.getAttribute('aria-label') || el.getAttribute('title');
    if (said && said !== label) node.name = said.replace(/\s*\(.*\)\s*$/, '').slice(0, 60);
    if (el.hasAttribute('data-marble-run')) node.run = true;
    if (el.hasAttribute('data-marble-add')) node.adds = true;
    if (/(^|\s)(primary|cta|new)(\s|$)/i.test(el.className) || (hex(cs.backgroundColor) && lumaGap(cs.backgroundColor, getComputedStyle(document.body).backgroundColor) > 0.25)) node.prominent = true;
    if (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-current') || el.getAttribute('aria-selected') === 'true') node.on = true;
    if (tag === 'A') node.href = linkFor(el);
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') node.off = true;
    return node;
  };

  // A label the page shows for the control itself, rather than words only a
  // screen reader hears.
  const seenLabel = (input) => (input.labels?.length && plain(input.labels[0]).replace(plain(input), '').trim() ? true : undefined);

  // A label that wraps its field often holds a hint as well ("Arrive · Empty
  // is now"): the name is its first words, and the rest is the hint.
  const labelName = (label, input) => {
    const loose = [...label.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.trim()).join(' ');
    if (loose) return loose;
    const first = [...label.children].find((c) => c !== input && !c.contains(input) && plain(c));
    return first ? plain(first) : '';
  };

  const labelFor = (input) => {
    if (input.labels?.length) {
      const label = input.labels[0];
      const name = label.contains(input) ? labelName(label, input) : '';
      return (name || plain(label).replace(plain(input), '').trim()).slice(0, 80);
    }
    return input.getAttribute('aria-label') || input.getAttribute('title') || input.name || '';
  };

  const hintFor = (input) => {
    const described = input.getAttribute('aria-describedby');
    if (described) {
      const words = described.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(plain).join(' ').trim();
      if (words) return words.slice(0, 160);
    }
    const label = input.labels?.[0];
    if (!label || !label.contains(input)) return undefined;
    const name = labelName(label, input);
    const rest = plain(label).replace(plain(input), '').replace(name, '').trim();
    return rest && rest.length <= 160 ? rest : undefined;
  };

  // A wrapper that holds one thing is that thing (a list item round a button).
  const core = (el) => {
    let n = el;
    for (let i = 0; i < 3; i += 1) {
      if (interactive(n) || n.childElementCount !== 1) return n;
      if ([...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())) return n;
      n = n.firstElementChild;
    }
    return n;
  };
  const seenKids = (el) => [...el.children].filter((c) => !SKIP.has(c.tagName) && !hostChrome(c) && shown(c, getComputedStyle(c)));
  const isOn = (b) => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-checked') === 'true'
    || (b.hasAttribute('aria-current') && b.getAttribute('aria-current') !== 'false') || /(^|\s)(marble-on|is-on|is-active|active|current|selected|on)(\s|$)/.test(b.className);

  // Tabs, pills, a switch between views: buttons of one kind, side by side,
  // of which the page marks exactly one. They are one choice, whatever the
  // page calls them.
  const tabsOf = (el) => {
    if (el.getAttribute('role') === 'toolbar' || el.childElementCount < 2 || el.childElementCount > 14) return null;
    const kids = seenKids(el);
    if (kids.length < 2 || kids.length > 12) return null;
    const bs = kids.map(core);
    if (!bs.every((b) => (b.tagName === 'BUTTON' || b.tagName === 'A' || /^(button|tab|radio)$/.test(b.getAttribute('role') || '')) && !b.hasAttribute('aria-haspopup') && !b.hasAttribute('data-marble-toggle') && !b.hasAttribute('data-marble-run'))) return null;
    if (!bs.every((b) => { const t = plain(b); return t && t.length <= 34; })) return null;
    if (bs.filter(isOn).length !== 1) return null;
    return bs.map((o) => ({ key: keyOf(o), t: labelOf(o), on: isOn(o) }));
  };

  // A row of choices where one is current: the drive's choose, a tablist, or
  // a run of buttons where exactly one says it is pressed.
  const choice = (el) => {
    let opts = null;
    if (el.hasAttribute('data-marble-choose')) {
      const name = el.getAttribute('data-marble-choose').trim();
      const of = el.getAttribute('data-marble-of');
      const target = of ? el.closest(of) : el;
      const current = target?.getAttribute(name);
      opts = [...el.querySelectorAll('[data-marble-value]')].map((o) => ({ key: keyOf(o), t: labelOf(o), on: o.getAttribute('data-marble-value') === current }));
    } else if (el.getAttribute('role') === 'tablist') {
      opts = [...el.querySelectorAll('[role="tab"]')].map((o) => ({ key: keyOf(o), t: labelOf(o), on: o.getAttribute('aria-selected') === 'true' }));
    }
    else if (/^(group|radiogroup)$/.test(el.getAttribute('role') || '') || /(^|[-_\s])seg/.test(el.className)) {
      // A segmented control: two to four short buttons side by side, one of
      // them set apart (pressed, or filled while the rest are not).
      const kids = [...el.children].filter((c) => !SKIP.has(c.tagName) && shown(c, getComputedStyle(c)));
      const buttons = kids.length >= 2 && kids.length <= 4 && kids.every((c) => (c.tagName === 'BUTTON' || /^(button|radio)$/.test(c.getAttribute('role') || '')) && plain(c) && plain(c).length <= 18 && !c.hasAttribute('aria-haspopup'));
      if (buttons) {
        const said = kids.filter((c) => c.getAttribute('aria-pressed') === 'true' || c.getAttribute('aria-checked') === 'true' || c.getAttribute('aria-current') === 'true');
        let on = said.length === 1 ? said[0] : null;
        if (!on && !kids.some((c) => c.hasAttribute('aria-pressed') || c.hasAttribute('aria-checked'))) {
          const score = (c) => {
            const s = getComputedStyle(c);
            return alphaOf(s.backgroundColor) + (s.boxShadow && s.boxShadow !== 'none' ? 1 : 0) + (weightOf(s) >= 600 ? 0.5 : 0);
          };
          const scores = kids.map(score);
          const top = Math.max(...scores);
          if (scores.filter((s) => s === top).length === 1 && top > Math.min(...scores) + 0.2) on = kids[scores.indexOf(top)];
        }
        if (on) opts = kids.map((o) => ({ key: keyOf(o), t: labelOf(o), on: o === on }));
      }
    }
    if (!opts) opts = tabsOf(el);
    if (!opts || opts.length < 2 || opts.some((o) => !o.t)) return null;
    return { k: 'choose', key: keyOf(el), opts, look: el.getAttribute('data-marble-look') !== 'off' };
  };

  // ------------------------------------------------------------------ a page you write in
  //
  // A note is one editable area holding lines: paragraphs, headings, list
  // items, quotes, code, and islands that are not words (a stamp, a panel, a
  // picture). The app draws it as one native text view, so the phone writes
  // in it the way Notes does. Each line crosses the bridge as its plain words,
  // its marks as ranges of those words, and what kind of line it is; an island
  // crosses as the parts it is made of.
  //
  // A keystroke comes back as a range of lines and offsets and the words that
  // replace it, and lands the way a browser lands typing: the page's keydown,
  // then beforeinput, then the change itself, then input. The page's own
  // editor sees an ordinary edit and files it, so marks, ids and undo stay its
  // own. Offsets count UTF-16 units, as both JavaScript and UIKit do.

  const LINE_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'LI', 'DT', 'DD', 'FIGCAPTION', 'ADDRESS']);

  /** True when el holds only words and inline marks: one line. */
  const wordsOnly = (el) => {
    for (const child of el.children) {
      if (SKIP.has(child.tagName) || hostChrome(child)) continue;
      if (!INLINE.has(child.tagName)) return false;
      if (!wordsOnly(child)) return false;
    }
    return true;
  };

  /** An editing host that holds lines of its own rather than one run of words. */
  const isFlow = (el) => writable(el) && !textLeaf(el);

  /** The host's lines in order: { el } for a line, { el, island } for
   * anything else, { nodes } for words sitting loose in the host. */
  const linesOf = (host) => {
    if (!isFlow(host)) return [{ el: host }];
    const out = [];
    let loose = null;
    const flush = () => {
      if (loose && loose.nodes.some((n) => n.nodeType === 1 || n.data.trim())) out.push(loose);
      loose = null;
    };
    const add = (el) => {
      const cs = getComputedStyle(el);
      if (!shown(el, cs)) return;
      if (el.tagName === 'UL' || el.tagName === 'OL') {
        for (const li of el.children) if (li.tagName === 'LI') add(li);
        return;
      }
      const island = !el.isContentEditable || el.hasAttribute('data-embed') || !LINE_TAGS.has(el.tagName);
      if (!island && wordsOnly(el)) return out.push({ el });
      if (!island && el.tagName === 'LI') {
        // A list item holding a list of its own: its words, then its list.
        out.push({ el, nest: true });
        for (const child of el.children) if (child.tagName === 'UL' || child.tagName === 'OL') add(child);
        return;
      }
      out.push({ el, island: true });
    };
    for (const n of host.childNodes) {
      if (n.nodeType === 3) {
        (loose ??= { nodes: [] }).nodes.push(n);
        continue;
      }
      if (n.nodeType !== 1 || SKIP.has(n.tagName) || hostChrome(n)) continue;
      if (INLINE.has(n.tagName) && wordsOnly(n) && getComputedStyle(n).display.startsWith('inline')) {
        (loose ??= { nodes: [] }).nodes.push(n);
        continue;
      }
      flush();
      add(n);
    }
    flush();
    return out;
  };

  const islandOf = (el, line) => {
    for (let n = el; n && n !== line; n = n.parentElement) if (n.getAttribute?.('contenteditable') === 'false') return n;
    return null;
  };

  /** A line's words as the app shows them, the marks on them, and where each
   * character lives in the page. */
  const wordsOf = (line) => {
    const lineEl = line.el ?? line.nodes[0]?.parentElement;
    const lcs = getComputedStyle(lineEl);
    const pre = /pre/.test(lcs.whiteSpace);
    const lw = weightOf(lcs);
    const map = [];
    const marks = [];
    let raw = '';
    let space = true;
    let soft = false;
    const visit = (node, mark) => {
      if (node.nodeType === 3) {
        const d = node.data;
        for (let i = 0; i < d.length; i += 1) {
          let ch = d[i];
          soft = false;
          if (!pre && /[ \t\n\r\f]/.test(ch)) {
            if (space) continue;
            ch = ' ';
            soft = true;
          }
          // A browser keeps a typed space visible as a no-break space; it
          // reads as a space.
          if (ch === '\u00a0') ch = ' ';
          space = soft;
          raw += ch;
          map.push([node, i]);
          marks.push(mark);
        }
        return;
      }
      if (node.nodeType !== 1 || SKIP.has(node.tagName) || hostChrome(node)) return;
      if (line.nest && (node.tagName === 'UL' || node.tagName === 'OL')) return;
      if (node.tagName === 'BR') {
        // The break a browser leaves at the end of a line, so an empty line
        // has height, is not a word.
        let tail = true;
        for (let n = node; n && n !== lineEl && tail; n = n.parentNode) {
          for (let s = n.nextSibling; s; s = s.nextSibling) {
            if (s.nodeType === 1 ? !SKIP.has(s.tagName) : s.nodeType === 3 && (pre ? s.data.length : s.data.trim())) {
              tail = false;
              break;
            }
          }
        }
        if (tail) return;
        raw += '\u2028';
        map.push([node, -1]);
        marks.push(mark);
        space = true;
        soft = false;
        return;
      }
      const cs = getComputedStyle(node);
      if (cs.display === 'none') return;
      if (node.tagName === 'IMG' || node.tagName === 'svg' || MEDIA.has(node.tagName)) return;
      let m = mark;
      const tag = node.tagName;
      const add = (c) => { if (!m.f.includes(c)) m = { ...m, f: m.f + c }; };
      if (tag === 'B' || tag === 'STRONG' || weightOf(cs) >= Math.max(600, lw + 200)) add('b');
      if (tag === 'I' || tag === 'EM' || (cs.fontStyle === 'italic' && lcs.fontStyle !== 'italic')) add('i');
      if (tag === 'U' || (tag === 'INS')) add('u');
      if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') add('s');
      if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') add('c');
      if (tag === 'MARK') add('m');
      if (node.getAttribute('contenteditable') === 'false') add('x');
      if (tag === 'A' && node.hasAttribute('href')) m = { ...m, f: m.f.includes('a') ? m.f : m.f + 'a', h: linkFor(node) };
      for (const child of node.childNodes) visit(child, m);
    };
    for (const node of line.el ? line.el.childNodes : line.nodes) visit(node, { f: '', h: null });
    if (!pre && soft && raw.endsWith(' ')) {
      raw = raw.slice(0, -1);
      map.pop();
      marks.pop();
    }
    const sp = [];
    for (let i = 0; i < marks.length; i += 1) {
      const m = marks[i];
      if (!m.f) continue;
      const last = sp[sp.length - 1];
      if (last && last.e === i && last.m === m.f && last.h === (m.h ?? undefined)) last.e = i + 1;
      else sp.push(m.h ? { s: i, e: i + 1, m: m.f, h: m.h } : { s: i, e: i + 1, m: m.f });
    }
    return { raw, map, sp };
  };

  /** What kind of line it is: heading, quote, code, or an item of a list. */
  const kindOf = (line) => {
    const el = line.el;
    const kind = {};
    if (!el) return kind;
    const tag = el.tagName;
    const cs = getComputedStyle(el);
    if (/^H[1-6]$/.test(tag)) kind.h = Number(tag[1]);
    else {
      const size = parseFloat(cs.fontSize) / base;
      const weight = weightOf(cs);
      if (size >= 1.9) kind.h = 1;
      else if (size >= 1.4 && weight >= 500) kind.h = 2;
      else if (size >= 1.12 && weight >= 600) kind.h = 3;
    }
    if (tag === 'BLOCKQUOTE' || el.closest('blockquote')) kind.quote = true;
    if (tag === 'PRE' || serifOf(cs) === 'mono') kind.code = true;
    let list = el.getAttribute('data-list');
    const box = el.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > [data-marble-toggle], :scope > [role=checkbox]');
    if (!list && tag === 'LI') list = box ? 'check' : el.parentElement?.tagName === 'OL' ? 'number' : 'bullet';
    if (list) {
      kind.list = /check|todo|task/.test(list) ? 'check' : /num|order|ol/.test(list) ? 'number' : 'bullet';
      if (kind.list === 'check') {
        kind.done = el.hasAttribute('data-done') || el.getAttribute('aria-checked') === 'true' || el.hasAttribute('data-checked') ||
          (box ? (box.tagName === 'INPUT' ? box.checked : box.hasAttribute('data-marble-toggle') ? toggleState(box) : box.getAttribute('aria-checked') === 'true') : false);
      }
    }
    let indent = Number(el.getAttribute('data-indent')) || 0;
    if (tag === 'LI') for (let p = el.parentElement?.parentElement; p && p.tagName === 'LI'; p = p.parentElement?.parentElement) indent += 1;
    if (indent) kind.in = Math.min(indent, 6);
    if (muted(cs) && !kind.list) kind.muted = true;
    if (cs.textAlign === 'center') kind.center = true;
    return kind;
  };

  const flowNode = (host) => {
    const parts = [];
    const counts = [];
    let i = 0;
    for (const line of linesOf(host)) {
      budget -= 1;
      if (line.island) {
        const n = walk(line.el);
        const nodes = n ? (Array.isArray(n) ? n : [n]) : [];
        // A panel in a note is tidied as a page is: a label set beside its
        // field once, controls in a row as a form.
        if (nodes.length) parts.push({ key: keyOf(line.el), embed: tidy(nodes) });
        counts.length = 0;
        continue;
      }
      const { raw, sp } = wordsOf(line);
      const part = { b: line.el ? keyOf(line.el) : null, i, raw, ...kindOf(line) };
      i += 1;
      if (sp.length) part.sp = sp;
      const depth = part.in ?? 0;
      if (part.list === 'number') {
        counts.length = depth + 1;
        const start = line.el?.tagName === 'LI' && line.el.parentElement?.tagName === 'OL' && !counts[depth] ? (line.el.parentElement.start || 1) - 1 : 0;
        counts[depth] = (counts[depth] ?? start) + 1;
        part.n = counts[depth];
      } else if (!part.list || depth < counts.length - 1) counts.length = part.list ? depth + 1 : 0;
      parts.push(part);
    }
    const node = { k: 'flow', key: keyOf(host), parts };
    const ph = host.getAttribute('data-ph') || host.getAttribute('data-placeholder') || host.getAttribute('aria-placeholder');
    if (ph) node.ph = ph;
    return node;
  };

  // ---- typing, as a browser types

  const pointBefore = ([node, i]) => (i >= 0 ? [node, i] : [node.parentNode, [...node.parentNode.childNodes].indexOf(node)]);
  const pointAfter = ([node, i]) => (i >= 0 ? [node, i + 1] : [node.parentNode, [...node.parentNode.childNodes].indexOf(node) + 1]);
  // A caret never goes inside an island the page keeps untypeable (a tag).
  const outside = (point, lineEl, after) => {
    const island = lineEl && islandOf(point[0].nodeType === 3 ? point[0].parentElement : point[0], lineEl);
    if (!island) return point;
    const at = [...island.parentNode.childNodes].indexOf(island);
    return [island.parentNode, after ? at + 1 : at];
  };

  /** Where offset `o` of a line is in the page. `lean` says which side of a
   * mark boundary the caret takes: 'back' continues the words before it, as
   * typing does; 'on' starts at the character after it. */
  const pointIn = (line, words, o, lean) => {
    const el = line.el ?? line.nodes[0]?.parentElement;
    const { map } = words;
    if (!map.length) {
      if (line.el) {
        const first = line.el.firstChild;
        return first?.nodeType === 3 ? [first, 0] : [line.el, 0];
      }
      const n = line.nodes[0];
      return n.nodeType === 3 ? [n, 0] : [n.parentNode, [...n.parentNode.childNodes].indexOf(n)];
    }
    const at = Math.max(0, Math.min(o, map.length));
    if (at === 0) return outside(pointBefore(map[0]), el, false);
    if (at === map.length || lean === 'back') return outside(pointAfter(map[at - 1]), el, true);
    return outside(pointBefore(map[at]), el, false);
  };

  /** How many of a line's characters come before a point in the page. */
  const offsetOf = (words, node, off) => {
    const at = document.createRange();
    at.setStart(node, off);
    let o = 0;
    for (const entry of words.map) {
      const [n, i] = pointBefore(entry);
      if (at.comparePoint(n, i) < 0) o += 1;
      else break;
    }
    return o;
  };

  const lineElOf = (host, node) => {
    let el = node?.nodeType === 3 ? node.parentElement : node;
    if (!host.contains(el) || el === host) return null;
    while (el && el.parentElement !== host && !(el.tagName === 'LI' && host.contains(el.parentElement))) el = el.parentElement;
    return el;
  };

  const keyEvent = (target, type, key, extra = {}) => {
    const code = key === ' ' ? 'Space' : key.length === 1 ? (/[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : '') : key;
    const event = new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, composed: true, view: window, ...extra });
    target.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  const beforeInput = (host, inputType, data = null) => {
    const event = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true, composed: true });
    host.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  const inputDone = (host, inputType, data = null) => host.dispatchEvent(new InputEvent('input', { inputType, data, bubbles: true, composed: true }));

  const select = (start, end = start) => {
    const range = document.createRange();
    range.setStart(start[0], start[1]);
    range.setEnd(end[0], end[1]);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return range;
  };
  const caretRange = () => {
    const sel = getSelection();
    return sel.rangeCount ? sel.getRangeAt(0) : null;
  };

  const holdOpen = (el) => {
    if (el && el.nodeType === 1 && !el.textContent && !el.querySelector('br,img')) el.append(document.createElement('br'));
  };

  // The browser's own way of putting words at the caret.
  const putWords = (host, words) => {
    let text = words;
    if (words.length === 1 && !keyEvent(host, 'keydown', words)) return;
    if (beforeInput(host, 'insertText', words)) {
      const range = caretRange();
      if (!range) return;
      if (!range.collapsed) range.deleteContents();
      let node = range.startContainer;
      let at = range.startOffset;
      if (node.nodeType !== 3) {
        const before = node.childNodes[at - 1];
        const after = node.childNodes[at];
        if (before?.nodeType === 3) {
          node = before;
          at = before.length;
        } else if (after?.nodeType === 3) {
          node = after;
          at = 0;
        } else {
          const t = document.createTextNode('');
          node.insertBefore(t, after ?? null);
          node = t;
          at = 0;
        }
      }
      // Where spaces collapse, a space typed at the end of a line is kept
      // the way a browser keeps it: as a no-break space.
      if (text.endsWith(' ') && at === node.length && !/pre/.test(getComputedStyle(node.parentElement).whiteSpace)) {
        text = `${text.slice(0, -1)}\u00a0`;
      }
      node.insertData(at, text);
      // A line that had only its placeholder break now has words.
      const line = lineElOf(host, node);
      const br = line?.lastChild;
      if (br?.nodeName === 'BR' && br.previousSibling === node && node.data === text && line.childNodes.length === 2) br.remove();
      select([node, at + text.length]);
      inputDone(host, 'insertText', text);
    }
    if (words.length === 1) keyEvent(host, 'keyup', words);
  };

  const splitLine = (host) => {
    if (keyEvent(host, 'keydown', 'Enter')) {
      if (beforeInput(host, 'insertParagraph')) {
        const range = caretRange();
        if (range) {
          if (!range.collapsed) range.deleteContents();
          const caretAt = [range.startContainer, range.startOffset];
          let line = lineElOf(host, range.startContainer);
          if (!line) {
            // Words loose in the host: give them a line of their own first.
            line = document.createElement('div');
            const loose = linesOf(host).find((l) => l.nodes?.some((n) => n === range.startContainer || n.contains(range.startContainer)));
            if (loose) {
              loose.nodes[0].before(line);
              line.append(...loose.nodes);
            }
          }
          const tail = document.createRange();
          tail.setStart(caretAt[0], caretAt[1]);
          tail.setEnd(line, line.childNodes.length);
          const moved = tail.extractContents();
          const next = line.cloneNode(false);
          next.removeAttribute('data-marble-id');
          next.removeAttribute('id');
          if (next.getAttribute('data-list') === 'check') next.removeAttribute('data-done');
          next.append(moved);
          line.after(next);
          holdOpen(line);
          holdOpen(next);
          select([next, 0]);
          inputDone(host, 'insertParagraph');
        }
      }
    }
    keyEvent(host, 'keyup', 'Enter');
  };

  const removeRange = (host, start, end, inputType) => {
    select(start, end);
    if (!beforeInput(host, inputType)) return;
    const range = caretRange();
    const a = lineElOf(host, range.startContainer);
    const b = lineElOf(host, range.endContainer);
    range.deleteContents();
    if (a && b && a !== b && b.isConnected) {
      // Joining two lines: the second's words go on the end of the first.
      const last = a.lastChild;
      if (last?.nodeName === 'BR') last.remove();
      const keep = document.createRange();
      keep.selectNodeContents(a);
      keep.collapse(false);
      while (b.firstChild) a.append(b.firstChild);
      b.remove();
      select([keep.startContainer, keep.startOffset]);
    }
    if (a) holdOpen(a);
    inputDone(host, inputType);
  };

  const find = (lines, ref) => {
    if (!ref) return null;
    if (ref.k) {
      const el = elementOf(ref.k);
      const hit = el && lines.find((l) => l.el === el);
      if (hit) return hit;
    }
    return Number.isInteger(ref.i) ? lines[ref.i] ?? null : null;
  };

  /** One keystroke, or a paste, or an autocorrection: the words between
   * `a` and `b` ({ k: line key, i: line index, o: offset }) become `text`.
   * `key: 'Backspace'` marks a delete key with nothing selected. */
  const writeIn = (host, edit) => {
    const lines = linesOf(host).filter((l) => !l.island);
    const A = find(lines, edit.a);
    const B = find(lines, edit.b);
    if (!A || !B) return false;
    if (document.activeElement !== host && !host.contains(document.activeElement)) {
      host.focus({ preventScroll: true });
    }
    const wa = wordsOf(A);
    const wb = A === B ? wa : wordsOf(B);
    const text = String(edit.text ?? '').replace(/\r\n?/g, '\n');

    if (edit.key === 'Backspace') {
      const sel = getSelection();
      const live = edit.caret && sel.rangeCount && sel.isCollapsed && B.el?.contains(sel.anchorNode);
      if (live) {
        // Where the page's caret really is, in the line's own offsets.
        edit.b.o = offsetOf(wb, sel.anchorNode, sel.anchorOffset);
      }
      const caret = pointIn(B, wb, edit.b.o, 'back');
      select(caret);
      if (keyEvent(host, 'keydown', 'Backspace')) {
        if (edit.b.o > 0) removeRange(host, pointIn(B, wb, edit.b.o - 1, 'on'), caret, 'deleteContentBackward');
        else {
          // Joining onto the line before, unless an island (a stamp, a
          // panel) sits between them: that is never deleted by a keystroke.
          const all = linesOf(host);
          const at = all.findIndex((l) => l.el ? l.el === B.el : l === B);
          const before = at > 0 && !all[at - 1].island ? all[at - 1] : null;
          if (before) {
            const wp = wordsOf(before);
            removeRange(host, pointIn(before, wp, wp.raw.length, 'back'), pointIn(B, wb, 0, 'on'), 'deleteContentBackward');
          }
        }
      }
      keyEvent(host, 'keyup', 'Backspace');
      return true;
    }

    // Typing straight on from the last keystroke goes where the page's caret
    // is now: the page may have changed the words behind it (-> became →),
    // and the app only learns that once the page answers.
    const sel = getSelection();
    const live = edit.caret && A === B && edit.a.o === edit.b.o && sel.rangeCount && sel.isCollapsed &&
      (A.el ? A.el.contains(sel.anchorNode) : A.nodes.some((n) => n === sel.anchorNode || n.contains(sel.anchorNode)));
    const start = live ? [sel.anchorNode, sel.anchorOffset] : pointIn(A, wa, edit.a.o, text ? 'back' : 'on');
    const end = live || (A === B && edit.a.o === edit.b.o) ? start : pointIn(B, wb, edit.b.o, 'back');
    const pieces = text.split('\n');
    if (start[0] !== end[0] || start[1] !== end[1]) {
      if (pieces.length === 1 && text) select(start, end);
      else removeRange(host, start, end, text ? 'deleteByCut' : 'deleteContent');
    } else select(start);
    pieces.forEach((piece, n) => {
      if (n > 0) splitLine(host);
      if (piece) putWords(host, piece);
    });
    return true;
  };

  /** A tick on a checklist line, as the person would press it. */
  const tickLine = (el) => {
    const box = el.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > [data-marble-toggle], :scope > [role=checkbox]');
    if (box) return press(box), true;
    const r = el.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const point = { clientX: r.left + Math.max(2, Math.min(pad - 2, 12)), clientY: r.top + Math.min(r.height / 2, 12), button: 0 };
    fire(el, 'pointerdown', { ...point, pointerType: 'touch', isPrimary: true });
    fire(el, 'mousedown', point);
    fire(el, 'pointerup', { ...point, pointerType: 'touch', isPrimary: true });
    fire(el, 'mouseup', point);
    fire(el, 'click', point);
    return true;
  };

  // ------------------------------------------------------------------ figures
  //
  // Some parts of a page say what they mean by where things sit. A Gantt
  // chart's bar starts on Tuesday because its left edge is over Tuesday; a
  // calendar's event is at ten because its top is level with ten; a heatmap's
  // cell is busy because it is dark; a meter is half full because its fill is
  // half as wide as its track. Read in reading order these are soup (a run of
  // day letters, then names, then nothing at all), so they are read by their
  // geometry instead: what the axis is, where each thing sits along it, what
  // it is painted in and what it is called. The app draws the same figure on
  // the same axis, natively, and a hand on a mark goes back to the page's own
  // mark, as the press or the drag a mouse would have made there.
  //
  // Five shapes cover what the drive's pages draw this way:
  //   lanes   rows, each placing marks along one shared axis (a Gantt chart,
  //           a timeline, a video editor's tracks, a project's lanes, a
  //           schedule); placed absolutely, or by grid columns
  //   lanes with axis "y"   the same turned upright: day columns placing
  //           events down an hour scale (a day or a week calendar)
  //   matrix  a grid of small cells, each a colour or a mark (a heatmap, a
  //           habit tracker, a month, a well plate, an hour strip)
  //   meter   a fill in a track (progress, a share, a stat, a budget)
  //   plane   marks placed on two axes at once (a scatter, a 2×2 map)
  //
  // Nothing here knows any page's class names. What it reads is boxes: who
  // is positioned inside whom, which boxes line up, which are painted.

  const r4 = (v) => Math.round(v * 10000) / 10000;

  // A figure keeps its place on screen while the page redraws it: a chart a
  // script draws again after every edit has new elements each time, so its
  // key comes from the nearest part with an id of its own and the path down
  // from there. The app's scroll and pinch on it then survive the edit.
  const figures = new Map();
  const figureKey = (el, kind) => {
    const key = figureKeyOf(el, kind);
    figures.set(key, el);
    return key;
  };
  const figureKeyOf = (el, kind) => {
    if (el.hasAttribute('data-marble-id')) return keyOf(el);
    const path = [];
    let n = el;
    while (n.parentElement && !n.hasAttribute('data-marble-id') && n !== document.body) {
      path.unshift([...n.parentElement.children].indexOf(n));
      n = n.parentElement;
    }
    return n.hasAttribute('data-marble-id') ? `${keyOf(n)}:${kind}:${path.join('.')}` : keyOf(el);
  };
  const styleOf = (el) => {
    const cs = getComputedStyle(el);
    return cs.display === 'none' || cs.visibility === 'hidden' ? null : cs;
  };

  /** What a mark is painted in: its own fill, else its border, else what its
   * ::before or ::after draws (a bracket, a hatching), else its first child. */
  const paintOf = (el, cs = getComputedStyle(el)) => {
    const fill = hexa(cs.backgroundColor);
    if (fill) return { c: fill, by: 'fill', hatch: /gradient/.test(cs.backgroundImage) || undefined };
    if (/gradient/.test(cs.backgroundImage)) {
      const stop = /(rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]{3,8})/i.exec(cs.backgroundImage);
      return { c: hexa(stop?.[1]) || hexa(cs.color), by: 'fill', hatch: /repeating/.test(cs.backgroundImage) || undefined };
    }
    const lw = parseFloat(cs.borderLeftWidth) || 0;
    const tw = parseFloat(cs.borderTopWidth) || 0;
    if (lw >= 1 || tw >= 1) {
      const line = hexa(lw >= tw ? cs.borderLeftColor : cs.borderTopColor);
      if (line) return { c: line, by: 'line', dash: /dash|dot/.test(lw >= tw ? cs.borderLeftStyle : cs.borderTopStyle) || undefined };
    }
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
      const masked = (ps.maskImage && ps.maskImage !== 'none') || (ps.webkitMaskImage && ps.webkitMaskImage !== 'none');
      const p = hexa(ps.backgroundColor) || ((parseFloat(ps.borderTopWidth) || 0) >= 1 ? hexa(ps.borderTopColor) : null) || ((parseFloat(ps.borderLeftWidth) || 0) >= 1 ? hexa(ps.borderLeftColor) : null);
      if (p) return { c: p, by: 'pseudo', hatch: masked || /repeating/.test(ps.backgroundImage) || undefined };
    }
    const first = el.firstElementChild;
    if (first && !SKIP.has(first.tagName)) {
      const fcs = getComputedStyle(first);
      const f = hexa(fcs.backgroundColor);
      if (f && first.offsetWidth >= el.offsetWidth * 0.8) return { c: f, by: 'child' };
    }
    return null;
  };

  const absKids = (el) => {
    const out = [];
    for (const c of el.children) {
      if (SKIP.has(c.tagName) || hostChrome(c)) continue;
      const cs = getComputedStyle(c);
      if ((cs.position === 'absolute' || cs.position === 'fixed') && cs.display !== 'none' && cs.visibility !== 'hidden') out.push(c);
    }
    return out;
  };

  /** Where a box sits inside a track, before any rotation: a milestone's
   * diamond is a turned square, and its turned box is wider than its day. */
  const boxIn = (m, track) => {
    if (m.offsetParent === track) return { x: m.offsetLeft, y: m.offsetTop, w: m.offsetWidth, h: m.offsetHeight };
    const r = m.getBoundingClientRect();
    const t = track.getBoundingClientRect();
    return { x: r.left - t.left - track.clientLeft, y: r.top - t.top - track.clientTop, w: r.width, h: r.height };
  };
  const sizeOf = (track) => ({ W: track.clientWidth || track.getBoundingClientRect().width, H: track.clientHeight || track.getBoundingClientRect().height });

  // Words a mark says out loud, without what a keyboard user is told to do
  // ("Arrow keys move it").
  const sayOf = (el) => {
    const said = (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-tip') || '').replace(/\s+/g, ' ').trim();
    return said.split(/(?<=[.!?])\s+(?=(?:Arrow|Press|Drag|Use|Shift|Alt|Hold|Double|Tab|Enter|Space)\w*\b)/)[0].slice(0, 200);
  };
  const wordsIn = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();

  /** A row's track: the part whose children are placed by position, or a
   * grid whose columns place them. Breadth first, a few levels down; of two
   * candidates the one placing more, then the wider, wins. */
  const trackOf = (row) => {
    let best = null;
    let score = 0;
    const queue = [[row, 0]];
    let seen = 0;
    while (queue.length && seen < 90) {
      const [n, d] = queue.shift();
      seen += 1;
      const cs = getComputedStyle(n);
      if (cs.display === 'none') continue;
      if (cs.position !== 'static') {
        // The track runs the length of the axis; a mark with handles of its
        // own placed inside it is narrower, so the longest box wins.
        const k = absKids(n).length;
        const s = k ? Math.max(n.clientWidth, n.clientHeight) * 1000 + k : 0;
        if (s > score) { best = { el: n, kind: 'abs' }; score = s; }
      }
      if (d < 4) for (const c of n.children) if (!SKIP.has(c.tagName) && !hostChrome(c)) queue.push([c, d + 1]);
    }
    return best;
  };

  // A grid row that places bars by column: a wide first column for the name
  // and many narrow ones after it, with items spanning runs of them.
  const gridTrackOf = (row) => {
    for (const n of [row, ...row.children].slice(0, 6)) {
      const cs = getComputedStyle(n);
      if (!cs.display.includes('grid')) continue;
      const cols = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((v) => v > 0);
      if (cols.length < 6) continue;
      const rest = cols.slice(1);
      const med = [...rest].sort((a, b) => a - b)[Math.floor(rest.length / 2)];
      if (rest.some((c) => Math.abs(c - med) > med * 0.35)) continue;
      const lead = cols[0] >= med * 1.8 ? 1 : 0;
      const r = n.getBoundingClientRect();
      const pad = parseFloat(cs.paddingLeft) || 0;
      const gap = parseFloat(cs.columnGap) || 0;
      const x0 = pad + (lead ? cols[0] + gap : 0);
      const W = cols.slice(lead).reduce((s, c) => s + c, 0) + gap * (cols.length - lead - 1);
      return { el: n, kind: 'grid', lead, x0, W, cols, left: r.left + x0 };
    }
    return null;
  };

  const marksOfGrid = (track) => {
    const out = [];
    const base = track.el.getBoundingClientRect().left + track.x0;
    for (const c of track.el.children) {
      if (SKIP.has(c.tagName) || hostChrome(c)) continue;
      const cs = styleOf(c);
      if (!cs) continue;
      const r = c.getBoundingClientRect();
      if (r.right <= base + 1) continue; // the name's column
      out.push({ el: c, cs, box: { x: r.left - base, y: 0, w: r.width, h: r.height } });
    }
    return out;
  };
  // A handle that stretches its neighbour (a resize cursor, a slider of its
  // own) is a grip on a mark, not a mark.
  const gripOnly = (el, cs) => /(ew|col|e|w|n|s|ns|row)-resize/.test(cs.cursor) || /^(slider|separator)$/.test(el.getAttribute('role') || '');
  const marksOfAbs = (track) => absKids(track.el).map((el) => ({ el, cs: getComputedStyle(el), box: boxIn(el, track.el) })).filter((m) => !gripOnly(m.el, m.cs));

  const rotatedOf = (cs) => (cs.rotate && cs.rotate !== 'none' && !/^0(deg)?$/.test(cs.rotate)) || (cs.transform && cs.transform !== 'none' && !/^matrix\(1, 0, 0, 1/.test(cs.transform));

  /** One placed mark, in fractions of its axis. */
  const markOf = ({ el, cs, box }, size, axis, crossSize) => {
    const [pos, len, along] = axis === 'x' ? [box.x, box.w, size.W] : [box.y, box.h, size.H];
    const cross = axis === 'x' ? box.h : box.w;
    const paint = paintOf(el, cs);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const square = Math.abs(box.w - box.h) <= 2 && box.w <= 26;
    let k = 'bar';
    if (square && rotatedOf(cs)) k = 'ms';
    else if (square && radius >= box.w / 2 - 1) k = 'pt';
    else if (len <= 3 && cross >= crossSize * 0.6) k = 'rule';
    const node = { key: keyOf(el), k, a: r4(pos / along), b: r4((pos + len) / along) };
    if (k === 'ms' || k === 'pt') node.a = node.b = r4((pos + len / 2) / along);
    if (k === 'rule' && /today|\bnow\b|current/i.test(`${el.className} ${[...el.attributes].map((x) => x.name).join(' ')}`)) node.now = true;
    if (paint) {
      node.c = paint.c;
      if (paint.hatch) node.hatch = true;
      if (paint.dash) node.dash = true;
      if (paint.by === 'pseudo' || paint.by === 'line' || cross <= 8) node.slim = true;
      if (k === 'bar' && alphaOf(paint.c) < 0.3 && cross >= crossSize * 0.6) node.k = 'band';
    }
    // Its name is its first line of words; the rest (a time, a count) is
    // said after it.
    const words = wordsIn(el);
    if (words) {
      const lines = [...el.querySelectorAll('*')].filter((x) => textLeaf(x) && plain(x) && styleOf(x) && !x.querySelector('*')).map(plain);
      if (lines.length > 1 && words.startsWith(lines[0])) {
        node.t = lines[0].slice(0, 80);
        node.s = lines.slice(1).join(' · ').slice(0, 80);
      } else node.t = words.slice(0, 80);
    }
    const said = sayOf(el);
    if (said && said !== words) node.tip = said;
    // A fill inside it: how far along it is.
    for (const c of el.children) {
      if (SKIP.has(c.tagName)) continue;
      const ccs = styleOf(c);
      if (!ccs) continue;
      const f = hexa(ccs.backgroundColor);
      const cl = axis === 'x' ? c.offsetWidth : c.offsetHeight;
      if (f && cl > 0 && cl < len - 1 && !/resize/.test(ccs.cursor)) {
        node.p = r4(cl / len);
        node.pc = f;
        break;
      }
    }
    if (interactive(el) || el.tabIndex >= 0) node.press = true;
    if (/grab|move/.test(cs.cursor)) node.move = true;
    if ([...el.children].some((c) => /(ew|col|e|w)-resize/.test(getComputedStyle(c).cursor)) || /(ew|col)-resize/.test(cs.cursor)) node.ends = true;
    return node;
  };

  /** The words that name a row, its tick and its fold, and its buttons, kept
   * apart from its track. Buttons a row hides until it is hovered are its
   * own too: a phone has no hover, so they go in the row's menu. */
  const rowWords = (row, trackEl) => {
    const out = { acts: [], texts: [] };
    const visit = (n, hidden) => {
      if (!hidden && n !== row) {
        const loose = [...n.childNodes].filter((x) => x.nodeType === 3 && x.data.trim()).map((x) => x.data.trim()).join(' ');
        if (loose) {
          const cs = getComputedStyle(n);
          out.texts.push({ el: n, cs, t: loose.replace(/\s+/g, ' '), x: n.getBoundingClientRect().left, size: parseFloat(cs.fontSize) * (weightOf(cs) / 400) });
        }
      }
      for (const c of n.children) {
        if (c === trackEl || SKIP.has(c.tagName) || hostChrome(c)) continue;
        if (/^[⠿⋮☰≡=\s]+$/.test(c.textContent) && !c.querySelector('svg, img')) continue; // a grip to drag the row by
        if (c.contains(trackEl)) { visit(c, hidden); continue; }
        const cs = getComputedStyle(c);
        const gone = hidden || cs.display === 'none' || cs.visibility === 'hidden';
        const role = c.getAttribute('role');
        if (role === 'checkbox' || (c.tagName === 'INPUT' && c.type === 'checkbox') || c.hasAttribute('data-marble-toggle')) {
          if (!gone && !out.check) out.check = { key: keyOf(c), on: c.tagName === 'INPUT' ? c.checked : c.hasAttribute('data-marble-toggle') ? toggleState(c) : c.getAttribute('aria-checked') === 'true', mixed: c.getAttribute('aria-checked') === 'mixed' || undefined };
          continue;
        }
        // A button that holds the row's own words (a name you press to fold
        // or open the row) gives the row its name and its press.
        const holdsName = interactive(c) && !gone && c.children.length >= 1 && plain(c).length > 2 && !textLeaf(c);
        if (interactive(c) && c.hasAttribute('aria-expanded') && !c.hasAttribute('aria-haspopup')) {
          if (!gone) out.fold = { key: keyOf(c), open: c.getAttribute('aria-expanded') === 'true' };
          if (holdsName) visit(c, false);
          continue;
        }
        if (holdsName && c.tagName !== 'A' && cardLike(c)) {
          out.open = keyOf(c);
          visit(c, false);
          continue;
        }
        if (interactive(c) && c.tagName !== 'A' && !(c.tabIndex >= 0 && c.tagName === 'SPAN' && textLeaf(c))) {
          const t = (c.getAttribute('aria-label') || c.getAttribute('title') || plain(c)).trim();
          if (t) out.acts.push({ key: keyOf(c), t: t.slice(0, 80), menu: c.hasAttribute('aria-haspopup') || undefined, hid: gone || undefined });
          continue;
        }
        if (gone) { visit(c, true); continue; }
        if (textLeaf(c) && plain(c)) {
          const r = c.getBoundingClientRect();
          out.texts.push({ el: c, cs, t: plain(c), x: r.left, size: parseFloat(cs.fontSize) * (weightOf(cs) / 400) });
          continue;
        }
        if (c.getAttribute('role') === 'separator') continue;
        visit(c, false);
      }
    };
    visit(row, false);
    // A menu button that only opens what the hidden buttons already offer.
    if (out.acts.some((a) => a.hid)) out.acts = out.acts.filter((a) => !a.menu);
    const name = out.texts.reduce((best, t) => (!best || t.size > best.size * 1.08 ? t : best), null);
    return { ...out, name, rest: out.texts.filter((t) => t !== name).map((t) => t.t) };
  };

  /** A track whose marks are words and no paint: the axis's scale. */
  const scaleOf = (marks, size, axis) => {
    if (marks.length < 3) return null;
    const worded = marks.filter((m) => wordsIn(m.el) && (!hexa(m.cs.backgroundColor) || (axis === 'x' ? m.box.w : m.box.h) <= 3));
    if (worded.length < marks.length * 0.7) return null;
    const lens = worded.map((m) => (axis === 'x' ? m.box.w : m.box.h)).filter((v) => v > 0).sort((a, b) => a - b);
    const small = lens[0] ?? 0;
    const ticks = worded.map((m) => {
      const [pos, len, along] = axis === 'x' ? [m.box.x, m.box.w, size.W] : [m.box.y, m.box.h, size.H];
      const parts = [...m.el.children].filter((c) => styleOf(c) && plain(c)).map(plain);
      const tick = { a: r4(pos / along), b: r4((pos + len) / along), t: parts[0] ?? wordsIn(m.el) };
      if (parts.length > 1) tick.s = parts.slice(1).join(' ');
      if (len > small * 1.6) tick.lv = 0;
      else tick.lv = 1;
      if (m.el.hasAttribute('data-off') || m.el.hasAttribute('data-now') || m.el.getAttribute('aria-current')) tick.on = true;
      return tick;
    });
    if (ticks.every((t) => t.lv === 1)) for (const t of ticks) t.lv = 0;
    return ticks.sort((p, q) => p.a - q.a);
  };

  /** Marks that run the full height of the chart: lines (today, a deadline,
   * the start of each week) and bands (weekends, days off). */
  const backOf = (marks, size, axis, crossSize) => {
    const out = [];
    for (const m of marks) {
      const cross = axis === 'x' ? m.box.h : m.box.w;
      if (cross < crossSize * 0.5) continue;
      const len = axis === 'x' ? m.box.w : m.box.h;
      const along = axis === 'x' ? size.W : size.H;
      const pos = axis === 'x' ? m.box.x : m.box.y;
      const paint = paintOf(m.el, m.cs);
      if (!paint) continue;
      const named = `${m.el.className} ${[...m.el.attributes].map((a) => a.name).join(' ')}`;
      const item = { k: len <= 3 ? 'rule' : 'band', a: r4(pos / along), b: r4((pos + len) / along), c: paint.c };
      if (paint.dash) item.dash = true;
      if (paint.hatch) item.hatch = true;
      if (item.k === 'rule' && /today|\bnow\b|current/i.test(named)) item.now = true;
      else if (item.k === 'rule' && !paint.dash && chromaOf(paint.c) < 0.12) item.grid = true;
      const said = sayOf(m.el) || wordsIn(m.el);
      if (said) item.t = said.slice(0, 120);
      out.push(item);
    }
    // One vivid solid line among quiet ones is where now is.
    if (!out.some((b) => b.now)) {
      const vivid = out.filter((b) => b.k === 'rule' && !b.dash && !b.grid && chromaOf(b.c) >= 0.25);
      if (vivid.length === 1) vivid[0].now = true;
    }
    return out;
  };

  /** The window of the axis the page shows now, when the chart scrolls. */
  const viewOf = (el, trackEl, axis) => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const scrolls = axis === 'x' ? /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 4 : /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 4;
      if (!scrolls) continue;
      const nr = n.getBoundingClientRect();
      const tr = trackEl.getBoundingClientRect();
      const size = sizeOf(trackEl);
      return axis === 'x'
        ? { a: r4(Math.max(0, (nr.left - tr.left) / size.W)), b: r4(Math.min(1, (nr.right - tr.left) / size.W)) }
        : { a: r4(Math.max(0, (nr.top - tr.top) / size.H)), b: r4(Math.min(1, (nr.bottom - tr.top) / size.H)) };
    }
    return undefined;
  };

  const sameish = (a, b, tol = 3) => Math.abs(a - b) <= tol;

  /** Rows that place marks along one shared axis. `rows` are the children
   * of el that look alike; returns a lanes node or null. */
  const lanesOf = (el, rows) => {
    if (rows.length < 3) return null;
    const rects = rows.map((r) => r.getBoundingClientRect());
    // Rows stacked down the page share a horizontal axis; rows set side by
    // side (a week's days) share an upright one.
    let down = 0;
    let across = 0;
    for (let i = 1; i < rects.length; i++) {
      if (rects[i].top >= rects[i - 1].bottom - 2) down += 1;
      else if (rects[i].left >= rects[i - 1].right - 2 && sameish(rects[i].top, rects[i - 1].top, 6)) across += 1;
    }
    const axis = across > down ? 'y' : 'x';
    const found = rows.map((row) => {
      const abs = trackOf(row);
      if (abs && absKids(abs.el).length) return abs;
      return axis === 'x' ? gridTrackOf(row) : null;
    });
    const placed = found.filter(Boolean);
    if (placed.length < 3) return null;
    // The tracks have to line up: the same start and the same length.
    const geo = (t) => {
      if (t.kind === 'grid') return [Math.round(t.left), Math.round(t.W)];
      const r = t.el.getBoundingClientRect();
      return axis === 'x' ? [Math.round(r.left + t.el.clientLeft), Math.round(t.el.clientWidth || r.width)] : [Math.round(r.top + t.el.clientTop), Math.round(t.el.clientHeight || r.height)];
    };
    const groups = [];
    for (const t of placed) {
      const [s, l] = geo(t);
      const g = groups.find((x) => sameish(x.s, s) && sameish(x.l, l));
      if (g) g.n += 1;
      else groups.push({ s, l, n: 1 });
    }
    groups.sort((p, q) => q.n - p.n);
    const lead = groups[0];
    if (!lead || lead.n < 3 || lead.n < placed.length * 0.5 || lead.l < 60) return null;
    // A track is long and thin along its axis. A box nearly as tall as it
    // is wide placing things all over (a slide's thumbnail) is a picture.
    const thin = placed.filter((t) => {
      if (t.kind === 'grid') return true;
      const w = t.el.clientWidth || 1;
      const h = t.el.clientHeight || 1;
      return axis === 'x' ? w >= h * 2.5 : h >= w * 2.5;
    }).length;
    if (thin < placed.length * 0.6) return null;
    const aligned = (t) => t && sameish(geo(t)[0], lead.s) && sameish(geo(t)[1], lead.l);

    const crossOf = (r) => (axis === 'x' ? r.height : r.width);
    const elRect = el.getBoundingClientRect();
    const crossAll = axis === 'x' ? elRect.height : elRect.width;
    const out = { k: 'lanes', key: figureKey(el, 'lanes'), axis, len: lead.l, lanes: [], back: [] };
    let scale = null;
    const rowSigs = new Set(rows.filter((row, i) => aligned(found[i])).map(signature));
    const outsideBefore = [];
    const outsideAfter = [];
    const allStarts = new Set();
    let marksSeen = 0;
    let wideMarks = 0;
    rows.forEach((row, i) => {
      const t = found[i];
      const rr = rects[i];
      if (t && aligned(t)) {
        const size = t.kind === 'grid' ? { W: t.W, H: rr.height } : sizeOf(t.el);
        if (axis === 'x' && t.kind === 'grid') size.W = lead.l;
        const raw = t.kind === 'grid' ? marksOfGrid(t) : marksOfAbs(t);
        if (!scale && i <= 1) {
          const ticks = scaleOf(raw, size, axis);
          if (ticks) {
            scale = ticks;
            out.ht = rowWords(row, t.el).name?.t;
            out.trackEl = t.el;
            return;
          }
        }
        // A layer with no words of its own, laid over every row: its marks
        // are the chart's lines and bands.
        const words = rowWords(row, t.el);
        if (!words.name && !words.check && crossOf(rr) >= crossAll * 0.5) {
          out.back.push(...backOf(raw, size, axis, crossOf(t.el.getBoundingClientRect())));
          return;
        }
        if (!out.trackEl) out.trackEl = t.el;
        // A row of nothing but numbers (the days under the months) is the
        // scale said again, not something placed on it.
        if (words.rest.length >= 8 && words.rest.every((w) => /^[\d\s]{1,5}$/.test(w))) { scale ??= scaleOf(raw, size, axis); return; }
        const crossSize = crossOf(t.kind === 'grid' ? rr : t.el.getBoundingClientRect());
        const marks = raw.map((m) => markOf(m, size, axis, crossSize)).filter((m) => m.b >= -0.01 && m.a <= 1.01);
        for (const m of marks) {
          if (m.k === 'bar' || m.k === 'ms' || m.k === 'pt') {
            allStarts.add(Math.round(m.a * 200));
            marksSeen += 1;
            if (m.b - m.a > 0.6) wideMarks += 1;
          }
        }
        out.lanes.push(laneRow(row, words, marks.filter((m) => m.k !== 'rule'), marks.filter((m) => m.k === 'rule')));
        return;
      }
      // A row with no track (a note between them, a row still empty) keeps
      // its place, by its words, when it is one of the rows; anything else
      // beside them (a toolbar, a caption) is read on its own.
      if (!rowSigs.has(signature(row))) {
        (out.lanes.length ? outsideAfter : outsideBefore).push(row);
        return;
      }
      const words = rowWords(row, null);
      if (words.name) out.lanes.push(laneRow(row, words, [], []));
    });
    // Marks that all sit in one place are a badge on each card, not a chart.
    if (marksSeen < 2 || allStarts.size < 3 || wideMarks > marksSeen * 0.5) return null;
    if (out.lanes.filter((r) => r.marks?.length).length < 2) return null;
    if (!meaningful(out.lanes.flatMap((r) => r.marks ?? []), Boolean(scale), placed.some((t) => t.kind === 'abs' && t.el.querySelector(':scope > [role="slider"]')))) return null;

    // Layers beside the rows rather than among them: lines and bands drawn
    // over the whole chart, and a scale set above it.
    const crossSpan = axis === 'x' ? elRect.height : elRect.width;
    const extra = [...el.children].filter((c) => (!rows.includes(c) || outsideBefore.includes(c) || outsideAfter.includes(c)) && !SKIP.has(c.tagName) && !hostChrome(c));
    for (const c of extra) {
      const t = trackOf(c);
      const host = t?.el ?? (absKids(c).length ? c : null);
      if (!host) continue;
      const r = host.getBoundingClientRect();
      const [s, l] = axis === 'x' ? [r.left + host.clientLeft, host.clientWidth || r.width] : [r.top + host.clientTop, host.clientHeight || r.height];
      if (!sameish(s, lead.s, 4) || !sameish(l, lead.l, 4)) continue;
      const size = sizeOf(host);
      const raw = marksOfAbs({ el: host });
      const ticks = !scale && scaleOf(raw, size, axis);
      const back = ticks ? [] : backOf(raw, size, axis, Math.max(crossSpan * 0.5, axis === 'x' ? r.height : r.width));
      if (ticks) scale = ticks;
      out.back.push(...back);
      if (ticks || back.length) for (const list of [outsideBefore, outsideAfter]) if (list.includes(c)) list.splice(list.indexOf(c), 1);
    }
    if (!scale) {
      // A scale set just outside the chart: the sibling before it.
      for (const sib of [el.previousElementSibling, el.parentElement?.previousElementSibling]) {
        if (!sib || scale) continue;
        const t = trackOf(sib);
        if (!t) continue;
        const r = t.el.getBoundingClientRect();
        const [s, l] = axis === 'x' ? [r.left + t.el.clientLeft, t.el.clientWidth] : [r.top + t.el.clientTop, t.el.clientHeight];
        if (sameish(s, lead.s, 4) && sameish(l, lead.l, 4)) scale = scaleOf(marksOfAbs(t), sizeOf(t.el), axis);
      }
    }
    if (scale) out.ticks = scale;
    // The step a hand snaps to: the scale's finest division.
    const fine = (scale ?? []).filter((t) => t.lv === 1);
    const steps = (fine.length >= 3 ? fine : scale ?? []).map((t) => t.b - t.a).filter((v) => v > 0).sort((a, b) => a - b);
    if (steps.length >= 3) out.snap = r4(steps[Math.floor(steps.length / 2)]);
    // Depth by how far in a row's name starts, where the page says nothing.
    const xs = [...new Set(out.lanes.filter((r) => !r.g && r._x !== undefined && r.depth === undefined).map((r) => Math.round(r._x)))].sort((a, b) => a - b);
    const levels = [];
    for (const x of xs) if (!levels.length || x - levels[levels.length - 1] > 4) levels.push(x);
    for (const r of out.lanes) {
      if (r.depth === undefined && r._x !== undefined && !r.g && levels.length > 1) {
        const d = levels.findIndex((x, i) => r._x < (levels[i + 1] ?? Infinity) - 2);
        if (d > 0) r.depth = Math.min(d, 6);
      }
      delete r._x;
    }
    // A row with no id of its own is known by its name (and which of that
    // name it is), so it keeps its place while the page redraws the chart.
    const named = new Map();
    for (const r of out.lanes) {
      if (r.id || !r.t) continue;
      const n = (named.get(r.t) ?? 0) + 1;
      named.set(r.t, n);
      r.id = `@${r.t}${n > 1 ? `#${n}` : ''}`;
    }
    const nowRule = out.back.find((b) => b.now);
    if (nowRule) out.now = nowRule.a;
    else if (axis === 'x') {
      const rowNow = out.lanes.find((r) => r.now !== undefined);
      if (rowNow) out.now = rowNow.now;
    }
    if (out.trackEl) {
      const view = viewOf(el, out.trackEl, axis);
      if (view) out.view = view;
    }
    delete out.trackEl;
    if (!out.back.length) delete out.back;
    return { node: out, before: outsideBefore, after: outsideAfter };
  };

  /** Marks that tell something: a scale to read them against, words of
   * their own, or colours that differ. A row of grips over a plain band is
   * a range control, read as its controls. */
  const meaningful = (marks, scaled, sliders) => {
    const placed = marks.filter((m) => m.k === 'bar' || m.k === 'ms' || m.k === 'pt');
    if (scaled) return true;
    const said = placed.filter((m) => m.t || m.tip).length;
    if (said >= placed.length * 0.3) return true;
    if (sliders) return false;
    return new Set(placed.map((m) => m.c ?? '')).size >= 2 || placed.length >= 6;
  };

  const laneRow = (row, words, marks, rules) => {
    const r = { key: keyOf(row) };
    const id = row.getAttribute('data-marble-id') || row.getAttribute('data-for') || row.getAttribute('data-id') || row.getAttribute('data-key');
    if (id) r.id = id;
    if (words.name) r.t = words.name.t.slice(0, 160);
    if (words.rest.length) r.s = words.rest.join(' · ').slice(0, 120);
    if (words.check) r.check = words.check;
    if (words.fold) r.fold = words.fold;
    if (words.open) r.open = words.open;
    if (words.acts.length) r.acts = words.acts.slice(0, 8);
    const level = Number(row.getAttribute('aria-level') || row.getAttribute('data-depth') || getComputedStyle(row).getPropertyValue('--depth')) || 0;
    if (row.hasAttribute('aria-level') || row.hasAttribute('data-depth') || getComputedStyle(row).getPropertyValue('--depth').trim()) r.depth = Math.max(0, Math.min(6, level - (row.hasAttribute('aria-level') ? 1 : 0)));
    const first = words.check?.key ? elementOf(words.check.key) : words.name?.el;
    if (first) r._x = first.getBoundingClientRect().left - row.getBoundingClientRect().left;
    if (marks.length) r.marks = marks.slice(0, 60);
    if (rules.length) r.rules = rules;
    const now = rules.find((m) => m.now);
    if (now) r.now = now.a;
    // A row that places nothing but a faint span over its days, and is set
    // apart (bold words, its own ground), heads the rows under it.
    const placesNothing = !marks.some((m) => m.k === 'bar' || m.k === 'ms' || m.k === 'pt');
    const cs = getComputedStyle(row);
    const ground = hex(cs.backgroundColor) && cs.backgroundColor !== getComputedStyle(row.parentElement).backgroundColor;
    if (placesNothing && words.name && (weightOf(words.name.cs) >= 600 || ground)) r.g = true;
    if (words.check?.on) r.done = true;
    return r;
  };

  // ---- one track on its own

  /** A single track placing marks along its length (a strip of dots, a
   * clip timeline, a range with zones), with its scale beside it when there
   * is one: lanes of one row. */
  const stripOf = (el, cs) => {
    if (cs.position === 'static') return null;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.width < r.height * 1.6) return null;
    const raw = marksOfAbs({ el });
    if (raw.length < 3) return null;
    const size = sizeOf(el);
    const starts = new Set(raw.map((m) => Math.round(m.box.x / 4)));
    const tops = new Set(raw.map((m) => Math.round(m.box.y / 4)));
    if (starts.size < 3 || tops.size > Math.max(3, raw.length * 0.6)) return null;
    if (raw.some((m) => m.box.w * m.box.h > size.W * size.H * 0.5)) return null;
    // Words on their own, laid out along it, are a scale rather than data.
    if (scaleOf(raw, size, 'x')) return null;
    const marks = raw.map((m) => markOf(m, size, 'x', size.H));
    const data = marks.filter((m) => m.k !== 'rule');
    if (data.length < 2) return null;
    const scaleBeside = [el.previousElementSibling, el.nextElementSibling].some((s) => s && absKids(s).length >= 2 && scaleOf(marksOfAbs({ el: s }), sizeOf(s), 'x'));
    if (!meaningful(data, scaleBeside, Boolean(el.querySelector(':scope > [role="slider"]')))) return null;
    // Dots piled over one another count something: how high they pile is the
    // figure, and one line of marks would lose it.
    const points = raw.filter((m) => m.box.w <= 20 && m.box.h <= 20 && m.box.h < size.H * 0.6 && paintOf(m.el));
    if (points.some((m, i) => points.some((o, j) => j > i && Math.abs(o.box.x - m.box.x) < 3 && Math.abs(o.box.y - m.box.y) > 4))) return pictured(el);
    const node = { k: 'lanes', key: figureKey(el, 'strip'), axis: 'x', len: Math.round(size.W), strip: true, lanes: [{ key: `${figureKey(el, 'strip')}:r`, marks: data.slice(0, 120) }] };
    const rules = marks.filter((m) => m.k === 'rule').map((m) => ({ k: 'rule', a: m.a, b: m.b, c: m.c, t: m.tip || m.t, dash: m.dash }));
    if (rules.length) node.back = rules;
    const label = sayOf(el);
    if (label) node.t = label;
    for (const sib of [el.previousElementSibling, el.nextElementSibling]) {
      if (!sib || node.ticks || SKIP.has(sib.tagName)) continue;
      const host = absKids(sib).length >= 2 ? sib : null;
      if (!host) continue;
      const sr = host.getBoundingClientRect();
      if (!sameish(sr.left + host.clientLeft, r.left + el.clientLeft, 4) || !sameish(host.clientWidth, el.clientWidth, 4)) continue;
      const ticks = scaleOf(marksOfAbs({ el: host }), sizeOf(host), 'x');
      if (ticks) {
        node.ticks = ticks;
        taken.add(host);
      }
    }
    budget -= data.length;
    return node;
  };

  // ---- a Gantt chart laid out as one grid

  /** One grid holding the whole chart: names down a wide first column, a
   * row of headings across the narrow ones, and bars spanning runs of
   * columns in the rows under them. */
  const gridLanesOf = (el, cs, children) => {
    if (!cs.display.includes('grid')) return null;
    const cols = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((v) => v > 0);
    if (cols.length < 6) return null;
    const rest = cols.slice(1);
    const med = [...rest].sort((a, b) => a - b)[Math.floor(rest.length / 2)];
    if (cols[0] < med * 1.8 || rest.some((c) => Math.abs(c - med) > med * 0.35)) return null;
    const er = el.getBoundingClientRect();
    const gap = parseFloat(cs.columnGap) || 0;
    const x0 = er.left + el.clientLeft + (parseFloat(cs.paddingLeft) || 0) + cols[0] + gap;
    const W = rest.reduce((s, c) => s + c, 0) + gap * (rest.length - 1);
    const items = children.flatMap((c) => (getComputedStyle(c).display === 'contents' ? [...c.children] : [c])).filter((c) => !SKIP.has(c.tagName) && styleOf(c));
    const flow = items.filter((c) => !/^(absolute|fixed)$/.test(getComputedStyle(c).position));
    const lines = [];
    for (const c of flow) {
      const r = c.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const mid = r.top + r.height / 2;
      let line = lines.find((l) => mid >= l.top - 2 && mid <= l.bottom + 2);
      if (!line) lines.push((line = { top: r.top, bottom: r.bottom, items: [] }));
      line.top = Math.min(line.top, r.top);
      line.bottom = Math.max(line.bottom, r.bottom);
      line.items.push({ el: c, r, cs: getComputedStyle(c) });
    }
    lines.sort((a, b) => a.top - b.top);
    if (lines.length < 3) return null;
    const inLabel = (it) => it.r.right <= x0 + 2;
    const asMark = (it) => ({ el: it.el, cs: it.cs, box: { x: it.r.left - x0, y: 0, w: it.r.width, h: it.r.height } });
    const size = { W, H: er.height };
    const node = { k: 'lanes', key: figureKey(el, 'lanes'), axis: 'x', len: Math.round(W), lanes: [] };
    let first = 0;
    const head = lines[0].items.filter((it) => !inLabel(it));
    if (head.length >= 3 && head.every((it) => plain(it.el) && !hexa(it.cs.backgroundColor))) {
      node.ticks = scaleOf(head.map(asMark), size, 'x');
      const name = lines[0].items.find(inLabel);
      if (name) node.ht = plain(name.el);
      first = 1;
    }
    let placed = 0;
    for (const line of lines.slice(first)) {
      const label = line.items.filter(inLabel);
      const marks = line.items.filter((it) => !inLabel(it) && (paintOf(it.el, it.cs) || plain(it.el)));
      const words = label.length ? rowWords(label[0].el.parentElement === el ? label[0].el : label[0].el, null) : null;
      const nameEl = label[0]?.el;
      const row = { key: nameEl ? keyOf(nameEl) : `${keyOf(el)}:${node.lanes.length}` };
      if (nameEl) {
        const leaf = textLeaf(nameEl) ? nameEl : [...nameEl.querySelectorAll('*')].find((x) => textLeaf(x) && plain(x) && styleOf(x));
        const loose = [...nameEl.childNodes].filter((x) => x.nodeType === 3 && x.data.trim()).map((x) => x.data.trim()).join(' ');
        row.t = (loose || (leaf ? plain(leaf) : plain(nameEl))).slice(0, 160);
        const hiddenWords = [...nameEl.children].filter((x) => !styleOf(x)).map((x) => (x.textContent || '').trim()).filter(Boolean);
        if (words?.rest?.length) row.s = words.rest.join(' · ').slice(0, 120);
        else if (hiddenWords.length) row.s = hiddenWords.join(' · ').slice(0, 120);
        if (words?.check) row.check = words.check;
      }
      const ms = marks.map((it) => markOf(asMark(it), size, 'x', line.bottom - line.top));
      if (ms.length) row.marks = ms;
      placed += ms.filter((m) => m.k !== 'band').length;
      if (row.t || ms.length) node.lanes.push(row);
      budget -= 1;
    }
    if (placed < 2 || node.lanes.length < 2) return null;
    // Lines laid over the grid: now, a deadline.
    const over = items.filter((c) => /^(absolute|fixed)$/.test(getComputedStyle(c).position)).map((c) => {
      const r = c.getBoundingClientRect();
      return { el: c, cs: getComputedStyle(c), box: { x: r.left - x0, y: r.top - er.top, w: r.width, h: r.height } };
    });
    const back = backOf(over, size, 'x', er.height);
    if (back.length) {
      node.back = back;
      const now = back.find((b) => b.now);
      if (now) node.now = now.a;
    }
    const steps = (node.ticks ?? []).map((tk) => tk.b - tk.a).filter((v) => v > 0).sort((a, b) => a - b);
    if (steps.length >= 3) node.snap = r4(steps[Math.floor(steps.length / 2)]);
    return node;
  };

  // ---- a grid of cells

  /** Small boxes in rows and columns, each a colour, a tick or a few
   * letters: a heatmap, a habit grid, a month, a well plate. */
  const matrixOf = (el, children) => {
    if (children.length < 12) return null;
    const boxes = children.map((c) => ({ c, r: c.getBoundingClientRect(), t: plain(c) }));
    let cells = boxes.filter((b) => b.r.width >= 4 && b.r.height >= 4 && b.r.width <= 72 && b.r.height <= 72 && b.t.length <= 3 && !b.c.querySelector('img, video, canvas, select, textarea'));
    if (cells.length < 10 || cells.length < children.length * 0.6) return null;
    const ws = cells.map((b) => b.r.width).sort((a, b) => a - b);
    const med = ws[Math.floor(ws.length / 2)];
    cells = cells.filter((b) => Math.abs(b.r.width - med) <= med * 0.4);
    if (cells.length < 10) return null;
    // A grid of cells means something only if they differ: in colour, in
    // words, or in being pressed.
    const paints = new Set(cells.map((b) => paintOf(b.c)?.c ?? '-'));
    const texts = new Set(cells.map((b) => b.t));
    if (paints.size < 2 && texts.size < 3) return null;
    // Cells that are names ("Shadow Ball 80") are things to read and press,
    // not marks in a grid.
    if (cells.filter((b) => /\p{L}{4,}/u.test(b.t ?? '')).length >= cells.length * 0.5) return null;
    const rowsAt = [];
    for (const b of cells) {
      const y = b.r.top + b.r.height / 2;
      let row = rowsAt.find((r) => Math.abs(r.y - y) <= Math.max(3, b.r.height * 0.3));
      if (!row) rowsAt.push((row = { y, cells: [] }));
      row.cells.push(b);
    }
    const colsAt = [];
    for (const b of cells) {
      const x = b.r.left + b.r.width / 2;
      if (!colsAt.some((v) => Math.abs(v - x) <= Math.max(3, b.r.width * 0.3))) colsAt.push(x);
    }
    colsAt.sort((a, b) => a - b);
    rowsAt.sort((a, b) => a.y - b.y);
    // A first row with no paint over rows that have it is the columns'
    // names (months over weeks), not cells.
    const painted = (b) => Boolean(paintOf(b.c));
    const headRows = [];
    while (rowsAt.length > 1 && !rowsAt[0].cells.some(painted) && rowsAt.slice(1).some((r) => r.cells.some(painted))) {
      headRows.push(rowsAt.shift());
    }
    for (const r of rowsAt) r.cells = r.cells.filter((b) => b.t || painted(b) || interactive(b.c));
    cells = rowsAt.flatMap((r) => r.cells);
    if (cells.length < 8) return null;
    if (colsAt.length < 3 || (rowsAt.length < 2 && colsAt.length < 7)) return null;
    const colOf = (x) => colsAt.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(colsAt[best] - x) ? i : best), 0);
    const top = Math.min(...cells.map((b) => b.r.top));
    const left = Math.min(...cells.map((b) => b.r.left));
    const labels = [...boxes.filter((b) => !cells.includes(b) && b.t && b.t.length <= 40 && !headRows.some((r) => r.cells.includes(b))), ...headRows.flatMap((r) => r.cells.filter((b) => b.t))];
    const cols = colsAt.map(() => '');
    const node = { k: 'matrix', key: figureKey(el, 'matrix'), cell: Math.round(med), grid: [] };
    for (const l of labels) {
      if (l.r.bottom <= top + 2) cols[colOf(l.r.left + Math.min(l.r.width, med) / 2)] ||= l.t;
    }
    for (const row of rowsAt) {
      const label = labels.find((l) => l.r.right <= left + 2 && Math.abs(l.r.top + l.r.height / 2 - row.y) <= Math.max(6, med * 0.6));
      const out = { cells: [] };
      if (label) out.t = label.t;
      for (const b of row.cells.sort((p, q) => p.r.left - q.r.left)) {
        budget -= 1;
        const cs = getComputedStyle(b.c);
        const cell = { i: colOf(b.r.left + b.r.width / 2), key: keyOf(b.c) };
        const paint = paintOf(b.c, cs);
        if (paint) cell.c = paint.c;
        if (b.t) cell.t = b.t;
        const tip = sayOf(b.c);
        if (tip && tip !== b.t) cell.tip = tip;
        if (b.c.getAttribute('aria-pressed') === 'true' || b.c.getAttribute('aria-checked') === 'true' || b.c.getAttribute('aria-selected') === 'true' || (b.c.hasAttribute('data-marble-toggle') && toggleState(b.c))) cell.on = true;
        if (interactive(b.c) || cs.cursor === 'pointer') cell.press = true;
        if (parseFloat(cs.borderTopLeftRadius) >= b.r.width / 2 - 1) cell.round = true;
        out.cells.push(cell);
      }
      node.grid.push(out);
    }
    if (cols.some(Boolean)) node.cols = cols;
    node.n = colsAt.length;
    return node;
  };

  // ---- a fill in a track

  const meterOf = (el, cs) => {
    const tag = el.tagName;
    const label = () => labelFor(el) || el.getAttribute('aria-label') || el.getAttribute('title') || '';
    if (tag === 'PROGRESS') return { k: 'meter', key: keyOf(el), v: el.max ? r4(el.value / el.max) : 0, t: label(), tint: hex(cs.accentColor) || undefined };
    if (tag === 'METER') return { k: 'meter', key: keyOf(el), v: r4((el.value - el.min) / Math.max(1e-9, el.max - el.min)), t: label() };
    const role = el.getAttribute('role');
    if ((role === 'progressbar' || role === 'meter') && el.hasAttribute('aria-valuenow')) {
      const now = Number(el.getAttribute('aria-valuenow'));
      const min = Number(el.getAttribute('aria-valuemin') ?? 0);
      const max = Number(el.getAttribute('aria-valuemax') ?? 100);
      return { k: 'meter', key: keyOf(el), v: r4((now - min) / Math.max(1e-9, max - min)), t: label(), val: el.getAttribute('aria-valuetext') || undefined };
    }
    // A track holding one fill: the fill's share of the track is the value.
    const r = el.getBoundingClientRect();
    if (r.height < 2 || r.height > 28 || r.width < 36 || r.width < r.height * 3) return null;
    if (plain(el) || interactive(el)) return null;
    const kids = [...el.children].filter((c) => !SKIP.has(c.tagName) && styleOf(c));
    if (kids.length < 1 || kids.length > 2) return null;
    const track = paintOf(el, cs);
    if (!track) return null;
    const fill = kids.find((c) => hexa(getComputedStyle(c).backgroundColor) || paintOf(c));
    if (!fill) return null;
    const fr = fill.getBoundingClientRect();
    const fp = paintOf(fill);
    if (!fp || fp.c === track.c || fr.height < r.height * 0.4) return null;
    if (fr.width >= fr.height * 0.8 && fr.width <= fr.height * 1.25 && parseFloat(getComputedStyle(fill).borderTopLeftRadius) >= fr.height / 2 - 1 && fr.width < r.width * 0.3) return null; // a switch's knob
    const fromLeft = sameish(fr.left, r.left + el.clientLeft, 3);
    const fromRight = sameish(fr.right, r.right - el.clientLeft, 3);
    const node = { k: 'meter', key: keyOf(el), v: r4(Math.max(0, Math.min(1, fr.width / (el.clientWidth || r.width)))), tint: fp.c, track: track.c };
    if (!fromLeft && !fromRight) {
      // Set off from a middle line (a change up or down): where it starts too.
      node.a = r4((fr.left - r.left) / r.width);
    } else if (fromRight && !fromLeft) node.a = r4(1 - node.v);
    const said = sayOf(el) || sayOf(fill);
    if (said) node.t = said;
    return node;
  };

  // ---- marks on two axes

  /** Marks placed in both directions inside one box: a scatter, a 2×2. */
  const planeOf = (el, cs) => {
    if (cs.position === 'static') return null;
    const kids = absKids(el);
    if (kids.length < 4) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 160 || r.height < 120) return null;
    const size = sizeOf(el);
    // Where each part shows, after any translate that centres it.
    const pr = el.getBoundingClientRect();
    const boxes = kids.map((k) => {
      const r = k.getBoundingClientRect();
      return { el: k, cs: getComputedStyle(k), box: { x: r.left - pr.left - el.clientLeft, y: r.top - pr.top - el.clientTop, w: r.width, h: r.height } };
    });
    // Words placed at the edges are the axes' names; boxes as big as a
    // quarter of the plane are its regions; the rest are its marks.
    const marks = [];
    const labels = [];
    const regions = [];
    for (const b of boxes) {
      const { x, y, w, h } = b.box;
      // A part holding a page of its own (a frame on a board, the board's
      // world) makes this a canvas, not a figure.
      if (b.el.getElementsByTagName('*').length > 14 || interactive(b.el) && b.el.children.length > 2) return null;
      if (w >= size.W * 0.35 && h >= size.H * 0.35) { regions.push(b); continue; }
      if (w * h > size.W * size.H * 0.08) return null; // cards on a board, not marks
      const words = wordsIn(b.el);
      const edge = x <= 14 || y <= 14 || x + w >= size.W - 14 || y + h >= size.H - 14;
      if (words && edge && !paintOf(b.el, b.cs)) labels.push(b);
      else marks.push(b);
    }
    if (marks.length < 4) return null;
    const xs = new Set(marks.map((m) => Math.round(m.box.x / 6)));
    const ys = new Set(marks.map((m) => Math.round(m.box.y / 6)));
    if (xs.size < 3 || ys.size < 3) return null;
    // A board of free cards or sticky notes is a canvas, not a figure.
    const bigWords = marks.filter((m) => wordsIn(m.el).length > 60).length;
    if (bigWords > marks.length * 0.3) return null;
    // Boxes that say two things each (a name over a note) are a diagram: run
    // together into one small label they stop saying either.
    if (marks.filter((m) => [...m.el.children].some((c) => plain(c)) && !sayOf(m.el)).length >= marks.length * 0.5) return pictured(el);
    const node = { k: 'plane', key: figureKey(el, 'plane'), ar: r4(size.W / Math.max(1, size.H)), marks: [], labels: [] };
    for (const m of marks.slice(0, 300)) {
      budget -= 1;
      const { x, y, w, h } = m.box;
      const p = paintOf(m.el, m.cs);
      const mark = { key: keyOf(m.el), x: r4((x + w / 2) / size.W), y: r4((y + h / 2) / size.H), w: r4(w / size.W), h: r4(h / size.H) };
      if (p) mark.c = p.c;
      const words = wordsIn(m.el);
      if (words) mark.t = words.slice(0, 60);
      const tip = sayOf(m.el);
      if (tip && tip !== words) mark.tip = tip;
      if (parseFloat(m.cs.borderTopLeftRadius) >= Math.min(w, h) / 2 - 1) mark.round = true;
      if (interactive(m.el) || m.cs.cursor === 'pointer') mark.press = true;
      node.marks.push(mark);
    }
    for (const l of labels) {
      const { x, y, w, h } = l.box;
      node.labels.push({ t: wordsIn(l.el).slice(0, 60), x: r4((x + w / 2) / size.W), y: r4((y + h / 2) / size.H) });
    }
    for (const g of regions) {
      const { x, y, w, h } = g.box;
      const p = paintOf(g.el, g.cs);
      (node.regions ??= []).push({ x: r4(x / size.W), y: r4(y / size.H), w: r4(w / size.W), h: r4(h / size.H), c: p?.c, t: wordsIn(g.el).slice(0, 60) || undefined });
    }
    if (!node.labels.length) delete node.labels;
    return node;
  };

  // ---- a hand on a mark, from the app

  /** A drag replayed on the page's own mark: pressed where a mouse would
   * press it (its middle, or one end), carried by a share of its track, and
   * let go. The page's own drag code moves it and files the change. */
  const dragMark = (el, value) => {
    const v = value || {};
    const track = el.offsetParent || el.parentElement;
    const tr = track.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const axis = v.axis === 'y' ? 'y' : 'x';
    let grip = el;
    let x = r.left + r.width / 2;
    let y = r.top + r.height / 2;
    if (v.edge === 'start' || v.edge === 'end') {
      const handles = [...el.children].filter((c) => /resize/.test(getComputedStyle(c).cursor));
      const pick = handles.sort((p, q) => p.getBoundingClientRect().left - q.getBoundingClientRect().left)[v.edge === 'start' ? 0 : handles.length - 1];
      if (pick) {
        grip = pick;
        const hr = pick.getBoundingClientRect();
        x = hr.left + hr.width / 2;
        y = hr.top + hr.height / 2;
      } else if (axis === 'x') x = v.edge === 'start' ? r.left + 2 : r.right - 2;
      else y = v.edge === 'start' ? r.top + 2 : r.bottom - 2;
    }
    const dx = axis === 'x' ? (Number(v.d) || 0) * (track.clientWidth || tr.width) : 0;
    const dy = axis === 'y' ? (Number(v.d) || 0) * (track.clientHeight || tr.height) : 0;
    const at = (px, py, extra = {}) => ({ clientX: px, clientY: py, screenX: px, screenY: py, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra });
    fire(grip, 'pointerdown', at(x, y));
    fire(grip, 'mousedown', at(x, y));
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const px = x + (dx * i) / steps;
      const py = y + (dy * i) / steps;
      fire(grip, 'pointermove', at(px, py));
      fire(grip, 'mousemove', at(px, py));
    }
    fire(grip, 'pointerup', at(x + dx, y + dy, { buttons: 0 }));
    fire(grip, 'mouseup', at(x + dx, y + dy, { buttons: 0 }));
    return true;
  };

  // ------------------------------------------------------------------ the walk

  let budget = 6000;
  // Parts a figure has already read (a strip's scale set beside it).
  let taken = new WeakSet();
  // The page's own links to its parts, for the app's Contents.
  let jumps = [];
  // Parts a reading would lose, to be shown as the page draws them.
  let forced = new WeakSet();

  // ------------------------------------------------------------------ DPML

  // A part of the page written in DPML (records held in pattern elements)
  // says what it is, so it is not guessed at: dpml-read.js, injected beside
  // this script, reads it as the tree PatternKit draws, and the app draws it
  // natively. A gesture there comes back as Marble ops (act 'dpml'), applied
  // and filed here the way the page's own kit files them.
  let dpRegions = null;
  const dpmlNode = (el) => {
    try {
      return { k: 'dpml', key: keyOf(el), dpml: JSON.stringify(window.__dpmlRead.read(el)) };
    } catch (err) {
      post({ type: 'error', message: `dpml: ${String(err?.stack || err)}` });
      return null;
    }
  };
  // With no host (a sample page) the ops are made here, as the kit does.
  const dpByID = (id) => window.marble?.byId?.(id) || document.querySelector(`[data-marble-id="${CSS.escape(id)}"]`);
  const dpApplyHere = (op) => {
    const el = op.id ? dpByID(op.id) : null;
    if (op.type === 'setAttr') { if (op.value === null || op.value === undefined) el?.removeAttribute(op.name); else el?.setAttribute(op.name, op.value); }
    else if (op.type === 'setText') { if (el) el.textContent = op.text; }
    else if (op.type === 'setInner') { if (el) el.innerHTML = op.html; }
    else if (op.type === 'remove') el?.remove();
    else if (op.type === 'move') { const p = dpByID(op.parentId); if (p && el) p.insertBefore(el, op.beforeId ? dpByID(op.beforeId) : null); }
    else if (op.type === 'insert') {
      const t = document.createElement('template');
      t.innerHTML = op.html;
      dpByID(op.parentId)?.insertBefore(t.content, op.beforeId ? dpByID(op.beforeId) : null);
    }
  };
  const fileDpml = ({ ops = [], look = false } = {}) => {
    // The app sends the ops as JSON, the bytes PatternKit filed.
    if (typeof ops === 'string') ops = JSON.parse(ops);
    const m = window.marble?.apply && window.marble?.op ? window.marble : null;
    const inverse = [];
    for (const op of ops) {
      if (m) {
        if (!look) { try { inverse.unshift(m.invert(op)); } catch { /* nothing to invert */ } }
        m.apply(op);
      } else dpApplyHere(op);
    }
    if (m) {
      for (const op of ops) m.op(op, look ? { look: true } : undefined);
      if (!look && inverse.length) m.record?.({ redo: ops, undo: inverse });
    }
    window.dpml?.schedule?.();
    return true;
  };

  const textNode = (el, cs) => {
    const t = runs(el, cs).trim();
    if (!t) return null;
    const size = parseFloat(cs.fontSize) / base;
    const weight = weightOf(cs);
    const tag = el.tagName;
    const node = { k: 'text', key: keyOf(el), t };
    const level = /^H[1-6]$/.test(tag) ? Number(tag[1]) : 0;
    const short = plain(el).length <= 140;
    if (level) node.h = level;
    else if (short && size >= 1.9) node.h = 1;
    else if (short && size >= 1.4 && weight >= 500) node.h = 2;
    else if (short && size >= 1.12 && weight >= 600) node.h = 3;
    if (!node.h && cs.textTransform === 'uppercase' && size < 0.9 && short) node.eyebrow = true;
    if (!node.h && size < 0.92) node.small = true;
    if (muted(cs)) node.muted = true;
    if (cs.fontStyle === 'italic') node.italic = true;
    if (struckOf(el)) node.struck = true;
    if (tag === 'BLOCKQUOTE' || el.closest('blockquote')) node.quote = true;
    if (tag === 'PRE' || serifOf(cs) === 'mono') node.mono = true;
    else if (serifOf(cs) === 'serif') node.serif = true;
    if (cs.textAlign === 'center' && el.getBoundingClientRect().width >= innerWidth * 0.5) node.center = true;
    const host = writable(el) ? el : el.closest?.('[contenteditable]');
    // Words inside a note's island are not the note's to type in here.
    if (host?.isContentEditable && !isFlow(host)) {
      node.edit = keyOf(host);
      node.raw = wrote(host);
      node.ph = host.getAttribute('data-ph') || host.getAttribute('data-placeholder') || host.getAttribute('aria-placeholder') || '';
    }
    return node;
  };

  /** Everything under el, as the app's nodes. Layout-only wrappers dissolve. */
  /** The heading of a chart kept in a box of its own above it, so it can stay
   * in sight: its months and its days, by where they stand over the tracks. */
  const axisOver = (box, lanes) => {
    const chart = figures.get(lanes.key) ?? elementOf(lanes.key);
    if (!box || !chart || box.querySelector('button, a, input')) return null;
    // Where the tracks are, from the longest thing placed on them.
    const long = lanes.lanes.flatMap((l) => l.marks ?? []).filter((m) => m.b > m.a && m.key).sort((p, q) => (q.b - q.a) - (p.b - p.a))[0];
    const laid = long && (figures.get(long.key) ?? elementOf(long.key))?.getBoundingClientRect();
    if (!laid?.width) return null;
    const wide = laid.width / (long.b - long.a);
    const t = { left: laid.left - long.a * wide, width: wide };
    const b = box.getBoundingClientRect();
    const c = chart.getBoundingClientRect();
    if (b.height > 110 || b.height < 8 || Math.abs(b.left - c.left) > 6 || Math.abs(b.width - c.width) > 6 || t.width < 60) return null;
    const rows = new Map();
    for (const e of box.querySelectorAll('*')) {
      if (e.childElementCount || !e.textContent.trim() || e.textContent.trim().length > 14) continue;
      const q = e.getBoundingClientRect();
      const a = (q.left - t.left) / t.width;
      if (a < -0.002 || a > 1 || !q.width) continue;
      const y = Math.round(q.top / 6);
      rows.set(y, [...(rows.get(y) ?? []), { a: r4(Math.max(0, a)), b: r4(Math.min(1, a + q.width / t.width)), t: e.textContent.trim() }]);
    }
    const named = [...rows.entries()].sort((p, q) => p[0] - q[0]).map(([, v]) => v).filter((v) => v.length >= 3).slice(0, 2);
    return named.length ? named.flatMap((v, lv) => v.slice(0, 120).map((k) => ({ ...k, lv }))) : null;
  };

  const kids = (el) => {
    const out = [];
    let over = null;
    for (const child of el.children) {
      const from = out.length;
      const node = walk(child);
      const lanes = [node].flat()[0];
      if (lanes?.k === 'lanes' && lanes.axis === 'x' && over) {
        const ticks = axisOver(over.el, lanes);
        // A row of weeks the chart already had goes under the months.
        if (ticks) { lanes.ticks = lanes.ticks ? [...ticks.filter((k) => !k.lv), ...lanes.ticks.map((k) => ({ ...k, lv: 1 }))] : ticks; out.length = over.from; }
      }
      if (shown(child, getComputedStyle(child)) && !SKIP.has(child.tagName)) over = { el: child, from };
      if (!node) continue;
      if (Array.isArray(node)) out.push(...node);
      else out.push(node);
    }
    return out;
  };

  const signature = (el) => `${el.tagName}.${el.classList[0] ?? ''}`;

  // How rich a child has to be to read as a card rather than a line.
  const cardLike = (el) => {
    let texts = 0;
    let media = 0;
    let controls = 0;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n = 0;
    while (tw.nextNode() && n < 400) {
      n += 1;
      const node = tw.currentNode;
      if (node.nodeType === 3) {
        if (node.data.trim()) texts += 1;
      } else if (node.tagName === 'IMG' || node.tagName === 'CANVAS' || node.tagName === 'svg') media += 1;
      else if (interactive(node)) controls += 1;
      // A place to write with nothing in it yet is still a line of the card.
      else if (writable(node) && !node.childElementCount && !node.textContent.trim()) texts += 1;
    }
    return texts >= 2 || (texts >= 1 && (media || controls));
  };

  const layoutOf = (el, cs) => {
    if (cs.display.includes('grid')) {
      const cols = cs.gridTemplateColumns.split(' ').filter((s) => s && s !== 'none').length;
      if (cols >= 2) return 'grid';
    }
    if (cs.display.includes('flex') && !cs.flexDirection.startsWith('column')) {
      if (cs.flexWrap === 'wrap') return 'grid';
      if (/(auto|scroll)/.test(cs.overflowX)) return 'carousel';
      return 'row';
    }
    if (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 20) return 'carousel';
    return 'list';
  };

  /** The page draws a line through these words: done, or no longer so. */
  const struckOf = (el) => {
    for (let n = el, d = 0; n && n !== document.body && d < 4; n = n.parentElement, d += 1) if (/line-through/.test(getComputedStyle(n).textDecorationLine)) return true;
    return false;
  };

  /** The label a stylesheet writes into an empty box (a move's type, from its
   * attribute): words to whoever reads the page, and in no element's text. */
  const labelDrawn = (el) => {
    if (el.childElementCount || el.textContent.trim()) return '';
    // What goes in an empty place is not a word of the page's.
    if (['data-ph', 'data-placeholder', 'aria-placeholder', 'data-marble-field', 'data-marble-editable'].some((n) => el.hasAttribute(n))) return '';
    for (const q of ['::before', '::after']) {
      const ps = getComputedStyle(el, q);
      const from = /^attr\(([\w-]+)\)/.exec(ps.content);
      const t = (from ? el.getAttribute(from[1]) ?? '' : /^"(.*)"$/.exec(ps.content)?.[1] ?? '').trim();
      if (!/\p{L}{2,}/u.test(t) || t.length > 24 || /icon|symbol/i.test(ps.fontFamily)) continue;
      if (alphaOf(ps.color) < 0.3 || (!from && !paintOf(el) && ![...el.attributes].some((x) => x.name.startsWith('data-') && x.value.trim() === t))) continue;
      return ps.textTransform === 'uppercase' ? t.toUpperCase() : ps.textTransform === 'capitalize' ? t[0].toUpperCase() + t.slice(1) : t;
    }
    return '';
  };

  // The parts of a card a row shows: its title, a line under it, small facts,
  // a picture, and a tick if it has one. The whole card is kept as well, for
  // the screen the row opens.
  const summary = (el) => {
    const leaves = [];
    let opens = false;
    let image = null;
    let check = null;
    const chips = [];
    const blanks = [];
    const box = el.getBoundingClientRect();
    const wholeCard = box.width * box.height;
    const visit = (node, depth) => {
      if (leaves.length > 8 || depth > 12) return;
      for (const child of node.children) {
        if (SKIP.has(child.tagName) || hostChrome(child)) continue;
        const cs = getComputedStyle(child);
        if (!shown(child, cs)) continue;
        if (!image && child.tagName === 'IMG') {
          const r = child.getBoundingClientRect();
          if (r.width >= 28) image = { key: keyOf(child), src: child.currentSrc || child.src, ar: child.naturalWidth && child.naturalHeight ? child.naturalWidth / child.naturalHeight : r.width / Math.max(1, r.height) };
          continue;
        }
        // A drawing big enough to be what the card shows (an icon to choose, a
        // chord's fingering) is its picture, taken from the page.
        if (!image && /^(svg|canvas)$/i.test(child.tagName)) {
          const r = child.getBoundingClientRect();
          if (r.width >= 40 && r.height >= 40 && r.width * r.height >= wholeCard * 0.12) image = { key: keyOf(child), src: '', ar: r.width / r.height };
          // A smaller one before the card's words is its icon, kept its size.
          else if (child.tagName !== 'CANVAS' && !leaves.length && !check && r.width >= 24 && r.width <= 64 && r.height >= 24 && r.height <= 64 && !interactive(child.parentElement)) image = { key: keyOf(child), src: '', ar: r.width / r.height, w: Math.round(r.width) };
          continue;
        }
        if (!check && (child.hasAttribute('data-marble-toggle') || (child.tagName === 'INPUT' && child.type === 'checkbox'))) {
          check = control(child, cs);
          if (child.tagName === 'INPUT' || !plain(child)) continue;
        }
        if (!check && child.tagName === 'BUTTON' && !plain(child)) {
          const tick = control(child, cs);
          if (tick?.k === 'check') { check = tick; continue; }
        }
        if (interactive(child) && child.tagName !== 'A' && !child.hasAttribute('data-marble-toggle')) {
          // A button holding the card's own words (a row that opens) is the
          // card's face: read into it, and pressing the card presses it.
          if (seenKids(child).length >= 2 && cardLike(child)) {
            opens = true;
            visit(child, depth + 1);
          }
          continue;
        }
        if (textLeaf(child) && !plain(child) && writable(child)) {
          const ph = child.getAttribute('data-ph') || child.getAttribute('data-placeholder') || child.getAttribute('aria-placeholder');
          if (ph) blanks.push({ key: keyOf(child), ph });
          continue;
        }
        const label = chips.length < 3 && !writable(child) ? labelDrawn(child) : '';
        if (label) { chips.push(label); continue; }
        // A switch in the card that isn't its tick is a button, not its name.
        if (check && child.hasAttribute('data-marble-toggle') && interactive(child)) continue;
        if (textLeaf(child) && plain(child)) {
          const t = plain(child);
          // Set apart by a shape of its own. Words laid out as a box for some
          // other reason (so they can be typed in, say) are the row's words.
          const chip = (cs.display === 'inline-block' || cs.display === 'inline-flex') && t.length <= 24 && Boolean(paintOf(child, cs));
          if (chip && chips.length < 3) chips.push(t);
          else leaves.push({ el: child, cs, t, size: parseFloat(cs.fontSize), weight: weightOf(cs) });
          continue;
        }
        visit(child, depth + 1);
      }
    };
    visit(el, 0);
    if (textLeaf(el) && !leaves.length && plain(el)) leaves.push({ el, cs: getComputedStyle(el), t: plain(el), size: parseFloat(getComputedStyle(el).fontSize), weight: weightOf(getComputedStyle(el)) });
    // A price, a count or a date is a value the row shows at its end, never
    // the row's name.
    const numeric = (t) => /^[\s$€£¥+−-]*[\d.,:/%×x\s]+[a-z%]{0,4}$/i.test(t) || /^\$/.test(t);
    let value = null;
    const named = leaves.filter((leaf) => !numeric(leaf.t));
    if (named.length && named.length < leaves.length) {
      const v = leaves.find((leaf) => numeric(leaf.t));
      value = v.t;
      leaves.splice(leaves.indexOf(v), 1);
    }
    let titleAt = 0;
    leaves.forEach((leaf, i) => {
      const best = leaves[titleAt];
      if (/^H[1-6]$/.test(leaf.el.tagName) && !/^H[1-6]$/.test(best.el.tagName)) titleAt = i;
      else if (leaf.size * (leaf.weight / 400) > best.size * (best.weight / 400) * 1.15 && !/^H[1-6]$/.test(best.el.tagName)) titleAt = i;
    });
    const title = leaves[titleAt];
    const rest = leaves.filter((_, i) => i !== titleAt);
    const out = { title: title?.t ?? '', sub: '', meta: [] };
    if (title && struckOf(title.el)) out.struck = true;
    if (title && (writable(title.el) || title.el.closest('[contenteditable]')?.isContentEditable)) {
      const host = writable(title.el) ? title.el : title.el.closest('[contenteditable]');
      out.titleEdit = keyOf(host);
      out.titleRaw = wrote(host);
    }
    for (const leaf of rest) {
      if (!out.sub && !(leaf.size < base * 0.88 && muted(leaf.cs)) && leaf.t.length > 0) out.sub = leaf.t.slice(0, 240);
      else if (out.meta.length < 2 && leaf.t.length <= 60) out.meta.push(leaf.t);
    }
    if (!out.sub && rest.length) {
      out.sub = rest[0].t.slice(0, 240);
      out.meta = out.meta.filter((m) => m !== rest[0].t);
    }
    // The sentence is the line under the name, wherever the page set it, and
    // the short facts (where from, what kind) go together after it.
    const line = rest.reduce((a, l) => (l.t.length > (a?.t.length ?? 40) ? l : a), null);
    if (line && line.t.slice(0, 240) !== out.sub && out.sub.length <= 40) {
      out.sub = line.t.slice(0, 240);
      out.meta = [];
    }
    for (const leaf of rest) {
      if (leaf.t.slice(0, 240) === out.sub || out.meta.includes(leaf.t)) continue;
      if (out.meta.length < 4 && [...out.meta, leaf.t, ...chips].join(' · ').length <= 54) out.meta.push(leaf.t);
    }
    // The line under it is written in too, where the page allows that, and an
    // empty place says what goes there.
    const under = rest.find((l) => l.t.slice(0, 240) === out.sub);
    if (under && writable(under.el)) { out.subEdit = keyOf(under.el); out.subRaw = wrote(under.el); }
    if (!title && blanks.length) { const b = blanks.shift(); out.titleEdit = b.key; out.titleRaw = ''; out.titlePh = b.ph; }
    if (!out.sub && blanks.length) { const b = blanks.shift(); out.subEdit = b.key; out.subRaw = ''; out.subPh = b.ph; }
    if (value) out.value = value;
    if (opens) out.press = true;
    if (chips.length) out.chips = chips;
    if (image) out.img = image;
    if (check) out.check = check;
    return out;
  };

  const meterRowOf = (item) => {
    let found = null;
    let count = 0;
    const words = [];
    const visit = (n, d) => {
      for (const c of n.children) {
        if (SKIP.has(c.tagName) || hostChrome(c)) continue;
        const cs = styleOf(c);
        if (!cs) continue;
        const m = c.childElementCount <= 2 && !plain(c) ? meterOf(c, cs) : null;
        if (m) { found = m; count += 1; continue; }
        if (textLeaf(c) && plain(c)) { words.push(plain(c)); continue; }
        if (d < 3) visit(c, d + 1);
      }
    };
    visit(item, 0);
    if (count !== 1 || words.length > 3) return null;
    const reading = words.find((w) => /\d/.test(w) && w.length <= 16);
    const name = words.find((w) => w !== reading);
    // A row to press, or one that says more than a name and a figure, is a
    // row: as a bar it would lose the press and the rest of its words.
    if (interactive(item) || words.filter((w) => w !== reading && w !== name).join('').length > 12) return null;
    return { ...found, key: keyOf(item), t: found.t || name || '', val: found.val || reading || undefined };
  };

  // ---- what a reading kept

  const TOLD = ['t', 'title', 'sub', 'value', 'val', 'raw', 'note', 'unit', 'said', 's', 'ht', 'ph', 'tip', 'head', 'meta', 'chips', 'cols'];
  const HOLDS = ['c', 'items', 'opts', 'rows', 'cells', 'lanes', 'marks', 'ticks', 'grid', 'labels', 'regions', 'parts', 'embed', 'img', 'check', 'acts', 'tools', 'side', 'notes', 'flow', 'rules'];
  /** Every word a run of nodes says, wherever in them it is said. */
  const told = (nodes) => {
    const out = [];
    const go = (n) => {
      if (!n) return;
      if (Array.isArray(n)) { n.forEach(go); return; }
      if (typeof n === 'string') { out.push(n); return; }
      if (typeof n !== 'object') return;
      for (const f of TOLD) { const v = n[f]; if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach((x) => typeof x === 'string' && out.push(x)); }
      for (const f of HOLDS) if (n[f]) go(n[f]);
      if (n.month) out.push(...n.month.dow, ...n.month.days.map((d) => String(d.n || '')), ...n.month.days.filter((d) => d.hid).map((d) => `${d.hid} more`), ...[...n.month.items, ...(n.month.washes ?? [])].flatMap((i) => [i.s ?? '', i.t ?? '']));
    };
    go(nodes);
    return wordsOf_(out.join(' '));
  };
  const tally = (t) => { const m = new Map(); for (const w of t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) m.set(w, (m.get(w) ?? 0) + 1); return m; };
  /** What share of the words in `all` are also in `kept`. */
  const keptOf = (all, kept) => {
    const have = tally(kept);
    let n = 0;
    let hit = 0;
    for (const [w, k] of tally(all)) { n += k; hit += Math.min(k, have.get(w) ?? 0); }
    return n ? hit / n : 1;
  };
  const any = (nodes, test) => (nodes ?? []).some((n) => test(n) || any(n.c, test) || (n.items ?? []).some((i) => any(i.c, test)));
  const PRESSED = new Set(['button', 'check', 'toggle', 'choose', 'menu', 'field', 'slider']);

  // ---- small things in a wrapping row

  const REMOVES = /^(remove|delete|dismiss|clear|take (it )?(off|out|away))\b|^[×✕✖xX]$/i;
  /** Short words in capsules that wrap like a line does: tags, people, what
   * is in the cupboard. Drawn as chips, each with its cross if it has one. */
  /** A figure's key: short names, each after a small patch of its colour. */
  const legendOf = (el, items) => {
    if (items.length < 2 || items.length > 12) return null;
    const out = [];
    for (const item of items) {
      const t = plain(item);
      const r = item.getBoundingClientRect();
      if (!t || t.length > 32 || r.height > 48 || interactive(item) || item.querySelector('button, a[href], input, select, img')) return null;
      const small = (w, h) => w >= 5 && h >= 3 && w <= 26 && h <= 26;
      const patches = [...item.querySelectorAll('*')].filter((c) => { const b = c.getBoundingClientRect(); return !plain(c) && !c.childElementCount && small(b.width, b.height); });
      if (patches.length > 1) return null;
      let tint = patches[0] && paintOf(patches[0])?.c;
      if (!tint) {
        const ps = getComputedStyle(item, '::before');
        if (ps.content && ps.content !== 'none' && small(parseFloat(ps.width), Math.max(parseFloat(ps.height) || 0, (parseFloat(ps.borderTopWidth) || 0) * 2))) tint = hexa(ps.backgroundColor) || (parseFloat(ps.borderTopWidth) ? hexa(ps.borderTopColor) : null);
      }
      if (!tint && !patches.length) return null;
      out.push({ key: keyOf(item), t, tint: tint || undefined });
    }
    if (out.filter((c) => c.tint).length < out.length * 0.6) return null;
    return { k: 'chips', key: keyOf(el), plain: true, items: out };
  };
  const chipsOf = (el, items) => {
    if (items.length < 2) return null;
    const room = el.getBoundingClientRect().width || el.parentElement.getBoundingClientRect().width;
    const out = [];
    let sideBySide = false;
    let last = null;
    // A chip is a shape round its words. Words merely set side by side (the
    // days of a week, two ends of a scale) are not chips.
    const shaped = (i) => [i, core(i)].some((e) => { const s = getComputedStyle(e); return paintOf(e, s) && parseFloat(s.borderTopLeftRadius) >= 3; });
    if (items.filter(shaped).length < items.length * 0.7) return null;
    for (const item of items) {
      const r = item.getBoundingClientRect();
      if (r.height > 52 || r.width > room * 0.8) return null;
      const t = plain(item);
      if (!t || t.length > 36) return null;
      if (last && Math.abs(r.top - last.top) < 6) sideBySide = true;
      last = r;
      const chip = { key: keyOf(item), t };
      let others = 0;
      for (const b of item.querySelectorAll('button, a[href], [role=button], input')) {
        if (!shown(b, getComputedStyle(b)) || hostChrome(b.parentElement) || inChrome(b)) continue;
        const said = plain(b) || b.getAttribute('aria-label') || b.getAttribute('title') || '';
        if (REMOVES.test(said)) { chip.rm = keyOf(b); chip.t = plain(b) ? t.replace(plain(b), '').trim() : t; } else if (b !== core(item)) others += 1;
      }
      if (others) return null;
      const face = core(item);
      if (interactive(face)) { chip.key = keyOf(face); chip.press = true; if (face.tagName === 'A') chip.href = linkFor(face); if (isOn(face)) chip.on = true; }
      const words = writable(face) ? face : item.querySelector('[contenteditable]');
      if (words?.isContentEditable) chip.edit = keyOf(words);
      if (item.hasAttribute('data-marble-removable')) { chip.removable = true; if (chip.key !== keyOf(item)) chip.rk = keyOf(item); }
      const dot = [...item.children].find((c) => { const b = c.getBoundingClientRect(); return b.width > 3 && b.width <= 14 && Math.abs(b.width - b.height) <= 2 && !plain(c) && hex(getComputedStyle(c).backgroundColor); });
      if (dot) chip.tint = hex(getComputedStyle(dot).backgroundColor);
      out.push(chip);
    }
    if (!sideBySide || out.every((c) => c.press && !c.rm && !c.href)) return null;
    return { k: 'chips', key: keyOf(el), items: out };
  };

  // ---- figures in a row

  const NUMBER = /^[\s$€£¥+−–-]*[\d.,:/%×\s]*\d[\d.,:/%×\s]*(k|m|b|%|x|h|min|m|s|d|days?|hours?|gb|mb|kb|pt|px|ms|°[cf]?)?(\s*(of|\/)\s*[\d.,]+\s*\w{0,8})?$|^[–—-]$/i;
  /** A number set large over the words that say what it counts: a row of
   * these is read at a glance, and stays a row. */
  const statOf = (item) => {
    if (interactive(item) || writable(item)) return null;
    const leaves = [];
    const visit = (n, d) => {
      for (const c of n.children) {
        if (leaves.length > 4) return;
        if (SKIP.has(c.tagName) || hostChrome(c)) continue;
        const cs = getComputedStyle(c);
        if (!shown(c, cs)) continue;
        if (interactive(c)) { leaves.length = 9; return; }
        if (MEDIA.has(c.tagName) || c.tagName === 'IMG') { if (bigBox(c).w > 40) leaves.length = 9; continue; }
        if (textLeaf(c) && plain(c)) leaves.push({ el: c, t: plain(c), size: parseFloat(cs.fontSize), weight: weightOf(cs) });
        else if (d < 4) visit(c, d + 1);
      }
    };
    visit(item, 0);
    if (leaves.length < 2 || leaves.length > 3) return null;
    const v = leaves.find((l) => NUMBER.test(l.t) && l.t.length <= 14);
    const name = leaves.find((l) => l !== v && /\p{L}/u.test(l.t));
    if (!v || !name || name.t.length > 48 || (v.size < name.size * 1.15 && v.weight <= name.weight)) return null;
    const rest = leaves.find((l) => l !== v && l !== name);
    if (rest && rest.t.length > 60) return null;
    return { key: keyOf(item), value: v.t, title: name.t, sub: rest?.t };
  };
  const statsOf = (el, items) => {
    if (items.length < 2 || items.length > 12) return null;
    const stats = items.map(statOf);
    return stats.every(Boolean) ? { k: 'stats', key: keyOf(el), items: stats } : null;
  };

  // ---- a card: a row, or itself

  /** Whether the page shows these things whole, one under the other, each too
   * full for a row to stand for. Then the phone shows them whole as well: a
   * row with a chevron would hide what the page was made to show. */
  const standsOpen = (el, items, cards) => {
    const room = el.getBoundingClientRect().width || innerWidth;
    if (items.filter((i) => i.getBoundingClientRect().width >= Math.min(room, innerWidth) * 0.72).length < items.length * 0.7) return false;
    // Parts of something to read, each under a heading, with no box of its own.
    const read = items.filter((i) => /^(SECTION|ARTICLE|DIV)$/.test(i.tagName) && /^H[12]$/.test(i.firstElementChild?.tagName ?? '') && i.querySelector(':scope > p, :scope > ul, :scope > ol') && !paintOf(i));
    if (read.length === items.length && read.length >= 3) { for (const card of cards) card.c ??= card.nested; return true; }
    const full = cards.filter((card) => card.c && ((card.all > 26 && card.face < 0.8) || (card.title ?? '').length > 76));
    const made = cards.filter((card) => card.c && any(card.c, (n) => ['cards', 'list', 'chips', 'stats', 'table', 'img', 'island', 'meter', 'matrix', 'lanes', 'plane', 'field', 'slider', 'toggle', 'choose', 'flow'].includes(n.k)));
    return full.length >= cards.length * 0.4 || made.length >= cards.length * 0.5;
  };

  /** A drawing made of boxes laid by hand, with no words in them (a chord's
   * strings and fingers), and the few marks that belong with it. */
  const drawingIn = (item) => {
    for (const host of item.querySelectorAll('div, span, figure')) {
      if (host.childElementCount < 6) continue;
      const b = host.getBoundingClientRect();
      if (b.width < 50 || b.height < 40 || !host.checkVisibility()) continue;
      const laid = [...host.children].filter((c) => getComputedStyle(c).position === 'absolute' && bareBox(c));
      if (laid.length < 6 || laid.length < host.childElementCount * 0.7) continue;
      let whole = host;
      while (whole.parentElement !== item && item.contains(whole.parentElement) && plain(whole.parentElement).length <= 24) whole = whole.parentElement;
      return whole;
    }
    return null;
  };
  const pictureIn = (nodes) => { for (const n of nodes ?? []) { if (n.k === 'island') return n; const deep = pictureIn(n.c); if (deep) return deep; } return null; };
  const collection = (el, cs, children) => {
    const counts = new Map();
    for (const child of children) counts.set(signature(child), (counts.get(signature(child)) ?? 0) + 1);
    let top = null;
    for (const [sig, n] of counts) if (!top || n > top[1]) top = [sig, n];
    if (!top) return null;
    const sortable = el.hasAttribute('data-marble-sortable');
    const listed = el.tagName === 'UL' || el.tagName === 'OL';
    const min = listed || sortable ? 1 : sortable || el.querySelector(':scope > [data-marble-removable]') ? 2 : 3;
    const same = children.filter((c) => signature(c) === top[0]);
    // Two figures side by side are already a row of figures, and two tags a
    // row of tags; anything else wants three of a kind.
    const few = top[1] >= 2 && top[1] === children.length ? statsOf(el, same) ?? chipsOf(el, same) : null;
    if (few) return [few];
    if (top[1] < min || top[1] < children.length * 0.6) return null;
    const items = same;
    const chips = top[1] === children.length ? null : chipsOf(el, items);
    if (chips) return [...children.flatMap((c) => { if (signature(c) === top[0]) return c === items[0] ? [chips] : []; const n = walk(c); return n ? (Array.isArray(n) ? n : [n]) : []; })];
    if (items.filter(cardLike).length < items.length * 0.6) return null;
    if (items.every((c) => c.tagName === 'LI' && textLeaf(c))) return null; // a plain list
    // A choice of radios is one control, not a card for each answer.
    if (items.every((c) => { const held = c.querySelectorAll('input, button, select, textarea'); return held.length === 1 && held[0].type === 'radio' && !held[0].disabled; })) return null;
    // Things that are each one button are buttons, not cards with no words.
    if (items.every((c) => { const b = core(c); return interactive(b) && !cardLike(b); })) return null;
    const before = [];
    const after = [];
    let seen = false;
    for (const child of children) {
      if (signature(child) === top[0]) {
        seen = true;
        continue;
      }
      const node = walk(child);
      if (!node) continue;
      (seen ? after : before).push(...(Array.isArray(node) ? node : [node]));
    }
    // A run of labelled fields is a form, not cards: each row's one control,
    // drawn as a control, with its hint under it. A card that opens to a
    // screen holding only a date to type is a press too many.
    const fieldOf = (item) => {
      const found = [...item.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((c) => shown(c, getComputedStyle(c)));
      if (found.length !== 1 || item.querySelector('button, a[href], [data-marble-toggle], [role=button]')) return null;
      const type = (found[0].type || '').toLowerCase();
      return type === 'checkbox' || type === 'radio' ? null : found[0];
    };
    const fields = items.map(fieldOf);
    if (fields.every(Boolean)) {
      const controls = fields.map((f, i) => {
        budget -= 1;
        const node = control(f, getComputedStyle(f));
        if (node && !node.note) {
          const rest = plain(items[i]).replace(plain(f), '').replace(node.t || '', '').trim();
          if (rest && rest.length <= 160) node.note = rest;
        }
        return node;
      }).filter(Boolean);
      return [...before, ...controls, ...after];
    }
    // Rows that are each a name, a fill in a track and a reading are a list
    // of meters: a bar chart, read as bars.
    const meters = items.map(meterRowOf);
    if (meters.every(Boolean)) return [...before, { k: 'group', key: `${keyOf(el)}:meters`, c: meters }, ...after];
    const cards = items.map((item) => {
      budget -= 1;
      const card = { key: keyOf(item), ...summary(item) };
      if (item.hasAttribute('data-marble-removable')) card.removable = true;
      const nested = interactive(item) && item.tagName !== 'A' ? [] : kids(item);
      // A part of the card that only a picture can show is the card's picture.
      const drawn = card.img ? null : drawingIn(item);
      if (drawn) {
        card.img = { key: keyOf(drawn), src: '', ar: bigBox(drawn).w / Math.max(1, bigBox(drawn).h), said: plain(drawn) };
        // The figures inside the drawing are in the picture already.
        const inside = new Set([...drawn.querySelectorAll('*')].filter((e) => !e.childElementCount).map((e) => plain(e)).filter(Boolean));
        if (inside.has(card.value)) delete card.value;
        for (const some of ['meta', 'chips']) {
          if (card[some]) card[some] = card[some].filter((w) => !inside.has(typeof w === 'string' ? w : w.t));
          if (!card[some]?.length) delete card[some];
        }
      }
      if (!card.img) { const shot = pictureIn(nested); if (shot && shot.ih >= 40) card.img = { key: shot.key, src: '', ar: shot.iw / Math.max(1, shot.ih), said: shot.said }; }
      const all = plain(item);
      card.all = (all.match(/\S+/g) ?? []).length;
      // Only what fits: a row gives its name two lines, the line under it two,
      // and its small facts one (CardRow in NativeParts.swift).
      const facts = [(card.title ?? '').slice(0, 76), (card.sub ?? '').slice(0, 92), card.value, [...(card.chips ?? []), ...(card.meta ?? [])].join(' · ').slice(0, 54), card.check?.t ?? ''].join(' ');
      card.face = keptOf(all, facts);
      // What a row already says in full needs no screen behind it. One or two
      // buttons come with the row; anything more is worth opening.
      const more = nested.filter((n) => n.k !== 'text' && n.k !== 'button' && n.key !== card.check?.key);
      const acts = [];
      const gather = (ns) => { for (const n of ns) { if (n.k === 'button' && n.key !== card.key) acts.push(n); if (n.c) gather(n.c); } };
      gather(nested);
      const writes = any(nested, (n) => n.edit && n.edit !== card.titleEdit && n.edit !== card.subEdit);
      const gone = acts.findIndex((a) => REMOVES.test(a.name ?? a.t));
      if (gone >= 0) card.rm = acts.splice(gone, 1)[0].key;
      if (acts.length && acts.length <= 4) card.acts = acts.map((a) => ({ key: a.key, t: a.name ?? a.t, href: a.href, run: a.run }));
      if (nested.length && !(card.face >= 0.84 && !writes && acts.length <= 4 && !any(more, (n) => !['text', 'button', 'group', 'section', 'line'].includes(n.k) && n.key !== card.check?.key))) card.c = nested;
      else if (nested.length) card.nested = nested;
      const ics = getComputedStyle(item);
      if (item.tagName === 'A' || ics.cursor === 'pointer' || item.hasAttribute('onclick') || item.getAttribute('role') === 'button') card.press = true;
      const tint = hex(ics.borderLeftColor) && parseFloat(ics.borderLeftWidth) >= 3 ? hex(ics.borderLeftColor) : null;
      if (tint) card.tint = tint;
      return card;
    }).filter((card) => card.title || card.sub || card.img || card.c || card.titlePh || card.subPh);
    if (!cards.length) return before.length || after.length ? [...before, ...after] : null;
    // A board: columns beside each other, each holding cards of its own.
    // A column with nothing in it yet is still a column.
    const columnar = cards.map((card) => (card.c ?? card.nested ?? [])).map((c) => (c.some((n) => n.k === 'cards') ? 2 : c.length <= 2 && c[0]?.k === 'text' && c[0].h ? 1 : 0));
    const held = cards.length >= 2 && columnar.every(Boolean) && columnar.filter((x) => x === 2).length >= cards.length / 2;
    const r0 = items[0].getBoundingClientRect();
    const beside = items.some((i) => { const r = i.getBoundingClientRect(); return Math.abs(r.top - r0.top) < 8 && r.left > r0.left + 20; });
    const board = held && (beside || layoutOf(el, cs) !== 'list');
    const whole = !board && standsOpen(el, items, cards);
    if (whole) {
      // Alike on the page, alike here: one short quote among long ones is
      // not the only row in a run of cards.
      for (const card of cards) if (!card.press && !card.check) card.c ??= card.nested?.length ? card.nested : undefined;
      const open = cards.map((card, i) => {
        delete card.all; delete card.face; delete card.nested;
        if (!card.c) return { k: 'cards', key: `${card.key}:one`, layout: 'list', items: [card] };
        const ics = getComputedStyle(items.find((x) => keyOf(x) === card.key) ?? items[i]);
        const boxed = (hex(ics.backgroundColor) && alphaOf(ics.backgroundColor) > 0.02 && parseFloat(ics.borderRadius) >= 6) || (parseFloat(ics.borderTopWidth) >= 1 && parseFloat(ics.borderRadius) >= 6);
        const head = card.c[0];
        const named = head?.k === 'text' && head.h && !head.edit;
        if (boxed) return { k: 'group', key: card.key, removable: card.removable, c: card.c };
        if (named) return { k: 'section', key: card.key, t: head.t, level: Math.max(2, head.h), removable: card.removable, c: card.c.slice(1) };
        return { k: 'group', key: card.key, plain: true, removable: card.removable, c: card.c };
      });
      // Nothing but space would tell one from the next: a hairline does.
      open.forEach((n, i) => { if (i && (n.plain || (n.k === 'section' && n.level > 2)) && open[i - 1].k !== 'cards' && !any([n], (c) => (c !== n && c.k === 'section') || ['cards', 'table'].includes(c.k))) n.apart = true; });
      // Rows that stand alone beside one another are one list again.
      const joined = [];
      for (const n of open) {
        const was = joined.at(-1);
        if (n.k === 'cards' && was?.k === 'cards') was.items.push(...n.items);
        else joined.push(n);
      }
      return [...before, ...joined, ...after];
    }
    for (const card of cards) { delete card.all; delete card.face; delete card.nested; }
    if (board) cards.forEach((card) => { card.c ??= []; });
    const node = { k: board ? 'board' : 'cards', key: keyOf(el), layout: layoutOf(el, cs), items: cards };
    if (sortable) node.sortable = true;
    const adder = document.querySelector(`[data-marble-add][data-marble-into="#${CSS.escape(el.id || '-')}"]`);
    if (adder) node.adder = keyOf(adder);
    return [...before, node, ...after];
  };

  /** Rows read as lanes, when a few of them have a track that places marks:
   * the lanes, with whatever sits beside them read as it always is. */
  const figureRows = (el, rows) => {
    if (rows.length < 3) return null;
    let tracked = 0;
    for (const row of rows.slice(0, 5)) {
      const t = trackOf(row);
      if ((t && absKids(t.el).length) || gridTrackOf(row)) tracked += 1;
      if (tracked >= 2) break;
    }
    if (tracked < 2) return null;
    const found = lanesOf(el, rows);
    if (!found) return null;
    budget -= found.node.lanes.length;
    const side = (els) => els.flatMap((c) => {
      const n = walk(c);
      return n ? (Array.isArray(n) ? n : [n]) : [];
    });
    const before = side(found.before);
    const after = side(found.after);
    return before.length || after.length ? [...before, found.node, ...after] : found.node;
  };

  // ---- one line

  const LINED = new Set(['text', 'rate', 'button', 'check', 'meter', 'choose', 'menu', 'toggle']);
  const lineOf = (el, cs, children, out) => {
    const names = out.length <= 14 && out.every((n) => n.k === 'text' && !n.h && !n.edit && wordsOf_(n.t).length <= 16);
    if (out.length < 2 || (out.length > 5 && !names) || !out.every((n) => LINED.has(n.k))) return null;
    if (!/(flex|grid)/.test(cs.display) || cs.flexDirection.startsWith('column')) return null;
    const texts = out.filter((n) => n.k === 'text');
    if (!texts.length || texts.length === out.length && texts.every((n) => n.edit)) return null;
    if (texts.some((n) => wordsOf_(n.t).length > 60)) return null;
    const boxes = children.map((c) => c.getBoundingClientRect()).filter((r) => r.width && r.height);
    const mid = boxes.map((r) => r.top + r.height / 2);
    if (boxes.length < 2 || Math.max(...mid) - Math.min(...mid) > 16 || el.getBoundingClientRect().height > 76) return null;
    // The last part stands at the far end when the page put room before it.
    const sorted = [...boxes].sort((a, b) => a.left - b.left);
    const gap = sorted.at(-1).left - sorted.at(-2).right;
    return { k: 'line', key: keyOf(el), c: out, far: gap > 24 || undefined };
  };

  // ---- names and values

  const pairsOf = (el) => {
    const rows = [];
    const terms = [...el.querySelectorAll('dt')].filter((d) => shown(d, getComputedStyle(d)));
    for (const dt of terms) {
      const dd = dt.nextElementSibling;
      if (dd?.tagName !== 'DD' || !textLeaf(dt) || !textLeaf(dd)) return null;
      const host = writable(dd) ? dd : dd.querySelector('[contenteditable]');
      rows.push({ key: keyOf(dt), cells: [{ key: `${keyOf(dt)}:t`, t: runs(dt).trim() }, { key: keyOf(dd), t: runs(dd).trim(), ...(host?.isContentEditable ? { edit: keyOf(host), raw: wrote(host) } : {}) }] });
    }
    return rows.length >= 2 ? { k: 'table', key: keyOf(el), head: null, rows } : null;
  };

  /** Two columns filled in turn, a time and what happens then: names and
   * values, whatever elements the page made them from. */
  const pairedOf = (el, cs, children) => {
    if (!cs.display.includes('grid') || children.length < 4 || children.length % 2 || cs.gridTemplateColumns.split(' ').length !== 2) return null;
    if (!children.every((c) => textLeaf(c) && plain(c) && !interactive(c))) return null;
    const names = children.filter((_, i) => i % 2 === 0);
    if (names.some((c, i) => plain(c).length > 28 || Math.abs(c.getBoundingClientRect().top - children[i * 2 + 1].getBoundingClientRect().top) > 12)) return null;
    const cell = (c) => ({ key: keyOf(c), t: runs(c).trim(), ...(writable(c) ? { edit: keyOf(c), raw: wrote(c) } : {}) });
    return { k: 'table', key: keyOf(el), head: null, rows: names.map((c, i) => ({ key: `${keyOf(c)}:r`, cells: [cell(c), cell(children[i * 2 + 1])] })) };
  };

  // A month: weeks of seven equal cells, each with its number and whatever
  // falls on it.
  /** The seven days of a week's row, whatever else is laid over it: a layer
   * of events, a tint behind some of the days. */
  const sevenIn = (row) => {
    const all = seenKids(row);
    if (all.length < 7 || all.length > 24) return null;
    const boxes = all.map((k) => k.getBoundingClientRect());
    for (let i = 0; i <= all.length - 7; i += 1) {
      const a = boxes[i];
      if (a.width <= 12) continue;
      const line = all.filter((_, j) => j >= i && Math.abs(boxes[j].top - a.top) < 4 && Math.abs(boxes[j].width - a.width) < 6);
      if (line.length !== 7) continue;
      // Side by side, not one on another.
      const lefts = line.map((k) => boxes[all.indexOf(k)].left).sort((x, y) => x - y);
      if (lefts.every((x, n) => !n || x - lefts[n - 1] > a.width * 0.8)) return line;
    }
    return null;
  };
  const gridOfCells = (children) => {
    const rows = children.filter((c) => c.getBoundingClientRect().height > 30);
    const sevens = rows.filter(sevenIn);
    return sevens.length >= 4 && sevens.length >= rows.length * 0.6;
  };

  /** The same month as one grid of days, with no element for a week. */
  const sevenAcross = (cs, children) => {
    if (!cs.display.includes('grid') || children.length < 28 || cs.gridTemplateColumns.split(' ').length !== 7) return false;
    return children.filter((c) => /^\d{1,2}\b/.test(plain(c))).length >= 28;
  };

  const figureIn = (el, cs, children) => (children.length >= 3 ? figureRows(el, children) : null)
    ?? (children.length >= 6 ? gridLanesOf(el, cs, children) : null)
    ?? (cs.position !== 'static' && children.length >= 3 ? stripOf(el, cs) : null)
    ?? (cs.position !== 'static' && children.length >= 4 ? planeOf(el, cs) : null);

  const STAR = /^[★☆⭐●○♥♡]$/;
  /** Three to ten of one mark in a row, each a button: a rating, filled up to
   * the one chosen. */
  const ratingOf = (el, children) => {
    if (children.length < 3 || children.length > 10) return null;
    const marks = children.map(core);
    if (!marks.every((b) => interactive(b) && !/^(A|INPUT|SELECT)$/.test(b.tagName) && bigBox(b).w <= 60)) return null;
    const names = marks.map((b) => b.getAttribute('aria-label') || b.getAttribute('title') || '');
    const glyphs = marks.every((b) => STAR.test(plain(b)));
    if (!glyphs && !(marks.every((b) => !plain(b)) && names.every((n, i) => new RegExp(`^${i + 1}\\b.*(star|of ${marks.length}|out of)`, 'i').test(n)))) return null;
    const look = (b) => { const s = b.querySelector('svg, i, span') ?? b; const cs = getComputedStyle(s); return `${plain(b)}|${cs.color}|${cs.fill}|${cs.opacity}|${cs.backgroundColor}`; };
    const looks = marks.map(look);
    const pressed = marks.filter(isOn).length;
    const same = looks.findIndex((l) => l !== looks[0]);
    const told = /^\s*(\d+)/.exec(el.getAttribute('aria-label') || '');
    const empty = looks[0].startsWith('☆') || looks[0].startsWith('○') || looks[0].startsWith('♡');
    const num = told ? Number(told[1]) : pressed || (same > 0 ? same : empty ? 0 : looks[0].startsWith('★') && same < 0 && !/\b(on|active|filled|is-on)\b/.test(marks[0].className) ? 0 : marks.length);
    return { k: 'rate', key: keyOf(el), t: el.getAttribute('aria-label') || '', num, max: marks.length, opts: marks.map((b, i) => ({ key: keyOf(b), t: names[i] || String(i + 1) })) };
  };

  // A board to fill in: squares in a grid, some with nothing in them yet.
  // What an empty one is for is only said by its row and its column.
  const emptyCells = (el, cs, children) => {
    if (!cs.display.includes('grid') || cs.gridTemplateColumns.split(' ').length < 3) return false;
    const empty = children.filter((c) => { const b = bigBox(c); return c.tagName === 'BUTTON' && b.w >= 28 && b.h >= 28 && !plain(c) && !c.querySelector('svg, img'); });
    return empty.length >= 3;
  };

  /** Rows and columns with their names round the edge and some places empty:
   * which row and column a thing stands in is half of what it says. */
  const plannerOf = (cs, children) => {
    if (!cs.display.includes('grid') || children.length < 12) return false;
    const across = cs.gridTemplateColumns.split(' ').length;
    if (across < 4 || across > 16) return false;
    const empty = children.filter((c) => { const b = c.getBoundingClientRect(); return b.width >= 30 && b.height >= 20 && !plain(c) && !c.querySelector('button, a, input, img, svg, canvas'); });
    return empty.length >= 3 && empty.length <= children.length * 0.8 && children.some((c) => plain(c).length > 2);
  };

  /** Notes on lines: every step across is one box, and how high a figure
   * stands in its box says which line it is on. */
  const staffOf = (el) => {
    const lines = seenKids(el).map((row) => [...row.querySelectorAll('div, span')].find((n) => {
      const steps = [...n.children].filter((c) => c.childElementCount && plain(c));
      return steps.length >= 4 && steps.length >= n.childElementCount * 0.7;
    })).filter(Boolean);
    if (!lines.length || lines.length < seenKids(el).length * 0.6) return false;
    return lines.every((line) => {
      const box = line.getBoundingClientRect();
      // The steps go across. Rows under one another with a short figure in
      // each are a list, however high in its row each figure stands.
      const tops = [...line.children].map((c) => c.getBoundingClientRect().top);
      if (Math.max(...tops) - Math.min(...tops) > 12) return false;
      const heights = new Set();
      let small = 0; let all = 0;
      for (const step of line.children) for (const c of step.children) {
        const words = plain(c);
        if (!words) continue;
        all += 1;
        if (words.length > 3) continue;
        small += 1;
        heights.add(Math.round((c.getBoundingClientRect().top - box.top) / 5));
      }
      return small >= 4 && small >= all * 0.7 && heights.size >= 3;
    });
  };

  /** Buttons with bars or dots drawn in them (a week, each day its tasks as
   * lengths): the words alone would be half of what they say. */
  const drawnButtons = (children) => {
    if (children.length < 3 || !children.every((c) => interactive(c) && plain(c) && c.getBoundingClientRect().height <= 84)) return false;
    // A dot for its kind beside a name is a mark, not a drawing: what is drawn
    // takes up a good part of the button.
    const inked = children.filter((c) => {
      const ink = [...c.querySelectorAll('*')].filter((n) => {
        if (n.childElementCount || !bareBox(n) || n.closest('svg')) return false;
        // Words a stylesheet puts in (a kind, in its own colour) are a label.
        if (['::before', '::after'].some((q) => /[\p{L}\p{N}]/u.test(getComputedStyle(n, q).content.replace(/^(none|normal)$/, '')))) return false;
        const b = n.getBoundingClientRect();
        return b.width >= 6 && b.height >= 4 && paintOf(n);
      });
      return ink.length >= 2 && ink.reduce((a, n) => a + n.getBoundingClientRect().width, 0) >= c.getBoundingClientRect().width * 0.25;
    });
    return inked.length >= children.length * 0.6;
  };

  const bareBox = (c) => !plain(c) && !c.querySelector('img, canvas, input, svg');
  /** Places along a scale, most of them empty: what stands in the third of
   * five cells says "neither" by standing there. */
  const placesOf = (el) => {
    const cs = getComputedStyle(el);
    if (!/(flex|grid)/.test(cs.display)) return false;
    const cells = seenKids(el);
    if (cells.length < 4 || cells.length > 40) return false;
    const w = cells.map((c) => c.getBoundingClientRect().width);
    const top = cells[0].getBoundingClientRect().top;
    if (Math.max(...w) - Math.min(...w) > 8 || w[0] < 12 || cells.some((c) => Math.abs(c.getBoundingClientRect().top - top) > 6)) return false;
    const empty = cells.filter(bareBox).length;
    return empty >= cells.length * 0.3 && empty < cells.length;
  };
  /** Bars drawn as boxes: no words, one end level, the other saying how much. */
  const barsIn = (el) => {
    const kids = seenKids(el);
    if (kids.length < 5) return false;
    const bars = [];
    for (const k of kids) {
      if (!bareBox(k)) return false;
      const full = paintOf(k) ? k : [...k.children].find((c) => paintOf(c));
      if (full) bars.push(full.getBoundingClientRect());
    }
    if (bars.length < 5) return false;
    const spread = (v) => Math.max(...v) - Math.min(...v);
    return (spread(bars.map((b) => b.bottom)) <= 3 && spread(bars.map((b) => b.height)) >= 8) || (spread(bars.map((b) => b.left)) <= 3 && spread(bars.map((b) => b.width)) >= 12);
  };
  /** A chart or a scale made of boxes, with the labels that stand by it. */
  const drawnWithBoxes = (el, children) => {
    if (bigBox(el).h > innerHeight * 1.2 || bigBox(el).h < 24 || children.length < 1) return false;
    if (barsIn(el)) return true;
    if (children.length > 24 || el.querySelector('input, textarea, select, p')) return false;
    const holds = (c, test, d = 0) => test(c) || (d < 3 && seenKids(c).some((k) => holds(k, test, d + 1)));
    const bars = children.filter((c) => holds(c, barsIn));
    // The bars and only short labels: numbers along the axis, a legend.
    if (bars.length === 1 && /^H[1-6]$/.test(children[0].tagName) === false) return children.every((c) => c === bars[0] || (plain(c).length <= 80 && !/[.!?]$/.test(plain(c)) && !c.querySelector('h1, h2, h3, h4, button')));
    const rows = children.filter((c) => holds(c, placesOf));
    return rows.length >= 2 && rows.length >= children.length * 0.5;
  };

  // ---- a month

  // Days in weeks of seven go to the phone as the phone's own month: a grid
  // of dates with a mark for what falls on each, and the chosen day's list
  // under it. Nothing here knows one calendar from another. Days are read by
  // where they stand, dates from what the page says about them, and events
  // from the boxes that lie over the columns, in a day's own box or in a
  // layer above the week.

  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const monthNo = (w) => { const s = String(w ?? '').toLowerCase().replace(/\.$/, ''); return s.length < 3 ? 0 : MONTHS.findIndex((m) => m.startsWith(s) || (s === 'sept' && m === 'september')) + 1; };
  /** "January 2027", "Jan 2027", "March": a month by its name, and no more. */
  const monthNamed = (t) => {
    const m = /^(\p{L}{3,9})\.?,?(?:\s+(\d{4}))?$/u.exec(t);
    const no = m ? monthNo(m[1]) : 0;
    return no ? { m: no, y: m[2] ? Number(m[2]) : 0 } : null;
  };
  /** The date a day says it is, from its attributes, else from its name. */
  const dateOf = (cell) => {
    const all = [cell, ...[...cell.querySelectorAll('*')].slice(0, 12)];
    for (const n of all) for (const a of n.attributes) {
      const m = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(a.value);
      if (m && !/(end|until|to|due|made|created|updated)$/i.test(a.name)) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
    }
    for (const n of all) {
      const said = n.getAttribute('aria-label') || n.getAttribute('title') || '';
      const m = /(\p{L}{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/u.exec(said) ;
      if (m && monthNo(m[1]) && Number(m[2]) <= 31) return { y: m[3] ? Number(m[3]) : 0, m: monthNo(m[1]), d: Number(m[2]) };
      const r = /\b(\d{1,2})\s+(\p{L}{3,9})\b(?:\s+(\d{4}))?/u.exec(said);
      if (r && monthNo(r[2]) && Number(r[1]) <= 31) return { y: r[3] ? Number(r[3]) : 0, m: monthNo(r[2]), d: Number(r[1]) };
    }
    return null;
  };
  /** A day's number, and the part of the page that says it. */
  const numberIn = (cell) => {
    const tw = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) {
      const t = tw.currentNode.data.trim();
      if (!t || SKIP.has(tw.currentNode.parentElement.tagName)) continue;
      const m = /^(?:(\p{L}{3,9})\.?\s+)?(\d{1,2})$/u.exec(t);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > 31 || (m[1] && !monthNo(m[1]))) return null;
      let el = tw.currentNode.parentElement;
      while (el !== cell && el.parentElement !== cell && plain(el.parentElement) === plain(el)) el = el.parentElement;
      return { n: Number(m[2]), m: m[1] ? monthNo(m[1]) : 0, el };
    }
    return null;
  };

  const TIME = String.raw`\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m?\.?)?`;
  const TIMED = new RegExp(String.raw`^${TIME}(?:\s*[–—-]\s*${TIME})?$`, 'i');
  const SPAN = new RegExp(String.raw`(?:${TIME}\s*[–—-]\s*)?\d{1,2}(?::\d{2}\s*(?:[ap]\.?m\.?)?|\s*[ap]\.?m\.?)(?=$|[\s,.;·)])`, 'i');
  const PREV = /^(previous|prev|back|earlier)( month| page)?$|^[‹<←«]$/i;
  const NEXT = /^(next|forward|later)( month| page)?$|^[›>→»]$/i;
  const NOWB = /^(today|this month|now)$/i;
  const nameOf = (b) => (b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('data-tip') || plain(b)).trim();

  /** The strongest colour a thing wears: its bar, its dot, its fill. */
  const hueOf = (el) => {
    const found = [];
    const take = (c, near) => { const h = hexa(c); if (h) found.push({ c: h, s: chromaOf(h) * (0.4 + 0.6 * alphaOf(h)) + near }); };
    const look = (n, depth) => {
      const cs = getComputedStyle(n);
      for (const q of ['::before', '::after']) { const ps = getComputedStyle(n, q); if (ps.content && ps.content !== 'none' && ps.content !== 'normal') take(ps.backgroundColor, 0.03); }
      if (parseFloat(cs.borderLeftWidth) >= 1 && cs.borderLeftStyle !== 'none') take(cs.borderLeftColor, 0.02);
      take(cs.backgroundColor, n !== el && !plain(n) ? 0.04 : 0);
      if (depth < 2) for (const k of [...n.children].slice(0, 4)) if (!SKIP.has(k.tagName)) look(k, depth + 1);
    };
    look(el, 0);
    found.sort((a, b) => b.s - a.s);
    if (found[0] && chromaOf(found[0].c) > 0.05) return found[0].c;
    const ink = hexa(getComputedStyle(el).color);
    if (ink && chromaOf(ink) > 0.15) return ink;
    // A pale box round its words is no colour to mark a day with.
    const paper = getComputedStyle(document.body).backgroundColor;
    return found.find((f) => lumaGap(f.c, hexa(paper) ? paper : '#fff') > 0.15 && alphaOf(f.c) > 0.4)?.c;
  };

  /** A month somewhere inside: what holds one is not itself a chart, however
   * its weeks line up. */
  const holdsMonth = (el, depth = 0) => seenKids(el).some((c) => {
    if (c.childElementCount < 1 || c.getElementsByTagName('*').length < 30) return false;
    const inner = seenKids(c);
    return (inner.length >= 4 && (gridOfCells(inner) || sevenAcross(getComputedStyle(c), inner))) || (depth < 4 && holdsMonth(c, depth + 1));
  });

  /** The page's own script takes two quick presses on a place for something. */
  let twice_ = null;
  const twice = () => (twice_ ??= [...document.scripts].some((s) => !s.src && /addEventListener\(\s*['"`]dblclick|ondblclick\s*=/.test(s.textContent)));

  let months = 0;
  const monthOf = (el, cs, children) => {
    if (months >= 2 || el.getBoundingClientRect().width < innerWidth * 0.6) return null;
    if (el.querySelector('input:not([type=hidden]), select, textarea, img, canvas, video, [contenteditable]')) return null;

    // The days, in rows of seven by where they stand.
    const rows = [];
    let over = [];
    if (sevenAcross(cs, children)) {
      const days = children.filter((c) => !/^\p{L}{1,9}\.?$/u.test(plain(c)));
      over = children.filter((c) => !days.includes(c));
      const left = Math.min(...children.map((c) => c.getBoundingClientRect().left));
      const wide = el.getBoundingClientRect().width / 7;
      for (const c of days) {
        const r = c.getBoundingClientRect();
        let row = rows.find((w) => Math.abs(w.top - r.top) < 6);
        if (!row) rows.push(row = { top: r.top, cells: Array(7).fill(null) });
        const at = Math.round((r.left - left) / wide);
        if (at < 0 || at > 6) return null;
        row.cells[at] = c;
      }
    } else {
      for (const c of children) {
        // The names of the days are seven across too.
        const line = sevenIn(c);
        if (line && line.some((k) => /\d/.test(plain(k)))) rows.push({ top: line[0].getBoundingClientRect().top, cells: line });
        else over.push(c);
      }
    }
    if (rows.length < 4) return null;
    rows.sort((a, b) => a.top - b.top);

    // Which day each is. One with no date of its own counts on from the last.
    let run = 0;
    let last = 0;
    const days = new Map();
    for (const row of rows) for (const cell of row.cells) {
      if (!cell) continue;
      const num = numberIn(cell);
      if (!num) { if (plain(cell)) return null; continue; }
      const date = dateOf(cell);
      if (num.n < last) run += 1;
      last = num.n;
      const own = date && date.d === num.n ? date : null;
      days.set(cell, { ...num, y: own?.y ?? 0, mo: own?.m ?? 0, month: own ? `${own.y}-${own.m}` : `run ${run}` });
    }
    const count = new Map();
    for (const d of days.values()) count.set(d.month, (count.get(d.month) ?? 0) + 1);

    // The month to show: the one the page names, else the one most in sight.
    let title = null;
    const named = (n) => { const t = plain(n); return t.length <= 20 ? monthNamed(t) : null; };
    for (let n = el, d = 0; n && n !== document.documentElement && d < 7 && !title; n = n.parentElement, d += 1) {
      for (const h of n.querySelectorAll('h1, h2, h3, h4, [role=heading], [aria-live], time, strong, b, button, span, div, p')) {
        if ([...days.keys()].some((c) => c.contains(h)) || rows.some((r) => r.cells.some((c) => c && h.contains(c)))) continue;
        const said = named(h);
        if (said && shown(h, getComputedStyle(h)) && !inChrome(h)) { title = { ...said, el: h }; break; }
      }
    }
    const box = windowOf(el);
    const view = box.getBoundingClientRect();
    const sight = new Map();
    for (const [cell, d] of days) {
      const r = cell.getBoundingClientRect();
      const high = Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top);
      if (high > 0) sight.set(d.month, (sight.get(d.month) ?? 0) + high / r.height);
    }
    const whole = [...count].filter(([, n]) => n >= 26).map(([k]) => k);
    if (!whole.length) return null;
    const first = (k) => [...days.values()].find((d) => d.month === k);
    const month = whole.find((k) => title && first(k).mo === title.m && (!title.y || !first(k).y || first(k).y === title.y))
      ?? whole.sort((a, b) => (sight.get(b) ?? 0) - (sight.get(a) ?? 0))[0];
    const it = first(month);
    const no = it.mo || title?.m || 0;
    const year = it.y || title?.y || 0;
    const weeks = rows.filter((r) => r.cells.some((c) => days.get(c)?.month === month));
    if (weeks.length < 4 || weeks.length > 6) return null;
    for (const r of weeks) { const b = r.cells.find(Boolean).getBoundingClientRect(); r.top = b.top; r.bottom = b.bottom; }

    // The names of the week's days: over the grid, or its own first row.
    let dow = null;
    const isDow = (n) => { const ps = seenKids(n).filter((k) => plain(k)); return ps.length >= 7 && ps.length <= 8 && ps.slice(-7).every((k) => /^\p{L}{1,9}\.?$/u.test(plain(k))) ? ps.slice(-7).map((k) => plain(k)) : null; };
    if (over.length === 7 && over.every((c) => /^\p{L}{1,9}\.?$/u.test(plain(c)))) dow = over.map((c) => plain(c));
    for (let n = el, d = 0; !dow && n && n !== document.body && d < 3; n = n.parentElement, d += 1) for (const s of d ? [n, ...n.parentElement.children] : [...over, ...el.parentElement.children]) { if (rows.some((r) => s.contains(r.cells.find(Boolean)))) continue; dow = isDow(s); if (dow) { strips.push(s); break; } }

    if (!dow) {
      const dated = weeks[1].cells.map((c) => days.get(c));
      if (dated.every((d) => d?.y && d.mo)) dow = dated.map((d) => new Date(Date.UTC(d.y, d.mo - 1, d.n)).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }));
    }

    // What falls on the days.
    const items = [];
    const washes = [];
    const more = new Map();
    const adds = new Map();
    const at = (week, r) => {
      const hits = [];
      const row = weeks[week];
      row.cells.forEach((c, i) => {
        if (!c) return;
        const b = c.getBoundingClientRect();
        const wide = Math.min(r.right, b.right) - Math.max(r.left, b.left);
        if (wide > Math.min(b.width * 0.4, r.width * 0.5)) hits.push(i);
      });
      return hits.length ? [week * 7 + hits[0], week * 7 + hits.at(-1)] : null;
    };
    const label = (n) => { for (const q of ['::after', '::before']) { const t = getComputedStyle(n, q).content; const from = /^attr\(([\w-]+)\)/.exec(t); const s = from ? n.getAttribute(from[1]) : /^"(.*)"$/.exec(t)?.[1]; if (s && /[\p{L}\p{N}]/u.test(s)) return s.trim(); } return ''; };
    const event = (n, week, span, said) => {
      const wordy = said ?? plain(n);
      const more_ = /^\+?\s*(\d+)\s*(more|others?)\b/i.exec(wordy);
      if (more_ && interactive(n)) { more.set(span[0], { key: keyOf(n), n: Number(more_[1]) }); return; }
      const told = sayOf(n);
      const tip = (n.getAttribute('data-tip') || n.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
      if (interactive(n) && span[0] === span[1] && (wordy ? /^(\+|\+?\s*(add|new)( an?)?( event| item| task)?)$/i.test(wordy) : /^(add|new|create)\b/i.test(told))) { adds.set(span[0], keyOf(n)); return; }
      const leaves = [...n.querySelectorAll('*')].filter((k) => !k.childElementCount && plain(k));
      const clock = leaves.find((k) => TIMED.test(plain(k)) && /[:apm]/i.test(plain(k)));
      let words = wordy;
      if (clock && words.startsWith(plain(clock))) words = words.slice(plain(clock).length).trim();
      else if (clock && words.endsWith(plain(clock))) words = words.slice(0, -plain(clock).length).trim();
      else { const m = new RegExp(String.raw`^(${SPAN.source})\s+(?=\p{L})`, 'iu').exec(words) ?? new RegExp(String.raw`(?<=\p{L}\S*)[,\s]+${SPAN.source}$`, 'iu').exec(words); if (m) words = (m.index ? words.slice(0, m.index) : words.slice(m[0].length)).trim(); }
      const rest = words && told.startsWith(words) ? told.slice(words.length) : told;
      const when = SPAN.exec(rest.replace(/^[,\s]+/, ''))?.[0] ?? (clock ? plain(clock) : SPAN.exec(wordy)?.[0]);
      const place = tip.includes(' · ') ? tip.split(' · ').slice(1).join(' · ') : '';
      const face = getComputedStyle(n);
      const item = { key: keyOf(n), t: words || told || label(n), a: span[0], b: span[1] };
      if (when && !/^\d{1,2}$/.test(when.trim())) item.s = when.trim();
      if (place) item.p = place;
      const c = hueOf(n);
      if (c) item.c = c;
      if (struckOf(leaves.find((k) => k !== clock) ?? n)) item.struck = true;
      if (/dash|dot/.test(`${face.borderTopStyle} ${face.borderLeftStyle}`) && parseFloat(face.borderTopWidth) + parseFloat(face.borderLeftWidth) > 0) item.open = true;
      if (interactive(n) || n.hasAttribute('data-key') || (face.cursor === 'pointer' && getComputedStyle(n.parentElement).cursor !== 'pointer')) item.press = true;
      items.push(item);
    };
    const gather = (n) => {
      for (const c of n.children) {
        if (SKIP.has(c.tagName) || (hostChrome(c) && !c.hasAttribute('data-marble-transient'))) continue;
        const ccs = getComputedStyle(c);
        if (!shown(c, ccs)) continue;
        const r = c.getBoundingClientRect();
        if (rows.some((w) => w.cells.some((k) => k && c !== k && c.contains(k)))) { if (r.bottom > weeks[0].top && r.top < weeks.at(-1).bottom) gather(c); continue; }
        const mid = r.top + Math.min(r.height / 2, 12);
        const week = weeks.findIndex((w) => mid >= w.top - 1 && mid <= w.bottom + 1);
        if (week < 0) { if (r.height > (weeks[0].bottom - weeks[0].top) * 1.5) gather(c); continue; }
        const day = days.get(c);
        if (day) {
          const loose = [...c.childNodes].filter((k) => k.nodeType === 3).map((k) => k.data).join(' ').replace(/\s+/g, ' ').trim().replace(/^\d{1,2}\s*/, '');
          if (loose) { const i = weeks[week].cells.indexOf(c); event(c, week, [week * 7 + i, week * 7 + i], loose); }
          gather(c);
          continue;
        }
        if ([...days.values()].some((d) => d.el === c)) continue;
        // A place in the grid before the first or after the last.
        if (weeks[week].cells.includes(c)) { gather(c); continue; }
        if ([...days.values()].some((d) => d.el !== c && c.contains(d.el))) { gather(c); continue; }
        const span = at(week, r);
        if (!span) continue;
        const words = plain(c);
        if (!words && !interactive(c) && !c.childElementCount) {
          const p = paintOf(c, ccs);
          if (!p || r.width < 3 || r.height < 3) continue;
          const t = label(c) || sayOf(c);
          // A tint behind the days is a stretch of time, not a thing to do.
          if (r.height > (weeks[week].bottom - weeks[week].top) * 0.55) { washes.push({ a: span[0], b: span[1], c: p.c, ...(t ? { t } : {}) }); continue; }
          items.push({ key: keyOf(c), t, a: span[0], b: span[1], c: p.c });
          continue;
        }
        const one = interactive(c) || c.hasAttribute('data-key') || textLeaf(c) || (words && c.childElementCount > 1 && (ccs.cursor === 'pointer' || paintOf(c, ccs) || r.height <= 26));
        if (one) event(c, week, span); else gather(c);
      }
    };
    gather(el);
    if (items.length > 400) return null;

    // The days themselves.
    const fills = new Map();
    for (const w of weeks) for (const c of w.cells) if (c) { const f = hexa(getComputedStyle(c).backgroundColor) ?? '-'; fills.set(f, (fills.get(f) ?? 0) + 1); }
    const today = new Date();
    const says = [...days].filter(([c, d]) => [c, d.el, d.el.parentElement].some((n) => n && (n.getAttribute('aria-current') === 'date' || /(^|[\s_-])(is-)?today(\s|$)/.test(typeof n.className === 'string' ? n.className : ''))));
    const flat_ = [];
    let taps = 0;
    weeks.forEach((w, wi) => w.cells.forEach((c, i) => {
      const d = days.get(c);
      const out = { n: d?.n ?? 0, key: c ? keyOf(c) : `${keyOf(el)}:${wi}:${i}` };
      flat_.push(out);
      if (!d) return;
      if (d.y && d.mo) out.d = `${d.y}-${String(d.mo).padStart(2, '0')}-${String(d.n).padStart(2, '0')}`;
      if (d.month !== month) out.out = true;
      if (says.length ? says.some(([k]) => k === c) : d.y === today.getFullYear() && d.mo === today.getMonth() + 1 && d.n === today.getDate()) out.now = true;
      const held = [c, d.el].some((n) => n.getAttribute('aria-selected') === 'true' || n.getAttribute('aria-pressed') === 'true');
      if (held) out.on = true;
      // A day that is a button is pressed when it is chosen; a number that is
      // one opens its day, which the phone offers beside the day's list.
      const own = interactive(c) || getComputedStyle(c).cursor === 'pointer';
      const button = d.el !== c && interactive(d.el) ? d.el : d.el.closest('button, a[href], [role=button]');
      if (own && !c.disabled) { out.press = keyOf(c); taps += 1; } else if (button && c.contains(button)) out.press = keyOf(button);
      const fill = hexa(getComputedStyle(c).backgroundColor);
      if (fill && !out.now && chromaOf(fill) > 0.06 && (fills.get(fill) ?? 0) < weeks.length * 4) out.c = fill;
      const m = more.get(wi * 7 + i);
      if (m) { out.more = m.key; out.hid = m.n; }
      const plus = adds.get(wi * 7 + i);
      if (plus) out.add = plus;
    }));

    // The buttons that turn it, wherever the page keeps them.
    const turn = {};
    for (let n = el.parentElement, d = 0; n && d < 7 && !(turn.prev && turn.next); n = n.parentElement, d += 1) {
      const bs = [...n.querySelectorAll('button, a[href], [role=button]')].filter((b) => !el.contains(b) && shown(b, getComputedStyle(b)) && !inChrome(b));
      const prev = bs.filter((b) => PREV.test(nameOf(b)));
      const next = bs.filter((b) => NEXT.test(nameOf(b)));
      if (prev.length === 1 && next.length === 1) { turn.prev = prev[0]; turn.next = next[0]; turn.today = bs.find((b) => (NOWB.test(nameOf(b)) || NOWB.test(plain(b)))); }
      else if (prev.length > 1 && next.length > 1) {
        // Two pairs: the one nearest the month's own name.
        const t = (title?.el ?? el).getBoundingClientRect();
        const near = (b) => { const r = b.getBoundingClientRect(); return Math.abs(r.top - t.top) + Math.abs(r.left - t.left) * 0.2; };
        turn.prev = prev.sort((a, b) => near(a) - near(b))[0]; turn.next = next.sort((a, b) => near(a) - near(b))[0]; turn.today = bs.find((b) => (NOWB.test(nameOf(b)) || NOWB.test(plain(b))));
      }
    }
    // "Today" often stands a little further off than the two arrows.
    for (let n = turn.prev?.parentElement, d = 0; n && n !== document.body && d < 4 && !turn.today; n = n.parentElement, d += 1) turn.today = [...n.querySelectorAll('button, a[href], [role=button]')].find((b) => !el.contains(b) && (NOWB.test(nameOf(b)) || NOWB.test(plain(b))) && shown(b, getComputedStyle(b)));
    for (const b of Object.values(turn)) if (b) strips.push(b);
    // A calendar that only scrolls is turned by going to the month's first week.
    const order = [...new Set([...days.values()].map((d) => d.month))];
    const beside_ = (by) => { const k = order[order.indexOf(month) + by]; return k && whole.includes(k) ? [...days].find(([, d]) => d.month === k)[0] : null; };
    const prev = turn.prev ?? beside_(-1);
    const next = turn.next ?? beside_(1);
    const named_ = title && title.m === no && (!title.y || !year || title.y === year);
    const pick = named_ && interactive(title.el) ? keyOf(title.el) : undefined;
    if (named_) strips.push(title.el);

    months += 1;
    const names = no ? `${MONTHS[no - 1][0].toUpperCase()}${MONTHS[no - 1].slice(1)}` : title ? plain(title.el) : '';
    return {
      k: 'month', key: keyOf(el), t: names, ...(el.getAttribute('aria-label') ? { name: el.getAttribute('aria-label') } : {}),
      month: {
        y: year, m: no, dow: dow ?? [], days: flat_, items: items.sort((a, b) => a.a - b.a),
        ...(washes.length ? { washes } : {}), ...(taps >= 20 ? { tap: true } : {}), ...(taps < 20 && !adds.size && twice() ? { new: true } : {}),
        ...(prev ? { prev: keyOf(prev) } : {}), ...(next ? { next: keyOf(next) } : {}), ...(turn.today ? { today: keyOf(turn.today) } : {}), ...(pick ? { pick } : {}),
      },
    };
  };

  // ---- a part shown as the page draws it

  // Some parts only make sense where the page put them: a map of machines
  // joined by wires, a month with its days in a grid, a drawing with words
  // on it. Read as rows they are soup. Those go to the phone as the page's
  // own drawing, live: it is drawn again when it changes, and a tap on it is
  // a tap on the page at that point. `said` is what it says, for VoiceOver
  // and for search.
  // The days over a month, the months under a chart, the two ends of a scale:
  // words that only mean something lined up with the figure go in its picture.
  let strips = [];
  const beside = new Map();
  const scaleBy = (el) => {
    const r = el.getBoundingClientRect();
    const fits = (s) => {
      if (!s || SKIP.has(s.tagName) || hostChrome(s) || s.querySelector('button, a, input, select, textarea, img, svg, canvas, h1, h2, h3, [contenteditable]')) return false;
      const b = s.getBoundingClientRect();
      const parts = seenKids(s).filter((k) => plain(k));
      if (b.height > 44 || b.height < 6 || parts.length < 2 || parts.some((k) => plain(k).length > 16) || Math.abs(b.left - r.left) > 12 || Math.abs(b.right - r.right) > 12) return false;
      const a = parts[0].getBoundingClientRect();
      const z = parts.at(-1).getBoundingClientRect();
      return a.left - r.left < r.width * 0.2 && r.right - z.right < r.width * 0.2 && Math.min(Math.abs(b.bottom - r.top), Math.abs(r.bottom - b.top)) < 20;
    };
    return [el.previousElementSibling, el.nextElementSibling].filter(fits);
  };
  /** A part's box with the scale beside it, which is one picture with it. */
  const boxWith = (el) => {
    const all = [el, ...(beside.get(el) ?? [])].map((e) => e.getBoundingClientRect());
    // A dot on the last mark of a scale stands half outside its box.
    if (getComputedStyle(el).overflow === 'visible') {
      const own = all[0];
      for (const c of [...el.querySelectorAll('*')].slice(0, 300)) {
        const b = c.getBoundingClientRect();
        if (b.width && b.height && (b.left < own.left || b.right > own.right || b.top < own.top || b.bottom > own.bottom) && own.left - b.left < 14 && b.right - own.right < 14 && own.top - b.top < 14 && b.bottom - own.bottom < 14 && b.left >= 0 && b.right <= innerWidth) all.push(b);
      }
    }
    const left = Math.min(...all.map((b) => b.left));
    const top = Math.min(...all.map((b) => b.top));
    return { left, top, width: Math.max(...all.map((b) => b.right)) - left, height: Math.max(...all.map((b) => b.bottom)) - top };
  };
  const unscaled = (nodes) => {
    if (!strips.length) return nodes;
    const inside = (n) => { const e = figures.get(n.key) ?? elementOf(n.key); return e && strips.some((s) => s.contains(e)); };
    return nodes.filter((n) => !inside(n)).map((n) => { if (n.c) n.c = unscaled(n.c); if (n.side) n.side = unscaled(n.side); for (const i of n.items ?? []) if (i.c) i.c = unscaled(i.c); return n; }).filter((n) => !(n.c && !n.c.length && ['group', 'line', 'bar'].includes(n.k)));
  };
  /** What scrolls inside a box of its own is shown as the box shows it: a
   * calendar that goes on for years stands at this month. */
  const windowOf = (el) => {
    const h = el.getBoundingClientRect();
    for (let n = el.parentElement, d = 0; n && n !== document.body && n !== document.documentElement && d < 5; n = n.parentElement, d += 1) {
      const cs = getComputedStyle(n);
      const down = /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 40 && h.height > n.clientHeight * 1.1;
      const across = /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 40 && h.width > innerWidth;
      if ((down || across) && n.clientHeight >= 90 && plain(el).length >= plain(n).length * 0.6) return n;
    }
    return el;
  };
  const pictured = (part) => {
    const el = windowOf(part);
    const scale = scaleBy(el);
    beside.set(el, scale);
    strips.push(...scale);
    const whole = boxWith(el);
    const box = { w: Math.round(whole.width), h: Math.round(whole.height) };
    const holds = [];
    for (const c of el.querySelectorAll('button, a[href], input, select, textarea, [role=button], [contenteditable], canvas, svg, img')) { if (holds.length > 200) break; if (shown(c, getComputedStyle(c))) holds.push(keyOf(c)); }
    if (el.getAttribute('role') === 'slider') holds.push(keyOf(el));
    return { k: 'island', key: keyOf(el), live: true, iw: box.w, ih: box.h, t: el.getAttribute('aria-label') || '', said: [...scale.filter((s) => s === el.previousElementSibling), el, ...scale.filter((s) => s === el.nextElementSibling)].map(plain).join(' ').slice(0, 4000), holds };
  };
  /** What the page says with boxes and no words, and a reading leaves out:
   * bars of their own lengths, or dots in a row, some filled. Small marks
   * beside names (a status, a colour) are not that. */
  const inkLost = (el, out) => {
    const box = bigBox(el);
    const worded = plain(el);
    if (box.w < 120 || box.h > innerHeight * 1.3 || (worded.length > 24 ? box.h < 48 : box.h < 8) || worded.length > 500) return false;
    if (any(out, (n) => n.edit && elementOf(n.edit)?.getAttribute('data-marble-editable') === 'write') || any(out, (n) => ['flow', 'island', 'dpml', 'deck', 'field', 'menu', 'slider', 'toggle', 'notes', 'cards', 'board', 'table', 'img', 'choose', 'rate', 'details', 'month'].includes(n.k))) return false;
    if ([...el.querySelectorAll('button, a[href], input, p, h1, h2, h3, h4')].some((c) => plain(c) || c.tagName === 'INPUT')) return false;
    const read = [];
    const gather = (ns) => { for (const n of ns ?? []) { if (['meter', 'matrix', 'lanes', 'plane', 'chips'].includes(n.k)) { const e = figures.get(n.key) ?? elementOf(n.key); if (e) read.push(e); } gather(n.c); } };
    gather(out);
    const ink = [];
    const look = (n, d) => {
      for (const c of n.children) {
        if (ink.length > 400 || SKIP.has(c.tagName) || hostChrome(c) || read.some((e) => e === c)) continue;
        const ccs = getComputedStyle(c);
        if (!shown(c, ccs)) continue;
        const b = c.getBoundingClientRect();
        const paint = bareBox(c) && !c.childElementCount && b.width >= 4 && b.height >= 4 && paintOf(c, ccs);
        if (paint && paint.by === 'pseudo') {
          // A bar drawn inside its track: as long as the bar, not the track.
          const w = parseFloat(getComputedStyle(c, '::before').width) || parseFloat(getComputedStyle(c, '::after').width) || b.width;
          ink.push({ left: b.left, top: b.top, width: Math.min(w, b.width), height: b.height });
        } else if (paint) {
          const bar = getComputedStyle(c, '::before');
          const w = bar.content && bar.content !== 'none' && hexa(bar.backgroundColor) ? parseFloat(bar.width) : 0;
          ink.push(w ? { left: b.left, top: b.top, width: Math.min(w, b.width), height: b.height } : b);
        }
        else if (d < 8) look(c, d + 1);
      }
    };
    look(el, 0);
    if (ink.length < 3) return false;
    const rows = new Map();
    for (const b of ink) { const y = Math.round((b.top + b.height / 2) / 6); rows.set(y, (rows.get(y) ?? 0) + 1); }
    // One row of them is enough with nothing beside it but its two ends
    // ("Dry", five dots, "Rainy").
    if (worded && worded.length <= 24 && box.h <= 40) return seenKids(el).filter((c) => plain(c)).length >= 2 && Math.max(...rows.values()) >= 4;
    if ([...rows.values()].filter((n) => n >= 3).length >= (worded ? 2 : 1)) return true;
    const spread = (v) => Math.max(...v) - Math.min(...v);
    return spread(ink.map((b) => b.left)) <= 3 && spread(ink.map((b) => b.width)) >= 12 && ink.every((b) => b.height <= 40);
  };
  const pictureOf = (el, cs, children, out) => {
    if (inkLost(el, out)) return pictured(el);
    const box = bigBox(el);
    if (box.h < 90 || box.w < 140 || (box.h > innerHeight * 2.2 && !forced.has(el) && el.childElementCount < 2)) return null;
    if (any(out, (n) => ['flow', 'island', 'dpml', 'deck', 'field', 'lanes', 'plane', 'matrix', 'notes', 'month'].includes(n.k))) return null;
    const writes = any(out, (n) => n.edit || (n.items ?? []).some((i) => i.edit || i.titleEdit));
    // Words the page placed by hand, here and there, not one under another.
    const placed = absKids(el).filter((c) => { const r = c.getBoundingClientRect(); return plain(c) && r.width < box.w * 0.8 && r.height < box.h * 0.8; });
    const placedWords = placed.reduce((a, c) => a + plain(c).length, 0);
    if (placed.length >= 3 && !writes && placedWords >= plain(el).length * 0.6) {
      const xs = new Set(placed.map((c) => Math.round(c.getBoundingClientRect().left / 24)));
      const ys = new Set(placed.map((c) => Math.round(c.getBoundingClientRect().top / 24)));
      if (xs.size >= 2 && ys.size >= 2) return pictured(el);
    }
    // A reading that lost what the page says is worse than the page.
    const all = plain(el);
    if (all.length < 24 || all.length > 6000 || el.childElementCount < 2) return null;
    const kept = told(out);
    if (keptOf(all, kept) >= (writes ? 0.4 : 0.55)) return null;
    // Only the part that lost them: what stands around it is read as it was.
    const lost = (n) => { const t = plain(n); return (1 - keptOf(t, kept)) * (t.match(/[\p{L}\p{N}]+/gu) ?? []).length; };
    let at = el;
    for (let d = 0; d < 12; d += 1) {
      const whole = lost(at);
      const next = seenKids(at).filter((c) => { const b = bigBox(c); return b.h >= 72 && b.w >= 120; }).map((c) => [c, lost(c)]).sort((a, b) => b[1] - a[1])[0];
      if (!next || next[1] < whole * 0.75) break;
      at = next[0];
    }
    if (at === el) return box.h > innerHeight * 2.2 ? null : pictured(el);
    if (bigBox(at).h > innerHeight * 2.2 || forced.has(at)) return null;
    forced.add(at);
    return walk(el);
  };

  // A grid of marks says little in words; a grid that says a lot is a table.
  const saysEnough = (el, node) => { const t = plain(el); return (t.length < 200 && (t.match(/\p{L}{4,}/gu) ?? []).length < 4) || keptOf(t, told(node)) >= 0.6; };

  const loose_ = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());

  function walk(el) {
    if (budget <= 0) return null;
    if (SKIP.has(el.tagName) || hostChrome(el) || taken.has(el)) return null;
    // A deck stands for the cards it names wherever they are, so it is read
    // even when its own box is empty.
    if (el.hasAttribute('data-marble-deck')) return deckNode(el);
    const cs = getComputedStyle(el);
    if (!shown(el, cs)) return null;
    budget -= 1;
    const tag = el.tagName;

    if (dpRegions?.has(el)) return dpmlNode(el);

    // A note, or any editable area holding lines, is one writing surface.
    if (isFlow(el)) return flowNode(el);

    // A page's formatting bar: the app puts it above the keyboard.
    if (el.getAttribute('role') === 'toolbar') {
      const tools = kids(el).flatMap((n) => (n.k === 'group' || n.k === 'section' || n.k === 'bar' ? n.c ?? [] : [n])).filter((n) => n.k === 'button' || n.k === 'check' || n.k === 'menu');
      if (tools.length >= 2) return { k: 'tools', key: keyOf(el), t: el.getAttribute('aria-label') || '', c: tools };
    }

    // A choice comes first: its options are buttons, and it is one control.
    if (el.childElementCount >= 3 && el.childElementCount <= 40 && drawnButtons(seenKids(el))) return pictured(el);
    const chosen = choice(el);
    if (chosen) return chosen;

    if (tag === 'IMG') {
      const r = el.getBoundingClientRect();
      if (r.width < 40 && r.height < 40) return null;
      return { k: 'img', key: keyOf(el), src: el.currentSrc || el.src, alt: el.alt || '', ar: el.naturalWidth && el.naturalHeight ? el.naturalWidth / el.naturalHeight : r.width / Math.max(1, r.height) };
    }
    // The page can say how a part goes to the phone, where its author knows
    // better than a reading of it: data-marble-phone="picture" (as the page
    // draws it), "skip" (not on a phone).
    if (forced.has(el)) return pictured(el);
    const asked = el.getAttribute('data-marble-phone');
    if (asked === 'skip') return null;
    if (asked === 'picture') return pictured(el);

    // A slider the page made itself (a day and an hour picked off a grid) says
    // where it stands by how it is drawn.
    if (el.getAttribute('role') === 'slider' && tag !== 'INPUT' && el.childElementCount >= 2 && bigBox(el).h >= 60 && plain(el)) return pictured(el);

    if (MEDIA.has(tag) || el.hasAttribute('data-marble-canvas')) {
      const box = bigBox(el);
      if (box.w < 48 && box.h < 48) return null;
      if (!MEDIA.has(tag) && plain(el)) return { ...pictured(el), t: el.getAttribute('aria-label') || el.getAttribute('title') || '' };
      return { k: 'island', key: keyOf(el), iw: box.w, ih: box.h, t: el.getAttribute('aria-label') || el.getAttribute('title') || '' };
    }
    if (tag === 'HR') return { k: 'rule', key: keyOf(el) };

    // A label drawn as the button for a field hidden inside it.
    if (tag === 'LABEL') {
      const inner = el.querySelector('input[type=radio], input[type=checkbox]');
      if (inner && !inner.disabled && el.querySelectorAll('input, select, textarea').length === 1) return { ...control(inner, getComputedStyle(inner)), t: plain(el) || labelFor(inner) };
    }

    // A whole panel that can be pressed (a card's head that folds it) still
    // holds its own words and buttons: they are read, not its name alone.
    const panel = interactive(el) && !/^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(tag) && el.childElementCount >= 2
      && (el.querySelector('button, a[href], input, select, textarea, [role=button], [data-marble-toggle], [contenteditable]') || plain(el).length > 120);
    if (interactive(el) && tag !== 'SUMMARY' && !panel) {
      // A link or button wrapping a whole card reads as the card, pressable.
      const r = el.getBoundingClientRect();
      if ((tag === 'A' || tag === 'BUTTON') && !textLeaf(el) && cardLike(el) && ((r.height >= 56 && plain(el).length > 40) || (r.width >= innerWidth * 0.6 && r.height >= 32 && seenKids(el).length >= 2))) {
        return { k: 'cards', key: `${keyOf(el)}:one`, layout: 'list', items: [{ key: keyOf(el), ...summary(el), press: true }] };
      }
      return control(el, cs);
    }

    if (tag === 'DETAILS') {
      const summaryEl = el.querySelector(':scope > summary');
      const body = [...el.children].filter((c) => c !== summaryEl).flatMap((c) => {
        const n = walk(c);
        return n ? (Array.isArray(n) ? n : [n]) : [];
      });
      return { k: 'details', key: keyOf(el), t: summaryEl ? plain(summaryEl) : 'Details', open: el.open, toggle: summaryEl ? keyOf(summaryEl) : null, c: body };
    }

    if (tag === 'TABLE') {
      // A table can be a figure too: a Gantt chart in rows, or a plate of
      // coloured wells.
      const lanes = figureRows(el, [...el.rows].filter((r) => shown(r, getComputedStyle(r))));
      if (lanes) return lanes;
      const cells = [...el.querySelectorAll('td, th')];
      if (cells.length >= 12 && new Set(cells.map((c) => paintOf(c)?.c ?? '-')).size >= 3) {
        const m = matrixOf(el, cells);
        if (m && saysEnough(el, m)) return m;
      }
      return table(el);
    }

    // A fill in a track, a progress bar or a meter: its value, not nothing.
    if (tag === 'PROGRESS' || tag === 'METER' || /^(progressbar|meter)$/.test(el.getAttribute('role') || '') || (el.childElementCount && el.childElementCount <= 2 && !el.textContent.trim())) {
      const meter = meterOf(el, cs);
      if (meter) return meter;
    }

    if ((tag === 'UL' || tag === 'OL' || tag === 'P' || tag === 'DIV') && el.childElementCount >= 2 && el.childElementCount <= 12 && !loose_(el) && plain(el).length <= 300) {
      const legend = legendOf(el, seenKids(el));
      if (legend) return legend;
    }

    if ((tag === 'UL' || tag === 'OL') && el.children.length) {
      const items = [...el.children].filter((li) => li.tagName === 'LI' && shown(li, getComputedStyle(li)));
      // What a deck's cards are judged against is read as running text: each
      // line its name, and how it is done here on a line under it.
      if (deckReading && items.length && items.every((li) => plain(li) && !li.querySelector('ul, ol, table, button, input, select, textarea, a[href], img, svg, canvas, h1, h2, h3, h4, p'))) {
        return {
          k: 'list', key: keyOf(el), ordered: tag === 'OL',
          items: items.map((li) => {
            const under = [...li.children].filter((c) => plain(c) && getComputedStyle(c).display === 'block');
            const name = [...li.childNodes].filter((n) => !under.includes(n)).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
            const item = listItem(li);
            return { key: item.key, value: item.value, press: item.press, t: [name, ...under.map(plain)].filter(Boolean).join('\n') };
          }),
        };
      }
      if (items.length && items.every((li) => lineOnly(li)) && items.every((li) => textLeaf(li) || li.querySelector(':scope > input[type=checkbox], :scope > [data-marble-toggle], :scope > label > input[type=checkbox]'))) {
        return {
          k: 'list', key: keyOf(el), ordered: tag === 'OL',
          sortable: el.hasAttribute('data-marble-sortable') || undefined,
          items: items.map((li) => listItem(li)).filter((i) => i.t || i.edit || i.check),
        };
      }
    }

    if (textLeaf(el)) {
      if (!plain(el) && !writable(el)) return null;
      // An empty line with nothing to say what goes in it can't be seen on the
      // page either.
      if (!plain(el) && writable(el) && !(el.getAttribute('data-ph') || el.getAttribute('data-placeholder') || el.getAttribute('aria-placeholder')) && (getComputedStyle(el, '::before').content || 'none') === 'none') return null;
      if (!plain(el) && writable(el)) return { ...textNode(el, cs) ?? { k: 'text', key: keyOf(el), t: '' }, edit: keyOf(el), raw: '', ph: el.getAttribute('data-ph') || el.getAttribute('data-placeholder') || '' };
      return textNode(el, cs);
    }

    const children = [...el.children].filter((c) => !SKIP.has(c.tagName) && !hostChrome(c) && shown(c, getComputedStyle(c)));

    // A month, or a chart to fill in, before anything reads its rows as lanes.
    if (children.length >= 4 && (gridOfCells(children) || sevenAcross(cs, children))) return monthOf(el, cs, children) ?? pictured(el);
    if (children.length >= 4 && emptyCells(el, cs, children)) return pictured(el);
    const stars = ratingOf(el, children);
    if (stars) return stars;
    if (plannerOf(cs, children) || staffOf(el)) return pictured(el);
    // Figures, read by where things sit: rows on a shared axis, marks on two
    // axes, a grid of cells.
    const figure = figureIn(el, cs, children);
    if (figure && !holdsMonth(el)) return figure;
    // Rows that are each one button are a list to press, not rows of cells.
    if (children.length >= 12 || (children.length >= 2 && !children.every((c) => interactive(c)) && children.every((c) => c.childElementCount >= 5 && signature(c) === signature(children[0])))) {
      const pool = children.length >= 12 ? children : children.flatMap((c) => [...c.children].filter((k) => !SKIP.has(k.tagName) && shown(k, getComputedStyle(k))));
      const m = matrixOf(el, pool);
      if (m && saysEnough(el, m)) return m;
    }

    if (drawnWithBoxes(el, children)) return pictured(el);

    const grouped = children.length >= 1 ? collection(el, cs, children) : null;
    if (grouped) return pictureOf(el, cs, children, grouped) ?? grouped;

    // Text sitting loose beside elements (a label then a button) is a line of its own.
    const loose = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.trim()).join(' ');
    // Links that only jump down this page: the app's own Contents does that.
    if (children.length >= 4 && children.map(core).every((c) => c.tagName === 'A' && /^#./.test(c.getAttribute('href') || ''))) {
      const there = children.map(core).filter((c) => document.getElementById(decodeURIComponent(c.getAttribute('href').slice(1))));
      if (there.length >= children.length * 0.8) { jumps.push(...there); return null; }
    }
    const pairs = tag === 'DL' ? pairsOf(el) : pairedOf(el, cs, children);
    if (pairs) return pairs;
    const few = children.length >= 2 ? statsOf(el, children) : null;
    if (few) return few;

    let out = kids(el);
    if (!out.length && !loose) return inkLost(el, out) ? pictured(el) : null;
    if (loose && loose.length > 1) out.unshift({ k: 'text', key: `${keyOf(el)}:t`, t: md(loose.replace(/\s+/g, ' ')) });

    // A bar fixed to an edge of the window is chrome; its controls go to the
    // native bars and its words, which repeat the title, go away.
    if ((cs.position === 'fixed' || cs.position === 'sticky') && out.length) {
      const r = el.getBoundingClientRect();
      if (r.width >= innerWidth * 0.8 && r.height <= 160) {
        const edge = r.top <= 80 ? 'top' : r.bottom >= innerHeight - 100 ? 'bottom' : null;
        if (edge) { const one = lineOf(el, cs, children, out); return { k: 'bar', key: keyOf(el), edge, c: one && out.every((n) => n.k === 'text') ? [one] : out }; }
      }
    }

    // What the page sets on one line stays on one line: a name with its
    // count, a heading with its button.
    const line = lineOf(el, cs, children, out);
    if (line) return inkLost(el, out) ? pictured(el) : line;
    const live = pictureOf(el, cs, children, out);
    if (live) return live;

    // A box with a heading of its own is a section; anything else dissolves.
    const isBox = /^(SECTION|ARTICLE|ASIDE|NAV|FORM|FIELDSET|FIGURE|DIALOG|MAIN|HEADER|FOOTER|DIV)$/.test(tag);
    if (isBox && out.length >= 2 && out[0].k === 'text' && out[0].h && out[0].h >= 2 && !out[0].edit) {
      return { k: 'section', key: keyOf(el), t: out[0].t, level: out[0].h, c: out.slice(1) };
    }
    if (isBox && out.length >= 2 && out[0].k === 'line' && out[0].c[0].k === 'text' && out[0].c[0].h >= 2 && !out[0].c[0].edit) {
      return { k: 'section', key: keyOf(el), t: out[0].c[0].t, level: out[0].c[0].h, side: out[0].c.slice(1), c: out.slice(1) };
    }
    if (tag === 'FIGURE' || tag === 'BLOCKQUOTE' || tag === 'ASIDE') {
      if (out.length) return { k: 'group', key: keyOf(el), quote: tag === 'BLOCKQUOTE' || undefined, c: out };
    }
    // A card-shaped box on its own (a border or a background unlike the
    // page's, rounded) stays a box, so a lone panel reads as one.
    const boxed = (hex(cs.backgroundColor) && cs.backgroundColor !== getComputedStyle(document.body).backgroundColor && parseFloat(cs.borderRadius) >= 6) || (parseFloat(cs.borderTopWidth) >= 1 && parseFloat(cs.borderRadius) >= 6);
    if (boxed && out.length >= 2 && el.getBoundingClientRect().width < innerWidth * 0.98) return { k: 'group', key: keyOf(el), c: out };
    return out;
  }

  // A line of a list says one thing. One that also carries a price, a note or
  // a button is a row, and is read as one.
  const lineOnly = (li) => {
    let leaves = 0;
    const visit = (n) => {
      for (const c of n.children) {
        if (SKIP.has(c.tagName) || hostChrome(c)) continue;
        const cs = getComputedStyle(c);
        if (!shown(c, cs)) continue;
        if (c.tagName === 'IMG' || (MEDIA.has(c.tagName) && bigBox(c).w > 40)) { leaves += 2; continue; }
        if (c.tagName === 'LABEL') { visit(c); continue; }
        if (interactive(c) && c.tagName !== 'A') { if (!c.hasAttribute('data-marble-toggle') && !(c.tagName === 'INPUT' && c.type === 'checkbox')) leaves += 1; continue; }
        if (textLeaf(c)) { if (plain(c) || writable(c)) leaves += 1; } else visit(c);
      }
    };
    if (textLeaf(li)) return true;
    visit(li);
    if ([...li.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) leaves += 1;
    return leaves <= 1 || [...li.querySelectorAll('*')].every((c) => INLINE.has(c.tagName) || c.tagName === 'INPUT' || hostChrome(c) || inChrome(c)) && !li.querySelector('button') && leaves <= 1;
  };

  const listItem = (li) => {
    const box = li.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > [data-marble-toggle]');
    const item = { key: keyOf(li) };
    // A numbered line keeps the number the page gave it (<li value>), and a
    // line that is a button is pressed when tapped.
    if (li.parentElement?.tagName === 'OL' && li.getAttribute('value')) item.value = li.getAttribute('value');
    if (li.getAttribute('role') === 'button') item.press = true;
    if (box) {
      const cs = getComputedStyle(box);
      item.check = control(box, cs);
      const clone = li.cloneNode(true);
      clone.querySelectorAll('input').forEach((i) => i.remove());
      item.t = md(plain(box.tagName === 'INPUT' ? clone : li));
    } else {
      item.t = runs(li).trim();
    }
    if (writable(li) || li.querySelector('[contenteditable]')?.isContentEditable) {
      const host = writable(li) ? li : li.querySelector('[contenteditable]');
      item.edit = keyOf(host);
      item.raw = wrote(host);
    }
    if (li.hasAttribute('data-marble-removable')) item.removable = true;
    return item;
  };

  const table = (el) => {
    const rows = [...el.rows].slice(0, 300).filter((r) => shown(r, getComputedStyle(r)));
    if (!rows.length) return null;
    const cellOf = (cell) => {
      const c = { t: (textLeaf(cell) ? runs(cell) : md(plain(cell))).trim(), key: keyOf(cell) };
      const pressed = [...cell.querySelectorAll('button, [role=button], [data-marble-toggle], input[type=checkbox], select')].filter((b) => shown(b, getComputedStyle(b)) && !inChrome(b)).slice(0, 4).map((b) => control(b, getComputedStyle(b))).filter(Boolean);
      if (pressed.length) { c.c = pressed; for (const b of pressed) if (b.t && c.t.endsWith(md(b.t))) c.t = c.t.slice(0, -md(b.t).length).trim(); }
      const host = writable(cell) ? cell : cell.querySelector('[contenteditable]');
      if (host?.isContentEditable) {
        c.edit = keyOf(host);
        c.raw = wrote(host);
      }
      return c;
    };
    const headRow = el.tHead?.rows?.[0] ?? (rows[0].cells[0]?.tagName === 'TH' ? rows[0] : null);
    const body = rows.filter((r) => r !== headRow);
    return {
      k: 'table', key: keyOf(el),
      head: headRow ? [...headRow.cells].map((c) => plain(c)) : null,
      rows: body.map((r) => ({ key: keyOf(r), cells: [...r.cells].map(cellOf) })),
    };
  };

  // ------------------------------------------------------------------ the page

  const tokens = () => {
    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    const v = (name) => hex(root.getPropertyValue(name).trim()) || hex(body.getPropertyValue(name).trim());
    const paper = v('--paper') || hex(body.backgroundColor) || hex(root.backgroundColor);
    return {
      paper,
      card: v('--card'),
      ink: v('--ink') || hex(body.color),
      muted: v('--muted'),
      line: v('--line'),
      accent: v('--accent-ink') || v('--accent'),
      font: serifOf(body),
      dark: matchMedia('(prefers-color-scheme: dark)').matches,
    };
  };

  // A heading followed by its content, with no box around them, still reads
  // as a section: everything up to the next heading of its level or above.
  const sectionize = (nodes) => {
    const out = [];
    let open = null;
    for (const node of nodes) {
      if (node.c && node.k !== 'line') node.c = sectionize(node.c);
      if (node.k === 'line' && node.c[0].k === 'text' && node.c[0].h >= 2 && !node.c[0].edit && (!open || node.c[0].h <= open.level)) {
        // A heading with its count or its buttons beside it keeps them.
        open = { k: 'section', key: `${node.key}:s`, t: node.c[0].t, level: node.c[0].h, side: node.c.slice(1), c: [] };
        out.push(open);
        continue;
      }
      const heads = node.k === 'text' && node.h && node.h >= 2 && !node.edit;
      if (heads && (!open || node.h <= open.level)) {
        open = { k: 'section', key: `${node.key}:s`, t: node.t, level: node.h, c: [] };
        out.push(open);
        continue;
      }
      if (node.k === 'section' && open && node.level <= open.level) open = null;
      if (open) open.c.push(node);
      else out.push(node);
    }
    return out.filter((n) => n.k !== 'section' || n.c.length || n.t);
  };


  // ------------------------------------------------------------------ tidying
  //
  // What reads well on a page can read twice on a phone. Two passes over the
  // finished tree. A short label set beside a field ("Tempo [107] BPM")
  // becomes the field's own label and unit, so the field says it once. And a
  // table of contents whose rows repeat the sections the phone already lists
  // goes, because on a phone the list of sections is the contents.

  const wordsOf_ = (t) => String(t ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\([\\`*_[\]<>#~|])/g, '$1')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const shortLine = (n, max) => n && n.k === 'text' && !n.h && !n.edit && !n.eyebrow && !n.quote
    && /[\p{L}\p{N}%°$€£¥#+−-]/u.test(wordsOf_(n.t)) && wordsOf_(n.t).length <= max && !/[.!?]$/.test(wordsOf_(n.t));
  const LABELLED = new Set(['field', 'menu', 'slider']);
  // What a number is counted in: "BPM", "s", "kg", "%", "°C", "min".
  const UNIT = /^([A-Z]{1,5}|[a-zµ]{1,4}|[%°$€£¥][A-Za-z]?|[a-z]+\/[a-z]+)$/;

  const labelled = (nodes) => {
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.c) n.c = labelled(n.c);
      for (const item of n.items ?? []) if (item.c) item.c = labelled(item.c);
      const next = nodes[i + 1];
      // Words the control already says as its own label, set beside it again.
      if (next && LABELLED.has(next.k) && next.seen && shortLine(n, 40) && wordsOf_(n.t).replace(/:$/, '') === wordsOf_(next.t)) continue;
      // A hint the control above already carries.
      if (n.k === 'text' && !n.edit && out.at(-1)?.note && wordsOf_(n.t) === out.at(-1).note.trim()) continue;
      // The number a slider stands at, which the native one shows itself.
      if (n.k === 'text' && !n.edit && out.at(-1)?.k === 'slider' && wordsOf_(n.t) === String(out.at(-1).num)) continue;
      // A meter takes the short words before it as its name, and a number
      // after it as its reading.
      // An arrow or a dash between two fields ("9:30 → 10:00") says no more
      // than that one follows the other, which a phone's rows say already.
      if (n.k === 'text' && !n.edit && next && LABELLED.has(next.k) && LABELLED.has(out.at(-1)?.k) && /^[→↦>–—-]$/.test(wordsOf_(n.t))) continue;
      if (next && next.k === 'meter' && !next.t && shortLine(n, 40)) {
        next.t = wordsOf_(n.t).replace(/:$/, '');
        continue;
      }
      if (n.k === 'meter' && !n.val && next && shortLine(next, 16) && /\d/.test(wordsOf_(next.t))) {
        n.val = wordsOf_(next.t);
        out.push(n);
        i += 1;
        continue;
      }
      if (next && LABELLED.has(next.k) && !next.seen && shortLine(n, 32)) {
        if (next.t && next.t !== wordsOf_(n.t)) next.name = next.t;
        next.t = wordsOf_(n.t).replace(/:$/, '');
        next.seen = true;
        continue;
      }
      // A slider's hint that opens on its own reading ("0 dB  Level of the
      // voice") gives the reading's unit, and the slider shows the number.
      if (n.k === 'slider' && n.note) {
        const reading = n.note.match(/^[-+−]?[\d.,]+\s*([A-Za-z%°µ]{1,4})?(\s+|$)/);
        if (reading) {
          if (reading[1] && !n.unit) n.unit = reading[1];
          n.note = n.note.slice(reading[0].length).trim() || undefined;
        }
      }
      out.push(n);
      const after = nodes[i + 2];
      const counted = n.k === 'slider' || (n.k === 'field' && /^(number|text|range|)$/.test(n.type ?? ''));
      if (counted && !n.unit && next && shortLine(next, 5) && UNIT.test(wordsOf_(next.t)) && !(after && LABELLED.has(after.k))) {
        n.unit = wordsOf_(next.t);
        i += 1;
      }
    }
    return out;
  };

  // The sections of a long page, for the menu that jumps to them.
  const contentsOf = (nodes) => {
    const at = (list) => list.filter((n) => n.k === 'section' && n.t).map((n) => ({ t: wordsOf_(n.t).slice(0, 80), key: n.key }));
    let found = at(nodes);
    for (let i = 0; found.length < 3 && i < nodes.length; i += 1) if (nodes[i].c) { const inner = at(nodes[i].c); if (inner.length > found.length) found = inner; }
    return found.length >= 4 ? found.slice(0, 60) : undefined;
  };

  const titleOf_ = (t) => wordsOf_(t).toLowerCase().replace(/^[\d.]+\s*[·.:)\-–—]?\s*/, '').trim();

  const contentsGone = (nodes) => {
    const named = new Set();
    const gather = (list) => {
      for (const n of list) {
        if (n.k === 'section' && n.t) named.add(titleOf_(n.t));
        if (n.k === 'cards') for (const item of n.items ?? []) if (item.title && (item.c?.length ?? 0) > 2) named.add(titleOf_(item.title));
        if (n.c) gather(n.c);
      }
    };
    gather(nodes);
    if (named.size < 3) return nodes;
    const rows = (n) => {
      if (n.k === 'cards') return (n.items ?? []).every((item) => (item.c?.length ?? 0) <= 2) ? n.items.map((item) => item.title) : null;
      if (n.k === 'list') return n.items?.map((item) => item.t);
      if (n.k === 'group' || n.k === 'bar') return (n.c ?? []).every((c) => c.k === 'button') ? n.c.map((c) => c.t) : null;
      return null;
    };
    const isContents = (n) => {
      const titles = rows(n);
      if (!titles || titles.length < 3) return false;
      const hits = titles.filter((t) => named.has(titleOf_(t))).length;
      return hits / titles.length >= 0.8;
    };
    const prune = (list) => list.filter((n) => !isContents(n)).map((n) => (n.c ? { ...n, c: prune(n.c) } : n));
    return prune(nodes);
  };

  // Two or more controls in a row (a field, a menu, a switch, a slider) are
  // a form, drawn as one card of rows the way Settings draws one.
  // Only a control with a name joins one: a bare field (a search box, a
  // place to type a note) keeps its own box and placeholder.
  const FORMED = (n) => Boolean(n.t && String(n.t).trim()) && ((n.k === 'field' && !n.multi) || n.k === 'menu' || n.k === 'slider' || (n.k === 'toggle' && !n.radio));
  const formed = (nodes) => {
    const out = [];
    let run = [];
    const flush = () => {
      if (run.length >= 2) out.push({ k: 'group', key: `${run[0].key}:form`, form: true, c: run });
      else out.push(...run);
      run = [];
    };
    for (const n of nodes) {
      // Small controls set on one line (a ticket's priority, size and kind)
      // stay small and on their line.
      if (n.k === 'line') { flush(); out.push(n); continue; }
      if (n.c) n.c = formed(n.c);
      for (const item of n.items ?? []) if (item.c) item.c = formed(item.c);
      if (FORMED(n)) run.push(n);
      else { flush(); out.push(n); }
    }
    flush();
    return out;
  };

  /** What a button sets, when what it does is set one value ("set felt=right"),
   * and whether the thing it belongs to holds that value now. */
  const setsOf = (n) => {
    const el = n?.k === 'button' ? elementOf(n.key) : null;
    const m = /^set\s+([\w-]+)\s*=\s*([^;]+)$/.exec(el?.getAttribute?.('data-marble-do')?.trim() ?? '');
    if (!m) return null;
    const of = el.closest('[data-marble-part]');
    const now = of?.getAttribute(`data-${m[1]}`);
    return { name: m[1], of, on: Boolean(now) && now === m[2].trim().replace(/^'|'$/g, '').replace(/\s+/g, '-') };
  };

  // Neighbouring radio buttons are one choice, and so are neighbouring
  // buttons that each set the same value, once one of them is the value.
  const chosenOf = (nodes) => {
    const out = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (n.c) n.c = chosenOf(n.c);
      for (const item of n.items ?? []) if (item.c) item.c = chosenOf(item.c);
      const set = setsOf(n);
      if (set) {
        const same = [[n, set]];
        for (let next; (next = setsOf(nodes[i + same.length])) && next.name === set.name && next.of === set.of;) same.push([nodes[i + same.length], next]);
        if (same.length >= 2 && same.length <= 8 && same.filter(([, v]) => v.on).length === 1 && same.every(([b]) => b.t && b.t.length <= 24)) {
          out.push({ k: 'choose', key: `${n.key}:set`, opts: same.map(([b, v]) => ({ key: b.key, t: b.t, on: v.on })), look: false });
          i += same.length - 1;
          continue;
        }
      }
      if (!(n.k === 'toggle' && n.radio)) { out.push(n); continue; }
      const name = elementOf(n.key)?.name;
      const run = [n];
      while (nodes[i + 1]?.k === 'toggle' && nodes[i + 1].radio && elementOf(nodes[i + 1].key)?.name === name) run.push(nodes[i += 1]);
      if (run.length >= 2 && run.every((r) => r.t && r.t.length <= 24)) out.push({ k: 'choose', key: `${n.key}:radio`, opts: run.map((r) => ({ key: r.key, t: r.t, on: r.on })), look: false });
      else out.push(...run);
    }
    return out;
  };

  // A tick with no name of its own, and the words beside it, are one line of
  // a checklist; lines one under another are one checklist.
  const ticked = (nodes) => {
    const out = [];
    const add = (item) => {
      const was = out.at(-1);
      if (was?.ticklist) was.items.push(item);
      else out.push({ k: 'list', key: `${item.key}:ticks`, ticklist: true, items: [item] });
    };
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (n.c) n.c = ticked(n.c);
      for (const item of n.items ?? []) if (item.c) item.c = ticked(item.c);
      const next = nodes[i + 1];
      const nameless = (n.k === 'toggle' && !n.radio && (!n.t || /^(done|tick|toggle|check)\b/i.test(n.t)) && !n.seen) || (n.k === 'check' && n.plainLabel);
      if (nameless && next?.k === 'text' && !next.h && !next.eyebrow && (next.t || next.edit) && !(nodes.length === 2 && wordsOf_(next.t).length > 160)) {
        add({ key: n.key, t: next.t, edit: next.edit, raw: next.raw, check: { k: n.k, key: n.key, t: n.t, on: n.on } });
        i += 1;
        continue;
      }
      // A row that is only such a line.
      if (n.k === 'group' && n.c?.length === 1 && n.c[0].ticklist && n.c[0].items.length === 1) { add({ ...n.c[0].items[0], key: n.key, removable: n.removable }); continue; }
      out.push(n);
    }
    return out;
  };
  const tidy = (nodes) => formed(contentsGone(labelled(ticked(chosenOf(unscaled(nodes))))));


  // ------------------------------------------------------------------ a deck
  //
  // A page that asks the same question of many things (rate each step, sort
  // each photo, keep or drop each row) can say so on one element, and the app
  // deals the things out as cards to swipe, one at a time, instead of drawing
  // them as a long page. The element names, by selectors, what the cards are
  // and the parts the app needs; the page keeps every card where it is and
  // keeps every answer the way it always does:
  //
  //   data-marble-deck="<the question each card answers>"
  //   data-marble-deck-cards     the cards, in order (from the document)
  //   data-marble-deck-group     cards that share a context (closest() of a card)
  //   data-marble-deck-head      a card's own words, its title (inside a card)
  //   data-marble-deck-body      a card's further lines (inside a card; italic
  //                              ones are quotes)
  //   data-marble-deck-context   what a group's cards are judged against
  //                              (inside a group), read when the app asks
  //   data-marble-deck-note      a group's writable note (inside a group)
  //   data-marble-deck-choices   a card's answer buttons (inside a card): their
  //                              value is data-v, data-marble-value or value,
  //                              the chosen one aria-pressed="true"
  //   data-marble-deck-answer    the attribute on a card that holds its answer
  //   data-marble-deck-swipe     "right:<value> left:<value> up:<value>"
  //   data-marble-deck-ramp      sprint lengths, in cards: "10 20 30"
  //   data-marble-deck-noun      what one card is called: "step"
  //   data-marble-deck-group-noun what one group is called: "workflow"
  //   data-marble-deck-order     the answer buttons left to right, by value:
  //                              "part unsure none full" (the thumb's end last)
  //   data-marble-deck-picks     the attribute on a card that lists the
  //                              context lines it is matched to, by number:
  //                              data-t="3 5". A tap on a context line that is
  //                              a button presses it with the card in focus
  //                              (act 'deck-pick'), so the page files the match.
  //   data-marble-deck-help      how to answer a card (inside a card): the
  //                              app shows it on request (act 'deck-read'),
  //                              so a long codebook is not sent with every card.
  //
  // A card whose buttons differ from the first card's (each card asks its own
  // question: code the aim, then the shape, then the cadence) carries its own
  // answers, and the app shows that card's.
  //
  // Answering presses the card's own button (act 'deck'), so the page files it.

  const deckParts = (el) => {
    const a = (n) => el.getAttribute(`data-marble-deck-${n}`) || '';
    const safe = (fn, fallback) => {
      try {
        return fn();
      } catch {
        return fallback;
      }
    };
    return {
      cards: safe(() => (a('cards') ? [...document.querySelectorAll(a('cards'))] : []), []),
      a,
      inside: (root, name) => (a(name) ? safe(() => [...root.querySelectorAll(a(name))], []) : []),
      groupOf: (card) => (a('group') ? safe(() => card.closest(a('group')), null) : null),
    };
  };
  const choiceValue = (b) => b.getAttribute('data-v') ?? b.getAttribute('data-marble-value') ?? b.value ?? '';
  const choiceWords = (b) => {
    const own = [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').replace(/\s+/g, ' ').trim();
    // The key that does the same on a keyboard is not part of the answer.
    const keys = [...b.querySelectorAll('kbd')].map(plain).filter(Boolean);
    let all = plain(b);
    for (const k of keys) if (all.endsWith(k)) all = all.slice(0, -k.length).trim();
    return own || b.getAttribute('aria-label') || all || plain(b);
  };
  const deckOf = (el) => (el?.hasAttribute?.('data-marble-deck') ? el : document.querySelector('[data-marble-deck]'));

  function deckNode(el) {
    const { cards, a, inside, groupOf } = deckParts(el);
    const answerAttr = a('answer');
    const picksAttr = a('picks');
    const groups = [];
    const groupAt = new Map();
    let choices = null;
    const out = cards.map((card) => {
      const g = groupOf(card) ?? card;
      if (!groupAt.has(g)) {
        groupAt.set(g, groups.length);
        taken.add(g);
        const head = g === card ? null : g.querySelector('h1, h2, h3, h4, h5, h6');
        const note = g === card ? null : inside(g, 'note')[0];
        const group = { key: keyOf(g), t: head ? plain(head) : '' };
        if (note) {
          group.nk = keyOf(note);
          group.nt = (note.innerText ?? '').replace(/\n$/, '');
          group.ph = note.getAttribute('data-ph') || '';
        }
        groups.push(group);
      }
      taken.add(card);
      const head = inside(card, 'head')[0];
      const buttons = inside(card, 'choices');
      const own = buttons.map((b) => ({ v: choiceValue(b), t: choiceWords(b) }));
      if (!choices && own.length) choices = own;
      const pressed = buttons.find((b) => b.getAttribute('aria-pressed') === 'true');
      const v = (answerAttr ? card.getAttribute(answerAttr) : null) ?? (pressed ? choiceValue(pressed) : null);
      const body = inside(card, 'body').map((b) => {
        const line = { t: plain(b) };
        if (getComputedStyle(b).fontStyle === 'italic') line.q = true;
        return line;
      }).filter((line) => line.t);
      const item = { key: keyOf(card), g: groupAt.get(g), t: head ? plain(head) : plain(card).slice(0, 300) };
      if (body.length) item.s = body;
      if (v) item.v = v;
      const picks = picksAttr ? (card.getAttribute(picksAttr) || '').split(/\s+/).filter(Boolean) : [];
      if (picks.length) item.p = picks;
      if (own.length && choices && (own.length !== choices.length || own.some((c, i) => c.v !== choices[i].v || c.t !== choices[i].t))) item.ch = own;
      const help = inside(card, 'help')[0];
      if (help) item.hk = keyOf(help);
      if (!buttons.length) item.wait = true;
      return item;
    });
    // The list that holds the groups is the deck's now, so the page under it
    // is not drawn a second time as a long list.
    const holders = new Set([...groupAt.keys()].map((g) => g.parentElement));
    if (holders.size === 1) {
      const holder = [...holders][0];
      if (holder && holder !== document.body && [...holder.children].every((c) => groupAt.has(c) || SKIP.has(c.tagName))) taken.add(holder);
    }
    const swipe = {};
    for (const part of a('swipe').split(/\s+/)) {
      const [dir, v] = part.split(':');
      if (/^(right|left|up|down)$/.test(dir) && v) swipe[dir] = v;
    }
    const ramp = a('ramp').split(/\s+/).map(Number).filter((n) => n > 0);
    const order = a('order').split(/\s+/).filter(Boolean);
    budget -= 1;
    return {
      k: 'deck',
      key: keyOf(el),
      t: el.getAttribute('data-marble-deck') || '',
      noun: a('noun') || 'card',
      gnoun: a('group-noun') || undefined,
      ready: Boolean(choices) && out.every((c) => !c.wait),
      choices: choices ?? [],
      swipe,
      ramp: ramp.length ? ramp : undefined,
      order: order.length ? order : undefined,
      groups,
      cards: out.map(({ wait, ...c }) => c),
    };
  }

  /** Reads a part the page is not showing now (the next workflow of a deck)
   * as it will stand when it is shown: lines with no boxes read as nothing.
   * Done from a stylesheet of its own, so no element on the page changes. */
  const asShown = (el, read) => {
    const hidden = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).display === 'none') hidden.push(n);
    if (!hidden.length) return read();
    const pick = (n) => {
      const id = n.getAttribute('data-marble-id');
      if (id) return `[data-marble-id="${CSS.escape(id)}"]`.repeat(6);
      const path = [];
      for (let m = n; m && m !== document.documentElement; m = m.parentElement) path.unshift(`:nth-child(${[...m.parentElement.children].indexOf(m) + 1})`);
      return `:root > ${path.join(' > ')}`;
    };
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(hidden.map((n) => `${pick(n)} { display: block !important; }`).join('\n'));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    try { return read(); } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sheet); }
  };

  /** What a group's cards are judged against, as the app's nodes. */
  const deckContext = (group) => {
    const deck = deckOf(null);
    if (!deck || !group) return [];
    const ctx = deckParts(deck).inside(group, 'context')[0];
    if (!ctx) return [];
    const bcs = getComputedStyle(document.body);
    base = parseFloat(bcs.fontSize) || 16;
    inkColour = bcs.color;
    budget = 3000;
    deckReading = true;
    try {
      return asShown(ctx, () => kids(ctx));
    } finally {
      deckReading = false;
    }
  };

  /** How to answer a card, as the app's nodes, read when it is asked for. */
  const deckRead = (el) => {
    const bcs = getComputedStyle(document.body);
    base = parseFloat(bcs.fontSize) || 16;
    inkColour = bcs.color;
    budget = 3000;
    deckReading = true;
    // Help usually sits in a fold the page keeps closed, and a closed fold's
    // lines have no boxes to read, so it is opened for the reading and closed
    // again before anything can draw or file it.
    const folds = [el.closest('details'), ...el.querySelectorAll('details')].filter((d) => d && !d.open);
    for (const d of folds) d.open = true;
    try {
      return kids(el);
    } finally {
      for (const d of folds) d.open = false;
      deckReading = false;
    }
  };

  /** A card answered from the app: its own button pressed, once. The page's
   * buttons toggle, so a press is only made when it changes the answer; a
   * null answer presses the chosen one to clear it. */
  const deckChoose = (card, v) => {
    const deck = card.closest('[data-marble-deck]') ?? deckOf(null);
    if (!deck) return false;
    const { a, inside } = deckParts(deck);
    const buttons = inside(card, 'choices');
    if (!buttons.length) return false;
    const answerAttr = a('answer');
    const pressed = buttons.find((b) => b.getAttribute('aria-pressed') === 'true');
    const now = (answerAttr ? card.getAttribute(answerAttr) : null) ?? (pressed ? choiceValue(pressed) : null);
    if (v == null || v === '') {
      if (!now) return true;
      const on = buttons.find((b) => choiceValue(b) === now);
      if (on) press(on);
      return true;
    }
    if (now === v) return true;
    const target = buttons.find((b) => choiceValue(b) === v);
    if (!target) return false;
    press(target);
    return true;
  };

  // ------------------------------------------------------------------ reading
  //
  // A book the drive made readable, the Library that lists them, and a page
  // of papers. The app reads these from the document itself and draws them
  // with its own reading views (Marble/Reading), so all it needs from here
  // is which one this is.

  const readingKind = () => {
    if (document.querySelector('article.book > section.ch')) return 'book';
    if (document.querySelector('.shelf li.book[data-doc]')) return 'library';
    if (document.querySelector('li.paper[data-file]')) return 'papers';
    return null;
  };

  // ------------------------------------------------------------------ a notes app
  //
  // The drive's notes app (starters/note.mrbl, and every note made from it):
  // a rail listing the notes, a search field, and #notes holding one
  // <article class="note"> per note, of which the open one is the surface you
  // write in. The app draws it as a notes app of its own, a list and a page,
  // so the rail's buttons are not drawn as a row of buttons. Opening, making
  // and deleting a note press the page's own controls, and typing goes to the
  // open note the way it goes to any writing surface.

  const notesHost = () => {
    const host = document.getElementById('notes');
    if (!host || !document.querySelector('nav.rail')) return null;
    return host.querySelector(':scope > article.note') ? host : null;
  };
  const noteEls = (host) => [...host.children].filter((el) => el.tagName === 'ARTICLE' && el.classList.contains('note'));

  /** A note's name and the rest of its words, the way its row in the rail
   * reads them: the first line is the name, even when it is empty. */
  const noteWords = (article) => {
    const blocks = [...article.children].filter((el) => !SKIP.has(el.tagName) && !hostChrome(el));
    // The line that says when a note was made is not what the note says.
    const stamp = /^Created [^.]{6,40}(Updated [^.]{6,40})?$/;
    const said = blocks.map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t, i) => !i || !stamp.test(t));
    return { title: said[0] ?? '', rest: said.slice(1).filter(Boolean).join(' ') };
  };

  const openNote = (host) => {
    const all = noteEls(host);
    const current = host.getAttribute('data-current');
    return all.find((el) => el.isContentEditable) ?? all.find((el) => el.getAttribute('data-marble-id') === current) ?? all[0] ?? null;
  };

  const notesNode = (host) => {
    const all = noteEls(host);
    const open = openNote(host);
    const rail = document.querySelector('nav.rail');
    const name = rail?.querySelector('h1, .name');
    const add = rail?.querySelector('[data-cmd="new"]') ?? document.querySelector('[data-cmd="new"]');
    // Notes the rail keeps pinned, in a group above the rest.
    const pinned = new Set([...document.querySelectorAll('nav.rail .pins .row[data-note]')].map((row) => row.getAttribute('data-note')));
    const node = {
      k: 'notes',
      key: keyOf(host),
      t: name ? plain(name) : (document.title || ''),
      add: add ? keyOf(add) : undefined,
      cur: open ? keyOf(open) : undefined,
      notes: all.map((el) => {
        const { title, rest } = noteWords(el);
        return { key: keyOf(el), t: title.slice(0, 160), s: rest.slice(0, 220), x: `${title} ${rest}`.slice(0, 4000), on: el === open || undefined, p: pinned.has(el.getAttribute('data-marble-id')) || undefined };
      }),
    };
    // The formatting bar, when the page shows one for the open note.
    const bar = document.querySelector('[role="toolbar"]');
    if (bar && !inChrome(bar) && shown(bar, getComputedStyle(bar))) {
      const tools = walk(bar);
      if (tools && !Array.isArray(tools) && tools.k === 'tools') node.tools = tools;
    }
    if (open && isFlow(open)) node.flow = flowNode(open);
    else if (open) {
      // A note that is a view rather than words (a chart, a timeline) is
      // read like any part of a page.
      const n = walk(open);
      node.c = n ? (Array.isArray(n) ? n : [n]) : [];
    }
    return node;
  };

  /** The row in the rail that stands for a note: by place when the rail
   * lists every note, else by name. A search typed in the rail is cleared
   * first, so every note has its row. */
  const railRowFor = (article) => {
    const host = notesHost();
    if (!host || !article) return null;
    const find = document.querySelector('nav.rail input.find, nav.rail input[type="search"]');
    if (find && find.value) setValue(find, '');
    // A rail can keep pinned notes in a group of their own and nest others,
    // and a newer one names each row's note outright.
    const rows = [...document.querySelectorAll('nav.rail .row')].filter((row) => row.querySelector('.open'));
    const id = article.getAttribute('data-marble-id');
    const named = id ? rows.find((row) => row.getAttribute('data-note') === id) : null;
    if (named) return named;
    const all = noteEls(host);
    const at = all.indexOf(article);
    if (rows.length === all.length && at >= 0) return rows[at];
    const title = noteWords(article).title;
    return rows.find((row) => (row.querySelector('.t')?.textContent ?? '').trim() === title) ?? null;
  };

  // ------------------------------------------------------------------ the day as a story
  //
  // A day's page (the my-day skill's) can be read as a story: screens of
  // the day, a few things to a screen. The build marks which components are
  // in the story and in what order (data-story, data-story-seq, -pack,
  // -view, -own); this reads them into units the app draws natively: a row
  // you tick and write a note under, a paper, a story from the news, the
  // draft to push, the painting. A component the app has no drawing of its
  // own for crosses as a copy of its markup with the controls taken out, and
  // the app shows it in the page's own styles. Only sent once the app asks
  // (act 'story'), because only Today's story reads it.

  let storyOn = false;
  let storyTimer = null;
  let lastStory = '';
  let sentStyle = '';
  const STORY_STRIP = '.acts, .chk, .add, .exp-toggle, .comp-exp, .comp-more, .seg, .marble-grip, .chead .right, .nlinks, .nl-copy, [data-marble-transient], script, template';
  const STRIP_ATTRS = ['data-marble-id', 'contenteditable', 'spellcheck', 'tabindex', 'aria-pressed', 'data-marble-editable', 'data-marble-removable', 'data-marble-sortable', 'draggable'];
  const metaNamed = (name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null;
  const said = (root, sel) => {
    const el = root?.querySelector(sel);
    return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
  };
  const hrefOf = (a) => {
    const raw = a?.getAttribute('href');
    if (!raw || raw.startsWith('#') || raw.startsWith('javascript:')) return undefined;
    try {
      return new URL(raw, location.href).href;
    } catch {
      return undefined;
    }
  };
  const srcOf = (img) => (img ? img.currentSrc || img.src || undefined : undefined);
  const actsOf = (node) => [...node.querySelectorAll('.acts [data-act]')].map((b) => ({ key: keyOf(b), name: b.getAttribute('data-act') || '', t: b.getAttribute('title') || b.getAttribute('aria-label') || plain(b) }));
  const someAttrs = (el, names) => {
    const out = {};
    if (!el) return out;
    for (const a of el.attributes) if (names.test(a.name)) out[a.name] = a.value;
    return out;
  };

  const rowUnit = (li) => {
    const title = said(li, '.title');
    const why = said(li, '.why');
    const noteEl = li.querySelector('.note');
    const note = (noteEl?.textContent ?? '').replace(/\r/g, '').trim();
    const chk = li.querySelector('.chk, [data-act="done"]');
    return {
      kind: 'row', key: keyOf(li), title,
      why: why || undefined,
      note: note || undefined,
      noteKey: noteEl ? keyOf(noteEl) : undefined,
      noteEdit: noteEl?.isContentEditable || undefined,
      chk: chk ? keyOf(chk) : undefined,
      done: li.hasAttribute('data-done') || undefined,
      pinned: li.hasAttribute('data-pin') || undefined,
      source: li.querySelector('.meta [data-tip]')?.getAttribute('data-tip') || undefined,
      acts: actsOf(li),
      chars: title.length + why.length + note.length,
    };
  };

  const paperUnit = (card) => {
    const head = card.querySelector('.ptitle');
    const title = head ? plain(head) : '';
    const authors = [...card.querySelectorAll('.pau .au')].map((b) => plain(b)).filter(Boolean);
    const why = said(card, '.pwhy');
    const abstract = said(card, '.abstract');
    return {
      kind: 'paper', key: keyOf(card), title,
      url: hrefOf(head?.querySelector('a[href]')),
      authors: authors.slice(0, 6),
      more: authors.length > 6 ? authors.length - 6 : undefined,
      why: why || undefined,
      abstract: abstract ? abstract.slice(0, 1400) : undefined,
      meta: said(card, '.pmeta') || undefined,
      img: srcOf(card.querySelector('.pthumb img')),
      acts: actsOf(card),
      chars: title.length + why.length,
    };
  };

  const newsUnit = (card) => {
    const head = card.querySelector('.ntitle');
    const title = head ? plain(head) : '';
    const why = said(card, '.nwhy');
    return {
      kind: 'news', key: keyOf(card), title,
      url: hrefOf(head?.querySelector('a[href]') ?? card.querySelector('a[href]')),
      meta: said(card, '.nmeta') || undefined,
      why: why || undefined,
      img: srcOf(card.querySelector('.nthumb img')),
      acts: actsOf(card),
      chars: title.length + why.length,
    };
  };

  /** A component as a picture: a copy of its markup in the reading the
   * story asks for, with every control and every id taken out. */
  const clipOf = (sec) => {
    const node = sec.cloneNode(true);
    node.classList.remove('reveal', 'marble-armed', 'marble-seen', 'marble-item');
    if (sec.dataset.storyView) node.setAttribute('data-view', sec.dataset.storyView);
    node.querySelector('.chead')?.remove();
    for (const k of node.querySelectorAll(STORY_STRIP)) k.remove();
    for (const n of [node, ...node.querySelectorAll('*')]) for (const a of STRIP_ATTRS) n.removeAttribute(a);
    for (const n of node.querySelectorAll('.note, .why')) if (!n.textContent.trim()) n.remove();
    return node.outerHTML;
  };

  const wholeUnit = (sec) => {
    const comp = sec.dataset.comp || '';
    const unit = { kind: 'whole', key: keyOf(sec), comp, html: clipOf(sec), text: plain(sec).slice(0, 600) };
    if (comp === 'push') {
      const h = sec.querySelector('.push-h');
      const b = sec.querySelector('.push-b');
      unit.push = {
        title: h ? plain(h) : '',
        body: (b?.textContent ?? '').trim(),
        bodyKey: b ? keyOf(b) : undefined,
        bodyEdit: b?.isContentEditable || undefined,
      };
    }
    if (comp === 'art') {
      unit.art = {
        img: srcOf(sec.querySelector('.art-img img, img')),
        credit: said(sec, '.art-credit') || sec.querySelector('img')?.alt || '',
        swatches: [...sec.querySelectorAll('.pal-chips i, .pal i')].map((i) => hex(getComputedStyle(i).backgroundColor) || i.getAttribute('data-tip')).filter(Boolean).slice(0, 8),
        name: said(sec, '.pal-name') || undefined,
      };
    }
    return unit;
  };

  const styleText = () => [...document.querySelectorAll('style')]
    .filter((s) => !s.hasAttribute('data-marble-transient') && !s.closest('.comp'))
    .map((s) => s.textContent)
    .join('\n');
  const spriteText = () => [...document.querySelectorAll('svg')]
    .filter((s) => !s.closest('.comp') && s.querySelector('symbol, defs'))
    .map((s) => s.outerHTML)
    .join('');

  const readStory = () => {
    const date = metaNamed('day:date') ?? metaNamed('newsletter:date');
    const root = document.querySelector('main.page') ?? document.body;
    if (!date || !root) return null;
    const secs = [...document.querySelectorAll('.comp[data-story-seq]')]
      .filter((sec) => !sec.closest('.story-unit, .story-screen, .story') && sec.dataset.story !== 'skip')
      .sort((a, b) => Number(a.dataset.storySeq) - Number(b.dataset.storySeq));
    const sections = [];
    for (const sec of secs) {
      const mode = sec.dataset.story === 'items' ? 'items' : 'unit';
      const comp = sec.dataset.comp || '';
      const label = (sec.dataset.storyLabel || said(sec, '.chead h2') || '').trim();
      const cat = hex(getComputedStyle(sec).getPropertyValue('--cat').trim()) || undefined;
      const section = { comp, key: keyOf(sec), seq: Number(sec.dataset.storySeq), mode, pack: Math.max(1, Number(sec.dataset.storyPack) || 1), label, cat, units: [] };
      if (mode === 'items') {
        const view = sec.dataset.storyView;
        const scope = view ? sec.querySelector(`.v-${CSS.escape(view)}`) : sec;
        if (!scope) continue;
        const subs = [...scope.querySelectorAll('.nsub')];
        for (const node of scope.querySelectorAll('li.row, .pcard, .ncard')) {
          if (node.closest('.story-unit, template')) continue;
          const unit = node.matches('li.row') ? rowUnit(node) : node.matches('.pcard') ? paperUnit(node) : newsUnit(node);
          if (!unit.title) continue;
          const sub = node.closest('.nsub');
          unit.group = comp + (sub ? `:${subs.indexOf(sub)}` : '');
          if (sub) unit.label = said(sub, 'h3') || undefined;
          if (node.hasAttribute('data-story-own')) unit.own = true;
          section.units.push(unit);
        }
        if (!section.units.length) continue;
      } else {
        section.units.push(wholeUnit(sec));
      }
      sections.push(section);
    }
    const style = styleText();
    const sig = `${style.length}:${style.slice(0, 64)}:${style.slice(-64)}`;
    const out = {
      v: 1,
      date,
      read: root.getAttribute('data-read') || 'page',
      title: metaNamed('day:title') || said(document, 'h1.fx-title') || said(document, '.masthead h1') || document.title,
      dateLine: said(document, '.masthead .date') || said(document, 'span.date') || undefined,
      edition: said(document, '.np-no') || undefined,
      ear: said(document, '.np-ear') || undefined,
      greeting: said(document, '.greet') || undefined,
      summary: said(document, '.masthead .sub') || said(document, 'p.sub') || undefined,
      colophon: said(document, '.colophon') || undefined,
      htmlAttrs: someAttrs(document.documentElement, /^(class|lang|dir|data-theme)$/),
      bodyAttrs: someAttrs(document.body, /^(class|data-theme)$/),
      mainAttrs: someAttrs(root, /^(class|data-theme)$/),
      sections,
      styleSig: sig,
    };
    if (sig !== sentStyle) {
      out.style = style;
      out.sprites = spriteText();
    }
    return out;
  };

  const sendStory = (force = false) => {
    storyTimer = null;
    if (!storyOn) return;
    let story;
    try {
      story = readStory();
    } catch (err) {
      post({ type: 'error', message: `story: ${String(err?.stack || err)}` });
      return;
    }
    if (!story) return;
    const { style, sprites, ...rest } = story;
    const json = JSON.stringify(rest);
    if (!force && json === lastStory && !style) return;
    lastStory = json;
    if (style !== undefined) sentStyle = story.styleSig;
    post({ type: 'story', json: JSON.stringify(story) });
  };
  const storySoon = (ms = 400) => {
    if (!storyOn || storyTimer) return;
    storyTimer = setTimeout(sendStory, ms);
  };

  const read = () => {
    said_ = new WeakMap();
    // A note's own app and a book draw themselves, and what they open.
    const open = readingKind() || notesHost() ? [] : oversNow();
    setApart = new Set(peeking ? [...open, peeking] : open);
    try {
      const tree = readPage();
      const top = open.at(-1);
      if (!tree || !top) return tree;
      setApart = new Set();
      said_ = new WeakMap();
      budget = Math.max(budget, 2000);
      const over = overNode(top);
      return over.nodes.length || over.t ? { ...tree, over } : tree;
    } finally { said_ = null; setApart = new Set(); }
  };
  const readPage = () => {
    const body = document.body;
    if (!body) return null;
    const bcs = getComputedStyle(body);
    base = parseFloat(bcs.fontSize) || 16;
    inkColour = bcs.color;
    budget = 6000;
    taken = new WeakSet();
    jumps = [];
    strips = [];
    months = 0;
    figures.clear();
    beside.clear();
    forced = new WeakSet();
    const start = performance.now();
    try {
      dpRegions = window.__dpmlRead ? new Set(window.__dpmlRead.regions(body)) : null;
    } catch {
      dpRegions = null;
    }
    const reads = readingKind();
    if (reads) {
      return {
        v: 1,
        title: document.title || '',
        path: decodeURIComponent(location.pathname.replace(/^\/a\//, '')),
        tokens: tokens(),
        canUndo: Boolean(window.marble?.canUndo),
        canRedo: Boolean(window.marble?.canRedo),
        nodes: [{ k: 'reading', key: 'reading', type: reads }],
      };
    }
    const notesAt = notesHost();
    if (notesAt) {
      const node = notesNode(notesAt);
      return {
        v: 1,
        title: node.t || document.title || '',
        path: decodeURIComponent(location.pathname.replace(/^\/a\//, '')),
        tokens: tokens(),
        canUndo: Boolean(window.marble?.canUndo),
        canRedo: Boolean(window.marble?.canRedo),
        nodes: [node],
        ms: Math.round(performance.now() - start),
        truncated: false,
      };
    }
    const nodes = kids(body);
    // The screen is titled with the document's name, so a heading at the top
    // of the page that says the same again goes; one that says something else
    // ("3rd Year Timeline" in Travel Timeline) is the page's, and stays.
    const path = decodeURIComponent(location.pathname.replace(/^\/a\//, '')).replace(/\.mrbl$/, '');
    let title = document.title || '';
    const bare = (t) => wordsOf_(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const names = new Set([bare(title), bare(path.split('/').pop())].filter(Boolean));
    let left = 9;
    const untitle = (list) => {
      for (let i = 0; i < list.length && left > 0; i += 1) {
        const n = list[i];
        left -= 1;
        if (n.k === 'text' && (n.h || n.eyebrow || (n.edit && i === 0)) && names.has(bare(n.t))) { title = wordsOf_(n.t); list.splice(i, 1); left = 0; return; }
        if (n.k === 'section' && names.has(bare(n.t))) { title = wordsOf_(n.t); list.splice(i, 1, ...(n.side ?? []), ...n.c); left = 0; return; }
        if (n.c) { untitle(n.c); if (n.k === 'line' && n.c.length === 1) list.splice(i, 1, n.c[0]); if (!n.c.length) { list.splice(i, 1); i -= 1; } }
      }
    };
    untitle(nodes);
    // A top bar that says the title again, over a page whose own heading says
    // something else.
    const unbar = (list) => list.filter((n) => !(n.k === 'text' && !n.edit && names.has(bare(n.t)))).map((n) => { if (n.c && ['line', 'group', 'bar'].includes(n.k)) n.c = unbar(n.c); return n; }).filter((n) => !n.c || n.c.length || !['line', 'group', 'bar'].includes(n.k));
    for (const n of [...nodes]) if (n.k === 'bar') { n.c = unbar(n.c); if (!n.c.length) nodes.splice(nodes.indexOf(n), 1); }
    const shaped = tidy(sectionize(nodes));
    return {
      v: 1,
      title: title.trim(),
      path: decodeURIComponent(location.pathname.replace(/^\/a\//, '')),
      tokens: tokens(),
      contents: contentsOf(shaped),
      // A page made to be played or drawn on asks to open as itself:
      // `<meta name="marble-phone" content="page">`.
      ...(metaNamed('marble-phone') === 'page' ? { opens: 'page' } : {}),
      canUndo: Boolean(window.marble?.canUndo),
      canRedo: Boolean(window.marble?.canRedo),
      nodes: shaped,
      ms: Math.round(performance.now() - start),
      truncated: budget <= 0,
    };
  };

  let timer = null;
  let lastJson = '';
  let quietUntil = 0;
  const send = () => {
    timer = null;
    let tree;
    try {
      tree = read();
    } catch (err) {
      post({ type: 'error', message: String(err?.stack || err) });
      return;
    }
    if (!tree) return;
    storySoon();
    const json = JSON.stringify(tree);
    if (json === lastJson) return;
    lastJson = json;
    post({ type: 'tree', json });
  };
  const soon = (ms = 120) => {
    if (timer) return;
    const wait = Math.max(ms, quietUntil - Date.now());
    timer = setTimeout(send, wait);
  };

  const observer = new MutationObserver((records) => {
    // The page's own chrome redrawing itself (the shell, the drawer, a
    // caret) changes nothing the native view shows.
    if (records.every((r) => {
      const t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      return !t || inChrome(t);
    })) return;
    soon();
  });

  // ------------------------------------------------------------------ what a press opens
  //
  // A menu, a dialog or a panel the page lays over itself when something is
  // pressed is a sheet on a phone. It is known by having come with the press:
  // what already lay over the page when it opened is the page's own.

  const LAYER = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog, [popover]';
// Only what closes the layer itself: "Cancel this booking" and "Close the
  // account" do something else.
  const PART = '(?: (?:the |this )?(?:panel|dialog|menu|sidebar|side bar|window|details|sheet|pop-?up|popover|list|pane|drawer|view|preview|palette|finder|search|settings))?';
  const CLOSES = new RegExp(`^(?:[×✕✖⨯]|(?:close|dismiss|hide)${PART}|not now|cancel|done)(?:\\s*\\(.{1,12}\\))?$`, 'i');
  let overs = [];
  /** Which opening this is: the same panel opens many times. */
  const opening = new WeakMap();
  let openings = 0;
  let wereOver = null;
  let pressedAt = 0;
  let pressedOn = null;
  /** The page has been looked over since the press had its say. On a slow
   * phone that first look can come after any clock has run out. */
  let lookedSince = true;
  let leftAlone = new WeakSet();
  /** A list opened only to be read, and about to close. */
  let peeking = null;
  const layersNow = () => {
    const out = [];
    const look = (n, depth) => {
      for (const c of n.children) {
        if (SKIP.has(c.tagName) || c.namespaceURI?.endsWith('svg') || hostChrome(c)) continue;
        const cs = getComputedStyle(c);
        if (cs.display === 'none') continue;
        if (/^(fixed|absolute)$/.test(cs.position) && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.02) {
          const b = c.getBoundingClientRect();
          const high = Math.min(b.bottom, innerHeight) - Math.max(b.top, 0);
          const wide = Math.min(b.right, innerWidth) - Math.max(b.left, 0);
          if (b.width >= 100 && b.height >= 60 && high >= Math.min(60, b.height * 0.5) && wide >= b.width * 0.5) { out.push(c); continue; }
        }
        if (depth < 24) look(c, depth + 1);
      }
    };
    look(document.body, 0);
    return out;
  };
  /** Something new over the page that is a place of its own: it says it is, or
   * hangs off what was pressed, or can be closed. A word that comes and goes
   * at the foot of the window is not, nor is the page's next screen. */
  const opensAs = (el) => {
    if (leftAlone.has(el) || (!plain(el) && !el.querySelector('input, textarea, button'))) return false;
    const r = el.getBoundingClientRect();
    if (el.matches(LAYER) || el.querySelector(LAYER)) return true;
    const acts = [...el.querySelectorAll('button, a[href], [role=button], input, select, textarea')].filter((b) => shown(b, getComputedStyle(b)));
    if (!acts.length || r.height < 88) return false;
    if (acts.some((b) => CLOSES.test(nameOf(b)))) return true;
    if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) return false;
    if (getComputedStyle(el).position === 'fixed' || el.parentElement === document.body) return true;
    const p = pressedOn?.isConnected ? pressedOn.getBoundingClientRect() : null;
    return Boolean(p) && Number(getComputedStyle(el).zIndex) >= 1 && Math.min(Math.abs(r.top - p.bottom), Math.abs(p.top - r.bottom)) < 24;
  };
  const watchOver = (el) => {
    // Only the outermost of what is new: a dialog, not the boxes in it.
    wereOver = new Set(layersNow());
    pressedOn = el;
    lookAgain();
  };
  /** The press has just been made, or asked for a second time. A look at the
   * page between the two says nothing about the second. */
  const lookAgain = () => {
    pressedAt = Date.now();
    lookedSince = false;
    setTimeout(() => { if (!lookedSince) soon(); }, 450);
  };
  const standing = (el) => el.isConnected && shown(el, getComputedStyle(el)) && (() => { const b = el.getBoundingClientRect(); return b.height > 20 && b.top < innerHeight - 20 && b.bottom > 0 && b.left < innerWidth - 20 && b.right > 0; })();
  /** The layers the page stands open now, the last on top. */
  const oversNow = () => {
    overs = overs.filter((o) => !leftAlone.has(o) && standing(o));
    const late = Date.now() - pressedAt;
    if (wereOver && (late < 4000 || !lookedSince)) for (const l of layersNow()) if (!wereOver.has(l) && l !== peeking && !overs.some((o) => o.contains(l) || l.contains(o)) && opensAs(l)) { overs.push(l); opening.set(l, openings += 1); }
    if (late > 400) lookedSince = true;
    return overs;
  };
  const closerOf = (el) => {
    const all = [...el.querySelectorAll('button, [role=button], a[href]')].filter((b) => CLOSES.test(nameOf(b)) && shown(b, getComputedStyle(b)));
    return all.find((b) => !/^(not now|cancel|done)/i.test(nameOf(b))) ?? all.find((b) => !/^done/i.test(nameOf(b))) ?? all[0];
  };
  /** The open layer as a sheet: its name, what it holds, how it closes. */
  const overNode = (el) => {
    const close = closerOf(el);
    let nodes = [walk(el)].flat().filter(Boolean);
    while (nodes.length === 1 && ['group', 'bar'].includes(nodes[0].k) && nodes[0].c) nodes = nodes[0].c;
    const ck = close && !/^(not now|cancel|done)/i.test(nameOf(close)) ? keyOf(close) : null;
    const without = (list) => list.filter((n) => !(n.k === 'button' && n.key === ck)).map((n) => { if (n.c) n.c = without(n.c); if (n.side) n.side = without(n.side); return n; }).filter((n) => !(n.c && !n.c.length && ['group', 'line', 'bar'].includes(n.k)));
    if (ck) nodes = without(nodes);
    let t = el.getAttribute('aria-label') || '';
    const by = el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'));
    if (by) t = plain(by);
    if (t && nodes.length > 1 && nodes[0].k === 'line' && nodes[0].c.length === 1 && wordsOf_(nodes[0].c[0].t) === t) nodes.shift();
    const top = nodes[0];
    if (top?.k === 'text' && !top.edit && wordsOf_(top.t).length <= 48 && nodes.length > 1 && (!t || top.h || wordsOf_(top.t) === t)) { t = wordsOf_(top.t); nodes.shift(); } else if (top?.k === 'section' && nodes.length === 1) { t = wordsOf_(top.t); nodes = [...(top.side ?? []), ...top.c]; }
    if (!t && pressedOn) { const said = labelOf(pressedOn); if (said.length <= 28) t = said; }
    return { key: keyOf(el), n: opening.get(el) ?? 0, t, nodes: tidy(nodes) };
  };
  const closeOver = async (el) => {
    // Gone as soon as it is gone, however long it takes to slide away.
    const gone = async (ms) => { for (const until = Date.now() + ms; ;) { if (!standing(el)) return true; if (Date.now() > until) return false; await new Promise((done) => setTimeout(done, 40)); } };
    const button = closerOf(el);
    if (button) { press(button); if (await gone(500)) return true; }
    // A browser shuts these itself on Escape, and only for a real key.
    if (el.matches(':popover-open')) { el.hidePopover(); if (await gone(300)) return true; }
    if (el.tagName === 'DIALOG' && el.open) { if (el.dispatchEvent(new Event('cancel', { cancelable: true }))) el.close(); if (await gone(300)) return true; }
    const at = el.contains(document.activeElement) ? document.activeElement : el;
    keyEvent(at, 'keydown', 'Escape'); keyEvent(at, 'keyup', 'Escape');
    if (await gone(300)) return true;
    press(document.body);
    if (await gone(500)) return true;
    // What opened it often shuts it.
    if (pressedOn?.isConnected && !el.contains(pressedOn)) { press(pressedOn); if (await gone(500)) return true; }
    // One that will not close stays where it is, in the page.
    leftAlone.add(el);
    return false;
  };

  // ------------------------------------------------------------------ gestures from the app

  const fire = (el, type, init = {}) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, view: window, ...init }));
  const press = (el) => {
    fire(el, 'pointerdown', { pointerType: 'touch', isPrimary: true });
    fire(el, 'mousedown');
    fire(el, 'pointerup', { pointerType: 'touch', isPrimary: true });
    fire(el, 'mouseup');
    el.click();
  };

  /** A press that did nothing is asked for again the way a keyboard asks: a
   * page that works out where a pointer came down may not know this one. */
  const pressFirm = async (el) => {
    let moved = false;
    // What changes while the press is being handled is its doing. Later, a
    // page still loading changes its root and its head for reasons of its own.
    const count = (list, atOnce) => { for (const m of list) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t || el.contains(t) || inChrome(t) || document.head.contains(t)) continue;
      if (!atOnce && (t === document.documentElement || t === document.body) && (m.type === 'attributes' || [...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType !== 1 || SKIP.has(n.tagName) || hostChrome(n)))) continue;
      moved = true;
    } };
    const seen = new MutationObserver((list) => count(list, false));
    seen.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    seen.takeRecords();
    press(el);
    count(seen.takeRecords(), true);
    await new Promise((done) => setTimeout(done, 90));
    count(seen.takeRecords(), false);
    seen.disconnect();
    if (moved || !el.isConnected) return;
    lookAgain();
    el.focus?.({ preventScroll: true });
    if (keyEvent(el, 'keydown', 'Enter') && el.tagName === 'BUTTON') el.click();
    keyEvent(el, 'keyup', 'Enter');
  };
  /** What a day keeps behind "3 more": pressed, read and closed again. With a
   * name, that one of them is pressed instead. */
  const hiddenBehind = async (button, name) => {
    const before = new Set(layersNow());
    watchOver(button);
    press(button);
    await new Promise((done) => setTimeout(done, 30));
    const list = layersNow().find((l) => !before.has(l) && opensAs(l));
    if (!list) return [];
    const rows = [...list.querySelectorAll('button, a[href], [role=button], [role=menuitem], [role=option]')].filter((b) => plain(b) && !CLOSES.test(nameOf(b)));
    if (name !== undefined) { const row = rows.find((b) => plain(b) === name); if (row) await pressFirm(row); return []; }
    peeking = list;
    const out = rows.map((b) => {
      const bits = [...b.querySelectorAll('*')].filter((k) => !k.childElementCount && plain(k));
      const words = bits.length ? bits.map(plain) : [plain(b)];
      const clock = words.find((w) => /^all.day$/i.test(w) || (TIMED.test(w) && /[:apm]/i.test(w)));
      const c = hueOf(b);
      return { key: plain(b), t: words.filter((w) => w !== clock).join(' '), ...(clock && !/^all/i.test(clock) ? { s: clock } : {}), ...(c ? { c } : {}), ...(struckOf(bits.at(-1) ?? b) ? { struck: true } : {}), a: 0, b: 0, press: true };
    });
    wereOver = null;
    await closeOver(list);
    peeking = null;
    return out;
  };

  // A card is pressed by the button its words sit in, when it has one.
  const opener = (el) => {
    if (interactive(el)) return el;
    for (const c of el.querySelectorAll('a[href], button, [role=button]')) if (c.children.length >= 2 && cardLike(c)) return c;
    return el;
  };
  const setValue = (el, value) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const typed = new Map();
  const typeInto = (el, text) => {
    if (document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.dispatchEvent(new FocusEvent('focus'));
    }
    // Only the words that changed are typed, so the marks on the rest stay.
    const old = wordsOf({ el }).raw;
    if (old === text) return;
    let p = 0;
    while (p < old.length && p < text.length && old[p] === text[p]) p += 1;
    let s = 0;
    while (s < old.length - p && s < text.length - p && old[old.length - 1 - s] === text[text.length - 1 - s]) s += 1;
    const put = text.slice(p, text.length - s);
    if (put.includes('\n') || isFlow(el)) {
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: null }));
    } else {
      writeIn(el, { a: { i: 0, o: p }, b: { i: 0, o: old.length - s }, text: put });
    }
    // One edit session per pause in typing, the way the page's own undo
    // coalesces keystrokes between a focus and a blur.
    clearTimeout(typed.get(el));
    typed.set(el, setTimeout(() => {
      typed.delete(el);
      el.blur();
      el.dispatchEvent(new FocusEvent('blur'));
    }, 1200));
  };

  const fileRemove = (el) => {
    const marble = window.marble;
    const id = el.getAttribute('data-marble-id');
    const button = el.querySelector(':scope .marble-remove');
    if (button) return press(button), true;
    if (!marble || !id) return false;
    const op = { type: 'remove', id };
    const inverse = marble.invert?.(op);
    el.remove();
    if (inverse) marble.record?.({ redo: [op], undo: [inverse] });
    marble.op(op, { immediate: true });
    return true;
  };

  const fileMove = (el, beforeKey) => {
    const marble = window.marble;
    const parent = el.parentElement;
    const before = beforeKey ? elementOf(beforeKey) : null;
    const id = el.getAttribute('data-marble-id');
    const parentId = parent?.getAttribute('data-marble-id');
    if (!marble || !id || !parentId) return false;
    let originBefore = el.nextElementSibling;
    while (originBefore && originBefore.hasAttribute('data-marble-transient')) originBefore = originBefore.nextElementSibling;
    if (before) parent.insertBefore(el, before);
    else parent.append(el);
    const op = { type: 'move', id, parentId, beforeId: before?.getAttribute('data-marble-id') ?? null };
    const inverse = { type: 'move', id, parentId, beforeId: originBefore?.getAttribute('data-marble-id') ?? null };
    marble.record?.({ redo: [op], undo: [inverse] });
    marble.op(op, { immediate: true });
    return true;
  };

  // A picture of a part is of that part: what the page keeps in sight over it
  // (a preview that sticks, a floating button) steps aside while it is taken.
  // An animation does it, so nothing on the page changes and nothing is saved.
  let aside = [];
  let wasAt = null;
  const framed = () => {
    for (const a of aside) a.cancel();
    aside = [];
    if (wasAt) { scrollTo({ left: wasAt.x, top: wasAt.y, behavior: 'instant' }); wasAt = null; }
  };
  const clearOver = (el, r) => {
    for (let pass = 0; pass < 4; pass += 1) {
      const over = new Set();
      for (const fx of [0.04, 0.5, 0.96]) for (const fy of [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98]) {
        const x = r.left + r.width * fx;
        const y = Math.max(0, r.top) + (Math.min(innerHeight, r.top + r.height) - Math.max(0, r.top)) * fy;
        for (let n = document.elementFromPoint(x, y); n && n !== document.body && !n.contains(el) && !el.contains(n); n = n.parentElement) if (/^(fixed|sticky)$/.test(getComputedStyle(n).position)) over.add(n);
      }
      if (!over.size) return;
      for (const n of over) aside.push(n.animate([{ visibility: 'hidden' }, { visibility: 'hidden' }], { duration: 1, fill: 'forwards' }));
    }
  };

  const act = (key, action, value) => {
    const el = elementOf(key);
    if (!el && action !== 'undo' && action !== 'redo' && action !== 'read' && action !== 'story' && action !== 'story-read') return false;
    switch (action) {
      case 'press':
        watchOver(el);
        press(opener(el));
        soon(400);
        break;
      case 'month-to':
        // A month is turned by the page's own arrow, or by scrolling to it.
        if (interactive(el) && !/^\d/.test(plain(el))) press(el);
        else el.scrollIntoView({ block: 'start', behavior: 'instant' });
        soon(60);
        return true;
      case 'month-press':
        watchOver(el);
        // Read at once: what it opened need not wait for a timer, which a
        // page that is not on the screen may hold back.
        return pressFirm(el).then(() => { clearTimeout(timer); send(); soon(60); return true; });
      case 'month-new': {
        // Twice on a day's empty part, where the page takes that for "new".
        watchOver(el);
        el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        let at = null;
        let hit = el;
        for (const [fx, fy] of [[0.7, 0.9], [0.7, 0.75], [0.7, 0.6], [0.7, 0.45], [0.9, 0.3], [0.9, 0.12], [0.96, 0.05], [0.5, 0.05]]) {
          at = { clientX: r.left + r.width * fx, clientY: r.top + r.height * fy };
          hit = document.elementFromPoint(at.clientX, at.clientY);
          if (hit && el.contains(hit) && !interactive(hit)) break;
          hit = null;
        }
        fire(hit ?? el, 'dblclick', { ...at, detail: 2 });
        soon(400);
        return true;
      }
      case 'month-more':
        // The rest of a day, read off the list the page opens for it.
        return hiddenBehind(el).then((list) => JSON.stringify(list));
      case 'month-hidden':
        return hiddenBehind(el, value).then(() => { soon(60); return true; });
      case 'over-close':
        return closeOver(el).then((done) => { soon(30); return done; });
      case 'text':
        if (el.isContentEditable) typeInto(el, value ?? '');
        else if ('value' in el) setValue(el, value ?? '');
        quietUntil = Date.now() + 400;
        break;
      case 'value':
        setValue(el, value);
        break;
      case 'check':
        if (el.tagName === 'INPUT') {
          if (el.checked !== Boolean(value)) press(el);
        } else press(el);
        break;
      case 'remove':
        return fileRemove(el);
      case 'dpml':
        fileDpml(value ?? {});
        soon(60);
        return true;
      case 'move':
        return fileMove(el, value);
      case 'reveal':
        el.scrollIntoView({ block: 'center' });
        if (el.animate) el.animate([{ outline: '3px solid rgba(115,134,152,.7)', outlineOffset: '4px' }, { outline: '3px solid rgba(115,134,152,0)', outlineOffset: '4px' }], { duration: 1600 });
        break;
      case 'tap': {
        // A tap on a part shown as the page draws it, as shares of its box.
        el.scrollIntoView({ block: 'start' });
        const b = boxWith(el);
        const x = b.left + b.width * (value?.x ?? 0.5);
        const y = b.top + b.height * (value?.y ?? 0.5);
        if (y > innerHeight || y < 0) scrollBy({ top: y - innerHeight / 2, behavior: 'instant' });
        const b2 = boxWith(el);
        const hit = document.elementFromPoint(x, b2.top + b2.height * (value?.y ?? 0.5));
        if (!hit || !el.contains(hit)) return false;
        const target = hit.closest('button, a[href], input, select, summary, [role=button], [data-marble-toggle], [data-marble-value]') ?? hit;
        press(target);
        soon(60);
        return true;
      }
      case 'framed':
        framed();
        return true;
      case 'frame': {
        // Where an island sits, so the app can photograph it: clear of a bar
        // that sticks to the top when it fits, and in pieces, `value` of it
        // already taken, when it is taller than the view.
        if (!value) { framed(); wasAt = { x: scrollX, y: scrollY }; }
        const from = scrollY;
        el.scrollIntoView({ block: el.getBoundingClientRect().height < innerHeight - 160 ? 'center' : 'start', behavior: 'instant' });
        if (value) scrollBy({ top: value, behavior: 'instant' });
        const r = boxWith(el);
        if (!value && r.top < 0) scrollBy({ top: r.top - 4, behavior: 'instant' });
        const r2 = boxWith(el);
        clearOver(el, r2);
        // A tall part, or one with names that stay put as it scrolls, is
        // painted a moment after it is moved.
        const late = r2.height > innerHeight * 0.6 || Math.abs(scrollY - from) > innerHeight * 0.4 || [...el.querySelectorAll('*')].slice(0, 400).some((n) => getComputedStyle(n).position === 'sticky');
        return { x: r2.left, y: r2.top, w: r2.width, h: r2.height, late };
      }
      case 'edit': {
        // A keystroke in a writing surface (see writeIn). The answer is the
        // surface as the page now has it, with the caret, so the app can take
        // on whatever the page made of the keystroke at once.
        const done = writeIn(el, value ?? {});
        quietUntil = Date.now() + 250;
        soon(60);
        if (!done) return false;
        base = parseFloat(getComputedStyle(document.body).fontSize) || 16;
        inkColour = getComputedStyle(document.body).color;
        budget = 6000;
        const surface = isFlow(el) ? flowNode(el) : null;
        const sel = getSelection();
        let caret = null;
        if (surface && sel.rangeCount && el.contains(sel.focusNode)) {
          const lines = linesOf(el).filter((l) => !l.island);
          const line = lines.find((l) => (l.el ? l.el.contains(sel.focusNode) : l.nodes.some((n) => n === sel.focusNode || n.contains(sel.focusNode))));
          if (line) {
            const o = offsetOf(wordsOf(line), sel.focusNode, sel.focusOffset);
            caret = { k: line.el ? keyOf(line.el) : null, i: lines.indexOf(line), o };
          }
        }
        return { flow: surface, caret };
      }
      case 'deck':
        // A card answered on the phone (see deckChoose).
        if (!deckChoose(el, value?.v ?? null)) return false;
        break;
      case 'deck-pick': {
        // A context line tapped while this card is in front: the card takes
        // focus first, so the page knows which card the line is matched to,
        // then the line is pressed and the page files the match.
        const line = typeof value === 'string' ? elementOf(value) : null;
        if (!line) return false;
        el.focus?.({ preventScroll: true });
        press(line);
        break;
      }
      case 'deck-context':
        // What a group's cards are judged against, asked for when the app
        // deals that group, as JSON the app decodes into nodes.
        return JSON.stringify(deckContext(el));
      case 'deck-read':
        // A card's help (data-marble-deck-help), read when the app opens it.
        return JSON.stringify(deckRead(el));
      case 'press-in': {
        // A control inside a part, found when it is pressed: a day's row
        // keeps its tick and its pin as transient buttons the page redraws,
        // so they are named by what they are, not by a key that can go stale.
        const inner = typeof value === 'string' ? el.querySelector(value) : null;
        if (!inner) return false;
        press(inner);
        break;
      }
      case 'open-note': {
        // Opening a note presses its row in the rail: the page's own show(),
        // which files which note is open as looking.
        if (el.isContentEditable) return true;
        const open = railRowFor(el)?.querySelector('button.open, .open');
        if (!open) return false;
        press(open);
        break;
      }
      case 'drop-note': {
        const drop = railRowFor(el)?.querySelector('.drop');
        if (!drop) return false;
        press(drop);
        break;
      }
      case 'tick':
        tickLine(el);
        break;
      case 'drag':
        // A mark of a figure carried along its axis, or one end pulled.
        dragMark(el, value);
        quietUntil = Date.now() + 200;
        break;
      case 'select': {
        // Where the person's caret or selection is in a writing surface, so a
        // formatting button the page owns acts on the right words.
        const lines = linesOf(el).filter((l) => !l.island);
        const A = find(lines, value?.a);
        const B = find(lines, value?.b);
        if (!A || !B) return false;
        if (document.activeElement !== el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
        const wa = wordsOf(A);
        const start = pointIn(A, wa, value.a.o, 'on');
        const end = A === B && value.a.o === value.b.o ? pointIn(A, wa, value.a.o, 'back') : pointIn(B, A === B ? wa : wordsOf(B), value.b.o, 'back');
        select(value.a.o === value.b.o && A === B ? end : start, end);
        document.dispatchEvent(new Event('selectionchange'));
        return true;
      }
      case 'undo':
      case 'redo': {
        // A note keeps its own undo: ask it the way a keyboard would, and use
        // the drive's only when nothing on the page answers.
        const host = document.activeElement;
        if (host?.isContentEditable && !keyEvent(host, 'keydown', 'z', { ctrlKey: true, metaKey: true, shiftKey: action === 'redo' })) break;
        window.marble?.[action]?.();
        break;
      }
      case 'read':
        lastJson = '';
        send();
        return true;
      case 'story':
        // Today's story wants the day read as units, from now on, and the
        // page's styles sent again with the next reading.
        storyOn = value !== false;
        if (storyOn) {
          sentStyle = '';
          clearTimeout(storyTimer);
          sendStory(true);
        }
        return storyOn;
      case 'story-read': {
        // How the day is read, page or story: filed on the page as the
        // page's own toggle files it.
        const root = document.querySelector('main.page');
        const v = value === 'story' ? 'story' : 'page';
        if (!root || root.getAttribute('data-read') === v) return Boolean(root);
        root.setAttribute('data-read', v);
        const id = window.marble?.id?.(root) ?? root.getAttribute('data-marble-id');
        if (id) window.marble?.op?.({ type: 'setAttr', id, name: 'data-read', value: v });
        storySoon(60);
        return true;
      }
      default:
        return false;
    }
    soon(60);
    return true;
  };

  window.__marbleNative = { read, act, keyOf, elementOf, readStory };

  const start = () => {
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    addEventListener('resize', () => soon(200));
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => soon(50));
    document.fonts?.ready?.then(() => soon(30));
    addEventListener('load', () => soon(30));
    // A panel that slides in has its place only once it has arrived, and a
    // calendar turned by scrolling only once it has stopped.
    for (const type of ['transitionend', 'animationend']) document.addEventListener(type, () => { if (wereOver && Date.now() - pressedAt < 4000) soon(40); }, true);
    document.addEventListener('scrollend', () => { if (months) soon(60); }, true);
    soon(30);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
