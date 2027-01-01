// node ios/lab/look.mjs <dir of trees> [names…]   sketches trees as pictures
import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright } from './open.mjs';
import { sketch } from './draw.mjs';
const [dir, ...names] = process.argv.slice(2);
const { chromium } = await loadPlaywright();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 1.5 });
const list = names.length ? names : fs.readdirSync(dir).filter((f) => f.endsWith('.tree.json')).map((f) => f.slice(0, -10));
for (const n of list) {
  const page = await ctx.newPage();
  await page.setContent(sketch(JSON.parse(fs.readFileSync(path.join(dir, `${n}.tree.json`), 'utf8')), { old: process.env.OLD === '1' }));
  const h = Math.min(Number(process.env.TALL ?? 2000), await page.evaluate(() => document.body.scrollHeight));
  await page.screenshot({ path: path.join(dir, `${n}.app.png`), clip: { x: 0, y: 0, width: 402, height: Math.max(h, 500) } });
  await page.close();
}
await browser.close();
