// One part, sent to someone with no Marble: taken off a page or out of a chat
// answer, looked at in the Share panel, opened from its link by a browser that
// has never been to the drive, worked, reloaded, saved as a file and worked
// there. (runtime/share-part.js, part-take.js, part-player.js;
// server/part-shares.js.)

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { enginePath } from '../server/engine.js';
import { build, composeScript } from '../server/gallery.js';
import { startDrive } from './harness.js';

const runtime = await fs.readFile(enginePath('lib/records/marble-records.js'), 'utf8');
const affordances = await composeScript(['editable', 'removable', 'sortable', 'add', 'state', 'history']);
await build('note', { name: 'x' }); // the starters are loaded once, before any clock runs

// A page of parts (0.4): a trip's costs, with something private beside it.
const TRIP = `<!doctype html><html data-marble-id="t0"><head data-marble-id="t1"><title>Trip</title>
<style data-marble-id="ts">:root { color-scheme: light dark; --paper: light-dark(#fffdf5, #101010); --ink: light-dark(#222222, #eeeeee); } body { background: var(--paper); color: var(--ink); } .costs { border: 1px solid #cccccc; border-radius: 12px; padding: 12px; width: 420px; } .costs b { color: rgb(10, 90, 60); }</style></head>
<body data-marble-id="t2"><h1 data-marble-id="th">Trip</h1><p data-marble-id="secret">Passport number 12345</p>
<section class="costs" data-marble-part="costs { nights: number; rate: money, currency USD; total: calc(nights * rate) }" data-nights="3" data-rate="80" data-marble-id="costs">
<h2 data-marble-id="ch">Hotel</h2><label data-marble-id="cl">Nights <input type="number" data-marble-field="nights" data-marble-id="ci"></label> <b data-marble-id="cb"><output data-marble-field="total" data-marble-id="co"></output></b></section>
<script data-marble-runtime="records@2" data-marble-id="rt">${runtime}</script></body></html>`;

// An ordinary page: affordances, a table, and a dial its own script turns.
const HOME = `<!doctype html><html data-marble-id="h0"><head data-marble-id="h1"><title>Home</title>
<style data-marble-id="hs">.list li { color: rgb(20, 40, 160); } td, th { padding: 4px 8px; }</style></head><body data-marble-id="h2">
<ul class="list" data-marble-sortable data-marble-id="list"><li data-marble-removable data-marble-id="l1"><span data-marble-editable="write" data-marble-id="l1s">Rent</span></li><li data-marble-removable data-marble-id="l2"><span data-marble-editable="write" data-marble-id="l2s">Water</span></li></ul>
<table data-marble-id="tb"><thead data-marble-id="tbh"><tr data-marble-id="tbr"><th data-marble-id="x1">Day</th><th data-marble-id="x2">High</th></tr></thead><tbody data-marble-id="tbb"><tr data-marble-id="fri"><td data-marble-id="x3">Fri</td><td data-marble-id="x4">9</td></tr><tr data-marble-id="sat"><td data-marble-id="x5">Sat</td><td data-marble-id="x6">12</td></tr></tbody></table>
<div class="dial" data-marble-id="dial"><button id="up" data-marble-id="up">Warmer</button> <span id="temp" data-marble-id="temp">20</span></div>
<script data-marble-id="aff">${affordances}</script>
<script data-marble-id="own">document.getElementById('up').addEventListener('click', () => { const t = document.getElementById('temp'); t.textContent = Number(t.textContent) + 1; });</script>
<script data-marble-id="other">window.unrelated = 'the alarm code is 9921';</script>
</body></html>`;

// Scripts written for a whole page: one that stops at something left behind, one
// that is lost without it, and a tab view whose hidden half is nobody's business.
const BOARD = `<!doctype html><html data-marble-id="g0"><head data-marble-id="g1"><title>Board</title><style data-marble-id="gs">.sheet .note { display: none; } .sheet .note.marble-on { display: grid; }</style></head><body data-marble-id="g2">
<div id="bar" data-marble-id="bar"><button id="reset" data-marble-id="rs">Reset</button></div>
<div class="count" data-marble-id="count" style="position:absolute;left:900px;top:4000px;width:200px"><button id="more" data-marble-id="more">More</button> <span id="n" data-marble-id="n">1</span></div>
<div class="sheet" data-marble-id="sheet"><section class="note" id="one" data-marble-id="one">Shown words of the first note</section><section class="note" id="two" data-marble-id="two">Hidden words of the second</section></div>
<script data-marble-id="k1">document.getElementById('reset').addEventListener('click', () => {}); document.getElementById('more').addEventListener('click', () => { document.getElementById('n').textContent = '2'; });</script>
<script data-marble-id="k2">{ const bar = document.getElementById('bar').getBoundingClientRect(); if (!bar.width) throw new Error('no page'); document.getElementById('one').classList.add('marble-on'); }</script>
</body></html>`;

