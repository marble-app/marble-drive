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

  const hostChrome = (el) => {
    const tag = el.tagName;
    return (tag && tag.startsWith('MARBLE-')) || el.hasAttribute('data-marble-transient') || el.hasAttribute('data-marble-native-skip');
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
      if (type === 'range') return { k: 'slider', key, t: labelFor(el), num: Number(el.value), min: Number(el.min || 0), max: Number(el.max || 100), step: Number(el.step) || 1 };
      if (type === 'button' || type === 'submit' || type === 'reset') return { k: 'button', key, t: el.value || labelOf(el) };
      if (type === 'color' || type === 'file' || type === 'image') return null;
      return { k: 'field', key, t: labelFor(el), val: el.value, ph: el.placeholder || '', type, multi: false };
    }
    if (tag === 'TEXTAREA') return { k: 'field', key, t: labelFor(el), val: el.value, ph: el.placeholder || '', type: 'text', multi: true };
    if (tag === 'SELECT') {
      return {
        k: 'menu', key, t: labelFor(el), sel: el.value,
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
    if (el.hasAttribute('data-marble-run')) node.run = true;
    if (el.hasAttribute('data-marble-add')) node.adds = true;
    if (/(^|\s)(primary|cta|new)(\s|$)/i.test(el.className) || (hex(cs.backgroundColor) && lumaGap(cs.backgroundColor, getComputedStyle(document.body).backgroundColor) > 0.25)) node.prominent = true;
    if (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-current') || el.getAttribute('aria-selected') === 'true') node.on = true;
    if (tag === 'A') node.href = linkFor(el);
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') node.off = true;
    return node;
  };

  const labelFor = (input) => {
    if (input.labels?.length) return plain(input.labels[0]).replace(plain(input), '').trim().slice(0, 80);
    return input.getAttribute('aria-label') || input.getAttribute('title') || input.name || '';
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

  // ------------------------------------------------------------------ the walk

  let budget = 6000;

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
    if (writable(el) || el.closest?.('[contenteditable]')?.isContentEditable) {
      const host = writable(el) ? el : el.closest('[contenteditable]');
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
        if (interactive(child) && child.tagName !== 'A' && !child.hasAttribute('data-marble-toggle')) continue;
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

  const read = () => {
    const body = document.body;
    if (!body) return null;
    const bcs = getComputedStyle(body);
    base = parseFloat(bcs.fontSize) || 16;
    inkColour = bcs.color;
    budget = 6000;
    const start = performance.now();
    const nodes = kids(body);
    // The page's first big heading is the screen's title.
    let title = document.title || '';
    const first = nodes.slice(0, 3).find((n) => n.k === 'text' && n.h === 1 && !n.edit);
    if (first) {
      title = first.t.replace(/\\([\\`*_[\]<>#~|])/g, '$1').replace(/[*_~`]/g, '');
      nodes.splice(nodes.indexOf(first), 1);
    }
    const shaped = sectionize(nodes);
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
      return !t || t.closest?.('marble-shell, marble-agent-drawer, marble-conversation, [data-marble-transient]');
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
    if (el.innerText.replace(/\n$/, '') === text) return;
    el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: null }));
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
    if (!el && action !== 'undo' && action !== 'redo' && action !== 'read') return false;
    switch (action) {
      case 'press':
        press(el);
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
      case 'undo':
        window.marble?.undo?.();
        break;
      case 'redo':
        window.marble?.redo?.();
        break;
      case 'read':
        lastJson = '';
        send();
        return true;
      default:
        return false;
    }
    soon(60);
    return true;
  };

  window.__marbleNative = { read, act, keyOf };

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
