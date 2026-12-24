// A table of any size: only the cells in view are on the page. Rows are arrays
// held in memory. Click a heading to sort, press a cell to read all of it.

const ROW = 28;
const MAX_ROWS = 600_000; // past this the scroller is taller than a browser allows
const isNumber = (v) => typeof v === 'number' || typeof v === 'bigint' || (typeof v === 'string' && v !== '' && /^\s*[-+]?[$€£₩]?[\d,]*\.?\d+(e[-+]?\d+)?%?\s*$/i.test(v));
const toNumber = (v) => (typeof v === 'number' ? v : Number(String(v).replace(/[$€£₩,%\s]/g, '')));

export function show(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().replace('T', ' ').replace(/(:00)?\.000Z$/, '');
  if (v instanceof Uint8Array) return `${v.length} bytes`;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(10)));
  if (typeof v === 'object') { try { return JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? Number(x) : x)); } catch { return String(v); } }
  return String(v);
}

/**
 * @param columns [{ name, hint? }]
 * @param rows    [[…]]
 * @param letters whether columns are called A, B, C (a spreadsheet)
 * @param total   how many rows there really are, when `rows` is only some
 */
export function grid(ctx, { columns, rows, total = rows.length, letters = false, tools = [], merges = null, unit = 'row' }) {
  const { el } = ctx;
  const over = rows.length > MAX_ROWS;
  const all = over ? rows.slice(0, MAX_ROWS) : rows;
  let order = null; // indexes into `all`, once sorted or filtered
  let sort = null;
  let query = '';
  let picked = null;

  const sample = all.length > 400 ? [...all.slice(0, 200), ...Array.from({ length: 200 }, (_, i) => all[Math.floor((i / 200) * all.length)])] : all;
  const numeric = columns.map((_, c) => {
    let seen = 0;
    let nums = 0;
    for (const r of sample) { const v = r?.[c]; if (v !== null && v !== undefined && v !== '') { seen += 1; if (isNumber(v)) nums += 1; } }
    return seen > 0 && nums / seen > 0.8;
  });
  const widths = columns.map((col, c) => {
    let most = show(col.name).length + (letters ? 0 : 3);
    for (const r of sample.slice(0, 120)) most = Math.max(most, Math.min(44, show(r?.[c]).length));
    return Math.round(Math.max(56, Math.min(340, most * 7.4 + 24)));
  });
  const gutter = Math.max(44, String(all.length).length * 8 + 22);
  let lefts;
  const measure = () => { lefts = [0]; for (const w of widths) lefts.push(lefts.at(-1) + w); };
  measure();

  const head = el('div', { class: 'gr-head', role: 'row' });
  const body = el('div', { class: 'gr-body' });
  const scroller = el('div', { class: 'gr', role: 'grid', tabindex: '0', 'aria-label': ctx.name, 'aria-rowcount': total }, head, body);
  const count = ctx.count();
  const find = ctx.find(`Find a ${unit}`, (q) => { query = q.trim().toLowerCase(); arrange(); });
  const cellText = el('output', { class: 'gr-cell' });
  const bar = ctx.bar(...tools, find, count, ctx.grow(), ctx.btn('Copy as CSV', copyAll, { 'data-tip': `Copy the ${unit}s shown` }));
  const pane = el('div', { class: 'gr-pane' }, cellText);
  pane.hidden = true;

  const rowAt = (i) => all[order ? order[i] : i];
  const shown = () => (order ? order.length : all.length);

  function arrange() {
    order = null;
    if (query) { order = []; for (let i = 0; i < all.length; i++) if (all[i]?.some((v) => show(v).toLowerCase().includes(query))) order.push(i); }
    if (sort) {
      order ??= all.map((_, i) => i);
      const { c, dir } = sort;
      const num = numeric[c];
      // Empty cells go last either way round.
      const key = (i) => { const v = all[i]?.[c]; if (v === null || v === undefined || v === '') return null; return num ? toNumber(v) : v instanceof Date ? v.getTime() : show(v); };
      const keys = new Map(order.map((i) => [i, key(i)]));
      const text = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
      order.sort((a, b) => {
        const [x, y] = [keys.get(a), keys.get(b)];
        if (x === null || y === null) return x === y ? a - b : x === null ? 1 : -1;
        return ((typeof x === 'number' && typeof y === 'number' ? x - y : text.compare(String(x), String(y))) || a - b) * dir;
      });
    }
    scroller.scrollTop = 0;
    paint(true);
  }

  function paintCount() {
    const n = shown();
    const of = over || total > all.length ? `the first ${all.length.toLocaleString()} of ${total.toLocaleString()} ${unit}s` : `${all.length.toLocaleString()} ${all.length === 1 ? unit : `${unit}s`}`;
    count.textContent = query ? `${n.toLocaleString()} of ${of}` : `${of[0].toUpperCase()}${of.slice(1)}, ${columns.length.toLocaleString()} ${columns.length === 1 ? 'column' : 'columns'}`;
  }

  const covered = new Map(); // "r,c" → the merged cell that starts there, or null under one
  for (const m of merges ?? []) {
    for (let r = m.s.r; r <= m.e.r && r - m.s.r < 500; r++) for (let c = m.s.c; c <= m.e.c && c - m.s.c < 100; c++) covered.set(`${r},${c}`, r === m.s.r && c === m.s.c ? m : null);
  }

  let last = '';
  function paint(force) {
    const n = shown();
    const { scrollTop, scrollLeft, clientHeight, clientWidth } = scroller;
    const r0 = Math.max(0, Math.floor(scrollTop / ROW) - 6);
    const r1 = Math.min(n, Math.ceil((scrollTop + clientHeight) / ROW) + 6);
    let c0 = 0;
    while (c0 < columns.length - 1 && lefts[c0 + 1] < scrollLeft - 200) c0++;
    let c1 = c0;
    while (c1 < columns.length && lefts[c1] < scrollLeft + clientWidth + 200) c1++;
    const now = `${r0},${r1},${c0},${c1}`;
    if (!force && now === last) return;
    last = now;
    const wide = gutter + lefts.at(-1);
    body.style.height = `${n * ROW}px`;
    body.style.width = head.style.width = `${wide}px`;

    const top = [el('div', { class: 'gr-n', style: `width:${gutter}px` })];
    for (let c = c0; c < c1; c++) {
      const on = sort?.c === c;
      const cell = el('button', {
        type: 'button', class: 'gr-h', role: 'columnheader', style: `left:${gutter + lefts[c]}px;width:${widths[c]}px`, 'aria-sort': on ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none', title: columns[c].hint ?? show(columns[c].name),
        'data-num': numeric[c] && !letters, onclick: () => { sort = !on ? { c, dir: 1 } : sort.dir > 0 ? { c, dir: -1 } : null; arrange(); },
      }, el('span', { text: show(columns[c].name) }));
      const grip = el('i', { class: 'gr-grip', 'aria-hidden': 'true' });
      grip.addEventListener('click', (e) => e.stopPropagation());
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        const [x, w] = [e.clientX, widths[c]];
        const move = (m) => { widths[c] = Math.max(36, Math.min(1200, w + m.clientX - x)); measure(); paint(true); };
        const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
        addEventListener('pointermove', move); addEventListener('pointerup', up);
      });
      cell.append(grip);
      top.push(cell);
    }
    head.replaceChildren(...top);

    const out = document.createDocumentFragment();
    for (let i = r0; i < r1; i++) {
      const at = order ? order[i] : i;
      const line = el('div', { class: 'gr-r', role: 'row', style: `top:${i * ROW}px` });
      line.append(el('div', { class: 'gr-n', style: `width:${gutter}px`, text: String(at + 1) }));
      for (let c = c0; c < c1; c++) {
        const merge = order ? undefined : covered.get(`${at},${c}`);
        if (merge === null) continue;
        const v = rowAt(i)?.[c];
        const cell = el('div', {
          class: 'gr-c', role: 'gridcell', 'data-r': at, 'data-c': c, 'data-num': numeric[c], 'data-on': picked && picked[0] === at && picked[1] === c,
          'data-none': v === null, style: `left:${gutter + lefts[c]}px;width:${merge ? lefts[Math.min(columns.length, merge.e.c + 1)] - lefts[c] : widths[c]}px${merge && merge.e.r > merge.s.r ? `;height:${(merge.e.r - merge.s.r + 1) * ROW}px;z-index:1` : ''}`,
          text: v === null ? 'null' : show(v).slice(0, 400),
        });
        line.append(cell);
      }
      out.append(line);
    }
    body.replaceChildren(out);
    paintCount();
  }

  function pick(r, c) {
    picked = [r, c];
    const text = show(all[r]?.[c]);
    pane.hidden = false;
    cellText.replaceChildren(el('b', { text: letters ? `${show(columns[c].name)}${r + 1}` : show(columns[c].name) }), el('span', { text: text || 'Empty' }));
    paint(true);
  }
  scroller.addEventListener('scroll', () => paint(false), { passive: true });
  body.addEventListener('click', (e) => {
    const cell = e.target.closest('.gr-c');
    if (cell && !String(getSelection())) pick(Number(cell.dataset.r), Number(cell.dataset.c));
  });
  scroller.addEventListener('keydown', (e) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if ((e.metaKey || e.ctrlKey) && e.key === 'c' && picked && !String(getSelection())) { navigator.clipboard.writeText(show(all[picked[0]]?.[picked[1]])); return; }
    if (!step || !picked) return;
    e.preventDefault();
    const i = order ? order.indexOf(picked[0]) : picked[0];
    const to = Math.max(0, Math.min(shown() - 1, i + step[0]));
    const c = Math.max(0, Math.min(columns.length - 1, picked[1] + step[1]));
    if (to * ROW < scroller.scrollTop) scroller.scrollTop = to * ROW;
    if ((to + 2) * ROW > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = (to + 2) * ROW - scroller.clientHeight;
    if (lefts[c] < scroller.scrollLeft) scroller.scrollLeft = lefts[c];
    if (gutter + lefts[c + 1] > scroller.scrollLeft + scroller.clientWidth) scroller.scrollLeft = gutter + lefts[c + 1] - scroller.clientWidth;
    pick(order ? order[to] : to, c);
  });
  async function copyAll(e) {
    const q = (v) => { const s = show(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
    const lines = letters ? [] : [columns.map((c) => q(c.name)).join(',')];
    for (let i = 0; i < shown(); i++) lines.push(columns.map((_, c) => q(rowAt(i)?.[c])).join(','));
    const btn = e.currentTarget;
    await navigator.clipboard.writeText(lines.join('\n'));
    btn.textContent = 'Copied';
    setTimeout(() => (btn.textContent = 'Copy as CSV'), 1500);
  }
  const seen = new ResizeObserver(() => paint(true));
  seen.observe(scroller);
  ctx.onClose(() => seen.disconnect());
  paintCount();
  const node = el('div', { class: 'gr-wrap' }, bar, scroller, pane);
  return node;
}
