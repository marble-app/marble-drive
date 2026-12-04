// Marble for Mac, end to end: the real app, driven through Playwright's
// Electron support, against a small stand-in for the drive (a few pages with
// titles, icons and links). The drive's own interface is tested in the
// drive's suites; these test the frame around it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const APP = path.resolve(__dirname, '..');
const { fakeDrive } = require('./fake-drive');

async function launch({ drive = null, data = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-desktop-test-')) } = {}) {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), APP],
    env: { ...process.env, MARBLE_DESKTOP_DATA: data, ...(drive ? { MARBLE_DESKTOP_DRIVE: drive } : {}) },
  });
  // Links out are counted, not opened.
  await app.evaluate(() => {
    globalThis.opened = [];
    globalThis.marbleDesktop.openExternal = (url) => globalThis.opened.push(url);
  });
  return { app, data };
}

const state = (app) =>
  app.evaluate(() => {
    const w = globalThis.marbleDesktop.current();
    return w ? { tabs: w.tabs.map((t) => ({ url: t.url, title: t.name, local: t.local })), active: w.tabs.findIndex((t) => t.id === w.activeId) } : null;
  });

async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`);
}

const strip = (app) => until(() => app.windows().find((p) => p.url().endsWith('/ui/strip.html')), 'the tab strip');
const tabPage = (app, suffix) => until(() => app.windows().find((p) => p.url().split('?')[0].endsWith(suffix)), `a tab at ${suffix}`);

test('the drive opens in a tab, and the strip names it with its icon', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    const s = await strip(app);
    await until(async () => (await s.locator('.tab .title').allTextContents()).join() === 'Home', 'the title in the strip');
    await until(async () => (await s.locator('.tab img.icon').count()) === 1, 'the page icon');
    assert.equal(await s.locator('.tab[aria-selected="true"]').count(), 1);
  } finally {
    await app.close();
    drive.server.close();
  }
});

test('tabs open, switch, close, reopen and reorder', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs.length === 1, 'one tab');
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden', 'the Garden tab');
    assert.equal((await state(app)).active, 1, 'a new tab is the open one');

    const s = await strip(app);
    await s.locator('.tab').nth(0).click();
    await until(async () => (await state(app)).active === 0, 'the first tab opened by a press');

    // Drag the first tab past the second: it lands after it.
    const first = await s.locator('.tab').nth(0).boundingBox();
    const second = await s.locator('.tab').nth(1).boundingBox();
    await s.mouse.move(first.x + 30, first.y + 15);
    await s.mouse.down();
    await s.mouse.move(first.x + 60, first.y + 15, { steps: 3 });
    await s.mouse.move(second.x + second.width - 10, first.y + 15, { steps: 6 });
    await s.mouse.up();
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Garden,Home', 'the order after the drag').catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await state(app))); });

    // Close the open tab with its ×; Reopen Closed Tab brings it back.
    const open = await state(app);
    const closing = open.tabs[open.active].title;
    await s.locator('.tab[aria-selected="true"] .x').click();
    await until(async () => (await state(app)).tabs.length === 1, 'one tab after closing');
    await app.evaluate(() => globalThis.marbleDesktop.reopenClosed());
    await until(async () => (await state(app)).tabs.some((t) => t.title === closing), 'the closed tab back');
  } finally {
    await app.close();
    drive.server.close();
  }
});

test('a link to another page of the drive opens beside it; a link out goes to the browser', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    const home = await tabPage(app, '/a/Home');
    await home.click('#blank');
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Plan', 'the Plan tab beside Home');
    // The new tab is the open one; go back to Home to press its link out.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(0));
    const back = await tabPage(app, '/a/Home');
    // A link out is turned away before it navigates, so press it from the page.
    await back.evaluate(() => document.querySelector('#out').click());
    const opened = await until(() => app.evaluate(() => globalThis.opened.join()), 'the link out');
    assert.equal(opened, 'https://example.com/');
    assert.equal((await state(app)).tabs.length, 2, 'no tab for a link out');
    // A plain link stays in its tab.
    await (await tabPage(app, '/a/Home')).evaluate(() => document.querySelector('#same').click());
    await until(async () => (await state(app)).tabs[0].title === 'Garden', 'Home went on to Garden in place');
  } finally {
    await app.close();
    drive.server.close();
  }
});

test('the windows and tabs come back at the next launch', async () => {
  const drive = await fakeDrive();
  const first = await launch({ drive: drive.origin });
  await until(async () => (await state(first.app))?.tabs.length === 1, 'one tab');
  await first.app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
  await until(async () => (await state(first.app)).tabs[1]?.title === 'Garden', 'the Garden tab');
  await first.app.close();
  const again = await launch({ drive: drive.origin, data: first.data });
  try {
    const s = await until(async () => {
      const now = await state(again.app);
      return now?.tabs.length === 2 && now.tabs.every((t) => t.title !== 'Drive') ? now : null;
    }, 'both tabs back');
    assert.deepEqual(s.tabs.map((t) => t.title), ['Home', 'Garden']);
    assert.equal(s.active, 1);
  } finally {
    await again.app.close();
    drive.server.close();
  }
});

test('a first launch asks for the drive, and its address opens it', async () => {
  const drive = await fakeDrive();
  const { app } = await launch();
  try {
    const welcome = await tabPage(app, '/ui/welcome.html');
    assert.match(await welcome.textContent('h1'), /Open your drive/);
    await welcome.fill('#address', drive.origin.replace('http://', ''));
    await welcome.click('.here');
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home', 'the drive in place of the welcome');
  } finally {
    await app.close();
    drive.server.close();
  }
});

test('the key a passkey sign-in gave goes to the drive, and nowhere else', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => globalThis.marbleDesktop.store.setKey('mdk_test'));
    drive.seen.length = 0;
    await app.evaluate(() => globalThis.marbleDesktop.current().active().view.webContents.reload());
    await until(() => drive.seen.find((r) => r.url === '/a/Home'), 'the reload');
    assert.equal(drive.seen.find((r) => r.url === '/a/Home').auth, 'Bearer mdk_test');
  } finally {
    await app.close();
    drive.server.close();
  }
});

test('a drive that does not answer gets a page that says so, and offers it again', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await new Promise((resolve) => drive.server.close(resolve));
    drive.server.closeAllConnections?.();
    await app.evaluate(() => globalThis.marbleDesktop.current().active().view.webContents.reload());
    const down = await tabPage(app, '/ui/unreachable.html');
    assert.match(await down.textContent('h1'), /Can’t reach your drive/);
    assert.match(await down.getAttribute('.again', 'href'), /\/a\/Home$/);
  } finally {
    await app.close();
  }
});
