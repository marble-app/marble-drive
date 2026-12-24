// An answer lies on the chat's own background, in light and in dark and when
// one becomes the other while it is on screen, and the composer floats over it
// without cutting a box out of it. Read off the pixels: every part of this has
// been right in the styles and wrong on the screen.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChat } from '../server/seed.js';
import { GARDEN, startDrive } from './harness.js';

const LONG = 'Between waterings, move the pot out of the full sun and turn it a little, trimming any leaf that browns. '.repeat(3);
// One part round the whole page, with its note, a table and words that depend
// on a value; and styles that try to bring a background of their own.
const ANSWER = `\`\`\`marble-visual page
<style>html { background: #000; color-scheme: dark; } body { background: rgb(200, 0, 0); }</style>
<div data-marble-part="fern" data-stage="new">
<script type="application/json" data-marble-schema>{"fields":{"stage":{"type":"choice","options":[{"value":"new","label":"new"},{"value":"later","label":"later"}]}}}</script>
<p>Soak for <output id="mins" data-marble-calc="5 * 3"></output> minutes.</p>
<p class="say"><span id="now" data-when="stage=new">Keep it in the shade for now.</span><span id="then" data-when="stage=later">Start giving it morning sun.</span></p>
<table id="table"><tr><td>Water</td><td>Every two days</td></tr></table>
<aside class="note" id="note"><b>Where this comes from</b> <a href="https://example.com/">A source</a></aside>
<p>${LONG}</p>
<p id="mark" style="height: 40px; background: var(--paper)"></p>
${`<p>${LONG}</p>`.repeat(8)}
</div>
\`\`\``;
const WIDE = `\`\`\`marble-visual page
<p class="say" id="say">Three ways to get there.</p>
<table id="table">${'<tr>' + '<td>Half an hour by the coast road</td>'.repeat(5) + '</tr>'}</table>
<aside class="note" id="note">When the bridge is open</aside>
<p>${LONG}</p>
\`\`\``;
const CARD = 'Two ways.\n\n```marble-visual Two\n<p id="mark" style="height: 40px"></p>\n```\n\n' + LONG.repeat(12);

const host = await startDrive({
  scripts: {
    answer: [{ say: ANSWER }],
    arriving: [{ stream: ANSWER.match(/[\s\S]{1,120}/g), every: 60, say: ANSWER }],
    card: [{ say: CARD }],
    wide: [{ say: WIDE }],
  },
  documents: { Chat: await buildChat(), garden: GARDEN },
});
test.after(() => host.close());

const other = { light: 'dark', dark: 'light' };

/** The colour on screen at a point of the window. */
const pixel = async (page, x, y) => {
  const shot = (await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, animations: 'disabled' })).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',');
  }, shot);
};
const settled = async (read, want) => {
  const until = Date.now() + 4000;
  let got = await read();
  while (got !== want && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 60));
    got = await read();
  }
  return got;
};

const openChat = async (colorScheme, script = 'answer', width = 1440) => {
  await host.reset();
  const { page, errors } = await host.newPage({ viewport: { width, height: 800 }, colorScheme });
  await page.goto(`${host.base}/a/Chat`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && window.marbleAgentUI));
  await page.locator('.field textarea').fill(`script:${script}`);
  await page.locator('.field textarea').press('Enter');
  return { page, errors };
};
const FRAME = '.reply figure.visual[data-page]:not([data-arriving], [data-taking])';
const drawn = async (page) => {
  await page.locator(`${FRAME} iframe`).waitFor();
  await page.frameLocator(`${FRAME} iframe`).frameLocator('iframe').locator('#note').waitFor();
  await page.waitForTimeout(600);
};

for (const start of ['light', 'dark']) {
  test(`an answer opened in ${start} is on the room's own background, and stays on it when the mode changes`, async () => {
    const { page } = await openChat(start);
    await drawn(page);
    const mark = page.frameLocator(`${FRAME} iframe`).frameLocator('iframe').locator('#mark');
    await mark.scrollIntoViewIfNeeded();
    for (const mode of [start, other[start], start]) {
      await page.emulateMedia({ colorScheme: mode });
      const room = await page.locator('main.room').evaluate((el) => getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0, 3).join(','));
      const box = await mark.boundingBox();
      // Painted in --paper, and just under it where nothing is painted at all.
      assert.equal(await settled(() => pixel(page, box.x + 5, box.y + 20), room), room, `${mode}: --paper is the room`);
      assert.equal(await settled(() => pixel(page, box.x + 5, box.y + 42), room), room, `${mode}: nothing is painted behind the page`);
      const ink = await mark.evaluate((el) => getComputedStyle(el).color.match(/\d+/g).slice(0, 3).map(Number));
      assert.equal(ink[0] > 128, mode === 'dark', `${mode}: the words follow`);
    }
    await page.context().close();
  });
}

