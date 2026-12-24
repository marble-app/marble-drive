// Things in rows: spreadsheets, CSV, databases, columnar files, arrays.
import { LIB, lib, openZip, plain, plural, script } from './kit.js';
import { grid, show } from './grid.js';

/** CSV as it is found: quotes, newlines inside them, whichever separator. */
export function parseCsv(text, given) {
  const start = text.slice(0, 20_000);
  let sep = given;
  if (!sep) {
    let best = 0;
    for (const s of [',', '\t', ';', '|']) {
      const counts = start.split('\n').slice(0, 20).filter(Boolean).map((l) => l.replace(/"[^"]*"/g, '').split(s).length - 1);
      const steady = counts.length ? Math.min(...counts) + counts.filter((c) => c === counts[0] && c > 0).length / 10 : 0;
      if (steady > best) { best = steady; sep = s; }
    }
    sep ??= ',';
  }
  const rows = [];
  let row = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    let cell;
    if (text[i] === '"') {
      let out = '';
      i += 1;
      for (;;) { const q = text.indexOf('"', i); if (q < 0) { out += text.slice(i); i = n; break; } out += text.slice(i, q); if (text[q + 1] === '"') { out += '"'; i = q + 2; } else { i = q + 1; break; } }
      while (i < n && text[i] !== sep && text[i] !== '\n') out += text[i++] === '\r' ? '' : text[i - 1];
      cell = out;
    } else {
      let e = i;
      while (e < n && text[e] !== sep && text[e] !== '\n') e++;
      cell = text.slice(i, text[e - 1] === '\r' && text[e] !== sep ? e - 1 : e);
      i = e;
    }
    row.push(cell);
    if (i >= n || text[i] === '\n') { rows.push(row); row = []; i += 1; } else { i += 1; if (i >= n) row.push(''), rows.push(row); }
  }
  return { rows: rows.filter((r) => r.length > 1 || r[0] !== ''), sep };
}
const numeric = (v) => /^\s*-?[\d,]*\.?\d+(e[-+]?\d+)?%?\s*$/i.test(v);

export async function csv(box, ctx) {
  const { rows } = parseCsv(await ctx.words(), { tsv: '\t', tab: '\t', psv: '|' }[ctx.ext]);
  if (!rows.length) { box.append(ctx.empty('This table is empty')); return; }
  const wide = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const first = rows[0];
  const headed = first.length >= wide - 1 && first.every((v) => v !== '' && !numeric(v)) && rows.length > 1;
  const columns = Array.from({ length: wide }, (_, i) => ({ name: headed ? first[i] ?? '' : `Column ${i + 1}` }));
  box.append(grid(ctx, { columns, rows: headed ? rows.slice(1) : rows }));
}

/** Records of any shape, one column per key any of them has. */
function records(list) {
  const names = new Map();
  for (const r of list.slice(0, 5000)) if (r && typeof r === 'object' && !Array.isArray(r)) for (const k of Object.keys(r)) if (names.size < 400) names.set(k, true);
  const keys = [...names.keys()];
  if (!keys.length) return { columns: [{ name: 'Value' }], rows: list.map((v) => [v]) };
  return { columns: keys.map((name) => ({ name })), rows: list.map((r) => (r && typeof r === 'object' ? keys.map((k) => r[k]) : [r])) };
}

export async function rows(box, ctx) {
  const out = [];
  let bad = 0;
  for (const line of (await ctx.words()).split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { bad += 1; }
  }
  // The last line of a file cut short is half a record, and no fault of it.
  if (ctx.cut && bad) bad -= 1;
  if (!out.length) throw new Error('no line of it is JSON');
  if (bad) box.append(ctx.note(`${plural(bad, 'line')} left out, because ${bad === 1 ? 'it is' : 'they are'} not valid JSON. Source shows all of them.`));
  box.append(grid(ctx, { ...records(out), unit: 'record' }));
}

/** JSON with comments and trailing commas in it. */
const loose = (t) => t.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s ?? '').replace(/,(\s*[}\]])/g, '$1');

