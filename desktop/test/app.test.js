// Marble for Mac, end to end: the real app, driven through Playwright's
// Electron support, against a small stand-in for the drive (a few pages with
// titles, icons and links). The drive's own interface is tested in the
// drive's suites; these test the frame around it.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, state, until, strip, tabPage, close, within: test } = require('./helpers');

test('Home opens pinned first, and the frame draws it as Home', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.home, 'the Home tab');
    await tabPage(app, '/a/Home');
    const s = await strip(app);
    await until(async () => (await s.locator('.home-tab[aria-selected="true"]').count()) === 1, 'Home drawn, and open');
    assert.equal(await s.locator('.tabs > .tab').count(), 0, 'nothing else open');
    assert.equal(await s.locator('.home-tab').getAttribute('aria-label'), 'Home');
    // A page opened beside it is named in the frame with its icon.
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    await until(async () => (await s.locator('.tab .title').allTextContents()).join() === 'Garden', 'Garden in the frame');
    await until(async () => (await s.locator('.tab img.icon').count()) === 1, 'the page icon');
    assert.equal(await s.locator('.home-tab[aria-selected="true"]').count(), 0);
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
    await until(async () => (await state(app))?.tabs.length === 1, 'Home alone');
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Plan`);
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Garden,Plan', 'Garden and Plan after Home');
    assert.equal((await state(app)).active, 2, 'a new tab is the open one');

    const s = await strip(app);
    await s.locator('.tab').nth(0).click();
    await until(async () => (await state(app)).active === 1, 'Garden opened by a press');

    // Drag Garden past Plan: it lands after it. Home stays first.
    const first = await s.locator('.tab').nth(0).boundingBox();
    const second = await s.locator('.tab').nth(1).boundingBox();
    await s.mouse.move(first.x + 30, first.y + 15);
    await s.mouse.down();
    await s.mouse.move(first.x + 60, first.y + 15, { steps: 3 });
    await s.mouse.move(second.x + second.width - 10, first.y + 15, { steps: 6 });
    await s.mouse.up();
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Plan,Garden', 'the order after the drag').catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await state(app))); });

    // Close the open tab with its ×; Reopen Closed Tab brings it back.
    await s.locator('.tab[aria-selected="true"] .x').click();
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Plan', 'Garden closed');
    await app.evaluate(() => globalThis.marbleDesktop.reopenClosed());
    await until(async () => (await state(app)).tabs.some((t) => t.title === 'Garden'), 'the closed tab back');

    // Home never closes: closing the last tab shows it, and asked to close
    // itself with others open, it stays.
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      for (const t of [...w.tabs]) w.close(t.id);
    });
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home' && (await state(app)).active === 0, 'Home alone, open');
    assert.equal(await s.locator('.home-tab .x, .home-tab button').count(), 0, 'Home has no close button');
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
    // Home stays Home: a plain link on it opens beside it instead.
    await (await tabPage(app, '/a/Home')).evaluate(() => document.querySelector('#same').click());
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Plan,Garden', 'Garden in a tab of its own');
    assert.match((await state(app)).tabs[0].url, /\/a\/Home$/, 'Home kept its page');
    // On any other tab, a plain link stays in it.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(1));
    await (await tabPage(app, '/a/Notes%2FPlan')).evaluate(() => document.querySelector('#same').click());
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Garden,Garden', 'Plan went on to Garden in place');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('the windows and tabs come back at the next launch', async () => {
  const drive = await fakeDrive();
  const first = await launch({ drive: drive.origin });
  await until(async () => (await state(first.app))?.tabs.length === 1, 'Home alone');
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
    await until(async () => (await state(app))?.tabs[0]?.home && !(await state(app)).tabs[0].url.endsWith('ui/'), 'the Home tab');
    await tabPage(app, '/a/Home');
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
    await until(async () => (await state(app))?.tabs[0]?.home && !(await state(app)).tabs[0].url.endsWith('ui/'), 'the Home tab');
    await tabPage(app, '/a/Home');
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
    const c = globalThis.marbleDesktop;
    const tab = c.current().open(c.home());
    tab.view.webContents.loadURL(url).catch(() => {});
  }, `${drive.origin}/gate?to=%2Fa%2FGarden`);

test('with Safari, the drive’s own passkey button signs the Mac in with the sign-in sheet, and the tab goes on', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.home && !(await state(app)).tabs[0].url.endsWith('ui/'), 'the Home tab');
    await tabPage(app, '/a/Home');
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
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden', 'the tab on Garden');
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
    await until(async () => (await state(app))?.tabs[0]?.home && !(await state(app)).tabs[0].url.endsWith('ui/'), 'the Home tab');
    await tabPage(app, '/a/Home');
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
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden', 'the tab on Garden');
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
    await until(async () => (await state(app))?.tabs[0]?.home && !(await state(app)).tabs[0].url.endsWith('ui/'), 'the Home tab');
    await tabPage(app, '/a/Home');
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
    await until(async () => (await state(app))?.tabs[0]?.home && !(await state(app)).tabs[0].url.endsWith('ui/'), 'the Home tab');
    await tabPage(app, '/a/Home');
    // The app holds the drive's agent stream open; it goes with the rest.
    const closed = new Promise((resolve) => drive.server.close(resolve));
    drive.server.closeAllConnections?.();
    await closed;
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Never%20opened`);
    const down = await tabPage(app, '/ui/unreachable.html');
    assert.match(await down.textContent('h1'), /Can’t reach your drive/);
    assert.match(await down.getAttribute('.again', 'href'), /\/a\/Never%20opened$/);
  } finally {
    await close(app);
  }
});
