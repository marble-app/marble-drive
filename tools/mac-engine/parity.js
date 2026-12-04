// Seeded runs of the sync engine, to show two JavaScript engines give the
// same bytes: Node, which the PC's host runs, and JavaScriptCore, which Marble
// for Mac runs. A classic script with no imports: load it after
// marble-sync.js (or after MarbleSync is built from the package's own modules)
// and call marbleParity(seed), which returns one JSON line.
//
// Each run is the case Marble for Mac adds. Two to four copies of a document
// edit offline: each applies its own batches to its kept copy with
// applyBatch, as the app does, and queues them. Now and then a copy reaches
// the host, which rebases each queued batch over what other copies sent since
// that copy's version (rebaseBatch), works out the fixes, and the copy takes
// the host's bytes as its kept copy. Every byte both sides produce goes into
// one running hash, so any difference between engines shows in the line.

(function () {
  const S = globalThis.MarbleSync;
  const STEPS = 120;

  function rng(seed) {
    let a = seed >>> 0 || 1;
    const next = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      next,
      int: (n) => Math.floor(next() * n),
      pick: (list) => list[Math.floor(next() * list.length)],
      chance: (p) => next() < p,
    };
  }

  function fnv(h, s) {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  const WORDS = ['plate', 'well', 'sample', 'kept', 'offline', 'Air', 'Pro', 'naïve', 'café', '“quoted”', 'a<b', 'R&D', '日本', '🙂', 'tab\there', 'line\nbreak'];
  const words = (r, n) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(r.pick(WORDS));
    return out.join(' ');
  };
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

  // ---- a document with the parts that make HTML awkward

  function makeDoc(r) {
    let n = 0;
    const id = () => 'd' + (n++).toString(36);
    const sections = [];
    const count = 2 + r.int(4);
    for (let s = 0; s < count; s++) {
      const items = [];
      for (let i = 0, k = 1 + r.int(4); i < k; i++) items.push(`      <li data-marble-id="${id()}">${esc(words(r, 2))}</li>`);
      const rows = [];
      for (let i = 0, k = r.int(3); i < k; i++)
        rows.push(`        <tr data-marble-id="${id()}"><td data-marble-id="${id()}">${esc(words(r, 1))}</td><td data-marble-id="${id()}">${r.int(100)}</td></tr>`);
      sections.push(
        `    <section data-marble-id="${id()}" class="s${s}">\n` +
          `      <h2 data-marble-id="${id()}">${esc(words(r, 2))}</h2>\n` +
          `      <p data-marble-id="${id()}">${esc(words(r, 3))} <b>${esc(words(r, 1))}</b> ${esc(words(r, 2))}</p>\n` +
          `      <ul data-marble-id="${id()}">\n${items.join('\n')}\n      </ul>\n` +
          (rows.length ? `      <table data-marble-id="${id()}">\n        <tbody data-marble-id="${id()}">\n${rows.join('\n')}\n        </tbody>\n      </table>\n` : '') +
          `    </section>`,
      );
    }
    return (
      '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n' +
      `  <title data-marble-id="${id()}">Kept offline</title>\n` +
      `  <style data-marble-id="${id()}">.s0 > p { color: red; } a[href*="&"] { x: y; }</style>\n` +
      `</head>\n<body data-marble-id="${id()}">\n  <main data-marble-id="${id()}">\n${sections.join('\n')}\n  </main>\n` +
      `  <script data-marble-id="${id()}">if (1 < 2) { var x = '</div>'; }</script>\n</body>\n</html>\n`
    );
  }

  // ---- the addressed elements of a source, with their parents and children

  const VOID = new Set(['meta', 'link', 'br', 'img', 'input', 'hr', 'col', 'area', 'base', 'source', 'wbr']);
  const RAW = new Set(['script', 'style', 'title', 'textarea']);

  function scan(src) {
    const els = new Map();
    const stack = [];
    const tag = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g;
    let m;
    while ((m = tag.exec(src))) {
      const name = m[2].toLowerCase();
      if (m[1]) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].name === name) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const idm = /\sdata-marble-id="([^"]+)"/.exec(m[3]);
      let parent = null;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].id) {
          parent = stack[i].id;
          break;
        }
      }
      const el = idm ? { id: idm[1], tag: name, parent, kids: [], anc: stack.filter((x) => x.id).map((x) => x.id) } : null;
      if (el) {
        els.set(el.id, el);
        if (parent && els.has(parent)) els.get(parent).kids.push(el.id);
      }
      if (VOID.has(name) || m[3].endsWith('/')) continue;
      if (RAW.has(name)) {
        const close = src.toLowerCase().indexOf(`</${name}`, tag.lastIndex);
        if (close >= 0) tag.lastIndex = close;
        stack.push({ name, id: el ? el.id : null });
        continue;
      }
      stack.push({ name, id: el ? el.id : null });
    }
    return els;
  }

  // ---- random ops a person could make on a copy

  const LEAF = new Set(['h2', 'li', 'td', 'p', 'title']);
  const CONTAINER = new Set(['section', 'main', 'ul', 'tbody']);
  const FIXED = new Set(['html', 'head', 'body', 'main', 'meta', 'style', 'script', 'title']);

  function fresh(c) {
    return `${c.client}n${(c.n++).toString(36)}`;
  }

  function fragmentFor(c, r, parentTag) {
    if (parentTag === 'ul') return `<li data-marble-id="${fresh(c)}">${esc(words(r, 2))}</li>`;
    if (parentTag === 'tbody') return `<tr data-marble-id="${fresh(c)}"><td data-marble-id="${fresh(c)}">${esc(words(r, 1))}</td></tr>`;
    if (r.chance(0.3))
      return `<section data-marble-id="${fresh(c)}"><h2 data-marble-id="${fresh(c)}">${esc(words(r, 2))}</h2></section>`;
    return `<p data-marble-id="${fresh(c)}">${esc(words(r, 3))}</p>`;
  }

  function makeOp(c, r) {
    const els = scan(c.source);
    const all = [...els.values()];
    const body = all.filter((e) => !FIXED.has(e.tag) && e.tag !== 'meta');
    const kind = r.pick(['text', 'text', 'text', 'attr', 'look', 'insert', 'insert', 'remove', 'move', 'inner']);
    if (kind === 'text') {
      const e = r.pick(all.filter((x) => LEAF.has(x.tag) && x.kids.length === 0));
      if (e) return { type: 'setText', id: e.id, text: words(r, 1 + r.int(4)) };
    }
    if (kind === 'attr' && body.length) {
      const e = r.pick(body);
      return { type: 'setAttr', id: e.id, name: r.pick(['class', 'data-x', 'title']), value: r.chance(0.2) ? null : `${r.pick(WORDS)}${r.int(9)}` };
    }
    if (kind === 'look') {
      const e = r.pick(all.filter((x) => x.tag === 'section' || x.tag === 'main'));
      if (e) return { type: 'setAttr', id: e.id, name: r.pick(['data-view', 'data-open']), value: `v${r.int(4)}`, look: true };
    }
    if (kind === 'insert') {
      const p = r.pick(all.filter((x) => CONTAINER.has(x.tag)));
      if (p) {
        const before = p.kids.length && r.chance(0.6) ? r.pick(p.kids) : null;
        return { type: 'insert', parentId: p.id, beforeId: before, html: fragmentFor(c, r, p.tag) };
      }
    }
    if (kind === 'remove' && body.length) return { type: 'remove', id: r.pick(body).id };
    if (kind === 'move') {
      const e = r.pick(all.filter((x) => x.tag === 'li' || x.tag === 'p' || x.tag === 'section'));
      if (e) {
        const homes = all.filter((x) =>
          e.tag === 'li' ? x.tag === 'ul' : (x.tag === 'section' || x.tag === 'main') && x.id !== e.id && !x.anc.includes(e.id),
        );
        const d = r.pick(homes);
        if (d) {
          const kids = d.kids.filter((k) => k !== e.id);
          return { type: 'move', id: e.id, parentId: d.id, beforeId: kids.length && r.chance(0.5) ? r.pick(kids) : null };
        }
      }
    }
    if (kind === 'inner') {
      const e = r.pick(all.filter((x) => x.tag === 'p' || x.tag === 'ul'));
      if (e)
        return {
          type: 'setInner',
          id: e.id,
          html: e.tag === 'ul' ? fragmentFor(c, r, 'ul') + fragmentFor(c, r, 'ul') : `${esc(words(r, 2))} <i>${esc(words(r, 1))}</i>`,
        };
    }
    const e = r.pick(all.filter((x) => LEAF.has(x.tag) && x.kids.length === 0));
    return e ? { type: 'setText', id: e.id, text: words(r, 2) } : null;
  }

  // ---- one run

  globalThis.marbleParity = function marbleParity(seed) {
    const r = rng(seed * 7919 + 1);
    const start = makeDoc(r);
    const host = { doc: S.openDocument(start), source: start, log: [] };
    const copies = [];
    for (let i = 0, k = 2 + (seed % 3); i < k; i++) copies.push({ client: 'c' + i, source: start, base: 0, pending: [], n: 0 });
    const stats = { local: 0, refused: 0, sent: 0, hostRefused: 0, forks: 0, dropped: 0, fixes: 0, merges: 0 };
    let h = 2166136261;

    const sync = (c) => {
      for (const p of c.pending) {
        const concurrent = host.log.slice(c.base).filter((x) => x.client !== c.client && x.record).map((x) => x.record);
        try {
          const out = S.rebaseBatch(host.doc, p.ops, { client: c.client, by: 'person', batch: p.batch, concurrent });
          host.source = out.source;
          host.log.push({ client: c.client, record: out.record });
          stats.sent++;
          stats.forks += out.forks ? out.forks.length : 0;
          stats.dropped += Array.isArray(out.dropped) ? out.dropped.length : 0;
          const fixes = out.fixIds && out.fixIds.length ? S.fixesFor(host.doc, out.fixIds) : [];
          stats.fixes += fixes.length;
          h = fnv(h, out.source);
          h = fnv(h, JSON.stringify(out.ops));
          h = fnv(h, JSON.stringify(out.dropped || null));
          h = fnv(h, JSON.stringify(fixes));
        } catch (error) {
          stats.hostRefused++;
          h = fnv(h, 'host refused');
        }
      }
      c.pending = [];
      c.source = host.source;
      c.base = host.log.length;
    };

    for (let step = 0; step < STEPS; step++) {
      const c = r.pick(copies);
      if (c.pending.length && r.chance(0.2)) {
        sync(c);
        continue;
      }
      const ops = [];
      for (let i = 0, k = 1 + r.int(3); i < k; i++) {
        const op = makeOp(c, r);
        if (op) ops.push(op);
      }
      if (!ops.length) continue;
      const batch = `${c.client}b${c.n++}`;
      try {
        const out = S.applyBatch(S.openDocument(c.source), ops, { client: c.client, by: 'person', batch });
        c.source = out.source;
        c.pending.push({ ops, batch });
        stats.local++;
        h = fnv(h, out.source);
        h = fnv(h, JSON.stringify(out.ops));
      } catch (error) {
        stats.refused++;
        h = fnv(h, 'refused');
      }
    }
    for (const c of copies) sync(c);

    // Three-way text merges, as two hands in one paragraph get.
    for (let i = 0; i < 24; i++) {
      const base = words(r, 6);
      const cut = (s) => {
        const w = s.split(' ');
        const at = r.int(w.length);
        w.splice(at, r.int(2), ...(r.chance(0.7) ? [r.pick(WORDS)] : []));
        return w.join(' ');
      };
      const merged = S.mergeText(base, cut(base), cut(base));
      if (merged && merged.clean) stats.merges++;
      h = fnv(h, JSON.stringify(merged));
    }

    return JSON.stringify({
      seed,
      hash: h.toString(16),
      bytes: host.source.length,
      final: fnv(2166136261, host.source).toString(16),
      versions: host.log.length,
      ...stats,
    });
  };
})();