export async function config(box, ctx) {
  const text = await ctx.words();
  let data;
  if (['yaml', 'yml'].includes(ctx.ext)) { const { yamlAll } = await lib('config.js'); const all = yamlAll(text); data = all.length === 1 ? all[0] : all; } else if (ctx.ext === 'toml') data = (await lib('config.js')).toml(text);
  else if (ctx.ext === 'json5') data = (await lib('config.js')).yaml(loose(text));
  else data = JSON.parse(loose(text));
  box.append(data && typeof data === 'object' ? ctx.jsonTree(JSON.parse(JSON.stringify(data, (k, v) => (typeof v === 'bigint' ? Number(v) : v)))) : ctx.sourceView(text, 'yaml'));
}

export async function sheet(box, ctx) {
  const X = await lib('xlsx.js');
  let book;
  try {
    book = X.read(await ctx.src.bytes(), { type: 'array', cellDates: true, cellNF: true, dense: true });
  } catch (err) {
    if (/password|encrypt/i.test(err.message)) throw plain('This spreadsheet has a password. Save a copy without one to read it here.');
    throw err;
  }
  const names = book.SheetNames.filter((n) => book.Sheets[n]);
  const hidden = new Set((book.Workbook?.Sheets ?? []).filter((s) => s.Hidden).map((s) => s.name));
  const tabs = ctx.el('div', { class: 'sh-tabs', role: 'tablist', 'aria-label': 'Sheets' });
  const stage = ctx.el('div', { class: 'sh' });
  let formulas = false;
  let at = names.find((n) => !hidden.has(n) && book.Sheets[n]['!ref']) ?? names[0];
  const toggle = ctx.btn('Show formulas', () => { formulas = !formulas; toggle.textContent = formulas ? 'Show values' : 'Show formulas'; draw(); });
  function draw() {
    const ws = book.Sheets[at];
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.name === at));
    if (!ws['!ref']) { stage.replaceChildren(ctx.empty('This sheet is empty')); return; }
    const range = X.utils.decode_range(ws['!ref']);
    // Some programs say a sheet runs to its last possible row.
    const data = ws['!data'] ?? [];
    const lastRow = Math.min(range.e.r, data.length - 1);
    let lastCol = 0;
    let any = false;
    const out = [];
    for (let r = 0; r <= lastRow; r++) {
      const line = [];
      for (const [c, cell] of Object.entries(data[r] ?? [])) {
        if (!cell || (cell.v === undefined && !cell.f)) continue;
        if (cell.f) any = true;
        line[c] = formulas && cell.f ? `=${cell.f}` : cell.w ?? (cell.v instanceof Date ? cell.v : cell.t === 'n' ? (cell.z && cell.z !== 'General' ? X.utils.format_cell(cell) : cell.v) : cell.v) ?? (cell.f ? `=${cell.f}` : undefined);
        lastCol = Math.max(lastCol, Number(c));
      }
      out.push(line);
    }
    toggle.hidden = !any && !formulas;
    toggle.remove();
    stage.replaceChildren(grid(ctx, { columns: Array.from({ length: lastCol + 1 }, (_, c) => ({ name: X.utils.encode_col(c) })), rows: out, letters: true, merges: ws['!merges'], tools: [toggle] }));
  }
  if (names.length > 1) for (const name of names) tabs.append(ctx.el('button', { type: 'button', role: 'tab', 'data-name': name, 'data-off': hidden.has(name), title: hidden.has(name) ? `${name} (hidden in the file)` : name, onclick: () => { at = name; draw(); } }, name));
  box.append(stage, ...(names.length > 1 ? [tabs] : []));
  draw();
}

export async function parquet(box, ctx) {
  const P = await lib('parquet.js');
  const file = { byteLength: ctx.size, slice: async (a, b = ctx.size) => { const u = await ctx.src.range(a < 0 ? ctx.size + a : a, b); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } };
  const metadata = await P.parquetMetadataAsync(file);
  const total = Number(metadata.num_rows);
  const list = await P.parquetReadObjects({ file, metadata, compressors: P.compressors, rowStart: 0, rowEnd: Math.min(total, 50_000) });
  const cols = P.parquetSchema(metadata).children.map((c) => ({ name: c.element.name, hint: `${c.element.name} (${(c.element.logical_type?.type ?? c.element.converted_type ?? c.element.type ?? 'group').toString().toLowerCase()})` }));
  box.append(grid(ctx, { columns: cols, rows: list.map((r) => cols.map((c) => r[c.name])), total }));
}

