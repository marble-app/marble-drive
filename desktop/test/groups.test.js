// Tabs in project groups, by their whole names (The Island, "Tabs by
// project"): a tab's group is its folder two levels down, the app keeps a
// group's tabs together, and no tab's name is cut short. Along the top, what
// doesn't fit folds into its group's name or the Tabs button, which keep
// their marks; a group's name opens the tab there that waits on you. Down the
// side, a group's name folds it, the column drags wider, and the tabs closed
// lately sit at its foot. Agents is pinned beside Home; closing a tab goes
// back to the one before it; ⌃Tab goes back to the tab used last.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, state, until, strip, close, within: test, atRest } = require('./helpers');
const { groupOf, grouped } = require('../lib/groups');
const { Store } = require('../lib/store');

const done = async (app, drive) => {
  await close(app);
  drive.server.closeAllConnections?.();
  drive.server.close();
};
const open = (app, url) => app.evaluate((_, u) => globalThis.marbleDesktop.newTab(u), url);
const titles = async (app) => (await state(app)).tabs.map((t) => t.title).join();

test('a tab’s group is its folder two levels down, in the colour the Drive gives it', () => {
  const tints = [{ path: 'Ai2', hex: '#d067bd' }, { path: 'Research/Marble', hex: '#7e91a3' }];
  assert.deepEqual(groupOf('Ai2/AstaUI/Workflow Matching Analysis', { tints }), { key: 'Ai2/AstaUI', name: 'AstaUI', color: '#d067bd' });
  assert.deepEqual(groupOf('Research/Marble/Marble for Publication/Framing', { tints }), { key: 'Research/Marble', name: 'Marble', color: '#7e91a3' });
  assert.equal(groupOf("Bryan's Days/today", {}).name, "Bryan's Days");
  assert.deepEqual(groupOf('Agents', {}), { key: '', name: 'This drive', color: null });
  // A realm's colour when the folder has no tint of its own.
  assert.equal(groupOf('Research/Elicitive UI/Plan', { realms: { Research: 'research' } }).color, '#2f6f5b');
  // A chat's file sits with the app it works on; one asked on Home in Chats.
  assert.equal(groupOf('Chats/Data Analysis Todos Review', { about: 'Ai2/AstaUI/Workflow Matching Analysis', home: 'Chat' }).name, 'AstaUI');
  assert.equal(groupOf('Chats/Protein in a steak', { about: 'Chat', home: 'Chat' }).name, 'Chats');
  assert.equal(groupOf('Chats/Protein in a steak', {}).name, 'Chats');
  // Each group's tabs together, where its first tab stands.
  const tabs = ['a/x/1', 'b/y/1', 'a/x/2', 'c/z/1', 'b/y/2'];
  assert.deepEqual(grouped(tabs, (t) => t.split('/').slice(0, 2).join('/')), ['a/x/1', 'a/x/2', 'b/y/1', 'b/y/2', 'c/z/1']);
});

test('the tabs closed lately keep their names and when they closed, and any one of them opens again', () => {
  const store = new Store('/nonexistent-marble-test');
  store.saveSoon = () => {};
  store.pushClosed('http://d/a/Old');
  store.pushClosed({ url: 'http://d/a/Plan', title: 'Plan' });
  store.pushClosed({ url: 'http://d/a/Garden', title: 'Garden' });
  store.pushClosed({ url: 'http://d/a/Plan', title: 'Plan' });
  const list = store.recentClosed(5);
  assert.deepEqual(list.map((c) => c.title || c.url), ['Plan', 'Garden', 'http://d/a/Old'], 'newest first, a page closed twice listed once');
  assert.ok(list[0].closedAt > 0);
  assert.equal(store.popClosed(list[1].at), 'http://d/a/Garden');
  assert.deepEqual(store.recentClosed(5).map((c) => c.title || c.url), ['Plan', 'http://d/a/Old']);
  assert.equal(store.popClosed(), 'http://d/a/Plan');
});

