// Picking things in the Share panel's preview, to change what is sent.
//
// The preview is the part itself, running, two sealed frames in, so what is
// pointed at can only be known in there. This script goes in with it, for the
// preview alone: a link's page and a saved file never carry it
// (runtime/part-player.js, `edit`). While editing is on it takes every press
// before the part can, draws a ring round what is picked, and tells the panel
// (runtime/share-part.js) what that is. It decides nothing about what is sent.
// The panel holds the copy, makes the change there, and draws it again.
//
//   click            the thing under the pointer      ⇧-click   one more, or one less
//   drag             everything from here to there    2×-click  its words
//   ⌥↑ ⌥↓            what holds it, and back          ↑ ↓       the one before, after
//   Delete           take it out                      Esc       pick nothing
//
// A thing is named by its data-marble-id when the copy holds it, and by its
// place under the nearest one that does when a script drew it here.
(() => {
  const ID = 'data-marble-id';
  const SVG = 'http://www.w3.org/2000/svg';
  const SKIP = 'style, script, template, link, meta, title, defs, source, track, br, wbr, marble-part-picks';
  const WHOLE = 'button, select, a[href], tr, video, audio, canvas, img, input, textarea, summary';
  const THROUGH = 'tbody, thead, tfoot, colgroup';
  const ICON = 72; // a drawing smaller than this is one thing, not its lines
  let on = false;
  let known = new Set();
  let picks = [];
  let over = null;
  let trail = [];
  let press = null;
  let writing = null;
  let layer = null;
  let watching = null;
  let clicks = { at: 0, el: null };

  const fit = () => document.querySelector('.marble-fit');
  const say = (message) => parent.postMessage({ marbleVisual: true, what: 'edit', ...message }, '*');
  const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const rectOf = (el) => el.getBoundingClientRect();
  const seen = (el) => !el.matches(SKIP) && el.getClientRects().length > 0;
  const bare = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
  const flows = (el) => el.namespaceURI !== SVG && /^inline(?!-(?:flex|grid|block))/.test(getComputedStyle(el).display);

  // ------------------------------------------------------------ what is a thing

  /** What it sits in, past boxes that are not drawn. */
  const holder = (el) => {
    let at = el.parentElement;
    while (at && at !== fit() && (at.matches(THROUGH) || getComputedStyle(at).display === 'contents')) at = at.parentElement;
    return at;
  };
  const inside = (el) => [...el.children].flatMap((c) => (c.matches(SKIP) ? [] : c.matches(THROUGH) || getComputedStyle(c).display === 'contents' ? inside(c) : seen(c) ? [c] : []));
  /** The part itself: nothing outside it can be picked, and neither can it,
   *  since there would be nothing left to send. */
  function root() {
    const box = fit();
    const all = inside(box);
    return all.length === 1 && !box.matches('[data-flush]') ? all[0] : box;
  }
  /** A box that only wraps one thing is that thing. */
  function outer(el) {
    const top = root();
    for (let at = holder(el); at && at !== top && top.contains(at) && !bare(at) && inside(at).length === 1; at = holder(el)) {
      const a = rectOf(el), b = rectOf(at);
      if (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) break;
      el = at;
    }
    return el;
  }
  function thing(el) {
    const top = root();
    if (!el || !top.contains(el) || el === top) return null;
    if (el.namespaceURI === SVG) {
      const svg = el.ownerSVGElement ?? el;
      const box = rectOf(svg);
      if (Math.max(box.width, box.height) < ICON) el = svg;
    }
    const whole = el.closest(WHOLE);
    if (whole && top.contains(whole) && whole !== top) el = whole;
    // Set in a run of words: the words are the thing.
    while (!el.matches(WHOLE) && flows(el) && el.parentElement !== top && bare(el.parentElement)) el = el.parentElement;
    if (el.matches(THROUGH)) el = holder(el);
    if (!el || el === top || !top.contains(el)) return null;
    return outer(el);
  }
  const under = (x, y) => thing(document.elementFromPoint(x, y));
  /** Everything from one point to another: what the nearest box round both
   *  holds, where the drag went over it. */
  function between(box, from, to) {
    let at = from ?? root();
    while (to && !at.contains(to)) at = holder(at) ?? root();
    if (!to) at = root();
    if (!root().contains(at)) at = root();
    const hits = (el) => { const r = rectOf(el); return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top; };
    if (from && from === to) return [from];
    for (;;) {
      const on = at.matches(WHOLE) ? [] : inside(at).filter(hits);
      if (!on.length) return at === root() ? [] : [outer(at)];
      if (on.length > 1) return on.map(outer);
      at = on[0];
    }
  }
  const wider = (el) => {
    const top = root();
    const at = holder(el);
    return at && at !== top && top.contains(at) ? outer(at) : null;
  };

  // ------------------------------------------------------------ saying what it is

  const KINDS = { tr: 'row', li: 'line', p: 'paragraph', img: 'picture', svg: 'drawing', canvas: 'drawing', button: 'button', a: 'link', table: 'table', ul: 'list', ol: 'list', input: 'field', textarea: 'field', select: 'menu', video: 'video', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading' };
  function nameOf(el) {
    const kind = KINDS[el.localName] ?? (el.namespaceURI === SVG ? 'shape' : inside(el).length > 1 ? 'group' : 'box');
    const words = tidy(el.getAttribute('aria-label') || (inside(el).length > 1 && el.querySelector('h1, h2, h3, h4, h5, h6, caption, figcaption, legend, summary')?.textContent) || el.innerText || el.textContent || el.getAttribute('alt') || el.getAttribute('placeholder'));
    return { kind, words: words.length > 44 ? `${words.slice(0, 42).trim()}…` : words };
  }
  const holds = (el) => known.has(el.getAttribute?.(ID));
  function placeOf(el) {
    if (holds(el)) return { id: el.getAttribute(ID) };
    const path = [];
    let at = el;
    for (; at && at !== fit() && !holds(at); at = at.parentElement) path.unshift([...at.parentElement.children].indexOf(at));
    return { at: at && at !== fit() ? at.getAttribute(ID) : null, path, tag: el.localName, text: tidy(el.textContent).slice(0, 200) };
  }
  // Words, and what is set in them; not a box with fields or cards in it.
  const wordy = (el) => Boolean(tidy(el.textContent)) && el.namespaceURI !== SVG && !el.matches('select, input, textarea, tr, table, ul, ol')
    && !el.querySelector('input, select, textarea, button, table, ul, ol, canvas, video')
    && [...el.querySelectorAll('*')].every((c) => c.matches(SKIP) || c.namespaceURI === SVG || flows(c));
  const wordsAt = (x, y) => {
    let el = document.elementFromPoint(x, y);
    if (!el || !root().contains(el)) return null;
    while (flows(el) && el.parentElement !== fit() && bare(el.parentElement)) el = el.parentElement;
    return wordy(el) ? el : null;
  };

  function tell() {
    say({ did: 'picked', picks: picks.map((el) => ({ ...placeOf(el), ...nameOf(el), says: tidy(el.textContent).slice(0, 400) })), wider: picks.length === 1 && Boolean(wider(picks[0])), words: picks.length === 1 && wordy(picks[0]) });
  }
  function pick(els, { keep = false } = {}) {
    if (!keep) trail = [];
    picks = [...new Set(els)].filter((el) => el?.isConnected && !els.some((o) => o !== el && o?.contains(el)));
    draw();
    tell();
  }

  // ------------------------------------------------------------ the rings

  function draw() {
    if (!layer) {
      const node = document.createElement('marble-part-picks');
      node.style.cssText = 'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
      layer = node.attachShadow({ mode: 'open' });
      document.documentElement.append(node);
    }
    const ring = (r, how) => `<i class="${how}" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></i>`;
    const drag = press?.box ? ring(press.box, 'drag') : '';
    layer.innerHTML = !on ? '' : `<style>
      i { position: absolute; box-sizing: border-box; border-radius: 5px; }
      .over { box-shadow: 0 0 0 1.5px color-mix(in srgb, Highlight 60%, transparent); }
      .on { background: color-mix(in srgb, Highlight 16%, transparent); box-shadow: 0 0 0 2px Highlight; }
      .drag { border-radius: 3px; background: color-mix(in srgb, Highlight 10%, transparent); box-shadow: 0 0 0 1px Highlight; }
    </style>${over && !picks.includes(over) && over.isConnected && !press?.box ? ring(rectOf(over), 'over') : ''}${picks.filter((el) => el.isConnected && el !== writing?.el).map((el) => ring(rectOf(el), 'on')).join('')}${drag}`;
  }

  // ------------------------------------------------------------ what is done to it

  function remove() {
    if (!picks.length) return;
    const gone = picks.map((el) => ({ ...placeOf(el), ...nameOf(el), says: tidy(el.textContent) }));
    say({ did: 'remove', gone });
    // Gone here at once; the panel draws the copy again behind it.
    for (const el of picks) el.style.setProperty('display', 'none', 'important');
    over = null;
    pick([]);
  }
  /** Everything beside what is picked, all the way up. */
  function only() {
    if (!picks.length) return;
    const gone = [];
    const loose = [];
    const walk = (at) => {
      if (at !== fit() && holds(at) && bare(at)) loose.push(at.getAttribute(ID));
      for (const el of at.children) {
        if (picks.includes(el) || el.matches(SKIP)) continue;
        if (picks.some((p) => el.contains(p))) walk(el);
        // A row says little without its table's head, and a bar is drawn from a
        // number that may be kept beside it, out of sight.
        else if (!el.matches('thead, colgroup, caption, output[name][hidden]')) gone.push({ ...placeOf(el), says: tidy(el.textContent) });
      }
    };
    walk(fit());
    if (gone.length || loose.length) say({ did: 'only', gone, loose, names: picks.map(nameOf), keep: picks.map(placeOf) });
  }
  function write(el) {
    if (!el) return;
    const was = el.innerHTML;
    writing = { el, was };
    try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
    if (!el.isContentEditable) el.contentEditable = 'true';
    el.style.setProperty('outline', '2px solid Highlight');
    el.style.setProperty('outline-offset', '2px');
    el.focus();
    getSelection().selectAllChildren(el);
    picks = [el];
    draw();
  }
  function written(keep) {
    if (!writing) return;
    const { el, was } = writing;
    writing = null;
    el.removeAttribute('contenteditable');
    el.style.removeProperty('outline');
    el.style.removeProperty('outline-offset');
    if (!el.getAttribute('style')) el.removeAttribute('style');
    getSelection().removeAllRanges();
    if (keep && el.innerHTML !== was && tidy(el.textContent)) say({ did: 'words', id: el.getAttribute(ID), html: el.innerHTML });
    else el.innerHTML = was;
    pick([el]);
  }
  const askWords = (el) => { if (el) say({ did: 'write?', ...placeOf(el), text: tidy(el.textContent) }); };

  function step(way) {
    const [one] = picks;
    if (!one) { const first = inside(root())[0]; if (first) pick([outer(first)]); return; }
    let next = null;
    if (way === 'out') { next = wider(one); if (next) trail.push(one); }
    else if (way === 'in') next = trail.pop() ?? (one.matches(WHOLE) || one.namespaceURI === SVG ? null : inside(one)[0]);
    else {
      const beside = inside(holder(one) ?? root());
      const at = beside.findIndex((el) => el === one || el.contains(one));
      next = beside[at + (way === 'next' ? 1 : -1)];
    }
    if (!next) return;
    pick([next], { keep: way === 'out' || way === 'in' });
    next.scrollIntoView({ block: 'nearest' });
  }

  // ------------------------------------------------------------ hands

  const box = (a, b) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  const hands = {
    pointerdown(event) {
      if (event.button) return;
      focus();
      press = { x: event.clientX, y: event.clientY, from: under(event.clientX, event.clientY), more: event.shiftKey || event.metaKey || event.ctrlKey, touch: event.pointerType === 'touch' };
    },
    pointermove(event) {
      if (press && !press.touch && (press.box || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5)) press.box = box(press, { x: event.clientX, y: event.clientY });
      else if (!press && event.pointerType !== 'touch') over = under(event.clientX, event.clientY);
      requestAnimationFrame(draw);
    },
    pointerup(event) {
      if (!press) return;
      const { from, more, box: went } = press;
      const to = under(event.clientX, event.clientY);
      press = null;
      if (went) { const all = between(went, from, to); pick(more ? [...picks, ...all] : all); return; }
      const again = clicks.el === to && performance.now() - clicks.at < 400;
      clicks = { at: performance.now(), el: to };
      if (again && !more) { const el = wordsAt(event.clientX, event.clientY); if (el) { askWords(el); return; } }
      if (!to) { if (!more) pick([]); return; }
      pick(more ? (picks.includes(to) ? picks.filter((el) => el !== to) : [...picks, to]) : [to]);
    },
    pointercancel() { press = null; draw(); },
    pointerout(event) { if (!event.relatedTarget) { over = null; draw(); } },
    keydown(event) {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key;
      if (mod && key.toLowerCase() === 'z') say({ did: event.shiftKey ? 'redo' : 'undo' });
      else if (key === 'Delete' || key === 'Backspace') remove();
      else if (key === 'Escape') { if (picks.length) pick([]); else say({ did: 'escape' }); }
      else if (key === 'Enter' && picks.length === 1) askWords(wordy(picks[0]) ? picks[0] : null);
      else if (key === 'ArrowUp') step(event.altKey ? 'out' : 'before');
      else if (key === 'ArrowDown') step(event.altKey ? 'in' : 'next');
      else return false;
      return true;
    },
  };
  const ALL = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerover', 'pointerout', 'pointerenter', 'mousedown', 'mousemove', 'mouseup', 'mouseover', 'mouseout', 'click', 'auxclick', 'dblclick', 'contextmenu',
    'touchstart', 'touchmove', 'touchend', 'dragstart', 'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'submit', 'focusin', 'focusout', 'paste', 'copy', 'cut'];
  for (const type of ALL) {
    addEventListener(type, (event) => {
      if (!on || !event.isTrusted) return;
      // The part hears none of it, its fields and affordances included.
      event.stopImmediatePropagation();
      if (writing) {
        const { el } = writing;
        if (type === 'keydown') {
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); written(true); }
          else if (event.key === 'Escape') { event.preventDefault(); written(false); }
          else if (event.key === ' ' && el.localName === 'button') { event.preventDefault(); document.execCommand('insertText', false, ' '); }
        } else if (type === 'focusout' && event.target === el) written(true);
        else if (type === 'pointerdown' && !el.contains(event.target)) written(true);
        else if (type === 'click') event.preventDefault();
        return;
      }
      if (type === 'keydown') { if (hands.keydown(event)) event.preventDefault(); return; }
      hands[type]?.(event);
      if (!type.startsWith('touch') && event.cancelable) event.preventDefault();
    }, { capture: true, passive: false });
  }
  addEventListener('resize', () => { if (on) draw(); });

  const find = (id) => document.querySelector(`[${ID}="${CSS.escape(id)}"]`);
  addEventListener('message', (event) => {
    if (event.source !== parent || event.data?.marbleHost !== true || event.data.what !== 'edit') return;
    const { tell: said } = event.data;
    if (said === 'absent?') { say({ did: 'absent', ids: event.data.known.filter((id) => !find(id)) }); return; }
    if (said === 'on' || said === 'off') {
      written(true);
      on = said === 'on';
      known = new Set(event.data.known ?? []);
      over = null;
      let quiet = document.getElementById('part-editing');
      if (on && !quiet) {
        quiet = document.createElement('style');
        quiet.id = 'part-editing';
        quiet.textContent = '*:not([contenteditable]:focus, [contenteditable]:focus *) { cursor: default !important; -webkit-user-select: none !important; user-select: none !important; } marble-shell, marble-part-bar { display: none !important; }';
        document.head.append(quiet);
      } else if (!on) quiet?.remove();
      pick(on ? (event.data.picks ?? []).map(find).filter((el) => el && el !== root()) : []);
      if (on && !watching) { watching = new ResizeObserver(() => { if (on) draw(); }); watching.observe(fit()); }
    }
    if (!on) return;
    if (said === 'remove') remove();
    if (said === 'only') only();
    if (said === 'none') pick([]);
    if (said === 'wider') step('out');
    if (said === 'words') askWords(picks[0]);
    if (said === 'write') write(find(event.data.id));
  });
})();
