// node ios/lab/mark.mjs [--native file.js] [--out dir] [--drive dir] [--shots] files…
import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright, openPage, readTree, ENGINE, HERE, PHONE } from './open.mjs';
import { mark, RULES } from './rules.mjs';

const args = process.argv.slice(2);
const take = (name, d) => { const i = args.indexOf(name); if (i < 0) return d; return args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const nativeAt = take('--native', path.join(ENGINE, 'native.js'));
const out = take('--out', null);
const drive = take('--drive', null);
const jobs = Number(take('--jobs', 3));
const shots = flag('--shots');
const quiet = flag('--quiet');
const old = flag('--old');
// The lowest mark any page may get, for a run that should fail when one drops.
const least = Number(take('--least', 0));
const files = args.length ? args : fs.readdirSync(path.join(HERE, 'cases')).filter((f) => f.endsWith('.html')).map((f) => path.join(HERE, 'cases', f));
const native = fs.readFileSync(nativeAt, 'utf8');
const seenJs = fs.readFileSync(path.join(HERE, 'seen.js'), 'utf8');
const { chromium } = await loadPlaywright();
const browser = await chromium.launch();
if (out) fs.mkdirSync(out, { recursive: true });
const results = [];
const one = async (file) => {
  const name = path.basename(file).replace(/\.(html|mrbl)$/, '');
  let p;
  try {
    p = await openPage(browser, file, { native, drive });
    await p.page.addScriptTag({ content: seenJs });
    const { tree, ms } = await readTree(p.page);
    const seen = await p.page.evaluate(() => window.__labSeen());
    const r = { name, file, ms, title: tree.title, truncated: tree.truncated, first: tree.nodes[0]?.k, height: seen.height, over: seen.over, ...mark({ seen, tree, ms, old }) };
    results.push(r);
    if (out) {
      fs.writeFileSync(path.join(out, `${name}.tree.json`), JSON.stringify(tree));
      fs.writeFileSync(path.join(out, `${name}.seen.json`), JSON.stringify(seen));
      if (shots) await p.page.screenshot({ path: path.join(out, `${name}.web.png`), fullPage: false }).catch(() => {});
    }
  } catch (e) { results.push({ name, file, error: String(e.message).slice(0, 200) }); }
  await p?.close();
};
const queue = [...files];
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await one(queue.shift()); }));
await browser.close();
results.sort((a, b) => (a.score ?? -1) - (b.score ?? -1));
if (out) fs.writeFileSync(path.join(out, 'marks.json'), JSON.stringify(results, null, 1));
const ids = RULES.map((r) => r.id);
if (!quiet) {
  console.log(['score', ...ids.map((i) => i.slice(0, 7).padStart(7)), ' name'].join(' '));
  for (const r of results) console.log(r.error ? `ERR ${r.name} ${r.error}` : [String(r.score).padStart(5), ...ids.map((i) => String(Math.round(r.rules[i].v * 100)).padStart(7)), ` ${r.name}${r.truncated ? ' (cut short)' : ''} [${r.first}]`].join(' '));
  const ok = results.filter((r) => !r.error);
  const avg = (f) => Math.round(ok.reduce((a, r) => a + f(r), 0) / Math.max(1, ok.length));
  console.log([String(avg((r) => r.score)).padStart(5), ...ids.map((i) => String(avg((r) => r.rules[i].v * 100)).padStart(7)), ' all'].join(' '));
}
const low = results.filter((r) => r.error || r.score < least);
if (least && low.length) { console.error(`Under ${least}: ${low.map((r) => r.name).join(', ')}`); process.exit(1); }