const WEATHER = `\`\`\`marble-visual page
<h1>Rain in Lisbon until Saturday</h1>
<p class="say">Highs near ten degrees, and dry by the weekend.</p>
<div class="grid"><div class="card" id="fri"><h3>Friday</h3><p><span id="deg">9</span> degrees</p><button class="pill" id="unit">Show Fahrenheit</button></div><div class="card"><h3>Saturday</h3><p>12 degrees, clear</p></div></div>
<div class="items"><div class="item"><h3>Umbrella shop</h3><p>Open until <b>nine</b> tonight.</p><nav class="out" data-q="Umbrella shop"></nav></div><div class="item"><h3>Tram museum</h3><p>Indoors all day.</p><nav class="out" data-q="Tram museum"></nav></div></div>
<div class="ask"><p>Look at next week too?</p><button data-answer="Yes">Yes</button></div>
<script>document.getElementById('unit').addEventListener('click', () => { document.getElementById('deg').textContent = '48'; });<\/script>
\`\`\``;

const host = await startDrive({ scripts: { weather: [{ say: WEATHER }] }, documents: { trip: TRIP, home: HOME, board: BOARD }, env: { MARBLE_PART_PICTURES: '0' } });
test.after(() => host.close());

const panel = (page) => page.locator('marble-share-part');
/** The part, inside the player's frame and the seal's. */
const part = (page) => page.frameLocator('main iframe').frameLocator('iframe');
const preview = (page) => page.locator('marble-share-part .stage iframe').contentFrame().frameLocator('main iframe').frameLocator('iframe');

async function open(name) {
  const { page, errors } = await host.newPage({ viewport: { width: 1000, height: 800 } });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host.base });
  await page.goto(`${host.base}/a/${name}`);
  await page.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
  return { page, errors };
}
async function copyLink(page) {
  await panel(page).getByRole('button', { name: 'Copy link' }).click();
  await panel(page).getByRole('button', { name: 'Link copied' }).waitFor();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(link, /\/p\/[A-Za-z0-9_-]{38}$/);
  return link;
}
/** Somebody else: a browser with no cookie of the drive's. */
async function guest(link) {
  const { page, errors } = await host.newPage({ viewport: { width: 390, height: 700 } });
  const asked = [];
  page.on('request', (r) => { if (/^https?:/.test(r.url())) asked.push(r.url()); });
  await page.goto(link);
  return { page, errors, asked };
}

test('a part selected on a page of parts is shared, and works for someone with no Marble', async () => {
  const { page, errors } = await open('trip');
  await page.locator('[data-marble-id="ch"]').click({ modifiers: ['Alt'] });
  await page.locator('[data-marble-id="ch"]').click({ modifiers: ['Alt'] });
  await page.locator('marble-part-bar').getByRole('button', { name: 'Share' }).click();
  assert.equal(await panel(page).locator('.title').inputValue(), 'Hotel');
  await preview(page).locator('output').getByText('$240').waitFor();
  const link = await copyLink(page);
  assert.deepEqual(errors, []);

  const them = await guest(link);
  const total = part(them.page).locator('output');
  await total.getByText('$240').waitFor();
  assert.equal(await part(them.page).locator('b').evaluate((el) => getComputedStyle(el).color), 'rgb(10, 90, 60)');
  await part(them.page).locator('input').fill('5');
  await part(them.page).locator('input').press('Tab');
  await total.getByText('$400').waitFor();
  // Only the one page was asked for, and nothing else of the trip is in it.
  assert.deepEqual(them.asked, [link]);
  assert.doesNotMatch(await them.page.content(), /Passport/);

  // Theirs, kept in their browser, and put back when they ask.
  await them.page.getByRole('button', { name: 'Start over' }).waitFor();
  await them.page.reload();
  await total.getByText('$400').waitFor();
  await them.page.getByRole('button', { name: 'Start over' }).click();
  await total.getByText('$240').waitFor();
  // The owner's page never heard.
  assert.match(await fs.readFile(path.join(host.root, 'trip.mrbl'), 'utf8'), /data-nights="3"/);
  assert.deepEqual(them.errors, []);

  // It is in the page's Share menu afterwards, to turn off there.
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await page.locator('[data-marble-id="th"]').click();
  await page.keyboard.press('Control+\\');
  await page.locator('marble-shell [data-act="share"]').click();
  const row = page.locator('marble-shell .sharing .sent li');
  await row.getByText('Hotel').waitFor();
  await row.getByRole('button', { name: /^Turn off/ }).click();
  await row.getByRole('button', { name: /^Turn off/ }).click();
  await row.waitFor({ state: 'detached' });
  const gone = await them.page.goto(link);
  assert.equal(gone.status(), 404);
});

