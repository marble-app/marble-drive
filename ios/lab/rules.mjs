// What makes a page right on the phone. Each rule looks at what the page
// shows (seen.js) and what the app would draw (flat.mjs), answers with a share
// from 0 to 1, and lists what it found wrong so a low mark can be read.
import { clean, flatten } from './flat.mjs';
import { unfit } from './fits.mjs';

const tokens = (t) => clean(t).toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}]+/gu) ?? [];
const bag = (list) => { const m = new Map(); for (const t of list) for (const w of tokens(t)) m.set(w, (m.get(w) ?? 0) + 1); return m; };
const size = (m) => [...m.values()].reduce((a, b) => a + b, 0);
const share = (a, b) => (b ? Math.max(0, Math.min(1, a / b)) : 1);
const fault = (a, b) => (b ? Math.max(0, Math.min(1, a / b)) : 0);
const some = (list, n = 12) => list.slice(0, n);

const overlap = (want, have) => { let hit = 0; for (const [w, n] of want) hit += Math.min(n, have.get(w) ?? 0); return hit; };

// The words of the page that the tree lacks, as whole lines, worst first.
const missing = (words, have) => {
  const left = new Map(have);
  const out = [];
  for (const w of words) {
    const ts = tokens(w.t);
    if (!ts.length) continue;
    const lost = ts.filter((t) => { const n = left.get(t) ?? 0; if (n > 0) { left.set(t, n - 1); return false; } return true; });
    if (lost.length / ts.length > 0.5) out.push(w.t.slice(0, 90));
  }
  return out;
};

const lis = (seq) => { const tails = []; for (const x of seq) { let lo = 0; let hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] <= x) lo = m + 1; else hi = m; } tails[lo] = x; } return tails.length; };

