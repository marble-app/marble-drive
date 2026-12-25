// The page kit (v10, as the GenUI UX test's v13 ran it): what an answer page can do without a line of the agent's
// own script. Timers run, clocks keep time, countdowns count, a value in a
// sentence is as wide as what it holds, every value of a part reaches its CSS
// as --field, a part's words show by its values (data-when), the buttons that
// set a value light up for the one it holds, commands carry a Copy button, and
// a margin note sits level with the paragraph before it.
(() => {
  const doc = document;

  // ---- Timers: <button class="timer" data-timer="6:30">6:30</button>
  const secsOf = (s) => {
    const t = String(s ?? '').trim().toLowerCase();
    let m = t.match(/^(\d+):(\d{1,2}):(\d{2})$/);
    if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3];
    m = t.match(/^(\d+):(\d{2})$/);
    if (m) return +m[1] * 60 + +m[2];
    m = t.match(/^(\d+(?:\.\d+)?)\s*(h|hr|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)?$/);
    if (!m) return 0;
    const n = +m[1];
    const u = m[2] || 's';
    return Math.round(u[0] === 'h' ? n * 3600 : u[0] === 'm' ? n * 60 : n);
  };
  const clock = (s) => {
    s = Math.max(0, Math.ceil(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
  };
  const state = new WeakMap();
  const ring = () => {
    try {
      const a = new AudioContext();
      for (const [at, f] of [[0, 880], [0.25, 880], [0.5, 1175]]) {
        const o = a.createOscillator(), g = a.createGain();
        o.frequency.value = f; o.connect(g); g.connect(a.destination);
        g.gain.setValueAtTime(0.0001, a.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.18, a.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + 0.2);
        o.start(a.currentTime + at); o.stop(a.currentTime + at + 0.22);
      }
    } catch { /* no sound here */ }
  };
  const label = (b) => {
    let l = b.querySelector(':scope > .tm-left');
    if (!l) { l = doc.createElement('span'); l.className = 'tm-left'; }
    return l;
  };
  function paint(b) {
    const st = state.get(b);
    if (!st.started) { b.innerHTML = st.html; b.classList.remove('running', 'done'); b.removeAttribute('aria-pressed'); return; }
    const left = st.running ? st.left - (Date.now() - st.since) / 1000 : st.left;
    if (left <= 0) {
      clearInterval(st.tick); st.running = false; st.left = 0;
      b.classList.remove('running'); b.classList.add('done');
      b.textContent = b.getAttribute('data-done') || 'Done';
      if (!st.rang) { st.rang = true; ring(); }
      return;
    }
    b.classList.toggle('running', st.running);
    b.setAttribute('aria-pressed', String(st.running));
    b.textContent = clock(left) + (st.running ? '' : ' paused');
  }
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('button.timer[data-timer], button[data-timer]');
    if (!b) return;
    e.preventDefault();
    if (!state.has(b)) state.set(b, { html: b.innerHTML, total: secsOf(b.getAttribute('data-timer')), started: false });
    const st = state.get(b);
    if (!st.total) return;
    if (!st.started || b.classList.contains('done')) {
      Object.assign(st, { started: true, running: true, left: st.total, since: Date.now(), rang: false });
    } else if (st.running) {
      st.left -= (Date.now() - st.since) / 1000; st.running = false;
    } else {
      st.since = Date.now(); st.running = true;
    }
    clearInterval(st.tick);
    if (st.running) st.tick = setInterval(() => paint(b), 250);
    paint(b);
  });

  // ---- Clocks: <time data-clock="Asia/Seoul"></time>, data-show="time|date|day"
  function tickClocks() {
    for (const t of doc.querySelectorAll('time[data-clock]')) {
      const zone = t.getAttribute('data-clock') || undefined;
      const show = t.getAttribute('data-show') || 'time';
      const o = show === 'date' ? { month: 'short', day: 'numeric' } : show === 'day' ? { weekday: 'long', hour: 'numeric', minute: '2-digit' } : { hour: 'numeric', minute: '2-digit' };
      try { t.textContent = new Intl.DateTimeFormat('en-US', { ...o, timeZone: zone }).format(new Date()); } catch { /* an unknown zone keeps its text */ }
    }
  }
  tickClocks();
  setInterval(tickClocks, 15000);

  // ---- A value in a sentence is as wide as what it holds.
  const fit = (el) => {
    const w = `calc(${Math.max(2, String(el.value ?? el.placeholder ?? '').length) + 1}ch + .5rem)`;
    if (el.style.width !== w) el.style.width = w;
  };
  doc.addEventListener('input', (e) => { if (e.target.matches?.('input.token')) fit(e.target); });

  // ---- A part's values reach its CSS: data-grams="227" gives --grams: 227
  //      to everything inside it, and so does <output name="share">.
  const sheet = doc.createElement('style');
  sheet.setAttribute('data-kit', 'vars');
  doc.head.append(sheet);
  const numeric = (v) => { const s = String(v ?? '').replace(/[,\s$%]/g, ''); return s !== '' && isFinite(+s) ? +s : null; };
  let last = '';
  function vars() {
    const rules = [];
    let k = 0;
    for (const p of doc.querySelectorAll('[data-marble-part]')) {
      const decl = [];
      for (const a of p.attributes) {
        if (!a.name.startsWith('data-') || a.name.startsWith('data-marble')) continue;
        const n = numeric(a.value);
        if (n !== null) decl.push(`--${a.name.slice(5)}: ${n}`);
      }
      for (const o of p.querySelectorAll('output[name]')) {
        const n = numeric(o.textContent);
        if (n !== null) decl.push(`--${o.getAttribute('name')}: ${n}`);
      }
      // A part is found by its name: a data-* written on it would read as one
      // of its values.
      if (decl.length) rules.push(`[data-marble-part="${CSS.escape(p.getAttribute('data-marble-part'))}"] { ${decl.join('; ')}; }`);
      k++;
    }
    const css = rules.join('\n');
    if (css !== last) { last = css; sheet.textContent = css; }
    for (const t of doc.querySelectorAll('input.token')) fit(t);
  }
  // ---- Margin notes sit level with the line they belong to: on a desk, each
  //      aside.note is pinned beside the element after it, never pushed below
  //      a figure; later notes stack under earlier ones, and a part that runs
  //      the full width (a wide figure, a row, a table) moves down past a note
  //      rather than run under it. A part wrapping the whole page counts as
  //      the page itself, so its notes are handled the same way.
  const noteSheet = doc.createElement('style');
  noteSheet.setAttribute('data-kit', 'notes');
  doc.head.append(noteSheet);
  // A margin wants a full measure of words and a note beside it. It is asked of
  // the page itself: a page in half a window is as wide as that half.
  const pageOf = (fit) => fit.querySelector(':scope > .kit-page') || fit;
  const wideEnough = (fit) => pageOf(fit).clientWidth >= 57 * (parseFloat(getComputedStyle(doc.documentElement).fontSize) || 16);
  // The words leave the margin; everything else has the whole width (PAGE_CSS
  // in chat-visual.js names the same ones).
  const WIDE = ':not(aside.note, p, h1, h2, h3, h4, ul, ol:not(.line), dl, blockquote, details, figure.beside)';
  const BASE = '.marble-fit[data-kit-notes] { position: relative; } .marble-fit[data-kit-notes] aside.note[data-kit-n] { position: absolute; right: 0; margin: 0; float: none; clear: none; }';
  let lastNotes = '';
  let lastShape = '';
  function flowOf(fit) {
    const out = [];
    for (const c of fit.children) {
      // The part that wraps the page is the one the page's notes are in: a
      // width would say so too, but not before the frame is laid out.
      if (c.matches('div[data-marble-part]:not(.card, .pick)') && c.querySelector(':scope > aside.note')) { if (!c.classList.contains('kit-page')) c.classList.add('kit-page'); out.push(...c.children); } else out.push(c);
    }
    // A plain section is only its own contents.
    return out.flatMap((e) => (e.matches('section:not([class])') ? [...e.children] : [e])).filter((e) => !e.matches('style, script, template'));
  }
  function notes() {
    const fit = doc.querySelector('.marble-fit');
    if (!fit) return;
    const flow = flowOf(fit);
    const list = flow.filter((e) => e.matches('aside.note'));
    // The host's say on the margin (chat-visual): "inline" puts the notes
    // between the paragraphs; "room" gives them a margin outside the column,
    // where nothing that runs the column's width can meet them.
    const margin = doc.documentElement.getAttribute('data-margin') || '';
    // A frame widened for a table or a wide figure has that part running under
    // the margin too, so it makes way for a note as it does with no margin.
    const clear = margin === 'room' && !doc.documentElement.hasAttribute('data-wide');
    if (!list.length || !(margin === 'room' || (!margin && wideEnough(fit)))) {
      if (fit.hasAttribute('data-kit-notes')) fit.removeAttribute('data-kit-notes');
      if (lastNotes) { lastNotes = ''; lastShape = ''; noteSheet.textContent = ''; }
      return;
    }
    // Only when the page's shape has changed: every write here is a change
    // the records runtime sees, and it redraws on each one.
    const shape = margin + clear + ':' + fit.clientWidth + ':' + flow.map((e) => e.offsetHeight).join(',');
    if (shape === lastShape && lastNotes) return;
    lastShape = shape;
    const mark = (el, name, v) => { if (el.getAttribute(name) !== v) el.setAttribute(name, v); };
    if (!fit.hasAttribute('data-kit-notes')) fit.setAttribute('data-kit-notes', '');
    list.forEach((n, i) => mark(n, 'data-kit-n', String(i)));
    flow.forEach((e, i) => { if (e.matches(WIDE)) mark(e, 'data-kit-w', String(i)); });
    const rules = [BASE];
    noteSheet.textContent = BASE;
    const top0 = () => fit.getBoundingClientRect().top;
    const topOf = (el) => el.getBoundingClientRect().top - top0();
    let floor = 0;
    for (let i = 0; i < flow.length; i++) {
      const el = flow[i];
      if (el.matches('aside.note')) {
        // A note follows the paragraph it belongs to: level with that one.
        let t = i - 1;
        while (t >= 0 && flow[t].matches('aside.note')) t--;
        let at;
        // Beside a part that runs the full width there is no margin to sit in:
        // the note goes just under it instead.
        if (t >= 0) at = flow[t].matches(WIDE) && !clear ? topOf(flow[t]) + flow[t].offsetHeight + 8 : topOf(flow[t]);
        else { let u = i + 1; while (u < flow.length && flow[u].matches('aside.note')) u++; at = u < flow.length ? topOf(flow[u]) : 0; }
        const top = Math.max(Math.round(at), floor);
        rules.push(`.marble-fit[data-kit-notes] aside.note[data-kit-n="${el.getAttribute('data-kit-n')}"] { top: ${top}px; }`);
        noteSheet.textContent = rules.join('\n');
        floor = top + el.offsetHeight + 14;
      } else if (!clear && el.hasAttribute('data-kit-w')) {
        const top = topOf(el);
        if (top < floor) {
          const m = parseFloat(getComputedStyle(el).marginTop) || 0;
          rules.push(`.marble-fit[data-kit-notes] [data-kit-w="${el.getAttribute('data-kit-w')}"] { margin-top: ${Math.ceil(m + floor - top)}px !important; }`);
          noteSheet.textContent = rules.join('\n');
        }
      }
    }
    const h = Math.ceil(floor - 14);
    rules.push(`.marble-fit[data-kit-notes] { min-height: ${h}px; }`);
    const css = rules.join('\n');
    lastNotes = css;
    noteSheet.textContent = css;
  }
  addEventListener('resize', () => notes());
  if (typeof ResizeObserver === 'function') {
    const fit = doc.querySelector('.marble-fit');
    let was = 0;
    const sizes = new ResizeObserver(() => { const w = fit ? pageOf(fit).clientWidth : 0; if (w !== was) { was = w; notes(); } });
    if (fit) for (const el of [fit, ...fit.querySelectorAll(':scope > div[data-marble-part]')]) sizes.observe(el);
  }
  addEventListener('load', () => notes());
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => notes());

  // ---- A part's words show by its values: data-when="model=max", "step=2|3",
  //      "pass!=yes". Hidden until they match, so the page is right at rest.
  const partOf = (el) => el.closest('[data-marble-part], [data-marble-record]');
  function matches(rule, holder) {
    if (!holder) return true;
    return String(rule).split(/\s*;\s*|\s+and\s+/).filter(Boolean).every((clause) => {
      const m = clause.match(/^\s*([\w-]+)\s*(!?=)\s*(.*?)\s*$/);
      if (!m) return true;
      const have = holder.getAttribute('data-' + m[1]);
      const want = m[3].split('|').map((x) => x.trim());
      const hit = want.includes(have ?? '') || (have === null && want.includes('none'));
      return m[2] === '=' ? hit : !hit;
    });
  }
  function whens() {
    for (const el of doc.querySelectorAll('[data-when]')) {
      const on = matches(el.getAttribute('data-when'), partOf(el));
      // The attribute, not the property: SVG elements have no .hidden.
      if (el.hasAttribute('hidden') === on) el.toggleAttribute('hidden', !on);
    }
    // The buttons that set a value: the one for the value held is lit.
    for (const b of doc.querySelectorAll('button[data-marble-do^="set "]')) {
      const m = b.getAttribute('data-marble-do').match(/^set\s+([\w-]+)=("?)([^"\s]*)\2\s*$/);
      if (!m) continue;
      const holder = partOf(b);
      if (!holder) continue;
      const v = String(holder.getAttribute('data-' + m[1]) === m[3]);
      if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v);
    }
  }

  // ---- Commands and codes copy in one press: every <pre> gets a Copy button,
  //      and <code class="copy"> copies itself. The frame may not touch the
  //      clipboard, so the host is asked to, and the page says it was done.
  function copyText(text, el) {
    try { parent.postMessage({ marbleVisual: true, what: 'copy', text: String(text) }, '*'); } catch { /* no host */ }
    // Only a page with no host around it tries the clipboard itself: in the
    // chat's sandbox the browser refuses it, and says so in the console.
    if (parent === window) try { navigator.clipboard?.writeText(String(text)).catch(() => {}); } catch { /* blocked here */ }
    const was = el.getAttribute('data-label') || el.textContent;
    el.setAttribute('data-label', was);
    el.textContent = 'Copied';
    el.classList.add('done');
    setTimeout(() => { el.textContent = was; el.classList.remove('done'); }, 1400);
  }
  function copies() {
    for (const pre of doc.querySelectorAll('pre, .draft')) {
      if (pre.querySelector(':scope > button.kit-copy')) continue;
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'kit-copy';
      b.setAttribute('data-marble-transient', '');
      b.textContent = 'Copy';
      pre.append(b);
    }
  }
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('button.kit-copy');
    if (b) {
      e.preventDefault();
      const pre = b.closest('pre, .draft');
      const code = pre.matches('pre') ? (pre.querySelector('code') || pre) : pre;
      const text = [...code.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains('kit-copy'))).map((n) => n.textContent).join('').replace(/\n+$/, '');
      return copyText(text, b);
    }
    const c = e.target.closest?.('code.copy');
    if (c) { e.preventDefault(); copyText(c.getAttribute('data-copy') || c.textContent, c); return; }
    // A button that copies: <button data-copy="the text">Copy BibTeX</button>,
    // or data-copy-from="#id" to copy what an element shows (values included).
    const dc = e.target.closest?.('button[data-copy], button[data-copy-from]');
    if (dc) {
      e.preventDefault();
      const from = dc.getAttribute('data-copy-from');
      const src = from ? doc.querySelector(from) : null;
      copyText(src ? src.textContent.trim() : dc.getAttribute('data-copy'), dc);
    }
  });

  // ---- A drawing is never blown up: at most a tenth over its drawn width, so
  //      its labels stay the size of the text beside it, on a phone too.
  function drawings() {
    for (const svg of doc.querySelectorAll('figure svg[viewBox], .marble-fit > svg[viewBox]')) {
      const w = svg.viewBox?.baseVal?.width;
      if (!w) continue;
      const cap = Math.round(w * 1.1) + 'px';
      if (svg.style.maxWidth !== cap) { svg.style.maxWidth = cap; svg.style.marginInline = svg.closest('figure.beside') ? '' : 'auto'; }
    }
  }

  // ---- A link that follows a value: <a data-href="http://localhost:{port}">
  //      takes its address from the part's values, so changing the port
  //      changes where it goes.
  function hrefs() {
    for (const a of doc.querySelectorAll('a[data-href]')) {
      const holder = partOf(a);
      const url = a.getAttribute('data-href').replace(/\{([\w-]+)\}/g, (m, f) => encodeURIComponent(holder?.getAttribute('data-' + f) ?? '').replace(/%2F/g, '/').replace(/%3A/g, ':'));
      if (a.getAttribute('href') !== url) a.setAttribute('href', url);
    }
  }

  // ---- Words on a coloured ground stay readable: where text sits on a fill
  //      the agent chose (a team's colour, a badge) and doesn't read against
  //      it, the kit sets it white or near-black.
  const lum = (rgb) => { const v = rgb.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const rgbOf = (s) => { const m = String(s).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/); return m && (m[4] === undefined || +m[4] > 0.5) ? [+m[1], +m[2], +m[3]] : null; };
  function contrast() {
    for (const el of doc.querySelectorAll('[style*="background"]')) {
      const bg = rgbOf(getComputedStyle(el).backgroundColor);
      if (!bg) continue;
      const lb = lum(bg);
      for (const t of [el, ...el.querySelectorAll('*')]) {
        if (t !== el && t.closest('[style*="background"]') !== el) continue;
        if (!t.childNodes.length || ![...t.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const fg = rgbOf(getComputedStyle(t).color);
        if (!fg) continue;
        const lf = lum(fg);
        const ratio = (Math.max(lb, lf) + 0.05) / (Math.min(lb, lf) + 0.05);
        if (ratio >= 3.5) continue;
        const want = lb < 0.4 ? '#ffffff' : '#111111';
        if (t.style.color !== want) t.style.color = want;
      }
    }
  }

  // ======== Parts drawn from data (v9 kit) ========
  // Each reads its data- attributes (and its part's values, written {field}),
  // draws inside itself, and draws again when the values change.
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}, kids = []) => { const e = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const c of kids) e.append(c); return e; };
  const fill = (s, holder) => String(s ?? '').replace(/\{([\w-]+)\}/g, (m, f) => holder?.getAttribute('data-' + f) ?? '');
  const drawn = new WeakMap();
  const once = (el, key) => { const k = key + '|' + el.getAttribute('data-kit-sig'); if (drawn.get(el) === k) return false; drawn.set(el, k); return true; };

  // A chord diagram: <span class="chord" data-frets="x32010">C</span>, strings low E to high e.
  function chords() {
    for (const el of doc.querySelectorAll('.chord[data-frets]')) {
      const frets = el.getAttribute('data-frets').trim();
      if (!once(el, frets)) continue;
      const f = frets.length === 6 ? frets.split('') : frets.split(/[\s,-]+/);
      const nums = f.map((x) => (/^\d+$/.test(x) ? +x : null)).filter((x) => x !== null && x > 0);
      const base = Math.max(1, Math.min(...nums, 99) > 3 ? Math.min(...nums) : 1);
      const W = 64, H = 78, x0 = 9, y0 = 16, dx = (W - 18) / 5, dy = (H - 22) / 5;
      const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chord-svg', role: 'img', 'aria-label': `${el.textContent.trim()} chord, ${frets}` });
      for (let i = 0; i < 6; i++) s.append(sv('line', { x1: x0 + i * dx, y1: y0, x2: x0 + i * dx, y2: y0 + 5 * dy, stroke: 'currentColor', 'stroke-width': 1, opacity: 0.55 }));
      for (let j = 0; j <= 5; j++) s.append(sv('line', { x1: x0, y1: y0 + j * dy, x2: x0 + 5 * dx, y2: y0 + j * dy, stroke: 'currentColor', 'stroke-width': j === 0 && base === 1 ? 3 : 1, opacity: j === 0 ? 0.9 : 0.55 }));
      if (base > 1) { const t = sv('text', { x: 1, y: y0 + dy * 0.7, 'font-size': 8, fill: 'currentColor' }); t.textContent = base; s.append(t); }
      f.slice(0, 6).forEach((x, i) => {
        const cx = x0 + i * dx;
        if (x === 'x' || x === 'X') { const t = sv('text', { x: cx, y: y0 - 4, 'font-size': 8, 'text-anchor': 'middle', fill: 'currentColor' }); t.textContent = '×'; s.append(t); }
        else if (x === '0') s.append(sv('circle', { cx, cy: y0 - 6, r: 2.6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1 }));
        else if (/^\d+$/.test(x)) s.append(sv('circle', { cx, cy: y0 + (+x - base + 0.5) * dy, r: 3.6, fill: 'currentColor' }));
      });
      el.querySelector(':scope > svg.chord-svg')?.remove();
      el.prepend(s);
    }
  }

  // A chess board: <div class="chess" data-fen="r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R" data-arrows="g1f3" data-marks="e5"></div>
  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟', K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' };
  function boards() {
    for (const el of doc.querySelectorAll('.chess[data-fen]')) {
      const sig = el.getAttribute('data-fen') + '|' + (el.getAttribute('data-arrows') || '') + '|' + (el.getAttribute('data-marks') || '');
      if (!once(el, sig)) continue;
      const rows = el.getAttribute('data-fen').split(' ')[0].split('/');
      const flip = el.getAttribute('data-side') === 'black';
      const S = 40, s = sv('svg', { viewBox: `0 0 ${S * 8 + 14} ${S * 8 + 14}`, class: 'chess-svg', role: 'img', 'aria-label': 'Chess position ' + el.getAttribute('data-fen') });
      const sq = (file, rank) => { const c = flip ? 7 - file : file, r = flip ? rank : 7 - rank; return [14 + c * S, r * S]; };
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const [x, y] = sq(c, r);
        s.append(sv('rect', { x, y, width: S, height: S, fill: (r + c) % 2 ? '#eeeed2' : '#769656' }));
      }
      for (const m of (el.getAttribute('data-marks') || '').split(/[\s,]+/).filter(Boolean)) {
        const [x, y] = sq(m.charCodeAt(0) - 97, +m[1] - 1); s.append(sv('rect', { x, y, width: S, height: S, fill: '#f6f669', opacity: 0.7 }));
      }
      rows.forEach((row, i) => {
        let c = 0;
        for (const ch of row) {
          if (/\d/.test(ch)) { c += +ch; continue; }
          const [x, y] = sq(c, 7 - i);
          const t = sv('text', { x: x + S / 2, y: y + S * 0.8, 'font-size': S * 0.82, 'text-anchor': 'middle', fill: ch === ch.toUpperCase() ? '#fff' : '#111', stroke: ch === ch.toUpperCase() ? '#111' : 'none', 'stroke-width': 0.6, style: 'font-family: "DejaVu Sans", "Segoe UI Symbol", "Apple Symbols", sans-serif' });
          t.textContent = GLYPH[ch] || '?';
          s.append(t);
          c++;
        }
      });
      for (let k = 0; k < 8; k++) {
        const [fx] = sq(k, 0); const fl = sv('text', { x: fx + S / 2, y: S * 8 + 11, 'font-size': 10, 'text-anchor': 'middle', fill: 'currentColor', opacity: 0.6 }); fl.textContent = 'abcdefgh'[k]; s.append(fl);
        const [, ry] = sq(0, k); const rl = sv('text', { x: 6, y: ry + S / 2 + 4, 'font-size': 10, 'text-anchor': 'middle', fill: 'currentColor', opacity: 0.6 }); rl.textContent = k + 1; s.append(rl);
      }
      const defs = sv('defs', {}, [sv('marker', { id: 'kit-arrow', viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto' }, [sv('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#e8590c' })])]);
      s.prepend(defs);
      for (const a of (el.getAttribute('data-arrows') || '').split(/[\s,]+/).filter((x) => /^[a-h][1-8][a-h][1-8]$/.test(x))) {
        const [x1, y1] = sq(a.charCodeAt(0) - 97, +a[1] - 1), [x2, y2] = sq(a.charCodeAt(2) - 97, +a[3] - 1);
        s.append(sv('line', { x1: x1 + S / 2, y1: y1 + S / 2, x2: x2 + S / 2, y2: y2 + S / 2, stroke: '#e8590c', 'stroke-width': 6, opacity: 0.8, 'marker-end': 'url(#kit-arrow)', 'stroke-linecap': 'round' }));
      }
      el.querySelector(':scope > svg.chess-svg')?.remove();
      el.prepend(s);
    }
  }

  // A graph: <figure class="plot" data-fn="x^2 - 4*x + 3; 2*x" data-x="-1,5" data-labels="y;line" data-points="1,0;3,0"></figure>
  const FN_OK = /^[\d\s.x+\-*/^(),eπpi]*$|^(?:[\d\s.x+\-*/^(),]|sin|cos|tan|sqrt|log|ln|exp|abs|pi|e|floor|ceil|min|max|pow)*$/;
  const compile = (src) => {
    const t = String(src).trim();
    if (!FN_OK.test(t.replace(/\s/g, ''))) return null;
    const js = t.replace(/\^/g, '**').replace(/\bln\(/g, 'log(').replace(/π/g, 'PI').replace(/\bpi\b/g, 'PI').replace(/(\d)\s*x/g, '$1*x').replace(/\be\b/g, 'E');
    try { const f = new Function('x', 'const {sin,cos,tan,sqrt,log,exp,abs,PI,E,floor,ceil,min,max,pow}=Math; return (' + js + ');'); f(1); return f; } catch { return null; }
  };
  const nice = (v) => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e4 ? Math.round(v / 1e3) + 'k' : a >= 100 ? String(Math.round(v)) : String(+v.toFixed(2)); };
  function plots() {
    for (const el of doc.querySelectorAll('.plot[data-fn]')) {
      const holder = partOf(el);
      const fnsrc = fill(el.getAttribute('data-fn'), holder);
      const sig = fnsrc + '|' + el.getAttribute('data-x') + '|' + el.getAttribute('data-y') + '|' + fill(el.getAttribute('data-points') || '', holder);
      if (!once(el, sig)) continue;
      const fns = fnsrc.split(';').map((s) => compile(s)).filter(Boolean);
      if (!fns.length) continue;
      const [xa, xb] = (el.getAttribute('data-x') || '-5,5').split(',').map(Number);
      const N = 160, pts = fns.map((f) => Array.from({ length: N + 1 }, (_, i) => { const x = xa + (xb - xa) * i / N; let y; try { y = f(x); } catch { y = NaN; } return [x, isFinite(y) ? y : NaN]; }));
      let ys = pts.flat().map((p) => p[1]).filter(isFinite);
      let [ya, yb] = el.getAttribute('data-y') ? el.getAttribute('data-y').split(',').map(Number) : [Math.min(...ys, 0), Math.max(...ys, 0)];
      if (ya === yb) { ya -= 1; yb += 1; }
      const pad = (yb - ya) * 0.06; ya -= pad; yb += pad;
      const W = 340, H = 210, L = 40, R = 10, T = 10, B = 24;
      const X = (x) => L + (x - xa) / (xb - xa) * (W - L - R), Y = (y) => T + (yb - y) / (yb - ya) * (H - T - B);
      const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'plot-svg', role: 'img', 'aria-label': 'Graph of ' + fnsrc });
      const ticks = (a, b, n) => { const st = Math.pow(10, Math.floor(Math.log10((b - a) / n))); const m = [1, 2, 5, 10].find((k) => (b - a) / (st * k) <= n) * st; const out = []; for (let v = Math.ceil(a / m) * m; v <= b + 1e-9; v += m) out.push(+v.toFixed(10)); return out; };
      for (const v of ticks(ya, yb, 5)) { s.append(sv('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: 'currentColor', opacity: v === 0 ? 0.5 : 0.12 })); const t = sv('text', { x: L - 5, y: Y(v) + 4, 'font-size': 11, 'text-anchor': 'end', fill: 'currentColor', opacity: 0.6 }); t.textContent = nice(v); s.append(t); }
      for (const v of ticks(xa, xb, 6)) { s.append(sv('line', { y1: T, y2: H - B, x1: X(v), x2: X(v), stroke: 'currentColor', opacity: v === 0 ? 0.5 : 0.12 })); const t = sv('text', { y: H - 8, x: X(v), 'font-size': 11, 'text-anchor': 'middle', fill: 'currentColor', opacity: 0.6 }); t.textContent = nice(v); s.append(t); }
      const COL = ['var(--accent-ink)', 'var(--danger)', '#2e7d4a', 'var(--caution)'];
      const labels = fill(el.getAttribute('data-labels') || '', holder).split(';');
      pts.forEach((p, k) => {
        let d = ''; let pen = false;
        for (const [x, y] of p) { if (!isFinite(y) || y < ya - (yb - ya) || y > yb + (yb - ya)) { pen = false; continue; } d += (pen ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1); pen = true; }
        s.append(sv('path', { d, fill: 'none', stroke: COL[k % 4], 'stroke-width': 2.2 }));
        if (labels[k]) { const last = [...p].reverse().find(([, y]) => isFinite(y) && y >= ya && y <= yb); if (last) { const t = sv('text', { x: X(last[0]) - 4, y: Y(last[1]) - 6, 'font-size': 11, 'text-anchor': 'end', fill: COL[k % 4], 'font-weight': 600 }); t.textContent = labels[k]; s.append(t); } }
      });
      for (const pt of fill(el.getAttribute('data-points') || '', holder).split(';').filter(Boolean)) {
        const [x, y] = pt.split(',').map(Number);
        if (!isFinite(x) || !isFinite(y)) continue;
        s.append(sv('circle', { cx: X(x), cy: Y(y), r: 4, fill: 'var(--card)', stroke: 'var(--ink)', 'stroke-width': 1.6 }));
      }
      el.querySelector(':scope > svg.plot-svg')?.remove();
      el.prepend(s);
    }
  }

  // A sparkline: <span class="spark" data-series="182,185,181,190,188"></span>
  function sparks() {
    for (const el of doc.querySelectorAll('.spark[data-series]')) {
      const series = fill(el.getAttribute('data-series'), partOf(el));
      if (!once(el, series)) continue;
      const v = series.split(/[\s,]+/).map(Number).filter(isFinite);
      if (v.length < 2) continue;
      const W = 120, H = 32, lo = Math.min(...v), hi = Math.max(...v), up = v[v.length - 1] >= v[0];
      const d = v.map((y, i) => `${i ? 'L' : 'M'}${(i / (v.length - 1) * (W - 4) + 2).toFixed(1)} ${(H - 3 - (y - lo) / (hi - lo || 1) * (H - 6)).toFixed(1)}`).join('');
      const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark-svg', role: 'img', 'aria-label': `from ${v[0]} to ${v[v.length - 1]}` }, [sv('path', { d, fill: 'none', stroke: up ? '#2e7d4a' : 'var(--danger)', 'stroke-width': 1.8, 'stroke-linejoin': 'round' })]);
      el.querySelector(':scope > svg')?.remove();
      el.prepend(s);
    }
  }

  // Hours across time zones: <div class="tzstrip" data-zones="America/Los_Angeles|Asia/Seoul|Europe/London" data-date="2026-12-15" data-hours="9-18" data-pick="17"></div>
  function tzstrips() {
    for (const el of doc.querySelectorAll('.tzstrip[data-zones]')) {
      const holder = partOf(el);
      const zones = el.getAttribute('data-zones').split('|').map((z) => z.trim()).filter(Boolean);
      const pick = fill(el.getAttribute('data-pick') || '', holder);
      const sig = zones.join() + '|' + el.getAttribute('data-date') + '|' + pick;
      if (!once(el, sig)) continue;
      const [h0, h1] = (el.getAttribute('data-hours') || '9-18').split('-').map(Number);
      const date = el.getAttribute('data-date') || new Date().toISOString().slice(0, 10);
      // Hours of the first zone's day, as instants.
      const base = new Date(date + 'T00:00:00Z');
      const offset = (zone, at) => { const p = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at); const g = (t) => +p.find((x) => x.type === t).value; return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')) - at.getTime()) / 60000; };
      const first = new Date(base.getTime() - offset(zones[0], base) * 60000);
      const hourOf = (zone, at) => +new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hour12: false }).format(at) % 24;
      const label = (zone, at) => new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric' }).format(at).replace(' ', '').toLowerCase();
      const name = (z) => z.split('/').pop().replace(/_/g, ' ');
      const tbl = doc.createElement('div');
      tbl.className = 'tz-grid';
      const cols = Array.from({ length: 24 }, (_, i) => new Date(first.getTime() + i * 3600000));
      const work = (z, at) => { const h = hourOf(z, at); return h >= h0 && h < h1; };
      const all = cols.map((at) => zones.every((z) => work(z, at)));
      for (const z of zones) {
        const row = doc.createElement('div'); row.className = 'tz-row';
        const nm = doc.createElement('span'); nm.className = 'tz-name'; nm.textContent = name(z); row.append(nm);
        cols.forEach((at, i) => { const c = doc.createElement('span'); c.className = 'tz-h' + (work(z, at) ? ' work' : '') + (all[i] ? ' all' : '') + (String(hourOf(zones[0], at)) === String(pick) ? ' pick' : ''); c.textContent = label(z, at).replace(/am|pm/, (m) => (hourOf(z, at) % 12 === 0 ? m : '')); c.title = `${name(z)} ${label(z, at)}`; row.append(c); });
        tbl.append(row);
      }
      el.querySelector(':scope > .tz-grid')?.remove();
      el.prepend(tbl);
      // On a narrow screen the strip scrolls: start it where everyone is free.
      const firstAll = tbl.querySelector('.tz-h.pick, .tz-h.all');
      if (firstAll && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, firstAll.offsetLeft - el.clientWidth / 3);
    }
  }

  // A regex tester: <div class="regex" data-pattern="^\d{3}-\d{4}$" data-flags="i"><input class="re" aria-label="Pattern"><ul><li>555-0199</li></ul></div>
  function regexes() {
    for (const el of doc.querySelectorAll('.regex')) {
      const input = el.querySelector('input.re');
      if (input && !input.value) input.value = el.getAttribute('data-pattern') || '';
      const src = input ? input.value : el.getAttribute('data-pattern') || '';
      const flags = (el.getAttribute('data-flags') || '').replace(/[^gimsuy]/g, '');
      if (!once(el, src + '/' + flags)) continue;
      let re = null, bad = '';
      try { re = new RegExp(src, flags.includes('g') ? flags : flags + 'g'); } catch (e) { bad = e.message; }
      el.classList.toggle('bad', Boolean(bad));
      for (const li of el.querySelectorAll('li')) {
        const text = li.getAttribute('data-text') ?? li.textContent.replace(/(Match|No match)$/, '').trim();
        li.setAttribute('data-text', text);
        li.textContent = '';
        let hit = false, last = 0;
        if (re) { re.lastIndex = 0; for (const m of text.matchAll(re)) { if (!m[0].length) break; hit = true; li.append(text.slice(last, m.index)); const mk = doc.createElement('mark'); mk.textContent = m[0]; li.append(mk); last = m.index + m[0].length; } }
        li.append(text.slice(last));
        const tag = doc.createElement('span'); tag.className = 'rx-tag' + (hit ? ' yes' : ''); tag.textContent = hit ? 'Match' : 'No match'; li.append(tag);
      }
    }
  }
  doc.addEventListener('input', (e) => { if (e.target.matches?.('.regex input.re')) regexes(); });

  // A cron schedule's next runs: <div class="cron" data-cron="*/15 9-17 * * 1-5" data-count="5"></div>
  function cronField(s, lo, hi) {
    const out = new Set();
    for (const part of s.split(',')) {
      const [range, stepS] = part.split('/'); const step = +stepS || 1;
      let [a, b] = range === '*' ? [lo, hi] : range.split('-').map(Number);
      if (b === undefined) b = stepS ? hi : a;
      for (let v = a; v <= b; v += step) out.add(v === 7 && hi === 6 ? 0 : v);
    }
    return out;
  }
  function crons() {
    for (const el of doc.querySelectorAll('.cron[data-cron]')) {
      const expr = el.getAttribute('data-cron').trim();
      if (!once(el, expr)) continue;
      const f = expr.split(/\s+/);
      if (f.length !== 5) continue;
      const [mi, ho, dm, mo, dw] = [cronField(f[0], 0, 59), cronField(f[1], 0, 23), cronField(f[2], 1, 31), cronField(f[3], 1, 12), cronField(f[4], 0, 6)];
      const n = +el.getAttribute('data-count') || 5, runs = [];
      const t = new Date(); t.setSeconds(0, 0); t.setMinutes(t.getMinutes() + 1);
      for (let k = 0; k < 60 * 24 * 60 && runs.length < n; k++) {
        if (mi.has(t.getMinutes()) && ho.has(t.getHours()) && mo.has(t.getMonth() + 1) && (f[2] === '*' || dm.has(t.getDate())) && (f[4] === '*' || dw.has(t.getDay()))) runs.push(new Date(t));
        t.setMinutes(t.getMinutes() + 1);
      }
      const ol = doc.createElement('ol'); ol.className = 'cron-runs';
      for (const r of runs) { const li = doc.createElement('li'); li.textContent = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(r); ol.append(li); }
      el.querySelector(':scope > ol.cron-runs')?.remove();
      el.append(ol);
    }
  }

  // A random pick: <div class="random"><ul><li>Harbor Noodles</li>…</ul><button class="spin">Pick one</button></div>
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('.random button.spin');
    if (!b) return;
    e.preventDefault();
    const items = [...b.closest('.random').querySelectorAll('li')];
    if (!items.length) return;
    let n = 0; const end = 8 + Math.floor(Math.random() * items.length * 2);
    const step = () => { items.forEach((li) => li.classList.remove('lit')); items[n % items.length].classList.add('lit'); n++; if (n <= end) setTimeout(step, 60 + n * 12); };
    step();
  });

  // A palette: <div class="palette"><span data-color="#264653">Ink</span>…</div>
  const hexRgb = (h) => { const m = h.replace('#', '').match(/^([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null; };
  const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
  function palettes() {
    for (const sw of doc.querySelectorAll('.palette [data-color]')) {
      const hex = sw.getAttribute('data-color');
      if (!once(sw, hex)) continue;
      const rgb = hexRgb(hex); if (!rgb) continue;
      const name = sw.getAttribute('data-name') || sw.textContent.trim();
      sw.setAttribute('data-name', name);
      sw.textContent = '';
      const chip = doc.createElement('i'); chip.style.background = hex; sw.append(chip);
      const nm = doc.createElement('b'); nm.textContent = name; sw.append(nm);
      const hx = doc.createElement('code'); hx.className = 'copy'; hx.textContent = hex.toUpperCase(); sw.append(hx);
      const w = ratio(rgb, [255, 255, 255]), k = ratio(rgb, [17, 17, 17]);
      const best = w >= k ? ['white', w] : ['black', k];
      const c = doc.createElement('small'); c.textContent = `${best[1].toFixed(1)}:1 with ${best[0]} text${best[1] >= 4.5 ? ' · AA' : best[1] >= 3 ? ' · AA large' : ''}`; sw.append(c);
    }
  }

  // A metronome: <div class="metronome" data-bpm="92" data-beats="4"></div> (or the part's bpm)
  let audio = null, beat = null;
  function metronomes() {
    for (const el of doc.querySelectorAll('.metronome')) {
      if (el.querySelector(':scope > button.mt-go')) continue;
      const dots = doc.createElement('span'); dots.className = 'mt-dots';
      const n = +el.getAttribute('data-beats') || 4;
      for (let i = 0; i < n; i++) dots.append(doc.createElement('i'));
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'mt-go primary'; b.textContent = 'Start';
      el.prepend(b, dots);
    }
  }
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('.metronome button.mt-go');
    if (!b) return;
    e.preventDefault();
    const el = b.closest('.metronome');
    if (beat) { clearInterval(beat.t); beat.el.querySelectorAll('.mt-dots i').forEach((d) => d.classList.remove('on')); beat.btn.textContent = 'Start'; const same = beat.el === el; beat = null; if (same) return; }
    try { audio ??= new AudioContext(); } catch { audio = null; }
    const bpm = () => +(el.getAttribute('data-bpm') || partOf(el)?.getAttribute('data-bpm') || 92);
    const dots = [...el.querySelectorAll('.mt-dots i')];
    let k = 0;
    const tick = () => {
      dots.forEach((d, i) => d.classList.toggle('on', i === k % dots.length));
      if (audio) { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = k % dots.length === 0 ? 1500 : 1000; o.connect(g); g.connect(audio.destination); g.gain.setValueAtTime(0.25, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.05); o.start(); o.stop(audio.currentTime + 0.06); }
      k++;
    };
    tick();
    beat = { el, btn: b, t: setInterval(tick, 60000 / bpm()) };
    b.textContent = 'Stop';
  });

  // Say a word: <button class="say" data-say="quinoa">Hear it</button>
  doc.addEventListener('click', (e) => {
    const b = e.target.closest?.('button.say[data-say]');
    if (!b) return;
    e.preventDefault();
    try { const u = new SpeechSynthesisUtterance(b.getAttribute('data-say')); u.lang = b.getAttribute('lang') || 'en-US'; u.rate = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* no voice here */ }
  });


  // ---- Links out for a real thing: <nav class="out" data-q="Butter & Crumble San Francisco" data-map="Butter & Crumble, 271 Francisco St, San Francisco" data-site="…" data-menu="…"></nav>
  //      gives Map (a place, from data-map), Website and Menu (when known), Photos and Search.
  function outs() {
    for (const nav of doc.querySelectorAll('nav.out[data-q]')) {
      const q = nav.getAttribute('data-q');
      if (!once(nav, q + '|' + (nav.getAttribute('data-map') || '') + '|' + (nav.getAttribute('data-site') || '') + '|' + (nav.getAttribute('data-menu') || ''))) continue;
      const e = encodeURIComponent(q), where = nav.getAttribute('data-map');
      const links = where ? [['map', 'Map', 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where)]] : [];
      if (nav.getAttribute('data-site')) links.push(['web', 'Website', nav.getAttribute('data-site')]);
      if (nav.getAttribute('data-menu')) links.push(['menu', 'Menu', nav.getAttribute('data-menu')]);
      links.push(['pics', 'Photos', 'https://www.google.com/search?tbm=isch&q=' + e], ['find', 'Search', 'https://www.google.com/search?q=' + e]);
      nav.querySelectorAll(':scope > a.kit-out').forEach((a) => a.remove());
      for (const [cls, label, href] of links) { const a = doc.createElement('a'); a.className = cls + ' kit-out'; a.href = href; a.textContent = label; a.target = '_blank'; a.rel = 'noopener'; nav.append(a); }
    }
  }
  // ---- A picture that doesn't load leaves no broken box behind.
  doc.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    img.classList.add('failed');
    const fig = img.closest('.photos > figure, figure.photo');
    if (fig) fig.classList.add('failed');
  }, true);
  function widgets() { chords(); boards(); plots(); sparks(); tzstrips(); regexes(); crons(); palettes(); metronomes(); outs(); }

  // ---- Countdowns: <time data-until="2026-12-25T00:00">, live to the minute.
  function countdowns() {
    for (const t of doc.querySelectorAll('time[data-until]')) {
      const end = Date.parse(t.getAttribute('data-until'));
      if (!isFinite(end)) continue;
      let s = Math.max(0, Math.round((end - Date.now()) / 1000));
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60);
      const out = d ? `${d} day${d === 1 ? '' : 's'}${d < 31 ? `, ${h} hr` : ''}` : h ? `${h} hr ${m} min` : `${m} min`;
      if (t.textContent !== out) t.textContent = out;
    }
  }
  countdowns();
  setInterval(countdowns, 20000);

  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; vars(); whens(); hrefs(); widgets(); copies(); drawings(); contrast(); notes(); }); };
  new MutationObserver((list) => {
    const own = (m) => (m.type === 'attributes' && ['data-kit-n', 'data-kit-notes', 'data-kit-w', 'style', 'class', 'aria-pressed', 'hidden', 'data-label', 'href'].includes(m.attributeName))
      || ((m.type === 'childList' || m.type === 'characterData') && (m.target.closest?.('head') || m.target.parentElement?.closest?.('head') || m.target.closest?.('button.kit-copy, code.copy, time[data-until], time[data-clock], button.timer') || m.target.parentElement?.closest?.('button.kit-copy, code.copy, time[data-until], time[data-clock], button.timer') || [...m.addedNodes].every((n) => n.nodeType === 1 && n.classList?.contains('kit-copy')) && m.addedNodes.length));
    if (list.every(own)) return;
    later();
  }).observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
  doc.addEventListener('input', later);
  doc.addEventListener('change', later);
  vars(); whens(); hrefs(); widgets(); copies(); drawings(); contrast(); notes();
  setTimeout(() => { vars(); whens(); hrefs(); widgets(); copies(); drawings(); contrast(); notes(); }, 60);
  setTimeout(() => { vars(); whens(); hrefs(); widgets(); copies(); drawings(); contrast(); notes(); }, 400);
})();