export async function arrow(box, ctx) {
  const { tableFromIPC } = await lib('arrow.js');
  const table = tableFromIPC(await ctx.src.bytes());
  const n = Math.min(table.numRows, 100_000);
  const vectors = table.schema.fields.map((f, i) => table.getChildAt(i));
  const out = [];
  for (let r = 0; r < n; r++) out.push(vectors.map((v) => { const x = v.get(r); return x && typeof x === 'object' && !(x instanceof Date) ? x.toJSON?.() ?? String(x) : x; }));
  box.append(grid(ctx, { columns: table.schema.fields.map((f) => ({ name: f.name, hint: `${f.name} (${f.type})` })), rows: out, total: table.numRows }));
}

export async function sqlite(box, ctx) {
  const { el } = ctx;
  const init = await script('sql/sql-wasm.js', 'initSqlJs');
  const SQL = await init({ locateFile: (f) => `${LIB}sql/${f}` });
  const db = new SQL.Database(await ctx.src.bytes());
  ctx.onClose(() => db.close());
  const ask = (sql, max = 50_000) => {
    const st = db.prepare(sql);
    const out = [];
    try { while (out.length < max && st.step()) out.push(st.get()); return { columns: st.getColumnNames().map((name) => ({ name })), rows: out, more: out.length === max }; } finally { st.free(); }
  };
  const q = (name) => `"${name.replaceAll('"', '""')}"`;
  const tables = ask("select name, type from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by type, name").rows;
  const list = el('nav', { class: 'db-list', 'aria-label': 'Tables' });
  const stage = el('div', { class: 'db-stage' });
  const input = el('textarea', { rows: '2', spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'SQL', placeholder: 'select …' });
  const said = el('p', { class: 'fa-bad', role: 'alert', hidden: true });
  function run(sql) {
    said.hidden = true;
    try {
      const got = ask(sql);
      let total = got.rows.length;
      const plainTable = /^select \* from ("(?:[^"]|"")+")$/i.exec(sql.trim());
      if (got.more && plainTable) total = ask(`select count(*) from ${plainTable[1]}`).rows[0][0];
      stage.replaceChildren(got.columns.length ? grid(ctx, { ...got, total }) : ctx.empty('Done', 'That changed only this copy. The file on the drive is as it was.'));
    } catch (err) { said.textContent = err.message; said.hidden = false; }
  }
  const openTable = (name) => { for (const b of list.children) b.setAttribute('aria-current', String(b.dataset.name === name)); input.value = `select * from ${q(name)}`; run(input.value); };
  for (const [name, type] of tables) list.append(el('button', { type: 'button', 'data-name': name, onclick: () => openTable(name) }, el('span', { text: name }), type === 'view' ? el('small', { text: 'view' }) : null));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(input.value); } });
  box.append(el('div', { class: 'db' }, list, el('div', { class: 'db-main' }, el('div', { class: 'db-ask' }, input, el('button', { type: 'button', class: 'btn-line', 'data-tip': 'Runs on a copy; the file is never changed', 'data-key': '⌘↵', onclick: () => run(input.value) }, 'Run')), said, stage)));
  if (tables.length) openTable(tables[0][0]); else stage.append(ctx.empty('No tables in this database'));
}

// ------------------------------------------------------------------ arrays

