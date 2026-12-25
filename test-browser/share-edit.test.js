// Changing what goes before it goes: things in the Share panel's preview are
// picked, taken out, kept alone, written again and asked about, undone, and
// what the link opens is the changed copy. The page it came from is never
// touched. (runtime/share-part.js, part-edit.js; server/part-ask.js.)

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { startDrive } from './harness.js';

const TRIP = `<!doctype html><html data-marble-id="h0"><head data-marble-id="h1"><title>Trip</title>
<style data-marble-id="hs">:root { --ink: #222222; } .days { width: min(640px, 100%); display: grid; gap: 10px; } .row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; } .card { border: 1px solid #dddddd; border-radius: 10px; padding: 12px; } .card h3 { margin: 0 0 4px; font-size: 15px; } .card p { margin: 0; }</style></head><body data-marble-id="h2">
<section class="days" data-marble-id="days"><h2 data-marble-id="dh">Lisbon trip</h2>
<div class="row" data-marble-id="row"><div class="card" data-marble-id="fri"><h3 data-marble-id="frih">Friday</h3><p data-marble-id="frip">Tram museum, then <b data-marble-id="frib">dinner</b> at eight</p></div>
<div class="card" data-marble-id="sat"><h3 data-marble-id="sath">Saturday</h3><p data-marble-id="satp">Door code 4417 for the flat</p></div>
<div class="card" data-marble-id="sun"><h3 data-marble-id="sunh">Sunday</h3><p data-marble-id="sunp">Fly home at noon</p></div></div>
<button id="pack" data-marble-id="pack">Packed <span id="n" data-marble-id="n">0</span></button>
<ul id="bags" data-marble-id="bags"></ul></section>
<script data-marble-id="own">const bags = ['Blue suitcase', 'Medicine for Ana', 'Camera'];
document.getElementById('bags').innerHTML = bags.map((b) => '<li>' + b + '</li>').join('');
document.getElementById('pack').addEventListener('click', () => { const n = document.getElementById('n'); n.textContent = Number(n.textContent) + 1; });</script>
</body></html>`;

const host = await startDrive({ documents: { trip: TRIP }, env: { MARBLE_PART_PICTURES: '0' } });
test.after(() => host.close());
let asked = [];
let answer = '';
host.drive.agents.side.run = async (request) => { asked.push(request); return typeof answer === 'function' ? answer(request) : { code: 0, stdout: answer, stderr: '' }; };

const panel = (page) => page.locator('marble-share-part');
const shown = (page) => page.locator('marble-share-part .stage iframe:not([data-coming])').contentFrame().frameLocator('main iframe').frameLocator('iframe');
const part = (page) => page.frameLocator('main iframe').frameLocator('iframe');
const press = (page, name) => panel(page).getByRole('button', { name, exact: true }).click();
const what = (page, words) => panel(page).locator('.what').getByText(words).waitFor();
/** The change is drawn, and may be sent. */
const settled = (page) => panel(page).locator('.copy:enabled').waitFor();

async function open(id = 'days', view = { width: 1000, height: 860 }) {
  asked = [];
  const { page, errors } = await host.newPage({ viewport: view });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host.base });
  await page.goto(`${host.base}/a/trip`);
  await page.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
  await page.evaluate((one) => window.marbleDriveParts.share([one]), id);
  await settled(page);
  return { page, errors };
}
async function sent(page) {
  await settled(page);
  await panel(page).getByRole('button', { name: 'Copy link' }).click();
  await panel(page).getByRole('button', { name: 'Link copied' }).waitFor();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const them = await host.newPage({ viewport: { width: 800, height: 700 } });
  await them.page.goto(link);
  await part(them.page).locator('h2').waitFor();
  return { ...them, link };
}

