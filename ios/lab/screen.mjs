// Marks what the iPhone really drew. tools/lab.sh photographs every case in
// the Simulator and reads the words back off the pictures; this holds those
// words against what the page shows (seen.js) and what the translator said
// would be in sight (flat.mjs).
//   node ios/lab/screen.mjs <folder from lab.sh> <folder from mark.mjs --out>
import fs from 'node:fs';
import path from 'node:path';
import { flatten, clean } from './flat.mjs';

const [shots, marks] = process.argv.slice(2);
const words = JSON.parse(fs.readFileSync(path.join(shots, 'words.json'), 'utf8'));
const done = JSON.parse(fs.readFileSync(path.join(shots, 'done.json'), 'utf8'));
const tokens = (t) => clean(t).toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}]+/gu) ?? [];
const near = (a, b) => { // one letter misread is still the word
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false;
  let i = 0; let j = 0; let off = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i += 1; j += 1; continue; } off += 1; if (off > 1) return false; if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; } }
  return off + (a.length - i) + (b.length - j) <= 1;
};
const out = [];
for (const d of done) {
  const pic = words[`${d.name}.app.${d.scheme}`];
  const at = path.join(marks, `${d.name}.tree.json`);
  if (!pic || !fs.existsSync(at)) { out.push({ ...d, v: 0, lost: [d.error ?? 'no picture'] }); continue; }
  const read = pic.lines.flatMap((l) => tokens(l.t));
  const all = new Set(read);
  const has = (w) => all.has(w) || read.some((r) => near(w, r));
  const flat = flatten(JSON.parse(fs.readFileSync(at, 'utf8')));
  let want = 0; let hit = 0; const lost = [];
  // Held against what the page itself shows, not what the translator kept:
  // words it left out are as missing as words the screen cut.
  let shown = JSON.parse(fs.readFileSync(path.join(marks, `${d.name}.seen.json`), 'utf8')).words;
  // A very long page is photographed down to a point. What comes after the
  // last whole line found in the picture was not in it to be read.
  if (d.drawn && d.height - d.drawn > 40) shown = shown.slice(0, 1 + shown.findLastIndex((f) => { const ts = tokens(f.t).filter((w) => w.length > 3); return ts.length > 3 && ts.every(has); }));
  // A board is one column at a time on a phone. The ones a swipe away are
  // drawn, but a picture of the screen can't hold them.
  const swiped = new Set();
  for (const p of flat.parts) if (p.k === 'board') for (const col of (p.n.items ?? []).slice(1)) for (const t of flatten({ nodes: [{ k: 'cards', items: [col] }, ...(col.c ?? [])] }).face) tokens(t.t).forEach((w) => swiped.add(w));
  for (const f of shown) {
    if (swiped.size && tokens(f.t).every((w) => swiped.has(w))) continue;
    const ts = tokens(f.t).filter((w) => w.length > 1);
    const got = ts.filter(has).length;
    want += ts.length; hit += got;
    if (ts.length && got / ts.length < 0.5) lost.push(f.t.slice(0, 70));
  }
  // Words the screen ended early: an ellipsis the page doesn't have, or a word
  // broken with a hyphen because its column was too thin for it.
  const page = clean(flat.face.map((f) => f.t).join(' ')).toLowerCase();
  const dots = pic.lines.filter((l) => (/\p{L}.*(…|\.\.\.?)$/u.test(l.t) && !page.includes(l.t.toLowerCase())) || (/\p{L}-$/u.test(l.t) && !page.includes(l.t.toLowerCase().split(/\s/).at(-1)))).map((l) => l.t.slice(0, 70));
  out.push({ name: d.name, scheme: d.scheme, v: (want ? hit / want : 1) * (1 - Math.min(0.3, (3 * dots.length) / Math.max(12, pic.lines.length))), lost: [...new Set(lost)], cut: dots, height: d.height, wide: d.wide, read: d.read, draw: d.draw });
}
out.sort((a, b) => a.v - b.v);
for (const r of out) console.log(`${String(Math.round(r.v * 100)).padStart(4)}  ${r.name} ${r.scheme}${r.wide ? `  ${r.wide} pt too wide` : ''}${r.cut?.length ? `  cut: ${r.cut.slice(0, 4).join(' | ')}` : ''}${r.lost.length ? `  not seen: ${r.lost.slice(0, 6).join(' | ')}` : ''}`);
console.log(`${String(Math.round(100 * out.reduce((a, r) => a + r.v, 0) / out.length)).padStart(4)}  all`);
fs.writeFileSync(path.join(shots, 'screen.json'), JSON.stringify(out, null, 1));
