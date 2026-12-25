// An answer drawn in a chat fits the room it is given, not the window; and a
// piece taken out of one still looks and works like itself.

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { chromium } from 'playwright';

import { innerDocument, pageInner } from '../runtime/chat-visual.js';
import { partInner, readSpec } from '../runtime/part-player.js';
import { enginePath } from '../server/engine.js';

const TOKENS = { ink: '#111111', muted: '#5a5a5a', line: '#e6e2d8', paper: '#fafaf7', card: '#ffffff', accent: '#9bb6cf', 'accent-ink': '#738698' };
let browser, records, parts, carrier, kit, take;
before(async () => {
  [records, parts, carrier, kit, take] = await Promise.all([
    fs.readFile(enginePath('lib/records/marble-records.js'), 'utf8'), fs.readFile(enginePath('lib/records/marble-parts.js'), 'utf8'), fs.readFile(enginePath('lib/carrier.js'), 'utf8').catch(() => ''),
    fs.readFile(new URL('../runtime/page-kit.js', import.meta.url), 'utf8'), fs.readFile(new URL('../runtime/part-take.js', import.meta.url), 'utf8'),
  ]);
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); });

async function open(html, width) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await page.route('http://answer.test/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('http://answer.test/');
  await page.waitForTimeout(300);
  return page;
}

const PAGE = `<div data-marble-part="beds" data-width="4">
<script type="application/json" data-marble-schema>{"fields":{"width":{"type":"number","min":1,"max":9}}}</script>
<p class="say">Two beds this wide use most of the plot, and leave a path you can get a barrow down.</p>
<h1><output name="area" data-marble-calc="width * 12"></output> square feet each</h1>
<p>Make them <input class="token" type="number" data-marble-bind="width" aria-label="Width in feet"> feet wide.</p>
<aside class="note"><b>Paths</b> Two feet is enough for a barrow.</aside>
<section><h2>Against what you grow now</h2>
<div class="bars" style="--max: 80"><div><span>New bed</span><i class="on" style="--v: var(--area)"></i><b>new</b></div><div><span>Old bed</span><i style="--v: 30"></i><b>old</b></div></div></section>
<p id="picks"><button data-answer="Dig the first bed">Dig now</button></p>
<div class="ask"><p>What is the soil like?</p><button data-answer="It is heavy clay">Heavy clay</button></div>
</div>`;
const answer = (width) => open(pageInner({ source: PAGE, records, kit, tokens: TOKENS }), width);

test('an answer keeps no empty margin, at any width', async () => {
  for (const width of [1000, 820, 480, 300]) {
    const page = await answer(width);
    const got = await page.evaluate(() => { const f = document.querySelector('.marble-fit').getBoundingClientRect(), bars = document.querySelector('.bars').getBoundingClientRect(), note = document.querySelector('aside.note').getBoundingClientRect();
      return { left: Math.round(f.right - bars.right), past: document.documentElement.scrollWidth - innerWidth, inside: note.right <= f.right + 1 }; });
    assert.ok(got.left < 24, `the chart uses the room there is at ${width} (${got.left}px left)`);
    assert.ok(got.past <= 0, `nothing runs past ${width}`);
    assert.ok(got.inside);
    await page.context().close();
  }
});

async function piece(page, sel) {
  await page.addScriptTag({ content: parts });
  await page.addScriptTag({ content: take });
  const spec = readSpec(await page.evaluate((s) => window.marbleTakePart([document.querySelector(s)], { code: true, chat: true }), sel));
  return open(partInner(spec, { carrier, records, kit }).replace('MARBLE-PART-GOES-HERE', () => spec.html), 420);
}

test('a chart taken without its headline is still drawn to scale', async () => {
  const page = await piece(await answer(820), 'section');
  const [on, old, room] = await page.evaluate(() => { const i = [...document.querySelectorAll('.bars i')].map((e) => e.getBoundingClientRect().width); const c = document.querySelector('.bars').getBoundingClientRect().width; return [...i, c]; });
  assert.ok(Math.abs(on / old - 48 / 30) < .05, `${on} against ${old} in ${room}`);
});

test('a question taken out of a chat copies its answer', async () => {
  const page = await piece(await answer(820), '#picks');
  await page.getByRole('button', { name: 'Dig now' }).click();
  await page.locator('[data-answer]', { hasText: 'Copied' }).waitFor();
});

test('a list its own script draws keeps its look when it is drawn again', async () => {
  const card = await open(innerDocument({ source: `<style>.seed { display: flex; height: 22px; }</style><div id="seeds"></div>
    <script>document.getElementById('seeds').innerHTML = ['Beans', 'Leeks'].map((s) => '<div class="seed"><span>' + s + '</span></div>').join('');</script>`, tokens: TOKENS }), 600);
  const page = await piece(card, '#seeds');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.seed')].map((e) => [getComputedStyle(e).display, e.offsetHeight])), [['flex', 22], ['flex', 22]]);
});
