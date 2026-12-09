// Read a DPML 2 document into the JSON tree that the Swift kit draws and the
// validator checks. It works on a browser DOM or, in Node, on parse5 through
// a small adapter (`parseHTML`), so the phone (dpml-read.js is generated from
// the reading part below), the validator and the tests read a file the same
// way. The web kit reads the DOM itself; only the deriving part is inlined in it.
import { PATTERNS, OTHER_ATTRS, COMMON_ATTRS, FIELD_TYPES, MEASURES, FORMATS, isWordType, isScalarType, GROUPABLE, OPTION_ATTRS, VERSION, patternByTag, MEDIA_TYPES, ALIASES } from './vocab.mjs';
import { parse as parseExpr, evaluate, scopeOf, truthy, ExprError, dayOf, isoOf, minOf, nowIso, CELL, RANGE } from './expr.mjs';

const KIND = {
  'dp-app': 'app', 'dp-place': 'place', 'dp-overview-detail': 'overview-detail', 'dp-detail': 'detail',
  'dp-tabs': 'tabs', 'dp-tab': 'tab', 'dp-dashboard': 'dashboard', 'dp-form': 'form',
  'dp-collection': 'collection', 'dp-field': 'field', 'dp-item': 'item', 'dp-stat': 'stat', 'dp-value': 'value', 'dp-island': 'island',
  'dp-view': 'view', 'dp-action': 'action', 'dp-steps': 'steps', 'dp-step': 'step', 'dp-document': 'document', 'dp-contents': 'contents',
  // 2.3
  'dp-picture': 'picture', 'dp-sheet': 'sheet', 'dp-cell': 'cell', 'dp-banner': 'banner', 'dp-tour': 'tour', 'dp-tip': 'tip', 'dp-suggest': 'suggest', 'dp-rule': 'rule',
};
// The SVG a dp-picture may hold, which both kits draw.
export const SVG_TAGS = new Set(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'title']);
export const SVG_ATTRS = new Set(['viewbox', 'viewBox', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'transform',
  'fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
  'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'when', 'data-marble-id', 'xmlns', 'aria-hidden', 'role']);
const LEAF = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'figcaption', 'legend', 'pre']);
const BOX = new Set(['ul', 'ol', 'figure', 'section', 'article', 'main', 'header', 'footer', 'aside', 'nav', 'div', 'fieldset', 'body', 'span']);
const SKIP = new Set(['script', 'style', 'template', 'head', 'meta', 'link', 'title', 'noscript', 'svg', 'canvas', 'marble-alt', 'button', 'input', 'select', 'textarea', 'option']);

const attrsOf = (el) => {
  const a = {};
  for (const { name, value } of el.attributes) a[name] = value;
  // 2.4: a 2.3 spelling is read as its new name (ALIASES in vocab.mjs), in
  // the attribute and in the dimensions choose and compact name; the new name
  // wins when a file has both. Which old names were met is kept on the
  // attributes object, unlisted, for the validator.
  const al = ALIASES[el.tagName.toLowerCase()];
  if (al) {
    const met = [];
    for (const [o, n] of Object.entries(al)) if (o in a) { if (!(n in a)) a[n] = a[o]; delete a[o]; met.push(o); }
    for (const at of ['choose', 'compact']) if (a[at]) a[at] = a[at].split(/(\s+)/).map((t) => { const [d, ...rest] = t.split(':'); if (al[d]) { if (!met.includes(d)) met.push(d); return [al[d], ...rest].join(':'); } return t; }).join('');
    if (met.length) Object.defineProperty(a, '__older', { value: met, enumerable: false });
  }
  return a;
};
const tag = (el) => el.tagName.toLowerCase();
const transient = (el) => el.hasAttribute('data-marble-transient');
const kids = (el) => [...el.children].filter((c) => !transient(c));
const text = (el) => {
  // marble.text ignores transient children; so do we.
  let s = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3) s += n.nodeValue;
    else if (n.nodeType === 1 && !transient(n) && !SKIP.has(tag(n))) s += text(n);
  }
  return s;
};
const words = (el) => text(el).replace(/\s+/g, ' ').trim();
const idOf = (el) => el.getAttribute('data-marble-id') || el.getAttribute('id') || null;

function readField(el) {
  const a = attrsOf(el);
  const f = { id: idOf(el), name: a.name, type: a.type || 'text', label: a.label || a.name, a };
  if (a.role) f.role = a.role;
  const opts = kids(el).filter((o) => tag(o) === 'option');
  if (f.type === 'choice' || f.type === 'reactions' || (f.type === 'tags' && opts.length)) {
    f.options = opts.map((o) => {
      const opt = { id: idOf(o), value: o.getAttribute('value') ?? words(o), label: words(o) };
      if (o.hasAttribute('limit')) opt.limit = +o.getAttribute('limit');
      if (o.hasAttribute('to')) opt.to = o.getAttribute('to').trim().split(/\s+/).filter(Boolean);
      if (o.hasAttribute('when')) opt.when = o.getAttribute('when');
      return opt;
    });
  }
  // A records field's own fields are its children: the shape every record's
  // nested collection takes.
  if (f.type === 'records') {
    f.fields = kids(el).filter((c) => tag(c) === 'dp-field').map(readField);
    const pic = kids(el).find((c) => tag(c) === 'dp-picture');
    if (pic) f.picture = readPicture(pic);
  }
  return f;
}

// A dp-picture's SVG as a tree both kits fill in per record: { tag, a, c, text }.
function readSvgNode(el) {
  const out = { tag: el.tagName.toLowerCase() === 'viewbox' ? 'svg' : el.tagName.toLowerCase(), a: {} };
  for (const { name, value } of el.attributes) if (name !== 'data-marble-id') out.a[name === 'viewbox' ? 'viewBox' : name] = value;
  const c = [];
  let txt = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3) txt += n.nodeValue;
    else if (n.nodeType === 1 && !transient(n)) c.push(readSvgNode(n));
  }
  if (c.length) out.c = c; else if (txt.trim()) out.text = txt.trim();
  return out;
}
function readPicture(el) {
  const svg = kids(el).find((c) => tag(c) === 'svg');
  return { id: idOf(el), a: attrsOf(el), svg: svg ? readSvgNode(svg) : null };
}

const INLINE = new Set(['b', 'strong', 'i', 'em', 'a', 'code']);
function readItem(el, fields = []) {
  const a = {};
  const t = {};
  const img = {};
  const sub = {};
  const media = {};
  let key = null;
  for (const [k, v] of Object.entries(attrsOf(el))) {
    if (k === 'data-marble-id' || k === 'class' || k === 'id') continue;
    if (k === 'key') { key = v; continue; }
    a[k] = v;
  }
  const byName = new Map(fields.map((f) => [f.name, f]));
  const walk = (node) => {
    for (const c of kids(node)) {
      const name = c.getAttribute('field');
      if (name && tag(c) === 'dp-collection') {
        const f = byName.get(name);
        sub[name] = { id: idOf(c), a: attrsOf(c), items: kids(c).filter((x) => tag(x) === 'dp-item').map((x) => readItem(x, f?.fields || [])) };
      } else if (name && tag(c) === 'img') img[name] = { id: idOf(c), src: c.getAttribute('src'), alt: c.getAttribute('alt') || '' };
      else if (name && MEDIA_TYPES.has(byName.get(name)?.type) && ['a', 'audio', 'video'].includes(tag(c))) {
        media[name] = { id: idOf(c), tag: tag(c), src: c.getAttribute('src') || c.getAttribute('href') || '', text: words(c) };
      } else if (name) {
        const w = { id: idOf(c), text: words(c), tag: tag(c) };
        if (kids(c).some((x) => INLINE.has(tag(x)))) w.rich = true;
        t[name] = w;
      } else if (tag(c) !== 'dp-collection') walk(c);
    }
  };
  walk(el);
  const out = { id: idOf(el), a, t, img };
  if (Object.keys(media).length) out.media = media;
  if (key !== null) out.key = key;
  if (Object.keys(sub).length) out.sub = sub;
  return out;
}