test('a thing is picked and taken out of what is sent, put back, and taken out again', async () => {
  const { page, errors } = await open();
  await press(page, 'Edit');
  await what(page, 'Click a thing');
  // The padding of a card is the card; the press does not reach the part.
  await shown(page).locator('[data-marble-id="pack"]').click();
  await what(page, 'Button “Packed 0”');
  await shown(page).locator('[data-marble-id="sat"]').click({ position: { x: 4, y: 4 } });
  await what(page, 'Group “Saturday”');
  await page.keyboard.press('Delete');
  await panel(page).getByText('Removed “Saturday”.').waitFor();
  await settled(page);
  assert.equal(await shown(page).locator('.card').count(), 2);
  await press(page, 'Undo');
  await what(page, 'Click a thing');
  await settled(page);
  assert.equal(await shown(page).locator('.card').count(), 3);
  await press(page, 'Redo');
  await settled(page);
  assert.equal(await shown(page).locator('.card').count(), 2);

  // Done: it runs again.
  await press(page, 'Done');
  await shown(page).getByText('Packed').click();
  await shown(page).getByText('Packed 1').waitFor();

  const them = await sent(page);
  assert.equal(await part(them.page).locator('.card').count(), 2);
  const source = await them.page.content();
  assert.doesNotMatch(source, /4417|Saturday/);
  // Nor is the way of picking things in it.
  assert.doesNotMatch(source, /marble-part-picks/);
  await part(them.page).getByText('Packed').click();
  await part(them.page).getByText('Packed 1').waitFor();
  assert.deepEqual([...errors, ...them.errors], []);
  assert.match(await fs.readFile(path.join(host.root, 'trip.mrbl'), 'utf8'), /Door code 4417/);

  // Another change is another link, and the first is offered to be turned off.
  await press(page, 'Edit');
  await shown(page).locator('[data-marble-id="sun"]').click({ position: { x: 4, y: 4 } });
  await press(page, 'Remove');
  await panel(page).getByText('The link you made before still opens the earlier version.').waitFor();
  await press(page, 'Turn it off');
  await panel(page).getByText('The earlier version is off.').waitFor();
  assert.equal((await them.page.goto(them.link)).status(), 404);
});

test('a drag picks everything it went over, Wider takes what holds a thing, and only what is picked can be kept', async () => {
  const { page } = await open();
  await press(page, 'Edit');
  const a = await shown(page).locator('[data-marble-id="frip"]').boundingBox();
  const b = await shown(page).locator('[data-marble-id="satp"]').boundingBox();
  await page.mouse.move(a.x + 20, a.y + 6);
  await page.mouse.down();
  await page.mouse.move(b.x + 30, b.y + 8, { steps: 6 });
  await page.mouse.up();
  await what(page, '2 things picked');
  // One more by hand, and one less.
  await shown(page).locator('[data-marble-id="sun"]').click({ position: { x: 4, y: 4 }, modifiers: ['Shift'] });
  await what(page, '3 things picked');
  await shown(page).locator('[data-marble-id="sun"]').click({ position: { x: 4, y: 4 }, modifiers: ['Shift'] });
  await what(page, '2 things picked');

  await shown(page).locator('[data-marble-id="frih"]').click();
  await what(page, 'Heading “Friday”');
  await press(page, 'Wider');
  await what(page, 'Group “Friday”');
  await press(page, 'Keep only this');
  await panel(page).getByText('Kept only “Friday”.').waitFor();
  await settled(page);
  assert.equal(await shown(page).locator('.card').count(), 1);
  assert.equal(await shown(page).locator('h2').count(), 0);
  // It is a card in the same grid, and still what is picked.
  await what(page, 'Group “Friday”');
  await page.waitForFunction(() => document.activeElement?.localName === 'marble-share-part');
  // Changes with no link are not dropped by one press.
  await press(page, 'Close');
  await panel(page).getByText('Close again to drop them.').waitFor();
  await press(page, 'Close');
  await panel(page).waitFor({ state: 'detached' });
});

