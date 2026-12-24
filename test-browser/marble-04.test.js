// Marble 0.4's own starters as documents in the Drive. Each is a page whose
// parts declare themselves, with Marble's runtime inside, and each has to do
// in the Drive what it does on Marble's own host: file an everyday edit, keep
// it over a reload, undo it, give one element back its own earlier version
// (⌥Z, marble.versions, marble.rewind), and lend a part to another page.

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { STARTERS, starter } from '../test/fixtures/marble-starters.js';
import { composeScript } from '../server/gallery.js';
import { startDrive } from './harness.js';

const PLAIN = '<!doctype html><html data-marble="1" data-marble-id="p0"><head data-marble-id="p1"><title data-marble-id="pt">Plain</title></head><body data-marble-id="p2"><main data-marble-id="pm"><h1 data-marble-id="ph">Plain</h1></main></body></html>';

const documents = {};
for (const name of STARTERS) { documents[name] = await starter(name); documents[`plain-${name}`] = PLAIN; }
// The same, on a page that brings the undo keys itself (affordances' history part).
const keys = await composeScript(['editable', 'state', 'history']);
documents.keyed = documents.bills.replace('</body>', () => `<script data-marble-id="keys0001">${keys}</script></body>`);
const host = await startDrive({ agents: false, documents });
test.after(() => host.close());
const disk = (name) => fs.readFile(path.join(host.root, `${name}.mrbl`), 'utf8');

async function waitFor(fn, { timeout = 10000, what = 'a condition' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 80));
  }
}

const number = (selector, value) => async (page) => { await page.locator(selector).first().fill(value); await page.keyboard.press('Tab'); };
const words = (selector, text) => async (page) => {
  await page.locator(selector).first().evaluate((el) => { el.focus(); getSelection().selectAllChildren(el); });
  await page.keyboard.type(text);
  await page.locator(selector).first().blur();
};
// part: what is edited, taken back and lent. edit: what a person does.
// after: what the part then says in the file. before: what it said.
const EVERYDAY = {
  app: { part: '[data-marble-part^="task"]', edit: (page) => page.locator('[data-marble-part^="task"] input[type=checkbox]').first().click(), after: /^<li[^>]*data-done/ },
  bills: { part: '[data-marble-part^="bill"]', edit: number('[data-marble-part^="bill"] input[type=number]', '1500'), after: /^<li[^>]*data-amount="1500"/, lent: number('[data-marble-part^="bill"] input[type=number]', '900') },
  groceries: { part: '[data-marble-part^="item"]', edit: (page) => page.locator('[data-marble-part^="item"] input[type=checkbox]').first().click(), after: /^<li[^>]*data-got/ },
  day: { part: '[data-marble-part^="event"]', edit: words('[data-marble-part^="event"] [data-marble-field=title]', 'Dentist with Sam'), after: />Dentist with Sam</, lent: words('[data-marble-field=title]', 'Haircut') },
  jobs: { part: '[data-marble-part^="application"]', edit: words('[data-marble-part^="application"] [data-marble-field=company]', 'Elm Street School'), after: />Elm Street School</, lent: words('[data-marble-field=company]', 'Pine Street School') },
  recipe: { part: '[data-marble-part^="recipe"]', edit: number('[data-marble-field=serves]', '8'), after: /^<div[^>]*data-serves="8"/, lent: number('[data-marble-field=serves]', '6') },
  savings: { part: '[data-marble-part]', edit: number('[data-marble-field=saved]', '1250'), after: /^<\w+[^>]*data-saved="1250"/, lent: number('[data-marble-field=saved]', '1300') },
};

