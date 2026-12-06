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
  const keyOf = (el) => {
    let key = keys.get(el);
    const id = el.getAttribute?.('data-marble-id');
    if (key && (!id || key === `m:${id}`)) return key;
    key = id ? `m:${id}` : `n${(seq += 1)}`;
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
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DFN', 'EM', 'I', 'KBD', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR', 'DEL', 'INS', 'FONT', 'LABEL']);
  const MEDIA = new Set(['CANVAS', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED', 'svg', 'SVG', 'AUDIO']);

  let base = 16;
  let inkColour = '';

  // The drive's own layers in a page (work marks, callouts, other people's
  // carets) are transient and named in its namespace. A page's own transient
  // parts, such as the list of notes its script draws, are the page.
  const hostChrome = (el) => {
    const tag = el.tagName;
    if ((tag && tag.startsWith('MARBLE-')) || el.hasAttribute('data-marble-native-skip')) return true;
    if (!el.hasAttribute('data-marble-transient')) return false;
    if (!el.classList.length && !el.id) return true;
    for (const name of el.classList) if (name.startsWith('marble-')) return true;
    return false;
  };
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
  const alphaOf = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return 1;
    const parts = m[1].split(/[ ,/]+/).filter(Boolean);
    return parts.length > 3 ? Number(parts[3]) : 1;
  };
  const lumaOf = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return 0;
    const [r, g, b] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  const lumaGap = (a, b) => Math.abs(lumaOf(a) - lumaOf(b));

  const hex = (c) => {
    if (!c) return null;
    c = c.trim();
    if (/^#[0-9a-f]{3,8}$/i.test(c)) return c;
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return null;
    const [r, g, b, a] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    if (a === 0) return null;
    return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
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

  /** The text of a leaf as Markdown the app reads with AttributedString. */
  const runs = (el, cs = getComputedStyle(el)) => {
    let out = '';
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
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

  const plain = (el) => (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();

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
    const said = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-marble-instruction');
    const text = plain(el);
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
    const label = labelOf(el);
    if (!label) return null;
    const node = { k: 'button', key, t: label };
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
        if (nodes.length) parts.push({ key: keyOf(line.el), embed: nodes });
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

  // ------------------------------------------------------------------ the walk

  let budget = 6000;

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
    if (tag === 'BLOCKQUOTE' || el.closest('blockquote')) node.quote = true;
    if (tag === 'PRE' || serifOf(cs) === 'mono') node.mono = true;
    else if (serifOf(cs) === 'serif') node.serif = true;
    if (cs.textAlign === 'center') node.center = true;
    const host = writable(el) ? el : el.closest?.('[contenteditable]');
    // Words inside a note's island are not the note's to type in here.
    if (host?.isContentEditable && !isFlow(host)) {
      node.edit = keyOf(host);
      node.raw = host.innerText.replace(/\n$/, '');
      node.ph = host.getAttribute('data-ph') || host.getAttribute('data-placeholder') || host.getAttribute('aria-placeholder') || '';
    }
    return node;
  };

  /** Everything under el, as the app's nodes. Layout-only wrappers dissolve. */
  const kids = (el) => {
    const out = [];
    for (const child of el.children) {
      const node = walk(child);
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

  // The parts of a card a row shows: its title, a line under it, small facts,
  // a picture, and a tick if it has one. The whole card is kept as well, for
  // the screen the row opens.
  const summary = (el) => {
    const leaves = [];
    let opens = false;
    let image = null;
    let check = null;
    const chips = [];
    const visit = (node, depth) => {
      if (leaves.length > 8 || depth > 12) return;
      for (const child of node.children) {
        if (SKIP.has(child.tagName) || hostChrome(child)) continue;
        const cs = getComputedStyle(child);
        if (!shown(child, cs)) continue;
        if (!image && child.tagName === 'IMG') {
          const r = child.getBoundingClientRect();
          if (r.width >= 28) image = { src: child.currentSrc || child.src, ar: child.naturalWidth && child.naturalHeight ? child.naturalWidth / child.naturalHeight : r.width / Math.max(1, r.height) };
          continue;
        }
        if (!check && (child.hasAttribute('data-marble-toggle') || (child.tagName === 'INPUT' && child.type === 'checkbox'))) {
          check = control(child, cs);
          if (child.tagName === 'INPUT' || !plain(child)) continue;
        }
        if (interactive(child) && child.tagName !== 'A' && !child.hasAttribute('data-marble-toggle')) {
          // A button holding the card's own words (a row that opens) is the
          // card's face: read into it, and pressing the card presses it.
          if (child.children.length >= 2 && cardLike(child)) {
            opens = true;
            visit(child, depth + 1);
          }
          continue;
        }
        if (textLeaf(child) && plain(child)) {
          const t = plain(child);
          const chip = (cs.display === 'inline-block' || cs.display === 'inline-flex') && t.length <= 24;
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
    if (title && (writable(title.el) || title.el.closest('[contenteditable]')?.isContentEditable)) {
      const host = writable(title.el) ? title.el : title.el.closest('[contenteditable]');
      out.titleEdit = keyOf(host);
      out.titleRaw = host.innerText.replace(/\n$/, '');
    }
    for (const leaf of rest) {
      if (!out.sub && !(leaf.size < base * 0.88 && muted(leaf.cs)) && leaf.t.length > 0) out.sub = leaf.t.slice(0, 240);
      else if (out.meta.length < 2 && leaf.t.length <= 60) out.meta.push(leaf.t);
    }
    if (!out.sub && rest.length) {
      out.sub = rest[0].t.slice(0, 240);
      out.meta = out.meta.filter((m) => m !== rest[0].t);
    }
    if (value) out.value = value;
    if (opens) out.press = true;
    if (chips.length) out.chips = chips;
    if (image) out.img = image;
    if (check) out.check = check;
    return out;
  };

  const collection = (el, cs, children) => {
    const counts = new Map();
    for (const child of children) counts.set(signature(child), (counts.get(signature(child)) ?? 0) + 1);
    let top = null;
    for (const [sig, n] of counts) if (!top || n > top[1]) top = [sig, n];
    if (!top) return null;
    const sortable = el.hasAttribute('data-marble-sortable');
    const min = sortable || el.querySelector(':scope > [data-marble-removable]') ? 2 : 3;
    if (top[1] < min || top[1] < children.length * 0.6) return null;
    const items = children.filter((c) => signature(c) === top[0]);
    if (items.filter(cardLike).length < items.length * 0.6) return null;
    if (items.every((c) => c.tagName === 'LI' && textLeaf(c))) return null; // a plain list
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
    const cards = items.map((item) => {
      budget -= 1;
      const card = { key: keyOf(item), ...summary(item) };
      if (item.hasAttribute('data-marble-removable')) card.removable = true;
      const nested = kids(item);
      if (nested.length) card.c = nested;
      const ics = getComputedStyle(item);
      if (item.tagName === 'A' || ics.cursor === 'pointer' || item.hasAttribute('onclick') || item.getAttribute('role') === 'button') card.press = true;
      const tint = hex(ics.borderLeftColor) && parseFloat(ics.borderLeftWidth) >= 3 ? hex(ics.borderLeftColor) : null;
      if (tint) card.tint = tint;
      return card;
    });
    // A board: every card is a column holding cards of its own.
    const board = cards.length >= 2 && cards.every((card) => card.c?.some((n) => n.k === 'cards'));
    const node = { k: board ? 'board' : 'cards', key: keyOf(el), layout: layoutOf(el, cs), items: cards };
    if (sortable) node.sortable = true;
    const adder = document.querySelector(`[data-marble-add][data-marble-into="#${CSS.escape(el.id || '-')}"]`);
    if (adder) node.adder = keyOf(adder);
    return [...before, node, ...after];
  };

  function walk(el) {
    if (budget <= 0) return null;
    if (SKIP.has(el.tagName) || hostChrome(el)) return null;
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
    const chosen = choice(el);
    if (chosen) return chosen;

    if (tag === 'IMG') {
      const r = el.getBoundingClientRect();
      if (r.width < 40 && r.height < 40) return null;
      return { k: 'img', key: keyOf(el), src: el.currentSrc || el.src, alt: el.alt || '', ar: el.naturalWidth && el.naturalHeight ? el.naturalWidth / el.naturalHeight : r.width / Math.max(1, r.height) };
    }
    if (MEDIA.has(tag) || el.hasAttribute('data-marble-canvas')) {
      const box = bigBox(el);
      if (box.w < 48 && box.h < 48) return null;
      return { k: 'island', key: keyOf(el), iw: box.w, ih: box.h, t: el.getAttribute('aria-label') || el.getAttribute('title') || '' };
    }
    if (tag === 'HR') return { k: 'rule', key: keyOf(el) };

    if (interactive(el) && tag !== 'SUMMARY') {
      // A link or button wrapping a whole card reads as the card, pressable.
      const r = el.getBoundingClientRect();
      if ((tag === 'A' || tag === 'BUTTON') && !textLeaf(el) && cardLike(el) && r.height >= 56 && plain(el).length > 40) {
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

    if (tag === 'TABLE') return table(el);

    if ((tag === 'UL' || tag === 'OL') && el.children.length) {
      const items = [...el.children].filter((li) => li.tagName === 'LI' && shown(li, getComputedStyle(li)));
      if (items.length && items.every((li) => textLeaf(li) || li.querySelector(':scope > input[type=checkbox], :scope > [data-marble-toggle], :scope > label > input[type=checkbox]'))) {
        return {
          k: 'list', key: keyOf(el), ordered: tag === 'OL',
          sortable: el.hasAttribute('data-marble-sortable') || undefined,
          items: items.map((li) => listItem(li)),
        };
      }
    }

    if (textLeaf(el)) {
      if (!plain(el) && !writable(el)) return null;
      if (!plain(el) && writable(el)) return { ...textNode(el, cs) ?? { k: 'text', key: keyOf(el), t: '' }, edit: keyOf(el), raw: '', ph: el.getAttribute('data-ph') || el.getAttribute('data-placeholder') || '' };
      return textNode(el, cs);
    }

    const children = [...el.children].filter((c) => !SKIP.has(c.tagName) && !hostChrome(c) && shown(c, getComputedStyle(c)));
    const grouped = children.length >= 2 ? collection(el, cs, children) : null;
    if (grouped) return grouped;

    // Text sitting loose beside elements (a label then a button) is a line of its own.
    const loose = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.trim()).join(' ');
    let out = kids(el);
    if (loose && loose.length > 1) out.unshift({ k: 'text', key: `${keyOf(el)}:t`, t: md(loose.replace(/\s+/g, ' ')) });

    // A bar fixed to an edge of the window is chrome; its controls go to the
    // native bars and its words, which repeat the title, go away.
    if ((cs.position === 'fixed' || cs.position === 'sticky') && out.length) {
      const r = el.getBoundingClientRect();
      if (r.width >= innerWidth * 0.8 && r.height <= 160) {
        const edge = r.top <= 80 ? 'top' : r.bottom >= innerHeight - 100 ? 'bottom' : null;
        if (edge) return { k: 'bar', key: keyOf(el), edge, c: out };
      }
    }

    // A box with a heading of its own is a section; anything else dissolves.
    const isBox = /^(SECTION|ARTICLE|ASIDE|NAV|FORM|FIELDSET|FIGURE|DIALOG|MAIN|HEADER|FOOTER|DIV)$/.test(tag);
    if (isBox && out.length >= 2 && out[0].k === 'text' && out[0].h && out[0].h >= 2 && !out[0].edit) {
      return { k: 'section', key: keyOf(el), t: out[0].t, level: out[0].h, c: out.slice(1) };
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

  const listItem = (li) => {
    const box = li.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > [data-marble-toggle]');
    const item = { key: keyOf(li) };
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
      item.raw = host.innerText.replace(/\n$/, '');
    }
    if (li.hasAttribute('data-marble-removable')) item.removable = true;
    return item;
  };

  const table = (el) => {
    const rows = [...el.rows].slice(0, 300).filter((r) => shown(r, getComputedStyle(r)));
    if (!rows.length) return null;
    const cellOf = (cell) => {
      const c = { t: runs(cell).trim(), key: keyOf(cell) };
      const host = writable(cell) ? cell : cell.querySelector('[contenteditable]');
      if (host?.isContentEditable) {
        c.edit = keyOf(host);
        c.raw = host.innerText.replace(/\n$/, '');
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
      if (node.c) node.c = sectionize(node.c);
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
    && wordsOf_(n.t).length > 0 && wordsOf_(n.t).length <= max && !/[.!?]$/.test(wordsOf_(n.t));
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
      if (n.c) n.c = formed(n.c);
      for (const item of n.items ?? []) if (item.c) item.c = formed(item.c);
      if (FORMED(n)) run.push(n);
      else { flush(); out.push(n); }
    }
    flush();
    return out;
  };

  const tidy = (nodes) => formed(contentsGone(labelled(nodes)));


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
    const said = blocks.map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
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
    const body = document.body;
    if (!body) return null;
    const bcs = getComputedStyle(body);
    base = parseFloat(bcs.fontSize) || 16;
    inkColour = bcs.color;
    budget = 6000;
    const start = performance.now();
    try {
      dpRegions = window.__dpmlRead ? new Set(window.__dpmlRead.regions(body)) : null;
    } catch {
      dpRegions = null;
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
    // The page's first big heading is the screen's title.
    let title = document.title || '';
    const first = nodes.slice(0, 3).find((n) => n.k === 'text' && n.h === 1 && !n.edit);
    if (first) {
      title = first.t.replace(/\\([\\`*_[\]<>#~|])/g, '$1').replace(/[*_~`]/g, '');
      nodes.splice(nodes.indexOf(first), 1);
    }
    const shaped = tidy(sectionize(nodes));
    return {
      v: 1,
      title: title.trim(),
      path: decodeURIComponent(location.pathname.replace(/^\/a\//, '')),
      tokens: tokens(),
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

  // ------------------------------------------------------------------ gestures from the app

  const fire = (el, type, init = {}) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, view: window, ...init }));
  const press = (el) => {
    fire(el, 'pointerdown', { pointerType: 'touch', isPrimary: true });
    fire(el, 'mousedown');
    fire(el, 'pointerup', { pointerType: 'touch', isPrimary: true });
    fire(el, 'mouseup');
    el.click();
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

  const act = (key, action, value) => {
    const el = elementOf(key);
    if (!el && action !== 'undo' && action !== 'redo' && action !== 'read' && action !== 'story' && action !== 'story-read') return false;
    switch (action) {
      case 'press':
        press(opener(el));
        break;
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
      case 'frame': {
        // Where an island sits, so the app can photograph it.
        el.scrollIntoView({ block: 'start' });
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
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

  window.__marbleNative = { read, act, keyOf, readStory };

  const start = () => {
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    addEventListener('resize', () => soon(200));
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => soon(50));
    document.fonts?.ready?.then(() => soon(30));
    addEventListener('load', () => soon(30));
    soon(30);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