test('words are typed over where they are, and not where a script writes them', async () => {
  const { page } = await open();
  await press(page, 'Edit');
  await shown(page).locator('[data-marble-id="frib"]').dblclick();
  await shown(page).locator('[data-marble-id="frip"][contenteditable]').waitFor();
  await page.keyboard.type('Museum until six');
  await page.keyboard.press('Enter');
  await panel(page).getByText('Words changed.').waitFor();
  await settled(page);
  assert.equal(await shown(page).locator('[data-marble-id="frip"]').textContent(), 'Museum until six');
  assert.equal(await shown(page).locator('[contenteditable]').count(), 0);
  await shown(page).getByText('Camera').dblclick();
  await panel(page).getByText('can’t be typed over').waitFor();
  const them = await sent(page);
  await part(them.page).getByText('Museum until six').waitFor();
});

test('a thing the script draws is hidden, the panel says it is still in there, and it goes for good without the script', async () => {
  const { page } = await open();
  await press(page, 'Edit');
  await shown(page).getByText('Medicine for Ana').click();
  await press(page, 'Remove');
  await panel(page).getByText('is still written in the script').waitFor();
  await settled(page);
  assert.equal(await shown(page).getByText('Medicine').isVisible(), false);
  assert.equal(await shown(page).getByText('Camera').isVisible(), true);
  await panel(page).getByLabel(/Include the script/).uncheck();
  await panel(page).getByText('is still written in the script').waitFor({ state: 'hidden' });
  const them = await sent(page);
  await part(them.page).getByText('Camera').waitFor();
  assert.doesNotMatch(await them.page.content(), /Medicine/);
});