test('a note in the part that wraps the page sits in the margin, clear of the table and the words', async () => {
  const { page } = await openChat('light');
  await drawn(page);
  const at = await page.frameLocator(`${FRAME} iframe`).frameLocator('iframe').locator('#note').evaluate((note) => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; };
    return { note: box(note), table: box(document.getElementById('table')), wide: innerWidth };
  });
  assert.ok(at.note.left >= at.table.right + 12, `note ${at.note.left} against table ${at.table.right}`);
  assert.ok(at.note.right <= at.wide, 'and inside the frame');
  await page.context().close();
});

test('a wide table runs out past the column, and the words stay in it', async () => {
  const { page } = await openChat('light', 'wide');
  await drawn(page);
  const frame = await page.locator(`${FRAME} iframe`).boundingBox();
  const field = await page.locator('.dock .field').boundingBox();
  const at = await page.frameLocator(`${FRAME} iframe`).frameLocator('iframe').locator('#say').evaluate((say) => ({
    say: say.getBoundingClientRect().left,
    table: document.getElementById('table').getBoundingClientRect().width,
  }));
  assert.ok(at.table > field.width + 40, `the table is ${at.table} wide`);
  assert.ok(Math.abs(frame.x + at.say - field.x) <= 4, `the words start at ${frame.x + at.say}, the column at ${field.x}`);
  await page.context().close();
});

test('while an answer arrives only the words that hold are shown', async () => {
  const { page } = await openChat('dark', 'arriving');
  const early = page.frameLocator('.reply figure.visual[data-arriving] iframe').frameLocator('iframe');
  await early.locator('#note').waitFor({ timeout: 8000 });
  assert.equal(await early.locator('#now').isVisible(), true);
  assert.equal(await early.locator('#then').isVisible(), false);
  assert.equal(await settled(async () => (await early.locator('#mins').textContent()).trim(), '15'), '15', 'and its values are filled in');
  await page.context().close();
});

test('the composer floats: glass over the answer, a fade as wide as the room, and nothing beside it takes a press', async () => {
  const { page } = await openChat('dark');
  await drawn(page);
  await page.locator('.log').evaluate((log) => { log.scrollTop = 300; });
  const at = await page.evaluate(() => {
    const log = document.querySelector('.log');
    const field = document.querySelector('.dock .field').getBoundingClientRect();
    const beside = document.elementFromPoint(field.right + 60, field.top + 12);
    return {
      fade: parseFloat(getComputedStyle(document.querySelector('.dock'), '::before').width),
      room: log.clientWidth,
      sideways: log.scrollWidth - log.clientWidth,
      glass: getComputedStyle(document.querySelector('.dock .field')).backdropFilter,
      beside: Boolean(beside?.closest('.dock')),
      field: Math.round(field.width),
      column: Math.round(document.querySelector('.thread').clientWidth - 48),
    };
  });
  assert.equal(at.fade, at.room, 'no edge of the fade falls inside the room');
  assert.equal(at.sideways, 0);
  assert.match(at.glass, /blur/);
  assert.equal(at.beside, false, 'what is beside the field can still be pressed');
  assert.equal(at.field, at.column, 'the field is as wide as the column');
  await page.context().close();
});

test('in a pane the log runs on behind the composer, and its last line still clears it', async () => {
  await host.reset();
  const { page } = await host.newPage({ viewport: { width: 900, height: 620 }, colorScheme: 'dark' });
  await page.goto(`${host.base}/a/garden`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && window.marbleAgentUI));
  await page.evaluate(() => {
    const view = document.createElement('marble-conversation');
    view.id = 'probe';
    view.dataset.chrome = 'pane';
    view.style.cssText = 'position:fixed;inset:0;z-index:9';
    document.body.append(view);
  });
  const view = page.locator('#probe');
  await view.locator('.editor').fill('script:card');
  await view.locator('.editor').press('Enter');
  await view.locator('.turn-footer[data-status="completed"]').waitFor();
  await page.waitForTimeout(500);
  const read = () => view.evaluate((el) => {
    const $ = (q) => el.shadowRoot.querySelector(q).getBoundingClientRect();
    const log = el.shadowRoot.querySelector('.log');
    return {
      log: Math.round($('.log').bottom),
      composer: Math.round($('.composer').bottom),
      last: log.lastElementChild.getBoundingClientRect().bottom,
      top: $('.composer').top,
      left: log.scrollHeight - log.scrollTop - log.clientHeight,
    };
  });
  const at = await read();
  assert.equal(at.log, at.composer, 'the log ends where the pane does');
  assert.ok(at.left < 2, 'a finished reply is read at its end');
  assert.ok(at.last <= at.top + 1, `the last line ends at ${at.last}, the composer starts at ${at.top}`);
  // The field growing keeps the end in view.
  await view.locator('.editor').fill('one\ntwo\nthree\nfour\nfive');
  await page.waitForTimeout(200);
  const grown = await read();
  assert.ok(grown.top < at.top - 20);
  assert.ok(grown.last <= grown.top + 1, 'and still clears it when the field grows');
  await page.context().close();
});
