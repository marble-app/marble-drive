// A tab left open across a release reloads itself onto the new page code
// once nobody is using it, and never while it would lose something
// (runtime/tab-rest.js, server/app.js pageRelease). Limits are shortened:
// hidden half a second, idle 1.2 seconds.

import assert from 'node:assert/strict';
import test from 'node:test';

import { startDrive } from './harness.js';

let serving = 'r1';
const host = await startDrive({
  pageRelease: () => serving,
  env: { MARBLE_DRIVE_TAB_HIDDEN_SECONDS: '0.5', MARBLE_DRIVE_TAB_IDLE_MINUTES: '0.02' },
});
test.after(() => host.close());

const pages = [];
test.after(async () => {
  for (const page of pages) await page.close().catch(() => {});
});

const streams = async () => (await (await fetch(`${host.base}/health`)).json()).streams;
const until = async (fn, what, ms = 8_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
};

async function open() {
  for (const page of pages.splice(0)) await page.close().catch(() => {});
  serving = 'r1';
  await host.reset();
  await until(async () => (await streams()) === 0, 'the last test\'s streams to close');
  const { page, errors } = await host.newPage();
  pages.push(page);
  await page.goto(`${host.base}/a/garden`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && window.marbleTabRest));
  await until(async () => (await streams()) > 0, 'the page\'s streams');
  // Gone with the page when it reloads.
  await page.evaluate(() => { window.__loadedOnce = true; });
  return { page, errors };
}

const release = (page) => page.evaluate(() => window.marbleTabRest?.release ?? null);
const reloaded = async (page) => {
  await page.waitForFunction(() => !window.__loadedOnce && window.marbleTabRest, null, { timeout: 8_000 });
  return release(page);
};
const setVisibility = (page, state) => page.evaluate((s) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => s === 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

test('a page knows the code it runs', async () => {
  const { page, errors } = await open();
  assert.equal(await release(page), 'r1');
  assert.equal(await page.evaluate(() => window.marbleTabRest.stale), false);
  assert.deepEqual(errors, []);
});

test('a tab that hears of a release while used reloads itself at its next rest, not before', async () => {
  const { page } = await open();
  serving = 'r2';
  // It rests (idle), knowing nothing of r2 yet; input wakes it, and the ping
  // that reopens its streams says r2 is live.
  await page.waitForFunction(() => window.marbleTabRest.resting, null, { timeout: 8_000 });
  await page.mouse.move(200, 200);
  await page.mouse.move(220, 210);
  await page.waitForFunction(() => window.marbleTabRest.stale, null, { timeout: 8_000 });
  assert.equal(await page.evaluate(() => window.__loadedOnce), true, 'in use, it does not reload');
  // Left alone, it rests again, and reloads onto r2.
  assert.equal(await reloaded(page), 'r2');
  assert.equal(await page.evaluate(() => window.marbleTabRest.stale), false);
});

test('a tab shown again after resting across a release reloads before it reopens anything', async () => {
  const { page } = await open();
  await page.mouse.move(10, 10);
  await setVisibility(page, 'hidden');
  await until(async () => (await streams()) === 0, 'a hidden tab to rest');
  serving = 'r2';
  await setVisibility(page, 'visible');
  assert.equal(await reloaded(page), 'r2');
});

test('words typed and not sent keep a tab from reloading; once sent, it follows', async () => {
  const { page } = await open();
  await page.evaluate(() => {
    const box = document.createElement('textarea');
    box.id = 'unsent';
    box.setAttribute('data-marble-transient', '');
    document.body.append(box);
  });
  await page.fill('#unsent', 'half a thought');
  await page.evaluate(() => document.activeElement?.blur());
  await setVisibility(page, 'hidden');
  await until(async () => (await streams()) === 0, 'a hidden tab to rest');
  serving = 'r2';
  await setVisibility(page, 'visible');
  await until(async () => (await streams()) > 0, 'its streams to reopen instead');
  assert.equal(await page.evaluate(() => window.__loadedOnce && window.marbleTabRest.stale), true, 'it stayed, and knows it is behind');
  assert.equal(await page.inputValue('#unsent'), 'half a thought');

  await page.fill('#unsent', '');
  await page.evaluate(() => document.activeElement?.blur());
  await setVisibility(page, 'hidden');
  assert.equal(await reloaded(page), 'r2');
});

test('a page\'s own hold keeps it too', async () => {
  const { page } = await open();
  await page.evaluate(() => { window.__release = window.marbleTabRest.hold(() => true); });
  await setVisibility(page, 'hidden');
  await until(async () => (await streams()) === 0, 'a hidden tab to rest');
  serving = 'r2';
  await setVisibility(page, 'visible');
  await until(async () => (await streams()) > 0, 'its streams to reopen instead');
  assert.equal(await page.evaluate(() => window.__loadedOnce), true);
  await page.evaluate(() => window.__release());
  await setVisibility(page, 'hidden');
  assert.equal(await reloaded(page), 'r2');
});

test('the host lists the tab, and says when it is behind', async () => {
  const { page } = await open();
  const tab = await page.evaluate(() => window.marbleTabRest.tab);
  const listed = async () => (await (await fetch(`${host.base}/tabs`)).json()).tabs.find((t) => t.tab === tab);
  const first = await listed();
  assert.equal(first.page, 'garden');
  assert.equal(first.release, 'r1');
  assert.equal(first.stale, false);
  assert.ok(first.streams > 0);
  assert.ok(Math.abs(Date.parse(first.loaded) - Date.now()) < 60_000, 'its load time is read from its id');
  serving = 'r2';
  assert.equal((await listed()).stale, true);
});

test('a chat message being written keeps a tab from reloading, even with the focus elsewhere', async () => {
  const { page } = await open();
  await page.waitForFunction(() => Boolean(customElements.get('marble-conversation')));
  await page.evaluate(() => document.body.append(document.createElement('marble-conversation')));
  const editor = page.locator('body > marble-conversation .editor');
  await editor.waitFor();
  await editor.click();
  await page.keyboard.type('a message I have not sent');
  await page.evaluate(() => document.querySelector('marble-conversation').shadowRoot.activeElement?.blur());
  await setVisibility(page, 'hidden');
  await until(async () => (await streams()) === 0, 'a hidden tab to rest');
  serving = 'r2';
  await setVisibility(page, 'visible');
  await until(async () => (await streams()) > 0, 'its streams to reopen instead');
  assert.equal(await page.evaluate(() => window.__loadedOnce), true);
  assert.match(await editor.innerText(), /a message I have not sent/);
});