test('a project’s tabs sit together, by their whole names, under its name', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await open(app, `${drive.origin}/a/Ai2%2FAstaUI%2FWorkflow%20Matching%20Analysis%20of%20Scientists%E2%80%99%20Personal%20Interfaces`);
    await open(app, `${drive.origin}/a/Garden`);
    await open(app, `${drive.origin}/a/Ai2%2FAstaUI%2FPaper`);
    await until(async () => (await titles(app)) === 'Home,Workflow Matching Analysis of Scientists’ Personal Interfaces,Paper,Garden', 'AstaUI’s two together');
    const s = await strip(app);
    await until(async () => (await s.locator('.group-head:not([hidden])').count()) === 1, 'AstaUI’s name over its two; Garden a group of one');
    assert.equal(await s.locator('.group-head:not([hidden]) .name').textContent(), 'AstaUI');
    // No name drawn is cut short, top or side, once the frame is at rest (a
    // tab just opened is still opening its room).
    await atRest(s);
    const cut = () => s.evaluate(() => [...document.querySelectorAll('.tab:not([hidden]) .title')].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent));
    assert.deepEqual(await cut(), []);
    assert.equal(await s.locator('.tab:not([hidden]) .title', { hasText: 'Workflow Matching Analysis of Scientists’ Personal Interfaces' }).count(), 1);
    await app.evaluate(() => globalThis.marbleDesktop.setTabsOnSide(true));
    await until(() => s.evaluate(() => document.documentElement.hasAttribute('data-side')), 'down the side');
    await atRest(s);
    assert.deepEqual(await cut(), []);
    // A long name takes two lines down the side.
    const lines = await s.locator('.tab .title', { hasText: 'Personal Interfaces' }).evaluate((t) => Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)));
    assert.ok(lines >= 2, `a long name wraps (${lines} lines)`);
    // Its name folds the group, keeping the open tab in sight; again opens it.
    await s.locator('.group-head', { hasText: 'AstaUI' }).click();
    await until(async () => (await s.locator('.tab:not([hidden])').count()) === 2, 'AstaUI folded but its open Paper');
    assert.equal(await s.locator('.group-head', { hasText: 'AstaUI' }).getAttribute('aria-expanded'), 'false');
    await s.locator('.group-head', { hasText: 'AstaUI' }).click();
    await until(async () => (await s.locator('.tab:not([hidden])').count()) === 3, 'AstaUI open again');
    // The column drags wider, and the page moves over for it.
    await app.evaluate(() => globalThis.marbleDesktop.setSideWidth(360));
    const width = await app.evaluate(() => globalThis.marbleDesktop.current().strip.getBounds().width);
    assert.equal(width, 360);
    const pageX = await app.evaluate(() => globalThis.marbleDesktop.current().active().view.getBounds().x);
    assert.equal(pageX, 360);
  } finally {
    await done(app, drive);
  }
});