export const RULES = [
  {
    id: 'opens', weight: 3, name: 'The app can read it',
    why: 'Every field is of the kind the app expects. One that is not costs the page its native screen.',
    run: ({ tree }) => { const wrong = unfit(tree); return { v: wrong.length ? 0 : 1, misses: some(wrong) }; },
  },
  {
    id: 'words', weight: 3, name: 'Every word is there',
    why: 'What the page says, the phone says, on the page or one press in.',
    run: ({ seen, flat }) => {
      const want = bag(seen.words.map((w) => w.t));
      const have = bag([...flat.face, ...flat.deep].map((f) => f.t));
      // A deck's cards are judged against something the page shows one at a
      // time: each of those has to be whole, not only the one open now.
      let v = share(overlap(want, have), size(want));
      const lost = [];
      for (const d of flat.decks) {
        const all = bag(d.want);
        const got = bag(d.have.map((f) => f.t));
        v = Math.min(v, share(overlap(all, got), size(all)));
        lost.push(...missing(d.want.map((t) => ({ t })), got));
      }
      return { v, misses: some([...lost.slice(0, 6), ...missing(seen.words, have)]) };
    },
  },
  {
    id: 'face', weight: 2, name: 'In sight without a press',
    why: 'Words the page shows at once are not hidden behind rows that open.',
    run: ({ seen, flat }) => {
      // A month marks its days and says what is on the one that is chosen, as
      // the phone's own does; the words rule still asks for every other day's.
      const want = bag(seen.words.map((w) => w.t));
      for (const [w, n] of bag(flat.quiet ?? [])) if (want.has(w)) want.set(w, Math.max(0, want.get(w) - n));
      const have = bag(flat.face.map((f) => (f.cut ? f.t.slice(0, f.t.length - f.cut) : f.t)));
      return { v: share(overlap(want, have), size(want)), misses: some(missing(seen.words, have)) };
    },
  },
  {
    id: 'controls', weight: 3, name: 'Every control works',
    why: 'Each button, field, switch and link on the page can be reached.',
    run: ({ seen, flat, tree }) => {
      const raw = JSON.stringify(tree);
      const has = (c) => flat.keys.face.has(c.key) || flat.keys.deep.has(c.key) || raw.includes(`"${c.key}"`) || raw.includes(encodeURIComponent(c.key));
      const href = (c) => c.tag === 'a' && c.t && raw.includes(JSON.stringify(c.t).slice(1, -1));
      const lost = seen.controls.filter((c) => !c.jump && !has(c) && !href(c));
      return { v: share(seen.controls.length - lost.length, seen.controls.length), misses: some([...new Set(lost.map((c) => `${c.tag} ${c.t || '(no name)'}`))]) };
    },
  },
  {
    id: 'once', weight: 2, name: 'Said once',
    why: 'Nothing is repeated that the page says once.',
    run: ({ seen, flat }) => {
      const page = bag(seen.words.map((w) => w.t));
      const count = new Map();
      for (const f of flat.face) if (!['label', 'act', 'value', 'picture'].includes(f.role) && f.key !== 'title') { const t = f.t.toLowerCase(); if (t.length > 2) count.set(t, (count.get(t) ?? 0) + 1); }
      const lines = new Map();
      for (const w of seen.words) { const t = clean(w.t).toLowerCase(); lines.set(t, (lines.get(t) ?? 0) + 1); }
      const twice = [];
      let extra = 0;
      for (const [t, n] of count) {
        if (n < 2) continue;
        const first = tokens(t)[0];
        const there = Math.max(lines.get(t) ?? 0, Math.min(...tokens(t).map((w) => page.get(w) ?? 0), n));
        if (first && n > there) { extra += n - there; twice.push(t.slice(0, 80)); }
      }
      return { v: 1 - fault(extra * 4, flat.face.length), misses: some(twice) };
    },
  },
  {
    id: 'named', weight: 2, name: 'Everything has a name',
    why: 'No blank row, no button that is only a mark, no field without a label.',
    run: ({ flat }) => {
      let all = 0;
      const bad = [];
      const look = (n) => {
        if (['button', 'check', 'toggle', 'field', 'menu', 'slider', 'details'].includes(n.k)) {
          all += 1;
          const t = clean(n.t) || clean(n.ph) || clean(n.name);
          if (!/[\p{L}\p{N}]{2}|^[\p{L}\p{N}]$/u.test(t) && !n.sym && !clean(n.name)) bad.push(`${n.k} “${t}”`);
        }
        for (const i of n.items ?? []) { if (n.k === 'cards' || n.k === 'board') { all += 1; if (!clean(i.title) && !clean(i.titlePh) && !clean(i.subPh) && !clean(i.sub)) bad.push(`a row with no title${i.sub ? `: ${i.sub.slice(0, 40)}` : ''}`); } (i.c ?? []).forEach(look); }
        (n.c ?? []).forEach(look);
      };
      flat.parts.filter((p) => p.depth === 0).forEach((p) => look(p.n));
      return { v: 1 - fault(bad.length * 2, all), misses: some([...new Set(bad)]) };
    },
  },
  {
    id: 'order', weight: 1, name: 'In the page’s order',
    why: 'Reading down the phone goes the way reading the page goes.',
    run: ({ seen, flat }) => {
      // Lines side by side on the page are one band; inside one, either order is right.
      const at = new Map();
      // Only words said once say where they are ("Move up" is on every row).
      const times = new Map();
      const count = (t) => times.set(t, (times.get(t) ?? 0) + 1);
      seen.words.forEach((w) => { const t = clean(w.t).toLowerCase(); count(t); if (t.length > 3) at.set(t, w.y); });
      for (const [t, n] of times) if (n > 1) at.delete(t);
      const seq = flat.face.map((f) => at.get(f.t.toLowerCase())).filter((y) => y !== undefined).map((y) => Math.round(y / 60));
      if (seq.length < 4) return { v: 1, misses: [] };
      return { v: share(lis(seq), seq.length), misses: [] };
    },
  },
  {
    id: 'content', weight: 2, name: 'Starts with what it is for',
    why: 'The first screen is the page’s subject, not its tools.',
    run: ({ flat }) => {
      // Two rows of tools are fine; each one after that pushes the page down.
      let tools = 0;
      let run = 0;
      const first = [];
      for (const p of flat.parts) {
        if (p.k === 'button' || p.k === 'check') { run += 1; if (run % 3 === 1) tools += 1; first.push(p.t); continue; }
        run = 0;
        if (['choose', 'menu', 'field', 'toggle', 'slider', 'tools'].includes(p.k)) { tools += 1; first.push(`${p.k} ${p.t}`); continue; }
        if (['group', 'bar', 'rule'].includes(p.k)) continue;
        if (p.k === 'text' && p.t.length < 24 && !p.n.h) { tools += 0.34; first.push(p.t); continue; }
        break;
      }
      return { v: 1 - fault(Math.max(0, tools - 2), 8), misses: tools > 2 ? some(first) : [] };
    },
  },
  {
    id: 'shape', weight: 3, name: 'Keeps its shape',
    why: 'Things set side by side stay side by side, and buttons stay with what they act on.',
    run: ({ flat, seen }) => {
      // Loose ends: runs of short lines or of buttons that were a row of
      // figures, a header or a set of tools on the page.
      const bad = [];
      let units = 0;
      const look = (list) => {
        let words = [];
        let buttons = [];
        const end = () => {
          if (words.length >= 4) bad.push({ n: words.length, t: `loose words: ${words.slice(0, 5).join(' / ')}` });
          if (buttons.length >= 16) bad.push({ n: buttons.length, t: `${buttons.length} loose buttons: ${buttons.slice(0, 5).join(', ')}` });
          words = []; buttons = [];
        };
        for (const n of list ?? []) {
          units += 1;
          const t = clean(n.t);
          if (n.k === 'text' && !n.h && !n.edit && t.length <= 28 && !/[.!?]$/.test(t)) { if (buttons.length) { const b = buttons; buttons = []; if (b.length >= 16) bad.push({ n: b.length, t: `${b.length} loose buttons: ${b.slice(0, 5).join(', ')}` }); } words.push(t); continue; }
          if (n.k === 'button') { buttons.push(t); continue; }
          end();
          if (n.c && n.k !== 'tools') look(n.c);
          if (n.items && n.k !== 'list') for (const i of n.items) { units += 1; look(i.c); }
        }
        end();
      };
      look(flat.parts.filter((p) => p.depth === 0).map((p) => p.n));
      bad.sort((a, b) => b.n - a.n);
      return { v: 1 - fault(bad.reduce((a, b) => a + b.n, 0), Math.max(units, 12)), misses: some(bad.map((b) => b.t)) };
    },
  },
  {
    id: 'native', weight: 2, name: 'The phone’s own parts',
    why: 'Charts may be pictures of the page; whole screens of words and buttons may not.',
    run: ({ seen, flat }) => {
      const shown = flat.parts.filter((p) => p.k === 'island' && p.n.live && p.n.said && p.n.ih > 420);
      const inside = shown.reduce((a, p) => a + tokens(p.n.said).length, 0);
      return { v: 1 - fault(inside, size(bag(seen.words.map((w) => w.t)))), misses: some(shown.map((p) => `a picture ${p.n.iw}×${p.n.ih}: ${p.n.said.slice(0, 60)}`)) };
    },
  },
  {
    id: 'drawn', weight: 2, name: 'Pictures and drawings show',
    why: 'Charts, photos and drawings on the page are on the phone.',
    run: ({ seen, flat, tree }) => {
      const raw = JSON.stringify(tree);
      const has = (m) => raw.includes(`"${m.key}"`) || flat.parts.some((p) => ['island', 'live'].includes(p.k) && (p.n.holds ?? []).includes(m.key));
      const want = seen.media;
      const srcs = (raw.match(/"src":"/g) ?? []).length;
      const lost = want.filter((m) => !has(m));
      const pictures = lost.filter((m) => m.tag === 'img').length;
      const spare = Math.max(0, srcs - want.filter((m) => m.tag === 'img' && has(m)).length);
      const n = lost.length - Math.min(pictures, spare);
      return { v: 1 - fault(n, want.length), misses: some(lost.map((m) => `${m.tag} ${m.w}×${m.h}`)) };
    },
  },
  {
    id: 'typed', weight: 1, name: 'Can be written in',
    why: 'What takes typing on the page takes typing on the phone.',
    run: ({ seen, tree }) => {
      const raw = JSON.stringify(tree);
      const lost = seen.editable.filter((k) => !raw.includes(`"${k}"`));
      return { v: share(seen.editable.length - lost.length, seen.editable.length), misses: some(lost) };
    },
  },
  {
    id: 'quick', weight: 1, name: 'Opens quickly',
    why: 'Reading the page takes under a tenth of a second.',
    run: ({ ms }) => ({ v: ms <= 100 ? 1 : ms >= 1000 ? 0 : 1 - (ms - 100) / 900, misses: ms > 100 ? [`${ms} ms`] : [] }),
  },
];

/** A page's marks: each rule's share, and one number out of 100. */
export const mark = ({ seen, tree, ms, old }) => {
  const flat = flatten(tree, old);
  // A page's own list of its parts is the app's Contents menu.
  const places = new Set((tree.contents ?? []).map((c) => clean(c.t).toLowerCase()));
  const bare = (t) => clean(t).toLowerCase().replace(/^[\d.]+\s*[·.:)–—-]?\s*/, '');
  const parts = new Set([...places].map(bare));
  if (places.size) seen = { ...seen, words: seen.words.filter((w) => !(w.jump && parts.has(bare(w.t)))) };
  const rules = {};
  let sum = 0;
  let of = 0;
  for (const r of RULES) {
    const got = r.run({ seen, tree, flat, ms });
    rules[r.id] = { v: Math.round(got.v * 1000) / 1000, misses: got.misses };
    sum += got.v * r.weight;
    of += r.weight;
  }
  return { score: rules.opens.v ? Math.round((sum / of) * 100) : 0, rules, face: flat.face.length, deep: flat.deep.length };
};