for (const name of STARTERS) {
  test(`${name}: an everyday edit files, stays, undoes, goes back on its own and is lent to another page`, async () => {
    const { part, edit, after, lent = edit } = EVERYDAY[name];
    const { page, errors } = await host.newPage({ viewport: { width: 1100, height: 900 } });
    page.setDefaultTimeout(8000);
    const ctx = page.context();
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host.base });
    const ready = (p) => p.waitForFunction(() => Boolean(window.marble?.versions && window.marbleRecords && window.marbleDriveParts));
    await page.goto(`${host.base}/a/${name}`);
    await ready(page);
    const id = await page.locator(part).first().getAttribute('data-marble-id');
    // The part as the file holds it, by the engine's own reading.
    const held = async () => (await page.evaluate(async (x) => window.marble.versionAt(x, (await window.marble.versions(x))[0].sha), id));
    const says = (re, yes = true, what = String(re)) => waitFor(async () => re.test(await held()) === yes, { what: `${yes ? '' : 'no '}${what} in the file` });
    assert.doesNotMatch(await held(), after);

    await edit(page);
    await says(after);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await says(after, false);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await says(after);
    await page.reload();
    await ready(page);
    const drawn = () => page.evaluate((x) => window.marble.source.outer(window.marble.byId(x)), id);
    assert.match(await drawn(), after, 'the edit is there after a reload');

    // One thing on its own: selected, back with ⌥Z and forward with ⌥⇧Z.
    await page.evaluate((x) => window.marbleRecords.select(window.marble.byId(x)), id);
    await page.keyboard.press('Alt+KeyZ');
    await says(after, false);
    await page.keyboard.press('Alt+Shift+KeyZ');
    await says(after);
    await page.keyboard.press('Escape');

    // The same through the page's API: who made it, and the oldest one again, as one undo.
    const versions = await page.evaluate((x) => window.marble.versions(x), id);
    assert.ok(versions.length >= 2, `two versions or more, not ${versions.length}`);
    assert.deepEqual(versions.find((v) => v.now)?.by, ['person'], JSON.stringify(versions));
    await page.evaluate(([x, sha]) => window.marble.rewind(x, sha), [id, versions.at(-1).sha]);
    await says(after, false);
    await page.keyboard.press('ControlOrMeta+z');
    await says(after);

    // Lent to a page with no runtime: it arrives working, and saves there.
    await page.evaluate((x) => window.marbleDriveParts.copy(x), id);
    const clip = await waitFor(() => page.evaluate(() => navigator.clipboard.readText().then((t) => t.includes('data-marble-part') && t)), { what: 'the part on the clipboard' });
    const plain = await ctx.newPage();
    plain.on('pageerror', (e) => errors.push(`plain: ${e.message}`));
    await plain.goto(`${host.base}/a/plain-${name}`);
    await plain.waitForFunction(() => Boolean(window.marble && window.marbleDriveParts));
    const pasted = await plain.evaluate((html) => window.marbleDriveParts.paste(html, { parent: document.querySelector('[data-marble-id="pm"]') }).then((r) => ({ id: r.id, runtimeAdded: r.runtimeAdded })), clip);
    assert.equal(pasted.runtimeAdded, true);
    await waitFor(async () => new RegExp(`data-marble-copied-from="${name}#`).test(await disk(`plain-${name}`)) && /data-marble-runtime="records@2"/.test(await disk(`plain-${name}`)), { what: 'the part and its runtime in the other page' });
    const loan = async () => (await disk(`plain-${name}`)).split('<script')[0];
    assert.match(await loan(), /data-marble-part=/);
    await plain.reload();
    await ready(plain);
    const was = await loan();
    await lent(plain);
    await waitFor(async () => { const now = await loan(); return now !== was && now; }, { what: 'an edit in the other page' });
    assert.match(await held(), after, 'the page it came from is untouched');

    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('⌘Z takes back one change a press, in a field after its typing, and once on a page with keys of its own', async () => {
  const { page, errors } = await host.newPage({ viewport: { width: 1100, height: 900 } });
  const amount = '[data-marble-part^="bill"] input[type=number]';
  const values = () => page.locator(amount).evaluateAll((els) => els.slice(0, 2).map((el) => el.value));
  const open = async (name) => { await page.goto(`${host.base}/a/${name}`); await page.waitForFunction(() => Boolean(window.marble?.versions && window.marbleRecords)); };
  const set = async (n, v) => { await page.locator(amount).nth(n).fill(v); await page.keyboard.press('Tab'); await page.waitForTimeout(500); };
  for (const name of ['bills', 'keyed']) {
    await open(name);
    const [a, b] = await values();
    await set(0, '901');
    await set(1, '902');
    assert.deepEqual(await values(), ['901', '902']);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(500);
    assert.deepEqual(await values(), ['901', b], `${name}: one press, one change`);
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(async () => (await values()).join() === [a, b].join(), { what: `${name}: the first change back` });
  }

  // The caret still in the words: typing goes back, and the file follows.
  await open('day');
  const title = page.locator('[data-marble-part^="event"] [data-marble-field=title]').first();
  const was = await title.innerText();
  await title.evaluate((el) => { el.focus(); const s = getSelection(); s.selectAllChildren(el); s.collapseToEnd(); });
  await page.keyboard.type(' again');
  await waitFor(async () => (await disk('day')).includes(`>${was} again<`), { what: 'the typing filed' });
  for (let i = 0; i < 8 && (await title.innerText()) !== was; i++) { await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(150); }
  assert.equal(await title.innerText(), was);
  await waitFor(async () => !(await disk('day')).includes(`>${was} again<`), { what: 'the words as they were, in the file' });
  assert.deepEqual(errors, []);
});