test('a part of an ordinary page keeps its affordances and undo, and saves as a file that works on its own', async () => {
  const { page } = await open('home');
  await page.evaluate(() => window.marbleDriveParts.share(['list']));
  await preview(page).locator('li').first().waitFor();
  const link = await copyLink(page);
  const them = await guest(link);
  const li = part(them.page).locator('li span');
  await li.first().click();
  await them.page.keyboard.press('End');
  await them.page.keyboard.type(' and gas');
  await them.page.getByRole('button', { name: 'Start over' }).waitFor();
  assert.equal(await li.first().textContent(), 'Rent and gas');

  const saving = them.page.waitForEvent('download');
  await them.page.getByRole('button', { name: 'Save a copy' }).click();
  const file = path.join(os.tmpdir(), `part-${process.pid}.html`);
  await (await saving).saveAs(file);
  const alone = await guest(pathToFileURL(file).href);
  await part(alone.page).getByText('Rent and gas').waitFor();
  assert.deepEqual(alone.asked, []);
  await part(alone.page).locator('li span').nth(1).click();
  await alone.page.keyboard.press('End');
  await alone.page.keyboard.type('!');
  assert.equal(await part(alone.page).locator('li span').nth(1).textContent(), 'Water!');
  await alone.page.keyboard.press('Control+z');
  await part(alone.page).getByText('Water', { exact: true }).waitFor();
  assert.deepEqual([...them.errors, ...alone.errors], []);
  await fs.rm(file, { force: true });
});

test('a row brings its table’s head and leaves the other rows; a part worked by the page’s script brings that script and no other', async () => {
  const { page } = await open('home');
  await page.evaluate(() => window.marbleDriveParts.share(['fri']));
  await preview(page).getByText('Fri').waitFor();
  assert.deepEqual(await preview(page).locator('tr').allTextContents(), ['DayHigh', 'Fri9']);
  await panel(page).getByRole('button', { name: 'Close' }).click();

  await page.evaluate(() => window.marbleDriveParts.share(['dial']));
  await preview(page).getByText('Warmer').click();
  await preview(page).getByText('21').waitFor();
  const link = await copyLink(page);
  const them = await guest(link);
  await part(them.page).getByText('Warmer').click();
  await part(them.page).getByText('21').waitFor();
  assert.doesNotMatch(await them.page.content(), /alarm code/);
  // Left behind when asked, and then it is another link.
  await panel(page).getByLabel(/Include the script that runs it/).uncheck();
  await panel(page).getByRole('button', { name: 'Copy link' }).and(page.locator(':enabled')).waitFor();
  await preview(page).getByText('Warmer').click();
  await page.waitForTimeout(200);
  assert.equal(await preview(page).locator('#temp').textContent(), '20');
});

test('a part goes in the way that works: with its script helped past what is missing, or as it looks', async () => {
  const { page } = await open('board');
  await page.evaluate(() => window.marbleDriveParts.share(['count']));
  await panel(page).locator('.copy:enabled').waitFor();
  assert.equal(await panel(page).getByLabel(/Include the script/).isChecked(), true);
  await preview(page).getByText('More').click();
  await preview(page).getByText('2', { exact: true }).waitFor();
  // It was far down a board; here it starts at the top.
  assert.ok((await preview(page).locator('.marble-fit').boundingBox()).height < 120);
  await panel(page).getByRole('button', { name: 'Close' }).click();

  await page.evaluate(() => window.marbleDriveParts.share(['sheet']));
  await panel(page).getByText('this goes as it looks now').waitFor();
  await panel(page).locator('.copy:enabled').waitFor();
  assert.equal(await preview(page).getByText('Shown words').isVisible(), true);
  const them = await guest(await copyLink(page));
  await part(them.page).getByText('Shown words').waitFor();
  assert.doesNotMatch(await them.page.content(), /Hidden words/);
});