test('along the top, what doesn’t fit folds away with its marks, and a group’s name opens the tab that waits on you', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    drive.chat({ id: 'aaaaaaaaaaaa', file: 'Chats/Rate the labels', target: 'Ai2/AstaUI/Analysis', title: 'Rate the labels' });
    await app.evaluate(() => globalThis.marbleDesktop.current().win.setSize(900, 600));
    await open(app, `${drive.origin}/a/Ai2%2FAstaUI%2FAnalysis%20of%20the%20Workflows%20Scientists%20Keep`);
    await open(app, `${drive.origin}/a/Chats%2FRate%20the%20labels`);
    await open(app, `${drive.origin}/a/Ai2%2FAstaUI%2FThe%20Paper%20for%20HAIC%20Twenty%20Twenty%20Seven`);
    await open(app, `${drive.origin}/a/Research%2FMarble%2FMarble%20around%20Home%20and%20the%20Island`);
    await open(app, `${drive.origin}/a/Research%2FMarble%2FThe%20Island%20Mockups%20Every%20Shape`);
    await open(app, `${drive.origin}/a/Notes%2FSketches%2FA%20Long%20Page%20About%20Nothing%20in%20Particular`);
    const s = await strip(app);
    // Their pages loaded, so each tab has its page's name.
    await until(async () => (await state(app)).tabs.some((t) => t.title === 'A Long Page About Nothing in Particular') && (await state(app)).tabs.length === 7, 'six tabs and Home, named');
    // The app hears chats on one stream; the wait is told until the app has
    // it (a stream that reconnects would miss one told only once).
    // The conversation itself says it asks, so a stream that opens again
    // reads it from the list too.
    await until(async () => {
      drive.chat({ id: 'aaaaaaaaaaaa', asking: true });
      drive.ask('aaaaaaaaaaaa', true);
      return (await app.evaluate(() => globalThis.marbleDesktop.agents?.markFor('Chats/Rate the labels').mark)) === 'waiting';
    }, 'the chat waiting, as the app hears it').catch((e) => {
      throw new Error(`${e.message} (streams open: ${drive.agentStreams.size}, alive posts: ${drive.alive})`);
    });
    // Never a name cut short; what doesn't fit is folded, and counted.
    const cut = () => s.evaluate(() => [...document.querySelectorAll('.tab:not([hidden]) .title')].filter((t) => t.scrollWidth > t.clientWidth + 1).length);
    await until(async () => (await s.locator('.tab[hidden], .group-head[data-state="folded"]').count()) > 0, 'something folded in a narrow window');
    await atRest(s);
    assert.equal(await cut(), 0);
    // AstaUI folded into its name wears the ring of the chat that waits.
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.select(w.tabs.find((t) => t.name.includes('A Long Page')).id);
    });
    const asta = s.locator('.group-head', { hasText: 'AstaUI' });
    await until(async () => (await asta.getAttribute('data-state')) === 'folded' || (await s.locator('.all').getAttribute('data-mark')) === 'waiting', 'AstaUI folded, or in the Tabs button, ringed');
    if ((await asta.getAttribute('data-state')) === 'folded' && !(await asta.isHidden())) {
      assert.equal(await asta.getAttribute('data-mark'), 'waiting');
      // Its name opens the chat that waits, not the tab used last.
      await asta.click();
      await until(async () => (await state(app)).tabs[(await state(app)).active]?.title === 'Rate the labels', 'the waiting chat open');
    }
    // The Tabs button lists every tab, with what its chat is doing.
    const items = () => app.evaluate(() => globalThis.marbleDesktop.current().allMenuItems().filter((i) => i.label).map((i) => [i.label, i.sublabel ?? null]));
    await until(async () => (await items()).some(([label, sub]) => label.startsWith('Rate the labels') && /waiting on you/i.test(`${label} ${sub}`)), 'the waiting chat’s row saying so');
    assert.ok((await items()).some(([label]) => label === 'AstaUI'), 'groups named in the menu');
  } finally {
    await done(app, drive);
  }
});

