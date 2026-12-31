// The way to your apps (runtime/apps.js): the button on every page, the panel
// it opens, and the home screen above the Drive, which is drawn over the
// listing and never written into the file.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { buildDrive } from '../server/seed.js';
import { GARDEN, startDrive } from './harness.js';

const OWN_BAR = GARDEN.replace(/<body[^>]*>/, (tag) => `${tag}<button type="button" id="mine" data-marble-id="mine" data-marble-apps>Apps</button>`);
const DRIVE = await buildDrive();
const host = await startDrive({
  agents: false,
  documents: { drive: DRIVE, garden: GARDEN, 'Research/notes': GARDEN, Agents: OWN_BAR, Board: GARDEN, 'Days/today': GARDEN, 'Chats/first': GARDEN },
});
test.after(() => host.close());

const APPS = [{ path: 'Days/today', name: 'My day', glyph: 'day' }, { path: 'Agents', name: 'Agents' }, { path: 'Board', name: 'Board' }];
const settle = (settings) => fsp.writeFile(path.join(host.root, '.marble', 'drive.json'), JSON.stringify(settings));
const quiet = (errors) => errors.filter((e) => !/favicon|sandboxed/.test(e));

async function visit(address, options) {
  const { page, errors } = await host.newPage(options);
  await page.goto(`${host.base}${address}`);
  await page.waitForFunction(() => document.querySelector('marble-shell')?.shadowRoot && document.querySelector('marble-apps'));
  return { page, errors };
}
const doc = (p) => `/a/${encodeURIComponent(p)}`;
const button = (page) => page.locator('marble-shell .to-apps');
const names = (page, root = 'marble-apps .pop') => page.locator(`${root} .app > span:last-child`).allTextContents();

test('a drive with no apps chosen shows no button and no home screen', async () => {
  await settle({});
  const { page, errors } = await visit(doc('drive'));
  await page.locator('#items .item[data-path="garden"]').waitFor();
  assert.equal(await button(page).isVisible(), false);
  assert.deepEqual(await page.locator('marble-shell .crumbs a').allTextContents(), ['Drive']);
  await page.goto(`${host.base}${doc('Agents')}`);
  assert.equal(await page.locator('#mine').isVisible(), false, 'nor on a page with a bar of its own');
  assert.deepEqual(quiet(errors), []);
});

test('the button opens the apps in their order, the arrows walk them, and Escape puts the panel away', async () => {
  await settle({ root: 'Marble', apps: APPS });
  const { page, errors } = await visit(doc('Research/notes'));
  await page.evaluate(() => window.marbleShell.setOpen(true));
  await button(page).click();
  const pop = page.locator('marble-apps .pop');
  assert.deepEqual(await names(page), ['My day', 'Agents', 'Board']);
  assert.equal(await button(page).getAttribute('aria-expanded'), 'true');
  const [b, p] = [await button(page).boundingBox(), await pop.boundingBox()];
  assert.ok(p.y >= b.y + b.height && p.x <= b.x + 1, 'under its button');
  const at = () => page.evaluate(() => document.querySelector('marble-apps').shadowRoot.activeElement?.textContent);
  assert.equal(await at(), 'My day');
  await page.keyboard.press('ArrowRight');
  assert.equal(await at(), 'Agents');
  await page.keyboard.press('ArrowDown');
  assert.equal(await at(), 'Drive');
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'hidden' });
  assert.equal(await button(page).getAttribute('aria-expanded'), 'false');
  await button(page).click();
  await page.locator('marble-apps .app', { hasText: 'Board' }).click();
  await page.waitForURL(`${host.base}${doc('Board')}`);
  assert.deepEqual(quiet(errors), []);
});

test('a page that draws its own bar opens the same panel from a button it marks', async () => {
  await settle({ root: 'Marble', apps: APPS });
  const { page } = await visit(doc('Agents'));
  await page.locator('#mine').click();
  assert.deepEqual(await names(page), ['My day', 'Agents', 'Board']);
  assert.equal(await page.locator('marble-apps [aria-current="page"]').textContent(), 'Agents');
  await page.mouse.click(900, 700);
  await page.locator('marble-apps .pop').waitFor({ state: 'hidden' });
});