test('a piece of a chat answer is selected and shared, and so is the whole answer', async () => {
  const { page, errors } = await open('home');
  await page.waitForFunction(() => Boolean(window.marble?.agent && customElements.get('marble-conversation')));
  await page.evaluate(() => {
    const el = document.createElement('marble-conversation');
    el.setAttribute('data-marble-transient', '');
    el.style.cssText = 'position:fixed;right:0;top:0;width:760px;height:100vh;';
    document.body.append(el);
  });
  const view = page.locator('body > marble-conversation');
  await view.locator('.editor').fill('script:weather');
  await view.locator('.editor').press('Enter');
  await view.locator('.turn-footer[data-status="completed"]').waitFor();
  const answer = page.frameLocator('body > marble-conversation .visual:not([data-arriving]) iframe.visual-frame').frameLocator('iframe');
  await answer.locator('#fri').waitFor();
  await view.locator('.visual-frame').last().hover();
  await page.waitForTimeout(400);
  const box = await answer.locator('#fri').boundingBox();
  await page.keyboard.down('Alt');
  await page.mouse.click(box.x + box.width - 6, box.y + 6);
  await page.keyboard.up('Alt');
  await page.locator('marble-part-bar').getByRole('button', { name: 'Share' }).click();
  await preview(page).getByText('Friday').waitFor();
  assert.equal(await panel(page).locator('.title').inputValue(), 'Friday');
  assert.equal(await preview(page).getByText('Saturday').count(), 0);
  const link = await copyLink(page);
  const them = await guest(link);
  await part(them.page).getByText('Show Fahrenheit').click();
  await part(them.page).getByText('48').waitFor();
  await panel(page).getByRole('button', { name: 'Close' }).click();

  // A drag from the words of one card to the words of the next takes both, with
  // the links the page draws in them; and one of those links can be taken alone.
  const one = await answer.locator('.item p').first().boundingBox();
  const two = await answer.locator('.item p').last().boundingBox();
  await page.mouse.move(one.x + 40, one.y + 8);
  await page.mouse.down();
  await page.mouse.move(two.x + 50, two.y + 8, { steps: 10 });
  await page.mouse.up();
  await page.locator('marble-part-bar').getByRole('button', { name: 'Share' }).click();
  await preview(page).getByText('Tram museum').waitFor();
  assert.equal(await preview(page).locator('.item').count(), 2);
  assert.equal(await preview(page).getByRole('link', { name: 'Photos' }).count(), 2);
  await panel(page).getByRole('button', { name: 'Close' }).click();
  const chip = await answer.getByRole('link', { name: 'Search' }).first().boundingBox();
  await page.keyboard.down('Alt');
  await page.mouse.click(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await page.keyboard.up('Alt');
  await page.locator('marble-part-bar').getByRole('button', { name: 'Share' }).click();
  await preview(page).getByText('Search').waitFor();
  assert.equal(await preview(page).getByText('Umbrella shop').count(), 0);
  await panel(page).getByRole('button', { name: 'Close' }).click();

  // The words are still what ⌘C copies.
  const p = await answer.locator('.say').boundingBox();
  await page.mouse.move(p.x + 2, p.y + 6);
  await page.mouse.down();
  await page.mouse.move(p.x + 90, p.y + 6, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Control+c');
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^Highs near/);

  await view.locator('.visual').last().hover();
  await view.locator('.visual-under .visual-act').click();
  await preview(page).getByText('Saturday', { exact: true }).waitFor();
  assert.equal(await panel(page).locator('.title').inputValue(), 'Rain in Lisbon until Saturday');
  const whole = await guest(await copyLink(page));
  await part(whole.page).getByText('Show Fahrenheit').click();
  await part(whole.page).getByText('48').waitFor();
  // A question for the owner's agent is not put to somebody else.
  assert.equal(await part(whole.page).getByText('Look at next week too?').isVisible(), false);
  assert.deepEqual([...errors, ...them.errors, ...whole.errors], []);
});
