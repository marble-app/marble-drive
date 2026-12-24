// Tabs between windows: pulled out of the sidebar into a window of their own,
// dropped onto another window's, the only tab carrying its window, Escape
// putting a tab back, and the menus that do the same. The page a tab shows is
// never reloaded on the way: each test marks it and finds the mark after.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, until, strip, close, within: test } = require('./helpers');
const { first } = require('../lib/window');

// Where the first tab you opened sits in a window: past Home, Agents and the
// Drive (the stand-in has no day).
const FIRST = first(3);

// Every window front to back as the app sees it: its tabs, where it is, and
// whether it shows.
const windows = (app) =>
  app.evaluate(() =>
    [...globalThis.marbleDesktop.windows].map((w) => ({
      home: Boolean(w.homeTab),
      tabs: w.tabs.map((t) => t.name),
      active: w.active()?.name ?? null,
      bounds: w.win.getContentBounds(),
      visible: w.win.isVisible(),
    })),
  );

const names = async (app) => (await windows(app)).map((w) => w.tabs.join('+')).sort();

/** Two windows, one above the other so each is wide enough for its sidebar,
 *  A with Idea and Garden and B with Plan, each
 *  after its own Home and each page marked so a reload would show. Home is
 *  every window's own and never moves, so `tabs` leaves it out. */
async function twoWindows(app, drive) {
  await until(async () => (await windows(app))[0]?.home, 'the Home tab');
  await app.evaluate(
    (_, { idea, garden, plan }) => {
      const c = globalThis.marbleDesktop;
      const a = c.current();
      a.win.setContentBounds({ x: 40, y: 40, width: 1100, height: 420 });
      a.open(idea);
      a.open(garden);
      const b = c.newWindow({ url: plan });
      b.win.setContentBounds({ x: 40, y: 480, width: 1100, height: 420 });
    },
    { idea: `${drive.origin}/a/Idea`, garden: `${drive.origin}/a/Garden`, plan: `${drive.origin}/a/Plan` },
  );
  await until(async () => (await names(app)).join() === 'Idea+Garden,Plan', 'two windows');
  await until(() => mark(app), 'every page marked');
}

/** Marks every page with its own name; true once all are marked. */
const mark = (app) =>
  app.evaluate(async () => {
    const all = [...globalThis.marbleDesktop.windows].flatMap((w) => w.tabs);
    if (all.some((t) => t.loading || !t.title)) return false;
    await Promise.all(all.map((t) => t.view.webContents.executeJavaScript(`window.mark = ${JSON.stringify(t.title)}`)));
    return true;
  });

/** Whether every page still carries the mark it was given. */
const unreloaded = (app) =>
  app.evaluate(async () => {
    const all = [...globalThis.marbleDesktop.windows].flatMap((w) => w.tabs);
    const marks = await Promise.all(all.map((t) => t.view.webContents.executeJavaScript('window.mark || null')));
    return all.every((t, i) => marks[i] === t.title);
  });

/** Where a window's strip is on the screen, and a point on it. */
const stripOf = (app, i) => app.evaluate((_, i) => [...globalThis.marbleDesktop.windows][i].stripBounds(), i);