const DTYPE = { f8: ['Float64', 8], f4: ['Float32', 4], i8: ['BigInt64', 8], u8: ['BigUint64', 8], i4: ['Int32', 4], u4: ['Uint32', 4], i2: ['Int16', 2], u2: ['Uint16', 2], i1: ['Int8', 1], u1: ['Uint8', 1], b1: ['Uint8', 1] };
export function readNpy(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  const v = b[6];
  const len = v === 1 ? d.getUint16(8, true) : d.getUint32(8, true);
  const at = v === 1 ? 10 : 12;
  const head = new TextDecoder().decode(b.subarray(at, at + len));
  const descr = /'descr':\s*'([^']+)'/.exec(head)?.[1] ?? '';
  const shape = (/'shape':\s*\(([^)]*)\)/.exec(head)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  const fortran = /'fortran_order':\s*True/.test(head);
  const total = shape.reduce((a, x) => a * x, 1);
  const from = at + len;
  const [, order, code] = /^([<>|=]?)(\w+)$/.exec(descr) ?? [];
  let get = null;
  if (DTYPE[code]) { const [name, size] = DTYPE[code]; get = (i) => { const x = d[`get${name}`](from + i * size, order !== '>'); return code === 'b1' ? Boolean(x) : x; }; } else if (/^U\d+$/.test(code)) { const n = Number(code.slice(1)); get = (i) => { let s = ''; for (let k = 0; k < n; k++) { const c = d.getUint32(from + (i * n + k) * 4, order !== '>'); if (c) s += String.fromCodePoint(c); } return s; }; } else if (/^S\d+$/.test(code)) { const n = Number(code.slice(1)); get = (i) => new TextDecoder('latin1').decode(b.subarray(from + i * n, from + (i + 1) * n)).replace(/\0+$/, ''); }
  return { shape, total, get, type: descr || 'a structured type', fortran };
}

/** Any array: a table of its last two dimensions with a step through the
 *  rest, and a picture of it when it is shaped like one. */
/** A number type as its file writes it ("<f8", "double"), in words. */
function typeWords(t) {
  const m = /^[<>|=]?([a-zA-Z?])(\d*)$/.exec(t);
  if (!m) return t;
  const [, k, n] = m;
  const bits = n ? Number(n) * 8 : { b: 8, B: 8, h: 16, H: 16, i: 32, I: 32, l: 32, L: 32, q: 64, Q: 64, e: 16, f: 32, d: 64 }[k];
  if (k === '?' || (k === 'b' && n === '1')) return 'true or false';
  if (/[fed]/.test(k)) return `${bits}-bit decimals`;
  if (/[iuhHIlLqQbB]/.test(k)) return `${bits}-bit whole numbers`;
  if (/[SUs]/.test(k)) return 'text';
  return { c: 'complex numbers', O: 'Python objects', M: 'dates', m: 'time spans', V: 'records' }[k] ?? t;
}