test('the home screen is drawn over the listing, leads back into the Drive, and leaves the file alone', async () => {
  await settle({ root: 'Marble', latest: 'Days/today', apps: APPS });
  const before = await host.drive.store.read('drive');
  const { page, errors } = await visit(`${doc('drive')}#/~`);
  await page.locator('marble-root .app').first().waitFor();
  assert.equal(await page.locator('marble-root h1').textContent(), 'Marble');
  assert.deepEqual(await names(page, 'marble-root'), ['My day', 'Agents', 'Board']);
  assert.equal(await page.locator('#items').isVisible(), false);
  assert.deepEqual(await page.locator('marble-shell .crumbs a').allTextContents(), ['Marble']);
  await page.locator('marble-root .go', { hasText: 'Chats' }).waitFor();
  assert.deepEqual((await page.locator('marble-root section:last-child .go b').allTextContents()).sort(), ['Chats', 'Days']);
  await page.locator('marble-root .work .go').click();
  await page.locator('#items .item[data-path="garden"]').waitFor();
  assert.equal(await page.locator('marble-root').count(), 0);
  assert.deepEqual(await page.locator('marble-shell .crumbs a').allTextContents(), ['Marble', 'Drive']);
  await page.locator('marble-shell .crumbs a', { hasText: 'Marble' }).click();
  await page.locator('marble-root .app').first().waitFor();
  assert.equal(await host.drive.store.read('drive'), before);
  assert.deepEqual(quiet(errors), []);
});

test('something made on the home screen goes where the work is, not into a folder called ~', async () => {
  await settle({ root: 'Marble', apps: APPS });
  const { page } = await visit(`${doc('drive')}#/~`);
  await page.waitForFunction(() => window.marble?.drive);
  const made = await page.evaluate(() => window.marble.drive.create({ path: '~/Seeds', from: 'note' }));
  assert.equal(made.path, 'Seeds');
});

test('once the work has a folder of its own, the Drive opens in it and the top of the drive is the home screen', async () => {
  for (const name of ['garden', 'Seeds']) if (await host.drive.store.has(name)) await host.drive.store.move(name, `Drive/${name}`);
  await host.drive.store.move('Research', 'Drive/Research');
  await settle({ root: 'Marble', workspace: 'Drive', apps: APPS });
  const { page, errors } = await visit('/');
  await page.locator('#items .item[data-path="Drive/garden"]').waitFor();
  assert.deepEqual(await page.locator('marble-shell .crumbs a').allTextContents(), ['Marble', 'Drive']);
  await page.locator('marble-shell [data-sec="drive"] .row', { hasText: 'garden' }).waitFor();
  const top = await page.locator('marble-shell [data-sec="drive"] > ul > li > .row').allTextContents();
  assert.ok(!top.some((t) => /Chats|Days|Agents/.test(t)), `the tree is the work: ${top}`);
  await page.evaluate(() => { location.hash = '#/'; });
  await page.locator('marble-root .app').first().waitFor();
  assert.deepEqual((await page.locator('marble-root section:last-child .go b').allTextContents()).sort(), ['Chats', 'Days']);
  await page.goto(`${host.base}${doc('Drive/Research/notes')}`);
  await page.waitForFunction(() => document.querySelector('marble-shell')?.shadowRoot);
  assert.deepEqual(await page.locator('marble-shell .crumbs a').allTextContents(), ['Marble', 'Drive', 'Research']);
  assert.deepEqual(quiet(errors), []);
});

test('a page is put among the apps, and taken out, from the menu on its name', async () => {
  await settle({ root: 'Marble', workspace: 'Drive', apps: APPS });
  const { page } = await visit(doc('Drive/garden'));
  await page.evaluate(() => window.marbleShell.setOpen(true));
  const pick = async (text) => {
    await page.locator('marble-shell .crumbs .here').click();
    await page.locator('marble-shell .menu button', { hasText: text }).click();
  };
  await pick('Show in Apps');
  await page.waitForFunction(() => window.marbleApps.has('Drive/garden'));
  await button(page).click();
  assert.equal((await names(page)).at(-1), 'garden');
  await page.keyboard.press('Escape');
  await pick('Take out of Apps');
  await page.waitForFunction(() => !window.marbleApps.has('Drive/garden'));
});

test('on a phone the panel is a sheet along the bottom, with room for a finger', async () => {
  await settle({ root: 'Marble', workspace: 'Drive', apps: APPS });
  const { page } = await visit(doc('Agents'), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.locator('#mine').tap();
  const pop = page.locator('marble-apps .pop');
  await pop.locator('.app').first().waitFor();
  await page.waitForTimeout(300);
  const box = await pop.boundingBox();
  assert.ok(Math.abs(box.y + box.height - 844) < 1 && Math.abs(box.width - 390) < 1);
  for (const link of await pop.locator('a').all()) assert.ok((await link.boundingBox()).height >= 44);
});