test('a tab pulled out of the sidebar opens in a window of its own, where it is let go', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await twoWindows(app, drive);
    const s = await strip(app);
    const garden = s.locator('.tab', { hasText: 'Garden' });
    const box = await garden.boundingBox();
    const a = await stripOf(app, 0);
    await s.mouse.move(box.x + 30, box.y + 15);
    await s.mouse.down();
    // Within the strip's reach it is still only reordering.
    await s.mouse.move(box.x + 60, box.y + 25, { steps: 3 });
    assert.equal((await windows(app)).length, 2, 'still in its strip');
    await s.mouse.move(box.x + 420, box.y + 40, { steps: 6 });
    await until(async () => (await windows(app)).length === 3, 'a window for the tab');
    await s.mouse.move(box.x + 460, box.y + 60, { steps: 3 });
    await s.mouse.up();

    await until(async () => (await names(app)).join() === 'Garden,Idea,Plan', 'Garden on its own');
    const all = await windows(app);
    const own = all.find((w) => w.tabs.join() === 'Garden');
    assert.equal(own.visible, true);
    assert.equal(own.home, true, 'with a Home of its own');
    // The tab sits under the pointer, where it was held (30 px into it).
    const at = { x: a.x + box.x + 460, y: a.y + box.y + 60 };
    assert.equal(own.bounds.x + FIRST.x + 30, at.x);
    assert.equal(own.bounds.y + FIRST.y + 15, at.y);
    // Which is where its sidebar draws it.
    const drawn = await until(async () => {
      for (const p of app.windows().filter((p) => p.url().endsWith('/ui/strip.html'))) {
        if ((await p.locator('.tab .title').allTextContents()).join() === 'Garden') return p.locator('.tab').boundingBox();
      }
      return null;
    }, 'Garden in its own sidebar');
    assert.deepEqual([drawn.x, Math.round(drawn.y)], [FIRST.x, FIRST.y]);
    assert.equal(all.find((w) => w.tabs.join() === 'Idea').active, 'Idea');
    assert.equal(await unreloaded(app), true, 'the page came as it was');
    // Its strip draws it.
    await until(async () => {
      for (const p of app.windows().filter((p) => p.url().endsWith('/ui/strip.html'))) {
        if ((await p.locator('.tab .title').allTextContents()).join() === 'Garden') return true;
      }
      return false;
    }, 'the new window’s strip naming Garden');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a tab pulled out and brought back to its own strip lands in the slot it is let go over', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await twoWindows(app, drive);
    const s = await strip(app);
    const idea = await s.locator('.tab', { hasText: 'Idea' }).boundingBox();
    const garden = await s.locator('.tab', { hasText: 'Garden' }).boundingBox();
    await s.mouse.move(idea.x + 30, idea.y + 15);
    await s.mouse.down();
    await s.mouse.move(idea.x + 460, idea.y + 40, { steps: 8 });
    await until(async () => (await names(app)).join() === 'Garden,Idea,Plan', 'Idea carried out');
    await until(async () => (await s.locator('.tab .title').allTextContents()).join() === 'Garden', 'A’s strip closed up');
    // Back up into A's strip, past Garden: the strip makes room after it.
    await s.mouse.move(garden.x + 40, garden.y + 34, { steps: 8 });
    await until(async () => (await s.locator('.tab.incoming').count()) === 1, 'room made in A');
    assert.deepEqual(await s.evaluate(() => [...document.querySelectorAll('.tabs > .tab')].map((t) => t.querySelector('.title').textContent)), ['Garden', 'Idea']);
    await s.mouse.up();
    await until(async () => (await names(app)).join() === 'Garden+Idea,Plan', 'Idea back in A, after Garden');
    await until(async () => (await s.locator('.tab.incoming').count()) === 0 && (await s.locator('.tab .title').allTextContents()).join() === 'Garden,Idea', 'A’s strip at rest');
    assert.equal(await unreloaded(app), true);
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a tab held over another window’s strip makes room there, and let go it joins that window', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await twoWindows(app, drive);
    const a = await stripOf(app, 0);
    const b = await stripOf(app, 1);
    // Take Garden by its strip, 30 px into it, and pull it down out of A.
    await app.evaluate(
      (_, p) => {
        const c = globalThis.marbleDesktop;
        const w = [...c.windows][0];
        c.dragStart(w, w.tabs[1], { grabX: 30, grabY: 16, width: 256, ...p });
      },
      { x: a.x + 600, y: a.y + 120 },
    );
    await until(async () => (await names(app)).join() === 'Garden,Idea,Plan', 'Garden carried in a window of its own');

    // Over B's strip, past the middle of its Plan tab: the carried window goes
    // out of sight and B's strip makes room after Plan.
    const pastPlan = { x: b.x + FIRST.x + 30, y: b.y + FIRST.y + 34 + 16 };
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.move(p), pastPlan);
    await until(async () => (await windows(app)).find((w) => w.tabs.join() === 'Garden')?.visible === false, 'the carried window out of sight');
    const pages = app.windows().filter((p) => p.url().endsWith('/ui/strip.html'));
    const bStrip = await until(async () => {
      for (const p of pages) if ((await p.locator('.tab:not(.incoming) .title').allTextContents()).join() === 'Plan') return p;
      return null;
    }, 'B’s strip');
    await until(async () => (await bStrip.locator('.tab.incoming .title').textContent()) === 'Garden', 'room made for Garden');
    assert.deepEqual(await bStrip.evaluate(() => [...document.querySelectorAll('.tabs > .tab')].map((t) => t.querySelector('.title').textContent)), ['Plan', 'Garden']);

    // Back over the open desk, the window shows again; then let go over B.
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.move(p), { x: b.x + 700, y: b.y + 200 });
    await until(async () => (await bStrip.locator('.tab.incoming').count()) === 0, 'the room closed');
    assert.equal((await windows(app)).find((w) => w.tabs.join() === 'Garden').visible, true);
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.move(p), pastPlan);
    await until(async () => (await bStrip.locator('.tab.incoming').count()) === 1, 'room made again');
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.end(p), pastPlan);

    await until(async () => (await names(app)).join() === 'Idea,Plan+Garden', 'Garden in B after Plan');
    const all = await windows(app);
    assert.equal(all.find((w) => w.tabs.includes('Plan')).active, 'Garden', 'the dropped tab is the open one');
    await until(async () => (await bStrip.locator('.tab.incoming').count()) === 0 && (await bStrip.locator('.tab .title').allTextContents()).join() === 'Plan,Garden', 'B’s strip with both');
    assert.equal(await unreloaded(app), true, 'the page came as it was');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('the only tab of a window carries the window, and drops into another', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await twoWindows(app, drive);
    const b = await stripOf(app, 1);
    const before = (await windows(app))[1].bounds;
    // Plan is B's only tab: B comes with it.
    await app.evaluate(
      (_, p) => {
        const c = globalThis.marbleDesktop;
        const w = [...c.windows][1];
        c.dragStart(w, w.tabs[0], { grabX: 40, grabY: 16, width: 256, ...p });
      },
      { x: b.x + FIRST.x + 40, y: b.y + FIRST.y + 16 },
    );
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.move(p), { x: b.x + FIRST.x + 40 + 500, y: b.y + FIRST.y + 16 - 30 });
    const moved = (await windows(app))[1].bounds;
    assert.deepEqual([moved.x - before.x, moved.y - before.y], [500, -30]);
    assert.equal((await windows(app)).length, 2, 'no new window for a window’s only tab');

    // Onto A's strip, before Idea; B, left with only its Home, goes.
    const a = await stripOf(app, 0);
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.move(p), { x: a.x + FIRST.x + 30, y: a.y + FIRST.y + 4 });
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.drag.hidden), true, 'B out of sight');
    await app.evaluate((_, p) => globalThis.marbleDesktop.drag.end(p), { x: a.x + FIRST.x + 30, y: a.y + FIRST.y + 4 });
    await until(async () => (await names(app)).join() === 'Plan+Idea+Garden', 'one window, Plan first');
    assert.equal(await unreloaded(app), true, 'the page came as it was');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('Escape puts a pulled-out tab back where it was', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await twoWindows(app, drive);
    const s = await strip(app);
    const idea = s.locator('.tab', { hasText: 'Idea' });
    const box = await idea.boundingBox();
    await s.mouse.move(box.x + 30, box.y + 15);
    await s.mouse.down();
    await s.mouse.move(box.x + 460, box.y + 40, { steps: 8 });
    await until(async () => (await names(app)).join() === 'Garden,Idea,Plan', 'Idea carried out');
    // The keyboard is wherever it was; the app hears Escape there.
    await app.evaluate(() => {
      const w = [...globalThis.marbleDesktop.windows][0];
      w.strip.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    });
    await until(async () => (await names(app)).join() === 'Idea+Garden,Plan', 'Idea back in A');
    assert.deepEqual((await windows(app))[0].tabs, ['Idea', 'Garden'], 'in its place');
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.drag), null);
    // The button coming up after is nothing.
    await s.mouse.up();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal((await names(app)).join(), 'Idea+Garden,Plan');
    assert.equal(await unreloaded(app), true);
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a tab moves to a new window or another window from its menu, and Merge All Windows gathers them', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await twoWindows(app, drive);
    const press = (path) =>
      app.evaluate((_, path) => {
        const c = globalThis.marbleDesktop;
        const [win, tab, ...labels] = path;
        const w = [...c.windows][win];
        let items = w.tabMenuItems(w.tabs.find((t) => t.name === tab).id);
        let item;
        for (const label of labels) {
          item = items.find((i) => i.label === label);
          items = item.submenu;
        }
        if (item.enabled === false) return 'disabled';
        item.click(item);
        return 'pressed';
      }, path);

    assert.equal(await press([0, 'Garden', 'Move to New Window']), 'pressed');
    await until(async () => (await names(app)).join() === 'Garden,Idea,Plan', 'Garden in a new window');
    // Home is every window's own, and never moves.
    assert.equal(await app.evaluate(() => {
      const w = [...globalThis.marbleDesktop.windows][0];
      return w.tabMenuItems(w.homeTab.id).some((i) => /Move/.test(i.label ?? ''));
    }), false);

    // Garden's menu names the other windows by their open tab.
    const others = await app.evaluate(() => {
      const c = globalThis.marbleDesktop;
      const w = [...c.windows].find((w) => w.tabs[0]?.name === 'Garden');
      return w.tabMenuItems(w.tabs[0].id).find((i) => i.label === 'Move to Window').submenu.map((i) => i.label).sort();
    });
    assert.deepEqual(others, ['Idea', 'Plan']);
    const gardenAt = await app.evaluate(() => [...globalThis.marbleDesktop.windows].findIndex((w) => w.tabs[0]?.name === 'Garden'));
    assert.equal(await press([gardenAt, 'Garden', 'Move to Window', 'Plan']), 'pressed');
    await until(async () => (await names(app)).join() === 'Idea,Plan+Garden', 'Garden after Plan, its window gone');

    await app.evaluate(() => {
      const c = globalThis.marbleDesktop;
      [...c.windows][0].win.focus();
      c.focused = [...c.windows][0];
      c.mergeAll();
    });
    await until(async () => (await names(app)).join() === 'Idea+Plan+Garden', 'one window with every tab');
    assert.equal(await unreloaded(app), true);

    // Close Tabs Below.
    assert.equal(await press([0, 'Idea', 'Close Tabs Below']), 'pressed');
    await until(async () => (await names(app)).join() === 'Idea', 'Idea alone after Home');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('windows made by moving tabs come back at the next launch', async () => {
  const drive = await fakeDrive();
  const first = await launch({ drive: drive.origin });
  await twoWindows(first.app, drive);
  await first.app.evaluate(() => {
    const c = globalThis.marbleDesktop;
    const w = [...c.windows][0];
    c.moveToNewWindow(w, w.tabs[1]);
  });
  await until(async () => (await names(first.app)).join() === 'Garden,Idea,Plan', 'three windows');
  await close(first.app);
  const again = await launch({ drive: drive.origin, data: first.data });
  try {
    await until(async () => (await names(again.app)).join() === 'Garden,Idea,Plan', 'the three windows back');
    assert.ok((await windows(again.app)).every((w) => w.home), 'each with its Home');
  } finally {
    await close(again.app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});
