// Marble for Mac, end to end: the real app, driven through Playwright's
// Electron support, against a small stand-in for the drive (a few pages with
// titles, icons and links). The drive's own interface is tested in the
// drive's suites; these test the frame around it.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, state, until, strip, tabPage, close, within: test } = require('./helpers');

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
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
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
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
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
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('the windows and tabs come back at the next launch', async () => {
  const drive = await fakeDrive();
  const first = await launch({ drive: drive.origin });
  await until(async () => (await state(first.app))?.tabs.length === 1, 'one tab');
  await first.app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
  await until(async () => (await state(first.app)).tabs[1]?.title === 'Garden', 'the Garden tab');
  await close(first.app);
  const again = await launch({ drive: drive.origin, data: first.data });
  try {
    const s = await until(async () => {
      const now = await state(again.app);
      return now?.tabs.length === 2 && now.tabs.every((t) => t.title !== 'Drive') ? now : null;
    }, 'both tabs back');
    assert.deepEqual(s.tabs.map((t) => t.title), ['Home', 'Garden']);
    assert.equal(s.active, 1);
  } finally {
    await close(again.app);
    drive.server.close();
    drive.server.closeAllConnections?.();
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
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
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
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

// A page's live updates ride one WebSocket (the carrier's marble.stream, to
// /sync/ws), at the drive's wss: address. The drive takes it from its owner
// only, so the key goes on it as on every other request.
test('the key goes on the page’s WebSocket too, which carries its live updates', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => globalThis.marbleDesktop.store.setKey('mdk_test'));
    const page = await tabPage(app, '/a/Home');
    const opened = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/sync/ws?tab=t');
          ws.onopen = () => resolve(true);
          ws.onerror = () => resolve(false);
        }),
    );
    assert.equal(opened, true);
    assert.deepEqual(drive.sockets.map((s) => [s.url, s.auth, s.origin]), [['/sync/ws?tab=t', 'Bearer mdk_test', drive.origin]]);
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

// Sends the open tab to the drive's sign-in page. Not waited on: a load still
// under way there (Home's) can end it as aborted; tabPage waits for the page.
const openGate = (app, drive) =>
  app.evaluate((_, url) => {
    globalThis.marbleDesktop.current().active().view.webContents.loadURL(url).catch(() => {});
  }, `${drive.origin}/gate?to=%2Fa%2FGarden`);

test('with Safari, the drive’s own passkey button signs the Mac in with the sign-in sheet, and the tab goes on', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    // The sheet (native/signin.m) comes back on the drive's answer, with a code.
    await app.evaluate(() => {
      globalThis.sheets = [];
      globalThis.marbleDesktop.openSignIn = async (url, win) => {
        globalThis.sheets.push({ url, over: Boolean(win) });
        return { callback: 'marble-drive://signed-in?code=fresh' };
      };
    });
    await openGate(app, drive);
    const gate = await tabPage(app, '/gate');
    await gate.click('.pk');
    // The Mac trades the code for its key, and the tab goes on to the page it
    // was signing in for.
    await until(async () => (await state(app)).tabs[0].title === 'Garden', 'the tab on Garden');
    const sheets = await app.evaluate(() => globalThis.sheets);
    assert.equal(sheets.length, 1);
    assert.match(sheets[0].url, new RegExp(`^${drive.origin}/gate/app\\?challenge=`));
    assert.equal(sheets[0].over, true, 'the sheet comes up over the window');
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.store.key()), 'mdk_test');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('with another browser, the drive’s own passkey button opens it, and its answer signs the Mac in', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    // Your browser, named (lib/signin.js): the page opens there, and the answer
    // comes back on the marble-drive: link.
    await app.evaluate(() => {
      globalThis.sheets = [];
      globalThis.marbleDesktop.openSignIn = async (url) => {
        globalThis.sheets.push(url);
        return { browser: 'Dia' };
      };
    });
    await openGate(app, drive);
    const gate = await tabPage(app, '/gate');
    await gate.click('.pk');
    await until(async () => (await gate.textContent('.err')) === 'Finish in Dia. Marble opens your drive when you allow it there.', 'the page naming the browser');
    assert.match((await app.evaluate(() => globalThis.sheets))[0], new RegExp(`^${drive.origin}/gate/app\\?challenge=`));
    await app.evaluate(() => globalThis.marbleDesktop.signedIn('marble-drive://signed-in?code=fresh'));
    await until(async () => (await state(app)).tabs[0].title === 'Garden', 'the tab on Garden');
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.store.key()), 'mdk_test');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('closing the sign-in sheet reads on the drive’s page as no passkey used', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => {
      globalThis.marbleDesktop.openSignIn = async () => {
        throw Object.assign(new Error('Signing in was cancelled.'), { cancelled: true });
      };
    });
    await openGate(app, drive);
    const gate = await tabPage(app, '/gate');
    await gate.click('.pk');
    await until(async () => (await gate.textContent('.err')) === 'No passkey was used.', 'the page saying no passkey was used');
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.store.key()), null);
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a page never opened, when the drive does not answer, gets a page that says so', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await new Promise((resolve) => drive.server.close(resolve));
    drive.server.closeAllConnections?.();
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Never%20opened`);
    const down = await tabPage(app, '/ui/unreachable.html');
    assert.match(await down.textContent('h1'), /Can’t reach your drive/);
    assert.match(await down.getAttribute('.again', 'href'), /\/a\/Never%20opened$/);
  } finally {
    await close(app);
  }
});