function readCollection(el) {
  const node = { k: 'collection', id: idOf(el), a: attrsOf(el), fields: [], items: [], c: [] };
  for (const c of kids(el)) {
    const tg = tag(c);
    if (tg === 'dp-field') node.fields.push(readField(c));
    else if (tg === 'dp-item') node.items.push(c);
    else if (tg === 'dp-picture') node.picture = readPicture(c);
    else node.c.push(read(c));
  }
  node.items = node.items.map((i) => readItem(i, node.fields));
  node.actions = node.c.filter((c) => c.k === 'action');
  node.rules = node.c.filter((c) => c.k === 'rule');
  node.c = node.c.filter(Boolean);
  return node;
}

// Words keep a `when` (an element shown only while it holds), so every
// renderer and the validator see it.
function read(el) {
  const n = readNode(el);
  if (n && n.k === 'html' && el?.getAttribute?.('when')) n.a = { ...(n.a || {}), when: el.getAttribute('when') };
  return n;
}

function readNode(el) {
  if (!el || transient(el)) return null;
  const tg = tag(el);
  if (SKIP.has(tg)) return null;
  const k = KIND[tg];
  if (k === 'collection') return readCollection(el);
  if (k === 'field') return { ...readField(el), k: 'field' };
  if (k === 'item') return { k: 'item', stray: true, id: idOf(el) };
  if (k === 'picture') return { k: 'picture', ...readPicture(el) };
  if (k === 'sheet') {
    const cells = kids(el).filter((c) => tag(c) === 'dp-cell').map((c) => {
      const cell = { id: idOf(c), at: (c.getAttribute('at') || '').toUpperCase(), text: words(c) };
      if (c.hasAttribute('calc')) cell.calc = c.getAttribute('calc');
      return cell;
    });
    return { k: 'sheet', id: idOf(el), a: attrsOf(el), cells, stray: kids(el).filter((c) => tag(c) !== 'dp-cell').map((c) => ({ id: idOf(c), tag: tag(c) })) };
  }
  if (k === 'suggest') return { k: 'suggest', id: idOf(el), a: attrsOf(el), options: kids(el).filter((o) => tag(o) === 'option').map((o) => ({ id: idOf(o), value: o.getAttribute('value') ?? words(o), label: words(o) })) };
  if (k === 'tip' || k === 'banner' || k === 'rule') {
    const n = { k, id: idOf(el), a: attrsOf(el), text: words(el), c: kids(el).map(read).filter(Boolean) };
    return n;
  }
  if (k) {
    const n = { k, id: idOf(el), a: attrsOf(el), c: kids(el).map(read).filter(Boolean) };
    if (k === 'island') n.alt = el.getAttribute('alt') || '';
    return n;
  }
  if (tg.startsWith('dp-')) return { k: 'unknown', tag: tg, id: idOf(el), a: attrsOf(el), c: kids(el).map(read).filter(Boolean) };
  if (tg === 'img') return { k: 'html', tag: 'img', id: idOf(el), src: el.getAttribute('src'), alt: el.getAttribute('alt') || '' };
  if (tg === 'hr') return { k: 'html', tag: 'hr', id: idOf(el) };
  if (tg === 'a' && !kids(el).length) return { k: 'html', tag: 'a', id: idOf(el), href: el.getAttribute('href'), text: words(el) };
  if (tg === 'fieldset') {
    const legend = kids(el).find((c) => tag(c) === 'legend');
    return { k: 'fieldset', id: idOf(el), label: legend ? words(legend) : '', a: attrsOf(el), c: kids(el).filter((c) => tag(c) !== 'legend').map(read).filter(Boolean) };
  }
  // A line of words with a derived value inside it ("<dp-value> things still
  // to get") keeps the value as a run of its own, so every renderer can
  // compute it in place instead of losing it from the sentence.
  const hasDp = (e) => [...e.querySelectorAll ? e.querySelectorAll('*') : []].some((x) => tag(x).startsWith('dp-'));
  const valueRuns = (e) => {
    const runs = [];
    const walk = (x) => {
      for (const n of x.childNodes) {
        if (n.nodeType === 3) { if (n.nodeValue) runs.push({ text: n.nodeValue }); }
        else if (n.nodeType === 1 && !transient(n) && !SKIP.has(tag(n))) {
          if (tag(n) === 'dp-value') runs.push({ value: { id: idOf(n), a: attrsOf(n) } });
          else walk(n);
        }
      }
    };
    walk(e);
    // Collapse white space across runs the way the line reads.
    let out = runs.map((r) => (r.text !== undefined ? { text: r.text.replace(/\s+/g, ' ') } : r));
    if (out[0]?.text !== undefined) out[0].text = out[0].text.replace(/^\s+/, '');
    const last = out[out.length - 1];
    if (last?.text !== undefined) last.text = last.text.replace(/\s+$/, '');
    return out.filter((r) => r.text === undefined || r.text !== '');
  };
  if (!BOX.has(tg) && [...el.querySelectorAll('*')].some((x) => tag(x) === 'dp-value') && ![...el.querySelectorAll('*')].some((x) => tag(x).startsWith('dp-') && tag(x) !== 'dp-value')) {
    return { k: 'html', tag: LEAF.has(tg) ? tg : 'p', id: idOf(el), text: words(el), runs: valueRuns(el) };
  }
  // A leaf, or a box whose children are all inline, is words.
  if (LEAF.has(tg) || (!BOX.has(tg) && !hasDp(el))) {
    const w = words(el);
    return w ? { k: 'html', tag: LEAF.has(tg) ? tg : 'p', id: idOf(el), text: w } : null;
  }
  const c = kids(el).map(read).filter(Boolean);
  if (!c.length) {
    const w = words(el);
    return w ? { k: 'html', tag: 'p', id: idOf(el), text: w } : null;
  }
  return { k: 'html', tag: tg, id: idOf(el), c };
}

// `root` is a document or an element. The title is the document's <title>,
// else the first h1.
export function readTree(root) {
  const doc = root.documentElement ? root : null;
  const body = doc ? doc.body : root;
  const titleEl = doc?.querySelector?.('title');
  const h1 = body.querySelector?.('h1');
  const top = { k: 'doc', id: idOf(body), c: kids(body).map(read).filter(Boolean) };
  // 2.3: who the person is, kept as a look on the body.
  if (body.getAttribute?.('me')) top.a = { me: body.getAttribute('me') };
  // Every element's id, so a tip or contents list can point at a heading or a button.
  const elIds = [...(body.querySelectorAll ? body.querySelectorAll('*') : [])].map((e) => e.getAttribute('id')).filter(Boolean);
  // The version the file says it was written for (<meta name="dpml">), when it says one.
  const meta = [...(doc?.querySelectorAll?.('meta') || [])].find((m) => (m.getAttribute('name') || '').toLowerCase() === 'dpml');
  const declared = meta?.getAttribute('content') || null;
  return { dpml: VERSION, ...(declared ? { declared } : {}), title: (titleEl && words(titleEl)) || (h1 && words(h1)) || '', root: top, ids: elIds };
}

// ---------------------------------------------------------------- deriving