function arrayView(ctx, { shape, total, get, type, fortran = false }) {
  const { el } = ctx;
  const box = el('div');
  if (!get) { box.append(ctx.empty('These values can’t be shown', `Each one holds ${typeWords(type)}. ${type.includes('O') ? 'Opening them would run code.' : ''}`)); return box; }
  const rank = shape.length;
  // Two or three thin planes at the end are colour, the way pictures are kept.
  const colourful = rank >= 3 && [3, 4].includes(shape.at(-1));
  const [H, W] = rank === 0 ? [1, 1] : rank === 1 ? [shape[0], 1] : colourful ? [shape.at(-3), shape.at(-2)] : [shape.at(-2), shape.at(-1)];
  const planes = Math.max(1, Math.round(total / (H * W * (colourful ? shape.at(-1) : 1))));
  const per = colourful ? shape.at(-1) : 1;
  const strides = [];
  if (fortran) { let s = 1; for (const n of shape) { strides.push(s); s *= n; } }
  const at = (i) => { if (!fortran) return get(i); let k = 0; for (let a = rank - 1; a >= 0; a--) { k += (i % shape[a]) * strides[a]; i = Math.floor(i / shape[a]); } return get(k); };
  let plane = 0;
  let mode = rank >= 2 && H >= 16 && W >= 16 && typeof get(0) !== 'string' && (colourful || Math.max(H, W) / Math.min(H, W) < 12) ? 'picture' : 'values';
  const stage = el('div');
  const said = ctx.count(`${shape.length ? shape.join(' × ') : 'one value'}, ${typeWords(type)}`);
  const step = planes > 1 ? el('label', { class: 'fa-range' }, el('output', { text: `1 of ${planes}` }), el('input', { type: 'range', min: '0', max: String(planes - 1), value: '0', 'aria-label': 'Slice', oninput: (e) => { plane = Number(e.target.value); step.querySelector('output').textContent = `${plane + 1} of ${planes.toLocaleString()}`; draw(); } })) : null;
  function draw() {
    const base = plane * H * W * per;
    if (mode === 'picture') {
      const k = Math.max(1, Math.ceil(Math.max(H, W) / 2048));
      const [h, w] = [Math.floor(H / k), Math.floor(W / k)];
      const px = new Float64Array(h * w * per);
      let [lo, hi] = [Infinity, -Infinity];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < per; c++) { const v = Number(at(base + (y * k * W + x * k) * per + c)); px[(y * w + x) * per + c] = v; if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
      if (colourful && lo >= 0 && hi <= 255) { hi = hi <= 1.001 ? 1 : 255; lo = 0; }
      const img = new ImageData(w, h);
      for (let i = 0; i < w * h; i++) for (let c = 0; c < 4; c++) img.data[i * 4 + c] = c === 3 ? (per === 4 ? ((px[i * 4 + 3] - lo) / (hi - lo || 1)) * 255 : 255) : ((px[i * per + (per > 1 ? c : 0)] - lo) / (hi - lo || 1)) * 255;
      const cv = el('canvas', { width: w, height: h, class: 'ay-pic', role: 'img', 'aria-label': 'The array as a picture' });
      cv.getContext('2d').putImageData(img, 0, 0);
      stage.replaceChildren(el('div', { class: 'ay' }, cv, el('p', { class: 'fa-count', text: `Darkest ${show(lo)}, lightest ${show(hi)}` })));
      return;
    }
    const rows = Math.min(H, Math.max(200, Math.floor(400_000 / Math.min(W, 500))));
    const cols = Math.min(W, 500);
    const out = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => (per > 1 ? `[${Array.from({ length: per }, (_, c) => show(at(base + (y * W + x) * per + c))).join(', ')}]` : at(base + y * W + x))));
    stage.replaceChildren(grid(ctx, { columns: Array.from({ length: cols }, (_, i) => ({ name: rank < 2 ? 'Value' : String(i) })), rows: out, total: H }));
  }
  const canPicture = rank >= 2 && typeof get(0) !== 'string';
  box.append(ctx.bar(said, ctx.grow(), step, canPicture ? ctx.pick([['picture', 'Picture'], ['values', 'Values']], mode, (m) => { mode = m; draw(); }, 'Show the array as') : null), stage);
  if (total) draw(); else stage.append(ctx.empty('This array is empty'));
  return box;
}

export async function numpy(box, ctx) {
  const head = await ctx.src.range(0, 2);
  if (head[0] !== 0x50) { box.append(arrayView(ctx, readNpy(await ctx.src.bytes()))); return; }
  const zip = await openZip(ctx.src);
  const names = zip.entries.filter((e) => e.name.endsWith('.npy'));
  if (!names.length) throw new Error('no arrays in it');
  const stage = ctx.el('div');
  const open = async (name) => stage.replaceChildren(arrayView(ctx, readNpy(await zip.bytes(name))));
  box.append(ctx.bar(ctx.choose(names.map((e) => [e.name, e.name.slice(0, -4)]), names[0].name, open, 'Array'), ctx.count(plural(names.length, 'array'))), stage);
  await open(names[0].name);
}

/** A list of arrays at the left, the one picked at the right. */
function shelf(box, ctx, items, open) {
  const { el } = ctx;
  const list = el('nav', { class: 'db-list', 'aria-label': 'In this file' });
  const stage = el('div', { class: 'db-stage' });
  const pick = async (it, b) => {
    for (const x of list.children) x.setAttribute?.('aria-current', String(x === b));
    try { stage.replaceChildren(await open(it)); } catch (err) { console.error(err); stage.replaceChildren(ctx.empty('This one could not be read', err.plain ?? err.message)); }
  };
  const buttons = items.map((it) => { const b = el('button', { type: 'button', style: `--d:${it.depth ?? 0}`, onclick: () => pick(it, b) }, el('span', { text: it.name }), el('small', { text: it.about ?? '' })); return [it, b]; });
  list.append(...buttons.map(([, b]) => b));
  box.append(el('div', { class: 'db' }, list, el('div', { class: 'db-main' }, stage)));
  const first = buttons.find(([it]) => it.data) ?? buttons[0];
  if (first) pick(...first); else stage.append(ctx.empty('Nothing in this file'));
}