test('Agents is pinned beside Home; closing a tab goes back to the one before it; ⌃Tab to the one used last', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    const s = await strip(app);
    await until(async () => !(await s.locator('.agents-tab').isHidden()), 'Agents beside Home');
    // Its address opens the pin, never a second tab.
    await open(app, `${drive.origin}/a/Agents`);
    await until(async () => (await state(app)).agents === true, 'Agents open');
    assert.equal((await state(app)).tabs.length, 1, 'no Agents tab beside the pin');
    await open(app, `${drive.origin}/a/Garden`);
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.select(w.agentsTab.id);
      w.close(w.agentsTab.id);
    });
    assert.equal((await state(app)).agents, true, 'Agents never closes');

    await open(app, `${drive.origin}/a/Plan`);
    await open(app, `${drive.origin}/a/Notes`);
    await until(async () => (await titles(app)) === 'Home,Garden,Plan,Notes', 'three tabs');
    // The open tab is always drawn in a colour you can see, even on a page
    // that paints no background of its own.
    await until(async () => (await (await strip(app)).locator('.tab[aria-selected="true"]').evaluate((el) => getComputedStyle(el).backgroundColor)) !== 'rgba(0, 0, 0, 0)', 'the open tab, drawn');
    // ⌘2 is Agents, ⌘3 the first tab drawn.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(1));
    assert.equal((await state(app)).agents, true);
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(2));
    await until(async () => (await state(app)).active === 1, '⌘3 on Garden');

    // Garden, then Notes: closing Notes goes back to Garden, not to Plan
    // beside it.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(4));
    await until(async () => (await state(app)).active === 3, 'Notes open');
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.close(w.activeId);
    });
    await until(async () => (await titles(app)) === 'Home,Garden,Plan' && (await state(app)).active === 1, 'back on Garden');

    // A chat started from Home closes back to where you were before Home.
    await app.evaluate(() => globalThis.marbleDesktop.goHome());
    await until(async () => (await state(app)).active === 0, 'Home');
    await open(app, `${drive.origin}/a/Chats%2FA%20question`);
    await until(async () => (await titles(app)).endsWith('A question'), 'the chat open');
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.close(w.activeId);
    });
    await until(async () => (await state(app)).active === 1, 'back on Garden, past Home');

    // ⌘` and ⌘⇧`: the next tab and the one before, as drawn, from the
    // menu bar's own items, so the keys are the ones the menu holds.
    const byKey = (key) => app.evaluate(({ Menu }, key) => {
      const walk = (items) => items.flatMap((i) => [i, ...(i.submenu ? walk(i.submenu.items) : [])]);
      const item = walk(Menu.getApplicationMenu().items).find((i) => i.accelerator === key);
      if (!item) return 'missing';
      item.click(item);
      return item.visible ? 'shown' : 'hidden';
    }, key);
    // From Garden, where closing the chat left us.
    assert.equal(await byKey('CmdOrCtrl+`'), 'shown');
    await until(async () => (await state(app)).active === 2, '⌘` on to Plan');
    assert.equal(await byKey('CmdOrCtrl+`'), 'shown');
    await until(async () => (await state(app)).active === 0, '⌘` past the last tab, round to Home');
    assert.equal(await byKey('CmdOrCtrl+Shift+`'), 'shown');
    await until(async () => (await state(app)).active === 2, '⌘⇧` back, round to Plan');
    assert.equal(await byKey('CmdOrCtrl+Shift+['), 'hidden');
    await until(async () => (await state(app)).active === 1, '⌘⇧[ still steps back');

    // ⌃Tab: the tab used before; again quickly, the one before that.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(3));
    await until(async () => (await state(app)).active === 2, 'Plan open');
    await app.evaluate(() => globalThis.marbleDesktop.current().recentStep(1));
    await until(async () => (await state(app)).active === 1, '⌃Tab back to Garden');
    await app.evaluate(() => globalThis.marbleDesktop.current().recentStep(1));
    await until(async () => (await state(app)).active === 0, 'again, on to Home');
    // Once the walk ends, ⌃Tab goes back to Plan, where it began.
    await new Promise((r) => setTimeout(r, 1400));
    await app.evaluate(() => globalThis.marbleDesktop.current().recentStep(1));
    await until(async () => (await state(app)).active === 2, 'back to Plan');
  } finally {
    await done(app, drive);
  }
});

test('down the side, the tabs closed lately sit at the foot, with when, and open again', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await app.evaluate(() => globalThis.marbleDesktop.setTabsOnSide(true));
    await open(app, `${drive.origin}/a/Garden`);
    await open(app, `${drive.origin}/a/Plan`);
    await until(async () => (await titles(app)) === 'Home,Garden,Plan', 'two tabs');
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.close(w.tabs.find((t) => t.name === 'Garden').id);
    });
    const s = await strip(app);
    const foot = s.locator('.closed');
    await until(async () => !(await foot.isHidden()), 'Recently closed at the foot');
    if ((await s.locator('.closed-head').getAttribute('aria-expanded')) !== 'true') await s.locator('.closed-head').click();
    const row = s.locator('.gone', { hasText: 'Garden' });
    await until(async () => (await row.count()) === 1, 'Garden listed');
    assert.match(await row.locator('.when').textContent(), /^Closed (at|yesterday|on)/);
    await row.click();
    await until(async () => (await titles(app)) === 'Home,Plan,Garden' || (await titles(app)) === 'Home,Garden,Plan', 'Garden open again');
    await until(async () => (await s.locator('.gone', { hasText: 'Garden' }).count()) === 0, 'and off the list');
  } finally {
    await done(app, drive);
  }
});