// A collection as the expression engine reads it: each record knows its
// fields' types, its nested records (with theirs), and how to work out its
// calc fields. Built the same way for a top-level collection and a nested one.
const calcsOf = (fields) => {
  const out = {};
  for (const f of fields || []) if (f.a?.calc) { try { const ast = parseExpr(f.a.calc); out[f.name] = (s) => evaluate(ast, s); } catch { /* the validator says why */ } }
  return out;
};
export function modelOf(fields = [], items = [], nested = false) {
  const types = Object.fromEntries(fields.map((f) => [f.name, f.type]));
  // Where each ref field points, so payer.title can read the record it names.
  const refOf = Object.fromEntries(fields.filter((f) => f.type === 'ref' || f.type === 'refs').map((f) => [f.name, String(f.a?.of || '').replace(/^#/, '')]));
  const recs = fields.filter((f) => f.type === 'records');
  return {
    nested, fields, calcs: calcsOf(fields),
    items: items.map((it) => {
      const sub = Object.fromEntries(recs.map((f) => [f.name, modelOf(f.fields || [], it.sub?.[f.name]?.items || [], true)]));
      // A group's records (derive="group(…)") answer to `records`.
      if (it.__records) sub.records = modelOf(it.__records.fields || [], it.__records.items || []);
      return { ...it, types, refOf, sub };
    }),
  };
}
// The page's collections and form values by id, for `#id` in an expression.
export function pageOf(tree) {
  const byId = new Map();
  const derived = [];
  const sheets = [];
  const page = (id) => (id === '@me' ? { value: tree.root?.a?.me ?? (typeof globalThis !== 'undefined' ? globalThis.__dpMe ?? null : null) } : byId.get(id) || null);
  const walk = (n) => {
    if (!n) return;
    if (n.k === 'collection' && n.a?.id && n.a.derive) derived.push(n);
    else if (n.k === 'collection' && n.a?.id) byId.set(n.a.id, { ...modelOf(n.fields, n.items), open: n.__open || null });
    if (n.k === 'sheet' && n.a?.id) sheets.push(n);
    if (n.k === 'overview-detail' && n.a?.open) for (const c of n.c || []) if (c.k === 'collection') c.__open = n.a.open;
    // A form field answers to its id, or to its name when no element has that id.
    if (n.k === 'field' && (n.a?.id || n.a?.name)) {
      const v = { value: n.a.type === 'toggle' ? (n.a.value !== undefined ? '' : null) : n.a.value, type: n.a.type };
      if (n.a.id) byId.set(n.a.id, v);
      if (n.a.name && !byId.has(n.a.name)) byId.set(n.a.name, v);
    }
    (n.c || []).forEach(walk);
  };
  walk(tree.root);
  // Derived collections come after the ones they read, in the file's order.
  for (const n of derived) byId.set(n.a.id, { ...modelOf(n.fields, deriveItems(n.a.derive, n.fields, page)), open: null, derived: true });
  for (const n of sheets) byId.set(n.a.id, { sheet: sheetOf(n.cells, page) });
  return page;
}

// ------------------------------------------------ 2.3: records worked out from records
// derive="group(#col, field)", "settle(#col, field)", "slots(#col, start, end, from, to, minutes, days)".
// Each gives records in readItem's shape ({ key, a, t, img, sub }), never written.
export function parseDerive(src) {
  const m = String(src || '').trim().match(/^(group|settle|slots)\((.*)\)$/s);
  if (!m) return null;
  const args = m[2].split(',').map((x) => x.trim().replace(/^["']|["']$/g, ''));
  return { fn: m[1], args };
}
const rawField = (it, name) => (it.a && name in it.a ? it.a[name] : it.t?.[name]?.text ?? null);
const fieldNum = (src, it, name) => {
  const s = scopeOf({ ...it, types: Object.fromEntries((src.fields || []).map((f) => [f.name, f.type])) }, { page: src.__page, calcs: src.calcs });
  const v = evaluate(name, s);
  return v === null || v === undefined || v === '' || isNaN(+v) ? 0 : +v;
};
export function deriveItems(src, fields, page) {
  const d = parseDerive(src);
  if (!d) return [];
  const col = page(String(d.args[0] || '').replace(/^#/, ''));
  if (!col || !col.items) return [];
  col.__page = page;
  if (d.fn === 'group') {
    const field = d.args[1];
    const f = (col.fields || []).find((x) => x.name === field);
    const multi = f && ['tags', 'refs', 'dates'].includes(f.type);
    const groups = new Map();
    if (f?.options) for (const o of f.options) groups.set(o.value, []);
    for (const it of col.items) {
      const raw = rawField(it, field);
      const vals = raw === null || raw === undefined ? [''] : multi ? String(raw).split(/\s+/).filter(Boolean) : [f?.type === 'toggle' ? 'on' : String(raw)];
      for (const v of vals) { if (!groups.has(v)) groups.set(v, []); groups.get(v).push(it); }
    }
    return [...groups].filter(([v, its]) => v !== '' || its.length).map(([v, its]) => ({
      key: v || 'none', a: { value: v, count: String(its.length) }, t: {}, img: {},
      sub: { records: { items: its } }, __records: { fields: col.fields, items: its },
    }));
  }
  if (d.fn === 'settle') {
    const field = d.args[1];
    const bal = col.items.map((it) => ({ k: it.key ?? it.id, v: Math.round(fieldNum(col, it, field) * 100) }));
    const owed = bal.filter((b) => b.v > 0).sort((a, b) => b.v - a.v);
    const owes = bal.filter((b) => b.v < 0).map((b) => ({ ...b, v: -b.v })).sort((a, b) => b.v - a.v);
    const out = [];
    let i = 0, j = 0;
    while (i < owes.length && j < owed.length) {
      const x = Math.min(owes[i].v, owed[j].v);
      if (x > 0) out.push({ key: `${owes[i].k}-${owed[j].k}`, a: { from: owes[i].k, to: owed[j].k, amount: String(x / 100) }, t: {}, img: {} });
      owes[i].v -= x; owed[j].v -= x;
      if (owes[i].v === 0) i++;
      if (owed[j].v === 0) j++;
    }
    return out;
  }
  if (d.fn === 'slots') {
    const [, sf, ef, from = '09:00', to = '17:00', step = '30', days = '7'] = d.args;
    const mins = (hm) => { const m = String(hm).match(/^(\d{1,2}):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : null; };
    const a0 = mins(from), a1 = mins(to), st = Math.max(5, +step || 30), n = Math.max(1, Math.min(31, +days || 7));
    const nowT = minOf(nowIso());
    const taken = col.items.map((it) => { const s = minOf(rawField(it, sf) || ''); const e = minOf(rawField(it, ef) || '') ?? (s === null ? null : s + st); return [s, e]; }).filter(([s]) => s !== null);
    const day0 = dayOf(nowIso());
    const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const out = [];
    for (let k = 0; k < n; k++) {
      const day = day0 + k;
      for (let m = a0; m !== null && a1 !== null && m + st <= a1; m += st) {
        const s = day * 1440 + m, e = s + st;
        if (s < nowT) continue;
        if (taken.some(([ts, te]) => ts < e && te > s)) continue;
        const iso = isoOf(day);
        out.push({ key: `${iso}T${hm(m)}`, a: { start: `${iso}T${hm(m)}`, end: `${iso}T${hm(m + st)}` }, t: {}, img: {} });
      }
    }
    return out;
  }
  return [];
}

// ------------------------------------------------ 2.3: a dp-sheet's cells
// Cells by A1: words (a number when they read as one) or a calc over cells and
// ranges. A cell that reads itself, through any path, is an error, not a loop.
const colNum = (s) => [...s].reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0);
export const colName = (n) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
export const splitA1 = (a1) => { const m = String(a1).match(/^([A-Z]{1,3})(\d+)$/); return m ? [colNum(m[1]), +m[2]] : null; };
export function sheetOf(cells, page = () => null) {
  // Two cells at one address (two writers typed into an empty cell at once):
  // the first in the file is the cell, on every kit.
  const byAt = new Map();
  for (const c of cells) if (!byAt.has(c.at)) byAt.set(c.at, c);
  const memo = new Map();
  const busy = new Set();
  const sheet = {
    cell(at) {
      if (memo.has(at)) return memo.get(at);
      const c = byAt.get(at);
      let v = null;
      if (c && c.calc !== undefined) {
        if (busy.has(at)) return null;
        busy.add(at);
        try { const r = evaluate(c.calc, { rec: null, parent: null, page, calcs: null, sheet }); v = r && typeof r === 'object' && 'iso' in r ? r.iso : r; } catch { v = null; }
        busy.delete(at);
      } else if (c) v = c.text === '' ? null : !isNaN(+c.text.replace(/[$,]/g, '')) && /\d/.test(c.text) ? +c.text.replace(/[$,]/g, '') : c.text;
      memo.set(at, v);
      return v;
    },
    range(r) {
      const [a, b] = String(r).split(':');
      const p = splitA1(a), q = splitA1(b || a);
      if (!p || !q) return [];
      const out = [];
      for (let col = Math.min(p[0], q[0]); col <= Math.max(p[0], q[0]); col++) for (let row = Math.min(p[1], q[1]); row <= Math.max(p[1], q[1]); row++) out.push(sheet.cell(colName(col) + row));
      return out;
    },
  };
  return sheet;
}
const toNum = (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' && 'day' in v ? v.day : typeof v === 'boolean' ? (v ? 1 : 0) : isNaN(+v) ? null : +v);

// Does a record match a where? Kept for 2.0 callers; it is an expression now.
export function matches(item, where, fields = []) {
  if (!where) return true;
  const m = modelOf(fields, [item]);
  return truthy(evaluate(where, scopeOf(m.items[0], { calcs: m.calcs })));
}

// One derived number: a dp-stat or dp-value over a collection node, or a calc.
export function derive(collection, { measure = 'count', where = '', calc = '' } = {}, page = () => null) {
  if (calc) return evaluate(calc, scopeOf(null, { page }));
  const m = collection?.calcs ? collection : modelOf(collection?.fields || [], collection?.items || []);
  const ast = where ? parseExpr(where) : null;
  const scopes = m.items.map((r) => scopeOf(r, { page, calcs: m.calcs }));
  const hit = ast ? scopes.filter((s) => truthy(evaluate(ast, s))) : scopes;
  const [kind, field] = measure.split(':');
  if (kind === 'share') return scopes.length ? (hit.length / scopes.length) * 100 : 0;
  if (kind === 'count') return hit.length;
  const nums = hit.map((s) => toNum(evaluate(field, s))).filter((n) => n !== null);
  if (kind === 'sum') return nums.reduce((t, n) => t + n, 0);
  if (!nums.length) return kind === 'avg' ? 0 : null;
  if (kind === 'avg') return nums.reduce((t, n) => t + n, 0) / nums.length;
  if (kind === 'min') return Math.min(...nums);
  if (kind === 'max') return Math.max(...nums);
  return null;
}

export function formatValue(v, format = 'number', currency = 'USD') {
  if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) return '–';
  if (v && typeof v === 'object' && 'iso' in v) v = v.iso;
  if (format === 'percent') return `${Math.round(v)}%`;
  if (format === 'money') return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  if (format === 'date') { const d = new Date(String(v).length > 10 ? v : v + 'T12:00:00'); return isNaN(d) ? String(v) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  if (format === 'days') return `${Math.round(v)} ${Math.abs(Math.round(v)) === 1 ? 'day' : 'days'}`;
  if (format === 'ago') {
    const t = Date.parse(String(v).length > 10 ? v : v + 'T12:00:00');
    if (isNaN(t)) return String(v);
    const m = Math.round(((globalThis.__dpNow ? Date.parse(globalThis.__dpNow) : Date.now()) - t) / 60000);
    if (m < 1) return 'now';
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    const d = Math.round(m / 1440);
    return d < 30 ? `${d} ${d === 1 ? 'day' : 'days'} ago` : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  if (typeof v !== 'number') return String(v);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(v);
}

// ---------------------------------------------------------------- checking

const RE = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  datetime: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/,
  time: /^\d{2}:\d{2}$/,
  month: /^\d{4}-\d{2}$/,
  color: /^#[0-9a-fA-F]{6}$/,
  place: /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/,
  reactions: /^([\w-]+:[^|:]+)(\|[\w-]+:[^|:]+)*$/,
  email: /^[^\s@]+@[^\s@]+$/,
};

export function validate(tree) {
  const [maj, min] = String(tree.declared || '0').split('.').map(Number);
  const writtenFor24 = maj > 2 || (maj === 2 && (min || 0) >= 4);
  const errors = [];
  const warnings = [];
  const say = (list, node, msg) => list.push({ id: node?.id || null, k: node?.k, msg });
  const collections = new Map();
  const ids = new Set();
  const formFields = new Map();
  const anchors = new Set();
  const walk = (n) => {
    if (!n) return;
    if (n.a?.id) ids.add(n.a.id);
    if (n.id) anchors.add(n.id);
    if (n.k === 'collection' && n.a.id) collections.set(n.a.id, n);
    if (n.k === 'field' && n.a?.id) formFields.set(n.a.id, n);
    (n.c || []).forEach(walk);
  };
  walk(tree.root);
  for (const i of tree.ids || []) ids.add(i);
  const keysOf = (col) => new Set(col.items.flatMap((i) => [i.key, i.id].filter(Boolean)));
  const expr = (node, attr, src) => { try { parseExpr(src); } catch (e) { say(errors, node, `${attr}="${src}" does not read: ${e.message}`); } };

  const checkDims = (n, key) => {
    const p = PATTERNS[key];
    const tagName = p.tag;
    const dimsFrom = p.borrows ? PATTERNS[p.borrows] : p;
    const allowed = new Set([...COMMON_ATTRS, ...Object.keys(dimsFrom.dims || {}), ...(dimsFrom.attrs || []), ...(p.attrs || []), ...(OTHER_ATTRS[tagName] || [])]);
    for (const [name, value] of Object.entries(n.a || {})) {
      if (name.startsWith('data-') || name.startsWith('aria-')) continue;
      if (!allowed.has(name)) say(warnings, n, `${tagName} has no attribute "${name}"`);
      const d = dimsFrom.dims?.[name];
      if (d && !d.values.includes(value)) say(errors, n, `${tagName} ${name}="${value}" is not one of: ${d.values.join(', ')}`);
    }
    for (const attr of ['choose', 'compact']) {
      if (!n.a?.[attr]) continue;
      for (const term of n.a[attr].trim().split(/\s+/)) {
        const [dim, vals] = term.split(':');
        if ((dimsFrom.fieldChoices || []).includes(dim)) continue; // group-by, sort-by: field names, checked with the fields
        const d = dimsFrom.dims?.[dim];
        if (!d) { say(errors, n, `${attr}: ${tagName} has no dimension "${dim}" (it has: ${[...Object.keys(dimsFrom.dims || {}), ...(dimsFrom.fieldChoices || [])].join(', ') || 'none'})`); continue; }
        for (const v of (vals ? vals.split(',') : [])) if (!d.values.includes(v)) say(errors, n, `${attr}: "${v}" is not a value of ${dim} (${d.values.join(', ')})`);
      }
    }
  };

  // Fields, wherever they are defined: a collection's, or a records field's.
  const checkFields = (owner, fields, where) => {
    const names = new Set();
    for (const f of fields) {
      if (!f.name) { say(errors, f, `a dp-field in ${where} needs a name`); continue; }
      if (names.has(f.name)) say(errors, f, `two fields in ${where} are called "${f.name}"`);
      names.add(f.name);
      if (!FIELD_TYPES.includes(f.type)) say(errors, f, `field "${f.name}" type="${f.type}" is not one of: ${FIELD_TYPES.join(', ')}`);
      if (f.type === 'choice' && !(f.options || []).length) say(errors, f, `choice field "${f.name}" lists no <option>s`);
      for (const o of f.options || []) if (o.value !== f.name && fields.some((x) => x.name === o.value)) say(warnings, f, `option "${o.value}" of ${f.name} is also a field's name, so ${f.name} = ${o.value} compares with that field; write ${f.name} = "${o.value}"`);
      for (const o of f.options || []) for (const t of o.to || []) if (!f.options.some((x) => x.value === t)) say(errors, f, `option "${o.value}" moves to "${t}", which is not an option of ${f.name}`);
      if ((f.type === 'ref' || f.type === 'refs')) {
        const of = (f.a.of || '').replace(/^#/, '');
        if (!of) say(errors, f, `${f.type} field "${f.name}" needs of="#collection"`);
        else if (!collections.has(of)) say(errors, f, `${f.type} field "${f.name}" of="#${of}" names no collection`);
      }
      if (f.a.one !== undefined && f.type !== 'toggle') say(errors, f, `"one" is for toggle fields; "${f.name}" is ${f.type}`);
      if (f.type === 'referrers') {
        const src = collections.get((f.a.of || '').replace(/^#/, ''));
        if (!src) say(errors, f, `referrers field "${f.name}" needs of="#collection" naming a collection`);
        else { const by = src.fields.find((x) => x.name === f.a.by); if (!by || !['ref', 'refs'].includes(by.type)) say(errors, f, `referrers field "${f.name}" needs by= a ref or refs field of #${src.a.id}`); }
      }
      if (f.a.calc !== undefined) expr(f, 'calc', f.a.calc);
      // 2.3
      for (const o of f.options || []) if (o.when) expr(f, `option ${o.value} when`, o.when);
      if (f.type === 'reactions' && !(f.options || []).length) say(errors, f, `reactions field "${f.name}" lists its reactions as <option>s`);
      if (f.a.as !== undefined) {
        const ok = { stages: ['choice'], bar: ['number', 'range', 'money', 'rating'], ring: ['number', 'range', 'money', 'rating'] }[f.a.as];
        if (!ok) say(errors, f, `as="${f.a.as}" is not one of: stages, bar, ring`);
        else if (!ok.includes(f.type)) say(errors, f, `as="${f.a.as}" draws a ${ok.join(' or ')} field; "${f.name}" is ${f.type}`);
      }
      if (f.a.suggest !== undefined) {
        const [sid, sf] = f.a.suggest.replace(/^#/, '').split('.');
        const sc = collections.get(sid);
        if (!f.a.suggest.startsWith('#') || !sc) say(errors, f, `suggest="${f.a.suggest}" names no collection (write #collection or #collection.field)`);
        else if (sf && !sc.fields.some((x) => x.name === sf)) say(errors, f, `suggest="${f.a.suggest}": #${sid} has no field "${sf}"`);
        if (!isWordType(f.type) && f.type !== 'person') say(warnings, f, `suggest offers words as they are typed; "${f.name}" is ${f.type}`);
      }
      if (f.a.lang !== undefined && f.type !== 'code') say(warnings, f, `lang is for code fields; "${f.name}" is ${f.type}`);
      if (f.picture) checkPicture(f.picture, `the records field "${f.name}"`);
      if (f.type === 'records') {
        if (!(f.fields || []).length) say(errors, f, `records field "${f.name}" lists no fields of its own`);
        checkFields(f, f.fields || [], `"${f.name}"`);
        if (f.a.view && !PATTERNS.collection.dims.view.values.includes(f.a.view)) say(errors, f, `records field "${f.name}" view="${f.a.view}" is not one of: ${PATTERNS.collection.dims.view.values.join(', ')}`);
      }
    }
  };

  // Records, against their fields, at any depth.
  const checkItems = (items, fields, label) => {
    const byName = new Map(fields.map((f) => [f.name, f]));
    const keys = new Set();
    for (const it of items) {
      if (it.key) { if (keys.has(it.key)) say(errors, it, `two records in ${label} have key="${it.key}"`); keys.add(it.key); }
      for (const [k, v] of Object.entries(it.a)) {
        const f = byName.get(k);
        if (!f) { say(errors, it, `record attribute "${k}" is not a field of ${label}`); continue; }
        if (isWordType(f.type)) { say(errors, it, `"${k}" is ${f.type}: write it as a child element with field="${k}", not an attribute`); continue; }
        if (f.type === 'records') { say(errors, it, `"${k}" holds records: write them in <dp-collection field="${k}"> inside the record`); continue; }
        if (f.a.calc !== undefined || f.type === 'referrers') say(errors, it, `"${k}" is worked out; it is never written on a record`);
        if (f.type === 'choice' && !f.options.some((o) => o.value === v)) say(errors, it, `${k}="${v}" is not one of: ${f.options.map((o) => o.value).join(', ')}`);
        if (RE[f.type] && !RE[f.type].test(v)) say(errors, it, `${k}="${v}" is not a ${f.type} (${{ date: 'YYYY-MM-DD', datetime: 'YYYY-MM-DDTHH:MM', time: 'HH:MM', month: 'YYYY-MM', color: '#rrggbb', email: 'name@host', place: 'lat,lng in decimal degrees', reactions: 'name:Person,Person|name:Person' }[f.type]})`);
        if (f.type === 'reactions' && RE.reactions.test(v)) for (const part of v.split('|')) { const r = part.split(':')[0]; if (!(f.options || []).some((o) => o.value === r)) say(errors, it, `${k} holds the reaction "${r}", which is not one of: ${(f.options || []).map((o) => o.value).join(', ')}`); }
        if (f.type === 'anchor' && !ids.has(v) && !anchors.has(v)) say(warnings, it, `${k}="${v}" names no element on the page`);
        if (['number', 'money', 'range', 'rating'].includes(f.type) && v !== '' && isNaN(+v)) say(errors, it, `${k}="${v}" is not a number`);
        if (f.type === 'dates') for (const d of v.split(/\s+/).filter(Boolean)) if (!RE.date.test(d)) say(errors, it, `${k} holds "${d}", which is not a date written YYYY-MM-DD`);
        if (f.type === 'tags' && f.options) for (const t of v.split(/\s+/).filter(Boolean)) if (!f.options.some((o) => o.value === t)) say(errors, it, `${k} holds "${t}", which is not one of: ${f.options.map((o) => o.value).join(', ')}`);
        if (f.type === 'ref' || f.type === 'refs') {
          const target = collections.get((f.a.of || '').replace(/^#/, ''));
          if (target) { const ks = keysOf(target); for (const r of v.split(/\s+/).filter(Boolean)) if (!ks.has(r)) say(warnings, it, `${k}="${r}" names no record of #${target.a.id} (give that record key="${r}")`); }
          if (f.type === 'ref' && /\s/.test(v.trim())) say(errors, it, `${k} is a ref and holds one key; use refs for several`);
        }
        if (f.a.min !== undefined && !isNaN(+v) && +v < +f.a.min) say(warnings, it, `${k}=${v} is under its min ${f.a.min}`);
        if (f.a.max !== undefined && !isNaN(+v) && +v > +f.a.max) say(warnings, it, `${k}=${v} is over its max ${f.a.max}`);
      }
      for (const k of Object.keys(it.t)) {
        const f = byName.get(k);
        if (!f) say(errors, it, `field="${k}" is not a field of ${label}`);
        else if (MEDIA_TYPES.has(f.type)) say(errors, it, `"${k}" is ${f.type}: write it as <${{ file: 'a field href', audio: 'audio field src', video: 'video field src', image: 'img field src alt' }[f.type]}>`);
        else if (!isWordType(f.type)) say(errors, it, `"${k}" is ${f.type}: write it as an attribute on the dp-item`);
      }
      for (const [k, m] of Object.entries(it.media || {})) {
        const f = byName.get(k);
        const want = { file: 'a', audio: 'audio', video: 'video' }[f?.type];
        if (want && m.tag !== want) say(warnings, it, `"${k}" is ${f.type}, written best as <${want}>`);
        if (!m.src) say(warnings, it, `"${k}" has no ${m.tag === 'a' ? 'href' : 'src'}`);
      }
      for (const f of fields) if (f.a.required !== undefined && f.a.calc === undefined && !(f.name in it.a) && !(f.name in it.t) && f.type !== 'toggle' && f.type !== 'records') say(warnings, it, `"${f.name}" is required and this record has none`);
      for (const [k, sub] of Object.entries(it.sub || {})) {
        const f = byName.get(k);
        if (!f || f.type !== 'records') { say(errors, it, `<dp-collection field="${k}"> names no records field of ${label}`); continue; }
        checkItems(sub.items, f.fields || [], `"${k}"`);
      }
    }
    for (const f of fields) if (f.type === 'toggle' && f.a.one !== undefined) {
      const on = items.filter((i) => f.name in i.a).length;
      // Two writers each turning on a different record merge into this, so it
      // is a warning: the kits mark the records and repair nothing.
      if (on > 1) say(warnings, null, `"${f.name}" is one, but ${on} records in ${label} have it on`);
    }
    for (const f of fields) for (const o of f.options || []) if (o.limit !== undefined) {
      const n = items.filter((i) => i.a[f.name] === o.value).length;
      if (n > o.limit) say(warnings, null, `${o.value} holds ${n} records in ${label}; its limit is ${o.limit}`);
    }
  };

  // What a view needs from its fields.
  const checkView = (n, fields) => {
    const byName = new Map(fields.map((f) => [f.name, f]));
    const view = n.a.view || 'list';
    const fieldOf = (attr, types, need) => {
      const v = n.a[attr];
      if (!v) { if (need && !fields.some((f) => types.includes(f.type))) say(errors, n, `a ${view} needs ${attr} (a ${types.join(' or ')} field)`); return; }
      const f = byName.get(v.split(':')[0]);
      if (!f) say(errors, n, `${attr}="${v}" names no field`);
      else if (types.length && !types.includes(f.type)) say(errors, n, `${attr}="${v}" must be a ${types.join(' or ')} field, not ${f.type}`);
    };
    const g = n.a['group-by'];
    if (view === 'kanban-board' && !g) say(errors, n, 'a kanban-board needs group-by');
    if (g) {
      const gf = byName.get(g);
      if (!gf) say(errors, n, `group-by="${g}" names no field`);
      else if (!GROUPABLE.includes(gf.type)) say(errors, n, `group-by="${g}" must be a ${GROUPABLE.join(', ')} field, not ${gf.type}`);
      else if (view === 'kanban-board' && !['choice', 'person', 'ref'].includes(gf.type)) say(errors, n, `a kanban-board groups by a choice, person or ref, not ${gf.type}`);
    }
    if (view === 'task-list' && !fields.some((f) => f.type === 'toggle')) say(errors, n, 'a task-list needs a toggle field to tick');
    if (view === 'calendar') { fieldOf('date-by', ['date', 'datetime'], true); if (n.a['color-by']) fieldOf('color-by', ['choice', 'ref']); }
    if (view === 'timeline') { fieldOf('start-by', ['date', 'datetime', 'number', 'range'], true); if (n.a['end-by']) fieldOf('end-by', ['date', 'datetime', 'number', 'range']); }
    if (view === 'chart') {
      fieldOf('x-by', [], true);
      const [m, f] = (n.a.measure || 'count').split(':');
      if (!MEASURES.includes(m)) say(errors, n, `measure="${n.a.measure}" is not one of: ${MEASURES.join(', ')} (count, or sum:field)`);
      if (f && !byName.has(f)) say(errors, n, `measure="${n.a.measure}" names no field`);
    }
    if (view === 'tree') {
      fieldOf('parent-by', ['ref'], true);
      const pf = byName.get(n.a['parent-by']);
      if (pf && n.a.id && (pf.a.of || '').replace(/^#/, '') !== n.a.id) say(errors, n, `parent-by="${pf.name}" must refer to this collection (of="#${n.a.id}")`);
    }
    if (view === 'thread') { if (n.a['author-by']) fieldOf('author-by', ['person', 'choice', 'text']); if (n.a['time-by']) fieldOf('time-by', ['datetime', 'date']); }
    if (view === 'matrix') fieldOf('date-by', ['dates'], true);
    if (view === 'canvas') { fieldOf('x-by', ['number', 'range'], true); fieldOf('y-by', ['number', 'range'], true); }
    if (view === 'pivot') {
      const axis = ['ref', 'choice', 'person', 'number', 'range', 'text', 'date', 'month'];
      if (!n.a['rows-by']) say(errors, n, 'a pivot needs rows-by'); else fieldOf('rows-by', axis);
      if (!n.a['cols-by']) say(errors, n, 'a pivot needs cols-by'); else fieldOf('cols-by', axis);
      if (n.a['value-by'] && !byName.has(n.a['value-by'])) say(errors, n, `value-by="${n.a['value-by']}" names no field`);
      if (n.a.summary && !['avg', 'sum', 'count', 'min', 'max'].includes(n.a.summary)) say(errors, n, `summary="${n.a.summary}" is not one of: avg, sum, count, min, max`);
    }
    // 2.3 views and their fields.
    const sameCol = (attr, types) => {
      const v = n.a[attr]; if (!v) return;
      const f = byName.get(v);
      if (!f) { say(errors, n, `${attr}="${v}" names no field`); return; }
      if (!types.includes(f.type)) { say(errors, n, `${attr}="${v}" must be a ${types.join(' or ')} field, not ${f.type}`); return; }
      if ((f.type === 'ref' || f.type === 'refs') && n.a.id && (f.a.of || '').replace(/^#/, '') !== n.a.id) say(errors, n, `${attr}="${v}" must refer to this collection (of="#${n.a.id}")`);
    };
    if (view === 'graph') { if (!n.a['links-by']) say(errors, n, 'a graph needs links-by (a ref or refs to this collection)'); sameCol('links-by', ['ref', 'refs']); if (n.a['x-by']) fieldOf('x-by', ['number', 'range']); if (n.a['y-by']) fieldOf('y-by', ['number', 'range']); }
    if (view === 'timeline') {
      if (n.a['links-by']) sameCol('links-by', ['ref', 'refs']);
      const sf = byName.get(n.a['start-by']);
      if (sf && ['number', 'range'].includes(sf.type)) { /* a timeline over numbers: clips on tracks */ }
    }
    if (n.a.context !== undefined && !['timeline', 'chart'].includes(view)) say(warnings, n, `context draws an overview strip under a timeline or chart, not a ${view}`);
    if (view === 'slots') { fieldOf('start-by', ['datetime'], true); if (n.a['end-by']) fieldOf('end-by', ['datetime']); }
    if (view === 'map') {
      fieldOf('at-by', ['place'], true);
      if (n.a.tiles && !['{z}', '{x}', '{y}'].every((p) => n.a.tiles.includes(p))) say(errors, n, 'tiles is a URL with {z}, {x} and {y} in it');
      if (n.a.tiles && !n.a.credit) say(warnings, n, 'tiles from outside the file need credit: the words their owners ask for');
      if (n.a.center && !RE.place.test(n.a.center)) say(errors, n, `center="${n.a.center}" is not lat,lng`);
    }
    if (view === 'player') {
      fieldOf('src-by', ['audio', 'video'], true);
      if (n.a['now-by']) { const nf = byName.get(n.a['now-by']); if (!nf || nf.type !== 'toggle' || nf.a.one === undefined) say(errors, n, `now-by="${n.a['now-by']}" must be a toggle field with one`); }
    }
    if (view === 'thread') {
      if (n.a['reply-by']) sameCol('reply-by', ['ref']);
      if (n.a['resolve-by']) fieldOf('resolve-by', ['toggle']);
      if (n.a['on-by']) { fieldOf('on-by', ['ref', 'anchor']); const of = (byName.get(n.a['on-by'])?.a?.of || '').replace(/^#/, ''); if (of && of === n.a.id) say(errors, n, `on-by="${n.a['on-by']}" ties comments to another collection's records, not this one's`); }
    }
    if (view === 'focus' && n.a.advance !== undefined && !(+n.a.advance > 0)) say(errors, n, `advance="${n.a.advance}" is a number of seconds`);
    if (view === 'canvas') { if (n.a['w-by']) fieldOf('w-by', ['number', 'range']); if (n.a['h-by']) fieldOf('h-by', ['number', 'range']); }
    for (const attr of ['limit', 'page-size']) if (n.a[attr] !== undefined && !(Number.isInteger(+n.a[attr]) && +n.a[attr] > 0)) say(errors, n, `${attr}="${n.a[attr]}" is a whole number over 0`);
    if (n.a.unique) for (const u of n.a.unique.split(/\s+/)) if (!byName.has(u)) say(errors, n, `unique names "${u}", which is not a field`);
    for (const attr of ['show', 'filter', 'search']) for (const s of (n.a[attr] || '').split(/\s+/).filter(Boolean)) if (!byName.has(s)) say(errors, n, `${attr} names "${s}", which is not a field`);
    if (n.a.cover && byName.get(n.a.cover)?.type !== 'image') say(errors, n, `cover="${n.a.cover}" must be an image field`);
    const sb = (n.a['sort-by'] || '').split(':')[0];
    if (sb && !byName.has(sb)) say(errors, n, `sort-by names "${sb}", which is not a field`);
    for (const attr of ['where', 'highlight']) if (n.a[attr]) expr(n, attr, n.a[attr]);
    for (const term of (n.a.choose || '').split(/\s+/).filter(Boolean)) {
      const [dim, vals] = term.split(':');
      if (!['group-by', 'sort-by'].includes(dim) || !vals) continue;
      for (const v of vals.split(',')) if (!byName.has(v.split(':')[0])) say(errors, n, `choose: ${dim} offers "${v}", which is not a field`);
    }
  };


  // set="a=1 b !c d=(today + 3)": terms split on spaces outside parentheses.
  const setTerms = (src) => { const out = []; let cur = '', depth = 0, q = false; for (const ch of String(src || '').trim()) { if (ch === '"') q = !q; if (ch === '(' && !q) depth++; if (ch === ')' && !q) depth--; if (/\s/.test(ch) && depth === 0 && !q) { if (cur) out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; };
  const checkAction = (n, fields, scopeLabel) => {
    const byName = new Map((fields || []).map((f) => [f.name, f]));
    if (!n.a.label) say(errors, n, 'a dp-action needs a label: the words on its button');
    if (n.a.set) for (const term of setTerms(n.a.set)) {
      const m = term.match(/^(!?)([\w-]+)(?:=(.+))?$/);
      if (m && m[3] && m[3].startsWith('(')) { expr(n, 'set', m[3]); if (fields && !fields.some((f) => f.name === m[2])) say(errors, n, `set names "${m[2]}", which is not a field of ${scopeLabel}`); continue; }
      if (!m) { say(errors, n, `set="${n.a.set}": "${term}" is not field=value, field or !field`); continue; }
      const f = byName.get(m[2]);
      if (fields && !f) say(errors, n, `set names "${m[2]}", which is not a field of ${scopeLabel}`);
      else if (f && f.type === 'choice' && m[3] && !f.options.some((o) => o.value === m[3])) say(errors, n, `set ${m[2]}=${m[3]}: not one of ${f.options.map((o) => o.value).join(', ')}`);
    }
    if (n.a.where) expr(n, 'where', n.a.where);
    if (n.a.shortcut && n.a.shortcut.length !== 1) say(warnings, n, `shortcut="${n.a.shortcut}" should be one key`);
    // 2.3: add a record, with values.
    if (n.a.add !== undefined) {
      const to = n.a.add.replace(/^#/, '');
      let tf = null;
      if (n.a.add.startsWith('#')) { const c = collections.get(to); if (!c) say(errors, n, `add="${n.a.add}" names no collection`); else if (c.a.derive) say(errors, n, `add="${n.a.add}": #${to} is worked out, so nothing is added to it`); else tf = c.fields; }
      else { const rf = (fields || []).find((f) => f.name === to && f.type === 'records'); if (!rf) say(errors, n, `add="${n.a.add}" is neither #collection nor a records field of ${scopeLabel}`); else tf = rf.fields || []; }
      for (const term of setTerms(n.a.with || '')) {
        const m = term.match(/^(!?)([\w-]+)(?:=(.+))?$/);
        if (!m) { say(errors, n, `with="${n.a.with}": "${term}" is not field=value, field=(expression) or field (quote words with spaces: note="Sent back")`); continue; }
        if (m[3] && m[3].startsWith('(')) expr(n, 'with', m[3]);
        if (tf && !tf.some((f) => f.name === m[2])) say(errors, n, `with names "${m[2]}", which is not a field of ${n.a.add}`);
      }
    } else if (n.a.with) say(errors, n, 'with gives the values of a record an action adds; it needs add');
    if (!n.a.set && n.a.remove === undefined && !n.a.run && !n.a['data-marble-run'] && n.a.add === undefined) say(errors, n, 'a dp-action needs set, remove, add or data-marble-run (run in lines)');
  };

  // 2.3: a picture's SVG is a subset both kits draw; its holes are expressions.
  const checkPicture = (pic, where) => {
    if (!pic.svg) { say(errors, pic, `the dp-picture in ${where} holds no <svg>`); return; }
    if (!pic.svg.a.viewBox) say(warnings, pic, `the picture in ${where} has no viewBox, so it cannot be sized`);
    const holes = (str, label) => { for (const m of String(str).matchAll(/\{([^}]*)\}/g)) expr(pic, label, m[1]); };
    const walkSvg = (x) => {
      if (!SVG_TAGS.has(x.tag)) say(errors, pic, `<${x.tag}> is not part of the SVG a picture draws (${[...SVG_TAGS].join(' ')})`);
      for (const [k, v] of Object.entries(x.a || {})) {
        if (!SVG_ATTRS.has(k)) { say(warnings, pic, `${x.tag} ${k} is not drawn by both kits`); continue; }
        if (k === 'when') expr(pic, 'when', v); else holes(v, `${x.tag} ${k}`);
        if (k === 'd' && /[AaSsTt]/.test(v.replace(/\{[^}]*\}/g, ''))) say(errors, pic, `path d uses arcs or smooth curves; a picture draws M L H V C Q Z`);
        if (/^(fill|stroke)$/.test(k) && /^var\(/.test(v) && !/^var\(--(ink|muted|line|paper|accent)\)$/.test(v)) say(warnings, pic, `${k}="${v}": the tokens a picture may use are --ink, --muted, --line, --paper, --accent`);
      }
      if (x.text) holes(x.text, `${x.tag} words`);
      for (const c of x.c || []) walkSvg(c);
    };
    walkSvg(pic.svg);
  };

  const checkRule = (r) => {
    if (!r.a.test) say(errors, r, 'a dp-rule needs test: the expression that must hold');
    else expr(r, 'test', r.a.test);
    if (!r.a.says) say(errors, r, 'a dp-rule needs says: the words a person sees when it does not hold');
    if (r.a.for && !['item', 'all'].includes(r.a.for)) say(errors, r, `for="${r.a.for}" is item or all`);
  };
  // Pictures inside a form draw the form's values.
  const markForms = (n, inForm) => { if (!n) return; if (n.k === 'picture' && inForm) n.__inForm = true; for (const c of n.c || []) markForms(c, inForm || n.k === 'form'); };
  markForms(tree.root, false);
  const visit = (n, parent, scope) => {
    if (!n) return;
    if (n.k === 'unknown') say(errors, n, `<${n.tag}> is not a DPML element`);
    // 2.4: a file written for 2.4 or later uses the new names; a 2.3 file keeps its own.
    if (n.a?.__older && writtenFor24) for (const o of n.a.__older) say(warnings, n, `${o} is the 2.3 name; write ${ALIASES[n.tag]?.[o] || ALIASES['dp-' + n.k]?.[o]} (2.4)`);
    if (n.k === 'item' && n.stray) say(errors, n, 'a dp-item must sit directly in a dp-collection');
    if (n.a?.when) expr(n, 'when', n.a.when);
    const key = n.k;
    if (PATTERNS[key]) checkDims(n, key);
    let inner = scope;
    if (n.k === 'collection') {
      checkFields(n, n.fields, `#${n.a.id || 'a collection'}`);
      if (!n.a.derive && !n.fields.some((f) => f.name === 'title' || f.role === 'title')) say(warnings, n, 'no field is the title (name one "title", or give one role="title")');
      checkView(n, n.fields);
      checkItems(n.items, n.fields, `#${n.a.id || 'this collection'}`);
      // unique: no two records share the same values of these fields.
      if (n.a.unique) {
        const seen = new Map();
        const names = n.a.unique.split(/\s+/);
        for (const it of n.items) {
          const k = names.map((x) => it.a[x] ?? it.t[x]?.text ?? '').join('|');
          if (names.some((x) => it.a[x] === undefined && it.t[x] === undefined)) continue;
          // Reachable by two writers' edits merging, each valid alone: a warning, marked by the kits.
          if (seen.has(k)) say(warnings, it, `two records of #${n.a.id || 'this collection'} share ${names.join(', ')} = ${k.replace(/\|/g, ', ')}`);
          seen.set(k, it);
        }
      }
      for (const a of n.actions || []) checkAction(a, n.fields, `#${n.a.id || 'this collection'}`);
      inner = { fields: n.fields, label: `#${n.a.id || 'this collection'}` };
      // 2.3
      if (n.picture) checkPicture(n.picture, `#${n.a.id || 'a collection'}`);
      if (n.a.derive !== undefined) {
        const d = parseDerive(n.a.derive);
        if (!d) say(errors, n, `derive="${n.a.derive}" is not group(#col, field), settle(#col, field) or slots(#col, start, end, from, to, minutes, days)`);
        else {
          const src = collections.get(String(d.args[0] || '').replace(/^#/, ''));
          if (!src) say(errors, n, `derive: ${d.args[0]} names no collection`);
          else if ((d.fn === 'group' || d.fn === 'settle') && !src.fields.some((f) => f.name === d.args[1])) say(errors, n, `derive: #${src.a.id} has no field "${d.args[1]}"`);
          else if (d.fn === 'slots' && (!src.fields.some((f) => f.name === d.args[1]) || (d.args[2] && !src.fields.some((f) => f.name === d.args[2])))) say(errors, n, `derive: slots needs the start and end fields of #${src.a.id}`);
          const gives = { group: ['value', 'count'], settle: ['from', 'to', 'amount'], slots: ['start', 'end'] }[d.fn];
          for (const f of n.fields) if (f.a.calc === undefined && !gives.includes(f.name)) say(errors, f, `"${f.name}" is not something ${d.fn} gives (${gives.join(', ')}); give it a calc`);
        }
        if (n.items.length) say(errors, n, 'a collection with derive holds no records of its own: they are worked out');
        for (const a of ['add', 'removable']) if (n.a[a] !== undefined) say(warnings, n, `${a} does nothing on a worked-out collection`);
      }
      if (n.a.log !== undefined) {
        const lc = collections.get(n.a.log.replace(/^#/, ''));
        if (!lc) say(errors, n, `log="${n.a.log}" names no collection`);
        else {
          const lf = new Map(lc.fields.map((f) => [f.name, f]));
          if (!lf.has('what') || !isWordType(lf.get('what').type)) say(errors, n, `the log #${lc.a.id} needs a text field "what"`);
          if (!lf.has('at') || lf.get('at').type !== 'datetime') say(errors, n, `the log #${lc.a.id} needs a datetime field "at"`);
          if (lf.has('who') && !['person', 'text'].includes(lf.get('who').type)) say(errors, n, `the log's "who" is a person field`);
          if (lf.has('record') && (lf.get('record').type !== 'ref' || (lf.get('record').a.of || '').replace(/^#/, '') !== n.a.id)) say(errors, n, `the log's "record" is a ref of="#${n.a.id}"`);
        }
      }
    }
    if (n.k === 'view') {
      // of="#col" or of="#col.records-field": the nested records across every record.
      const [of, sub] = (n.a.of || '').replace(/^#/, '').split('.');
      const col = collections.get(of);
      const rf = sub ? col?.fields.find((f) => f.name === sub && f.type === 'records') : null;
      if (!col) say(errors, n, `of="${n.a.of || ''}" names no dp-collection`);
      else if (sub && !rf) say(errors, n, `of="${n.a.of}": "${sub}" is not a records field of #${of}`);
      else checkView({ ...n, a: { ...n.a, id: col.a.id } }, rf ? rf.fields : col.fields);
    }
    if (n.k === 'action' && parent?.k !== 'collection') {
      const of = (n.a.of || '').replace(/^#/, '');
      const col = of ? collections.get(of) : null;
      if (of && !col) say(errors, n, `of="#${of}" names no collection`);
      checkAction(n, col ? col.fields : null, col ? `#${of}` : 'the page');
    }
    for (const r of n.runs || []) if (r.value) visit({ k: 'value', id: r.value.id, a: r.value.a, c: [] }, n, scope);
    if (n.k === 'stat' || n.k === 'value') {
      if (n.a.calc) expr(n, 'calc', n.a.calc);
      else {
        const of = (n.a.of || '').replace(/^#/, '');
        if (!collections.has(of)) say(errors, n, `of="${n.a.of || ''}" names no dp-collection`);
        const [m, f] = (n.a.measure || 'count').split(':');
        if (!MEASURES.includes(m)) say(errors, n, `measure="${n.a.measure}" is not one of: ${MEASURES.join(', ')}`);
        if (['sum', 'avg', 'min', 'max'].includes(m) && !f) say(errors, n, `measure="${m}" needs a field: ${m}:field`);
        if (n.a.where) expr(n, 'where', n.a.where);
      }
      if (n.a.format && !FORMATS.includes(n.a.format)) say(errors, n, `format="${n.a.format}" is not one of: ${FORMATS.join(', ')}`);
    }
    if (n.k === 'overview-detail') {
      const cs = (n.c || []).filter((c) => c.k === 'collection' || c.k === 'view');
      if (cs.length !== 1) say(errors, n, `a dp-overview-detail holds exactly one dp-collection or dp-view (it holds ${cs.length})`);
    }
    if (n.k === 'steps' && !(n.c || []).some((c) => c.k === 'step')) say(errors, n, 'a dp-steps holds dp-step elements');
    if (n.k === 'step' && parent?.k !== 'steps') say(errors, n, 'a dp-step must sit in a dp-steps');
    if (n.k === 'step' && !n.a.label) say(errors, n, 'a dp-step needs a label');
    if (n.k === 'contents' && !ids.has((n.a.for || '').replace(/^#/, ''))) say(errors, n, `for="${n.a.for || ''}" names no element`);
    if (n.k === 'island' && !n.alt) say(errors, n, 'a dp-island needs alt: what it shows, in words');
    // 2.3
    if (n.a?.badge) expr(n, 'badge', n.a.badge);
    if (n.a?.help !== undefined && !n.a.help.trim()) say(errors, n, 'help holds words');
    if (n.k === 'picture' && !n.__inForm) say(errors, n, 'a dp-picture sits in a dp-collection, a records dp-field or a dp-form');
    if (n.k === 'picture') checkPicture(n, 'a form');
    if (n.k === 'cell') say(errors, n, 'a dp-cell must sit in a dp-sheet');
    if (n.k === 'sheet') {
      const cols = +n.a.cols || 0, rows = +n.a.rows || 0;
      if (!cols || !rows) say(errors, n, 'a dp-sheet needs cols and rows');
      const seen = new Set();
      for (const c of n.cells) {
        const p = splitA1(c.at);
        if (!p) { say(errors, c, `at="${c.at}" is not a cell (A1)`); continue; }
        if (cols && rows && (p[0] > cols || p[1] > rows)) say(errors, c, `${c.at} is outside the sheet's ${cols} columns and ${rows} rows`);
        // Two writers typing into the same empty cell insert it twice: the first is the one read and typed in.
        if (seen.has(c.at)) say(warnings, c, `two cells are ${c.at}; the first is the one read and typed in`);
        seen.add(c.at);
        if (c.calc !== undefined) expr(c, `${c.at} calc`, c.calc);
      }
      for (const x of n.stray || []) say(errors, x, `a dp-sheet holds dp-cell elements, not <${x.tag}>`);
    }
    if (n.k === 'tour' && !(n.c || []).some((c) => c.k === 'tip')) say(errors, n, 'a dp-tour holds dp-tip elements');
    if (n.k === 'tip') {
      if (parent?.k !== 'tour') say(errors, n, 'a dp-tip must sit in a dp-tour');
      if (!ids.has((n.a.for || '').replace(/^#/, ''))) say(errors, n, `for="${n.a.for || ''}" names no element (give the part an id)`);
      if (!n.text) say(errors, n, 'a dp-tip holds words');
    }
    if (n.k === 'suggest') {
      const c = collections.get((n.a.for || '').replace(/^#/, ''));
      if (!c) say(errors, n, `for="${n.a.for || ''}" names no collection`);
      else if (c.a.add === undefined) say(errors, n, `#${c.a.id} has no add, so there is no composer to fill`);
      if (!n.options.length) say(errors, n, 'a dp-suggest lists its suggestions as <option>s');
    }
    if (n.k === 'rule') checkRule(n);
    if (n.k === 'banner' && !n.text) say(errors, n, 'a dp-banner holds words');
    if (n.k === 'tab' && parent?.k !== 'tabs') say(errors, n, 'a dp-tab must sit in a dp-tabs');
    if (n.k === 'place' && parent?.k !== 'app') say(errors, n, 'a dp-place must sit in a dp-app');
    if (n.k === 'field' && parent && !['form', 'fieldset', 'step'].includes(parent.k)) say(errors, n, 'a dp-field outside a collection must sit in a dp-form');
    if (n.k === 'field' && n.a?.calc) expr(n, 'calc', n.a.calc);
    (n.c || []).forEach((c) => visit(c, n, inner));
  };
  visit(tree.root, null, null);
  return { errors, warnings, ok: errors.length === 0 };
}

// ---------------------------------------------------------------- Node

// A minimal DOM over parse5, enough for readTree. Only for Node.
export async function parseHTML(html, parse5Path) {
  const p5 = await import(parse5Path || 'parse5');
  const doc = p5.parse(html);
  const wrap = (n) => {
    if (!n) return null;
    if (n.__w) return n.__w;
    const w = {
      nodeType: n.nodeName === '#text' ? 3 : n.tagName ? 1 : 9,
      nodeValue: n.value,
      tagName: n.tagName ? n.tagName.toUpperCase() : undefined,
      get attributes() { return (n.attrs || []).map((a) => ({ name: a.name, value: a.value })); },
      getAttribute(name) { const a = (n.attrs || []).find((x) => x.name === name); return a ? a.value : null; },
      hasAttribute(name) { return (n.attrs || []).some((x) => x.name === name); },
      get childNodes() { return (n.tagName === 'template' ? [] : n.childNodes || []).map(wrap); },
      get children() { return this.childNodes.filter((c) => c.nodeType === 1); },
      querySelectorAll(sel) {
        const out = [];
        const all = sel === '*';
        const walk = (x) => { for (const c of x.children) { if (all || c.tagName.toLowerCase() === sel) out.push(c); walk(c); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
    n.__w = w;
    return w;
  };
  const d = wrap(doc);
  const html_ = d.children.find((c) => c.tagName === 'HTML');
  d.documentElement = html_;
  d.body = html_.children.find((c) => c.tagName === 'BODY');
  return d;
}