export async function hdf5(box, ctx) {
  const h5 = await lib('h5wasm.js').then((m) => m.default);
  const { FS } = await h5.ready;
  const at = `f${Date.now()}.h5`;
  FS.writeFile(at, await ctx.src.bytes());
  const file = new h5.File(at, 'r');
  ctx.onClose(() => { file.close(); FS.unlink(at); });
  const items = [];
  const walk = (group, depth) => {
    for (const key of group.keys()) {
      if (items.length > 3000) return;
      const node = group.get(key);
      if (!node) continue;
      if (node.type === 'Dataset') items.push({ name: key, depth, about: node.shape?.length ? node.shape.join(' × ') : 'one value', data: node });
      else if (node.keys) { items.push({ name: key, depth, about: 'group', node }); walk(node, depth + 1); }
    }
  };
  walk(file, 0);
  const attrs = (node) => Object.entries(node.attrs ?? {}).slice(0, 60).map(([k, a]) => { let v; try { v = show(a.value); } catch { v = '(not shown)'; } return [k, v.slice(0, 300)]; });
  shelf(box, ctx, items, (it) => {
    const pairs = attrs(it.data ?? it.node);
    const out = ctx.el('div', {}, pairs.length ? ctx.facts(pairs) : null);
    if (!it.data) { if (!pairs.length) out.append(ctx.empty('A group, with no notes of its own')); return out; }
    const d = it.data;
    const shape = d.shape ?? [];
    const total = shape.reduce((a, x) => a * x, 1);
    // Only the front of something huge is read out of the file.
    const max = 30_000_000;
    const cut = total > max && shape.length ? Math.max(1, Math.floor(max / (total / shape[0]))) : null;
    const v = cut ? d.slice([[0, cut], ...shape.slice(1).map((n) => [0, n])]) : d.value;
    if (Array.isArray(v) && Array.isArray(v[0])) out.append(grid(ctx, { columns: v[0].map((_, i) => ({ name: d.metadata?.compound_type?.members?.[i]?.name ?? String(i) })), rows: v }));
    else if (v === null || typeof v !== 'object' || v instanceof Date) out.append(ctx.facts([['Value', show(v)]]));
    else out.append(...[cut && ctx.note(`The first ${cut.toLocaleString()} of ${shape[0].toLocaleString()} along its first side.`), arrayView(ctx, { shape: cut ? [cut, ...shape.slice(1)] : shape, total: v.length, get: (i) => v[i], type: String(d.dtype) })].filter(Boolean));
    return out;
  });
}

export async function netcdf(box, ctx) {
  const { NetCDFReader } = await lib('netcdf.js');
  const b = await ctx.src.bytes();
  const r = new NetCDFReader(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const about = r.globalAttributes.map((a) => [a.name, show(a.value).slice(0, 300)]);
  const items = r.variables.map((v) => ({ name: v.name, data: v, about: v.dimensions.map((i) => r.dimensions[i].size || r.recordDimension.length).join(' × ') }));
  shelf(box, ctx, [...(about.length ? [{ name: 'About this file', about: '', notes: about }] : []), ...items], (it) => {
    if (it.notes) return ctx.facts(it.notes);
    const v = r.getDataVariable(it.data).flat(Infinity);
    const shape = it.data.dimensions.map((i) => r.dimensions[i].size || r.recordDimension.length);
    const out = ctx.el('div', {}, it.data.attributes.length ? ctx.facts(it.data.attributes.map((a) => [a.name, show(a.value).slice(0, 300)])) : null);
    if (it.data.type === 'char') out.append(ctx.facts([['Value', v.join('').slice(0, 4000)]])); else out.append(arrayView(ctx, { shape, total: v.length, get: (i) => v[i], type: it.data.type }));
    return out;
  });
}