test('a change is asked for in words, about what is picked, and can be undone', async () => {
  const { page } = await open();
  await press(page, 'Edit');
  await shown(page).locator('[data-marble-id="sat"]').click({ position: { x: 4, y: 4 } });
  answer = '=== replace satp\n<p data-marble-id="satp">Ask me for the <em>door code</em></p>\n=== style\n[data-marble-id="sat"] { background: rgb(240, 240, 200) !important; }\n=== say\nThe door code is gone from Saturday.';
  await panel(page).getByLabel('Ask for a change').fill('take the code out and tint it');
  await page.keyboard.press('Enter');
  await panel(page).getByText('The door code is gone from Saturday.').waitFor();
  await settled(page);
  assert.equal(await shown(page).locator('[data-marble-id="satp"]').textContent(), 'Ask me for the door code');
  assert.equal(await shown(page).locator('[data-marble-id="sat"]').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(240, 240, 200)');
  assert.match(asked[0].prompt, /data-marble-id="sat"/);
  assert.match(asked[0].prompt, /Picked:\n- the group with data-marble-id="sat", which reads "Saturday/);
  assert.match(asked[0].prompt, /take the code out and tint it$/);
  // It keeps its look, which was not in what was asked about.
  assert.equal(await shown(page).locator('[data-marble-id="sat"]').evaluate((el) => getComputedStyle(el).borderRadius), '10px');

  // The whole of it, its script too.
  await press(page, 'Done');
  answer = (request) => ({ code: 0, stderr: '', stdout: `=== script ${/BEGIN SCRIPT (\S+)/.exec(request.prompt)[1]}\ndocument.getElementById('bags').innerHTML = '<li>One bag</li>';\n=== say\nThe list is one bag now.` });
  await panel(page).getByLabel('Ask for a change').fill('just one bag');
  await press(page, 'Change it');
  await shown(page).getByText('One bag').waitFor();
  assert.match(asked[1].prompt, /Already done[\s\S]*take the code out/);
  await settled(page);
  const them = await sent(page);
  await part(them.page).getByText('One bag').waitFor();
  assert.doesNotMatch(await them.page.content(), /4417|Medicine/);
  await press(page, 'Edit');
  await press(page, 'Undo');
  await shown(page).getByText('Camera').waitFor();

  // Nothing done is said, and changes nothing.
  answer = '=== say\nThe price is not in this piece.';
  await settled(page);
  await panel(page).getByLabel('Ask for a change').fill('add the price');
  await page.keyboard.press('Enter');
  await panel(page).getByText('The price is not in this piece.').waitFor();
  // Stopped is stopped.
  answer = (request) => new Promise((done) => request.signal.addEventListener('abort', () => done({ aborted: true })));
  await page.keyboard.press('Enter');
  await panel(page).getByRole('button', { name: 'Stop' }).click();
  await panel(page).getByText('Stopped. Nothing was changed.').waitFor();
  await settled(page);
});

test('a whole answer from a chat is changed the same way', async () => {
  const { page } = await open('fri');
  await press(page, 'Close');
  await page.evaluate(() => window.marbleDriveParts.share({ kind: 'answer', title: 'Rain', scripts: [], html: '<h1>Rain until Saturday</h1><p class="say">Dry by the weekend.</p><div class="grid"><div class="card"><h3>Friday</h3><p>9 degrees</p></div><div class="card"><h3>At home</h3><p>12 Garden Street</p></div></div><button class="pill" id="unit">Warmer</button><script>document.getElementById("unit").addEventListener("click", (e) => { e.target.textContent = "Pressed"; });<\/script>' }));
  await settled(page);
  await press(page, 'Edit');
  await shown(page).getByText('12 Garden Street').click();
  await press(page, 'Wider');
  await what(page, 'Group “At home”');
  await press(page, 'Remove');
  await panel(page).getByText('Removed “At home”.').waitFor();
  await settled(page);
  await shown(page).getByText('Dry by the weekend.').dblclick();
  await shown(page).locator('p.say[contenteditable]').waitFor();
  await page.keyboard.type('Bring a coat.');
  await page.keyboard.press('Enter');
  await panel(page).getByText('Words changed.').waitFor();
  await settled(page);
  await panel(page).getByRole('button', { name: 'Copy link' }).click();
  await panel(page).getByRole('button', { name: 'Link copied' }).waitFor();
  const { page: them } = await host.newPage({ viewport: { width: 800, height: 700 } });
  await them.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await part(them).getByText('Bring a coat.').waitFor();
  await part(them).getByText('Warmer').click();
  await part(them).getByText('Pressed').waitFor();
  assert.doesNotMatch(await them.content(), /Garden Street|Dry by/);
});

test('keeping one thing keeps the unseen number its bars are drawn from', async () => {
  const { page } = await open('fri');
  await press(page, 'Close');
  await page.evaluate(() => window.marbleDriveParts.share({ kind: 'part', chat: true, title: 'Rain', scripts: [], scheme: 'light', html: '<section data-marble-part="rain" data-marble-id="r"><h2 data-marble-id="r1">Rain</h2><div data-marble-id="r2"><b data-marble-id="r3">Friday</b> <i data-marble-id="r4">9 mm</i></div><p data-marble-id="r5">Dry on Sunday.</p><output name="most" hidden data-marble-id="r6">12</output></section>' }));
  await settled(page);
  await press(page, 'Edit');
  await shown(page).getByText('Dry on Sunday.').click();
  await press(page, 'Keep only this');
  await panel(page).getByText('Kept only').waitFor();
  await settled(page);
  assert.equal(await shown(page).locator('h2').count(), 0);
  assert.equal(await shown(page).locator('output[name="most"]').count(), 1);
});

test('on a phone things are picked with a tap, and every control can be pressed', async () => {
  const phone = await host.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const { page } = phone;
  await page.goto(`${host.base}/a/trip`);
  await page.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
  await page.evaluate(() => window.marbleDriveParts.share(['days']));
  await settled(page);
  await panel(page).getByRole('button', { name: 'Edit', exact: true }).tap();
  await what(page, 'Tap a thing');
  await shown(page).locator('[data-marble-id="frih"]').tap();
  await what(page, 'Heading “Friday”');
  for (const box of await panel(page).locator('.tools button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().toJSON()))) {
    assert.ok(box.height >= 44, `${box.height}`);
    assert.ok(box.left >= 0 && box.right <= 390, JSON.stringify(box));
  }
  await panel(page).getByRole('button', { name: 'Remove', exact: true }).tap();
  await panel(page).getByText('Removed “Friday”.').waitFor();
  await settled(page);
  assert.equal(await shown(page).locator('[data-marble-id="frih"]').count(), 0);
});
