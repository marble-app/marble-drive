// The tree as a person meets it on the phone: `face` is what is drawn without
// pressing anything, in order; `deep` is what one more press shows.
const clean = (t) => String(t ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\\([\\`*_[\]<>#~|])/g, '$1').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();

// SwiftUI cuts a row's words at a number of lines; about this many letters
// fit in them at 402 points (NativeParts: CardRow, CardTile).
const FIT = { title: 78, sub: 96, facts: 52, tileTitle: 40, tileSub: 72, tileFacts: 26 };

export const flatten = (tree, old = false) => {
  const face = [];
  const deep = [];
  const keys = { face: new Set(), deep: new Set() };
  const parts = [];
  const quiet = []; // what a month says of its days: a mark on the day, its words one press in
  const decks = []; // what each group of a deck's cards is judged against, asked for and read
  let nodes = 0;
  const say = (to, t, role, key, fit) => {
    const full = clean(t);
    if (!full) return;
    to.push({ t: full, role, key, cut: fit && full.length > fit ? full.length - fit : 0 });
  };
  const see = (set, key) => { if (key) set.add(String(key).replace(/:(one|form|s|t|meters)$/, '')); };
  const node = (n, to, set, depth) => {
    if (!n) return;
    nodes += 1;
    see(set, n.key); see(set, n.edit);
    if (to === face) parts.push({ k: n.k, t: clean(n.t ?? n.title), depth, n });
    const go = (list, d = depth + 1) => { for (const c of list ?? []) node(c, to, set, d); };
    switch (n.k) {
      case 'text': say(to, n.t || n.ph, n.h ? 'heading' : 'text', n.key); break;
      case 'section': say(to, n.t, 'heading', n.key); go(n.side); go(n.c); break;
      case 'chips': for (const i of n.items ?? []) { see(set, i.key); see(set, i.rm); see(set, i.edit); say(to, i.t, 'chip', i.key); } break;
      case 'cards': case 'board': for (const i of n.items ?? []) item(i, to, set, depth + 1, n.layout !== 'list' || n.k === 'board', n.k === 'board'); break;
      case 'list': for (const i of n.items ?? []) { see(set, i.key); see(set, i.edit); see(set, i.check?.key); say(to, i.t || i.raw, 'row', i.key); go(i.c); } break;
      case 'choose': for (const o of n.opts ?? []) { see(set, o.key); say(to, o.t, 'choice', o.key); } break;
      case 'rate': for (const o of n.opts ?? []) see(set, o.key); say(to, `${n.num} of ${n.max}`, 'value', n.key); break;
      case 'menu': say(to, n.t, 'label', n.key); say(to, n.opts?.find((o) => o.v === n.sel)?.t, 'value', n.key); break;
      case 'field': case 'slider': say(to, n.t, 'label', n.key); say(to, n.note, 'text', n.key); say(to, n.val || n.ph || (n.num ?? ''), 'value', n.key); say(to, n.unit, 'value', n.key); break;
      case 'table': for (const h of n.head ?? []) say(to, h, 'label', n.key); for (const r of n.rows ?? []) { see(set, r.key); for (const c of r.cells ?? []) { see(set, c.key); see(set, c.edit); say(to, c.t, 'cell', c.key); go(c.c); } } break;
      case 'details': see(set, n.toggle); say(to, n.t, 'row', n.key); for (const c of n.c ?? []) node(c, n.open ? to : deep, n.open ? set : keys.deep, depth + 1); break;
      case 'lanes': say(to, n.ht, 'label', n.key); for (const s of n.ticks ?? []) say(to, [s.t, s.s].filter(Boolean).join(' '), 'label', n.key); for (const r of n.lanes ?? []) { see(set, r.key); see(set, r.open); see(set, r.check?.key); see(set, r.fold?.key); for (const a of r.acts ?? []) see(set, a.key); say(to, r.t, 'row', r.key); say(to, r.s, 'text', r.key); for (const m of r.marks ?? []) { see(set, m.key); say(to, m.t, 'mark', m.key); say(to, m.s, 'mark', m.key); } } break;
      case 'matrix': for (const r of n.grid ?? []) { say(to, r.t, 'label', n.key); for (const c of r.cells ?? r.c ?? []) { see(set, c.key); say(to, c.t, 'cell', c.key); } } for (const h of n.cols ?? []) say(to, h?.t ?? h, 'label', n.key); break;
      case 'month': {
        // A phone's month: the dates, a mark for each thing, and the chosen
        // day's things in words under it. The others are a press on their day.
        const m = n.month;
        say(to, [n.t, m.y || ''].join(' '), 'heading', m.pick ?? n.key);
        for (const k of ['prev', 'next', 'today', 'pick']) see(set, m[k]);
        if (m.today) say(to, 'Today', 'button', m.today);
        for (const d of m.dow ?? []) say(to, d, 'label', n.key);
        const chosen = m.days.findIndex((d) => d.now && !d.out);
        const day = chosen >= 0 ? chosen : Math.max(0, m.days.findIndex((d, i) => !d.out && d.n && (m.items ?? []).some((e) => e.a <= i && e.b >= i)));
        for (const d of m.days) { nodes += 1; for (const k of [d.key, d.press, d.more, d.add]) see(set, k); if (d.n) say(to, d.n, 'cell', d.key); if (d.hid) quiet.push(`${d.hid} more`); }
        for (const w of m.washes ?? []) say(to, w.t, 'label', n.key);
        for (const e of m.items ?? []) { const now = e.a <= day && e.b >= day; see(now ? set : keys.deep, e.key); for (const t of [e.t, e.s, e.p]) { say(now ? to : deep, t, now ? 'row' : 'mark', e.key); if (!now && t) quiet.push(t); } }
        break;
      }
      case 'meter': say(to, n.t, 'label', n.key); say(to, n.val, 'value', n.key); break;
      case 'plane': for (const m of n.marks ?? []) { see(set, m.key); say(to, m.t, 'mark', m.key); } for (const l of [...(n.labels ?? []), ...(n.regions ?? [])]) say(to, l.t, 'label', n.key); break;
      case 'flow': for (const p of n.parts ?? []) { see(set, p.key); see(set, p.b); say(to, p.raw, p.h ? 'heading' : 'text', p.b); go(p.embed); } break;
      case 'notes': for (const x of n.notes ?? []) { see(set, x.key); say(to, x.t, 'row', x.key); say(to, x.s, 'text', x.key); } for (const c of n.c ?? []) node(c, to, set, 1); if (n.flow) node(n.flow, to, set, 1); if (n.tools) node(n.tools, to, set, 1); see(set, n.add); break;
      case 'stats': for (const s of n.items ?? []) { see(set, s.key); say(to, s.value, 'value', s.key); say(to, s.title, 'label', s.key); say(to, s.sub, 'text', s.key); for (const c of s.c ?? []) node(c, deep, keys.deep, depth + 1); } break;
      case 'deck': /* dealt one at a time, and nothing else says it */ for (const c of n.cards ?? []) { see(set, c.key); say(to, c.t, 'row', c.key); for (const l of c.s ?? []) say(to, l.t, 'text', c.key); } for (const g of n.groups ?? []) { say(to, g.t, 'label', g.key); see(set, g.nk); const own = []; for (const c of g.ctx ?? []) node(c, own, set, depth + 1); to.push(...own); if (g.says?.length) decks.push({ want: g.says, have: own }); } for (const k of n.has ?? []) see(set, k); for (const c of n.choices ?? []) say(to, c.t, 'button', n.key); break;
      case 'dpml': try { JSON.stringify(JSON.parse(n.dpml), (k, v) => { if (typeof v === 'string' && /^(t|text|title|label|name|value)$/.test(k)) say(to, v, 'text', n.key); if (k === 'id' && typeof v === 'string') see(set, `m:${v}`); return v; }); } catch { /* not a tree */ } break;
      case 'img': say(to, n.alt, 'picture', n.key); break;
      case 'island': for (const k of n.holds ?? []) see(set, k); say(to, n.said || n.t, 'picture', n.key); break;
      case 'group': case 'bar': case 'tools': case 'line': go(n.c); break;
      default: say(to, n.t, n.k === 'button' ? 'button' : n.k, n.key); go(n.c);
    }
  };
  const item = (i, to, set, depth, tile, column) => {
    nodes += 1;
    see(set, i.key); see(set, i.titleEdit); see(set, i.subEdit); see(set, i.check?.key);
    say(to, i.title, 'title', i.key, column ? 0 : tile ? FIT.tileTitle : FIT.title);
    if (!column) {
      say(to, i.sub, 'text', i.key, tile ? FIT.tileSub : FIT.sub);
      say(to, i.value, 'value', i.key);
      say(to, i.img?.said, 'picture', i.img?.key);
      const facts = [...(i.chips ?? []), ...(i.meta ?? [])].join(' · ');
      say(to, facts, 'fact', i.key, tile ? FIT.tileFacts : FIT.facts);
      // One button sits on its row; more than one are in the row's menu.
      for (const a of i.acts ?? []) { see(set, a.key); say(i.acts.length === 1 ? to : deep, a.t, 'act', a.key); }
      see(set, i.rm);
    }
    for (const c of i.c ?? []) {
      // A board's column shows the cards it holds.
      const open = column && c.k === 'cards';
      node(c, open ? to : deep, open ? set : keys.deep, depth + 1);
    }
  };
  // What a press opened lies over the page as a sheet.
  if (tree?.over) { say(face, tree.over.t, 'heading', tree.over.key); for (const n of tree.over.nodes) node(n, face, keys.face, 0); }
  // Before the lab the app left the bar at the top of a page out; `old` marks that.
  for (const n of tree?.nodes ?? []) if (!(old && n.k === 'bar' && n.edge === 'top')) node(n, face, keys.face, 0);
  if (tree?.title) face.unshift({ t: clean(tree.title), role: 'title', key: 'title', cut: 0 });
  return { face, deep, keys, parts, nodes, decks, quiet };
};
export { clean };
