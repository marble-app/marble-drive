// The page kit: what an answer page can do without a line of the agent's own
// script. Timers run, clocks keep time, a value in a sentence is as wide as
// what it holds, and every value of a part reaches its CSS as --field.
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
  const sizes = !(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'));
  const fit = (el) => { if (sizes) el.style.width = `calc(${Math.max(2, String(el.value ?? '').length) + 0.8}ch + .4rem)`; };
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
  const desk = matchMedia('(min-width: 720px)');
  const WIDE = 'figure.wide, .row, .walk, table, ol.line, .bars, .ask, nav.show-as';
  const BASE = '.marble-fit[data-kit-notes] { position: relative; } .marble-fit[data-kit-notes] aside.note[data-kit-n] { position: absolute; right: 0; width: 29%; margin: 0; float: none; clear: none; }';
  let lastNotes = '';
  let lastShape = '';
  function flowOf(fit) {
    const out = [];
    for (const c of fit.children) {
      if (c.matches('div[data-marble-part]') && c.offsetWidth >= fit.clientWidth - 2) { if (!c.classList.contains('kit-page')) c.classList.add('kit-page'); out.push(...c.children); } else out.push(c);
    }
    return out.filter((e) => !e.matches('style, script, template'));
  }
  function notes() {
    const fit = doc.querySelector('.marble-fit');
    if (!fit) return;
    const flow = flowOf(fit);
    const list = flow.filter((e) => e.matches('aside.note'));
    if (!list.length || !desk.matches) {
      if (fit.hasAttribute('data-kit-notes')) fit.removeAttribute('data-kit-notes');
      if (lastNotes) { lastNotes = ''; lastShape = ''; noteSheet.textContent = ''; }
      return;
    }
    // Only when the page's shape has changed: every write here is a change
    // the records runtime sees, and it redraws on each one.
    const shape = fit.clientWidth + ':' + flow.map((e) => e.offsetHeight).join(',');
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
        let t = i + 1;
        while (t < flow.length && flow[t].matches('aside.note')) t++;
        const at = t < flow.length ? topOf(flow[t]) : (i ? topOf(flow[i - 1]) + flow[i - 1].offsetHeight : 0);
        const top = Math.max(Math.round(at), floor);
        rules.push(`.marble-fit[data-kit-notes] aside.note[data-kit-n="${el.getAttribute('data-kit-n')}"] { top: ${top}px; }`);
        noteSheet.textContent = rules.join('\n');
        floor = top + el.offsetHeight + 14;
      } else if (el.hasAttribute('data-kit-w')) {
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
  desk.addEventListener?.('change', () => notes());
  addEventListener('resize', () => notes());
  addEventListener('load', () => notes());
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => notes());

  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; vars(); notes(); }); };
  new MutationObserver((list) => {
    if (list.every((m) => (m.type === 'childList' || m.type === 'characterData') && m.target.closest?.('head')) || list.every((m) => m.type === 'attributes' && (m.attributeName === 'data-kit-n' || m.attributeName === 'data-kit-notes' || m.attributeName === 'data-kit-w' || m.attributeName === 'style' || m.attributeName === 'class' || m.attributeName === 'aria-pressed'))) return;
    later();
  }).observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
  doc.addEventListener('input', later);
  doc.addEventListener('change', later);
  vars(); notes();
  setTimeout(() => { vars(); notes(); }, 60);
  setTimeout(() => { vars(); notes(); }, 400);
})();
