// Tabs in project groups: each project's tabs together under its name, which
// folds it; no name cut short; the column dragged wider; the tabs closed
// lately at its foot; and closing a tab goes back to the one before it.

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
  const tints = [{ path: 'Acme', hex: '#d067bd' }, { path: 'Research/Marble', hex: '#7e91a3' }];
  assert.deepEqual(groupOf('Acme/Orchard/Season Plan Comparison', { tints }), { key: 'Acme/Orchard', name: 'Orchard', color: '#d067bd' });
  assert.deepEqual(groupOf('Research/Marble/Publication/Framing', { tints }), { key: 'Research/Marble', name: 'Marble', color: '#7e91a3' });
  assert.equal(groupOf("Dora's Days/today", {}).name, "Dora's Days");
  assert.deepEqual(groupOf('Agents', {}), { key: '', name: 'This drive', color: null });
  // A realm's colour when the folder has no tint of its own.
  assert.equal(groupOf('Research/Field Notes/Plan', { realms: { Research: 'research' } }).color, '#2f6f5b');
  // Work in a folder of its own counts from inside it.
  const work = 'Drive';
  assert.deepEqual(groupOf('Drive/Acme/Orchard/Season Plan', { work, tints: [{ path: 'Drive/Acme', hex: '#d067bd' }] }), { key: 'Drive/Acme/Orchard', name: 'Orchard', color: '#d067bd' });
  assert.equal(groupOf('Drive/Research/Field Notes/Plan', { work, realms: { 'Drive/Research': 'research' } }).color, '#2f6f5b');
  assert.equal(groupOf('Drive/Reading List', { work }).name, 'Drive');
  assert.equal(groupOf("Dora's Days/today", { work }).name, "Dora's Days");
  // A chat's file sits with the app it works on; one asked on Home in Chats.
  assert.equal(groupOf('Chats/Weekly Todos Review', { about: 'Acme/Orchard/Season Plan Comparison', home: 'Chat' }).name, 'Orchard');
  assert.equal(groupOf('Chats/Protein in a steak', { about: 'Chat', home: 'Chat' }).name, 'Chats');
  assert.equal(groupOf('Chats/Protein in a steak', {}).name, 'Chats');
  // The drive's own pages sorted into folders are still the drive's own.
  assert.equal(groupOf('Apps/Agents', {}).name, 'This drive');
  assert.equal(groupOf('System/Design System', { work }).name, 'This drive');
  assert.equal(groupOf('Chats/Protein in a steak', { about: 'Apps/Chat', home: 'Chat' }).name, 'Chats');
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
    await open(app, `${drive.origin}/a/Acme%2FOrchard%2FSeason%20Plan%20Comparison%20of%20Neighbours%E2%80%99%20Kitchen%20Gardens`);
    await open(app, `${drive.origin}/a/Garden`);
    await open(app, `${drive.origin}/a/Acme%2FOrchard%2FPaper`);
    await until(async () => (await titles(app)) === 'Home,Season Plan Comparison of Neighbours’ Kitchen Gardens,Paper,Garden', 'Orchard’s two together');
    const s = await strip(app);
    await until(async () => (await s.locator('.group-head').count()) === 2, 'Orchard’s name over its two, and the drive’s over Garden');
    assert.deepEqual(await s.locator('.group-head .name').allTextContents(), ['Orchard', 'This drive']);
    // No name is cut short, once the frame is at rest (a tab just opened is
    // still opening its room).
    await atRest(s);
    const cut = () => s.evaluate(() => [...document.querySelectorAll('.tab:not([hidden]) .title')].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent));
    assert.deepEqual(await cut(), []);
    assert.equal(await s.locator('.tab:not([hidden]) .title', { hasText: 'Season Plan Comparison of Neighbours’ Kitchen Gardens' }).count(), 1);
    // A long name takes two lines.
    const lines = await s.locator('.tab .title', { hasText: 'Kitchen Gardens' }).evaluate((t) => Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)));
    assert.ok(lines >= 2, `a long name wraps (${lines} lines)`);
    // Its name folds the group, keeping the open tab in sight; again opens it.
    await s.locator('.group-head', { hasText: 'Orchard' }).click();
    await until(async () => (await s.locator('.tab:not([hidden])').count()) === 2, 'Orchard folded but its open Paper');
    assert.equal(await s.locator('.group-head', { hasText: 'Orchard' }).getAttribute('aria-expanded'), 'false');
    await s.locator('.group-head', { hasText: 'Orchard' }).click();
    await until(async () => (await s.locator('.tab:not([hidden])').count()) === 3, 'Orchard open again');
    // The column drags wider, and the page moves over for it.
    await app.evaluate(() => globalThis.marbleDesktop.setSideWidth(360));
    const width = await app.evaluate(() => globalThis.marbleDesktop.current().strip.getBounds().width);
    // All of it, or all the page can spare on a small screen (GitHub's Macs
    // are 1024 across).
    const across = await app.evaluate(() => globalThis.marbleDesktop.current().win.getContentSize()[0]);
    assert.equal(width, Math.min(360, across - 720));
    const pageX = await app.evaluate(() => globalThis.marbleDesktop.current().active().view.getBounds().x);
    assert.equal(pageX, width);
  } finally {
    await done(app, drive);
  }
});

test('a folded group says how many tabs it holds and wears their marks', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    drive.chat({ id: 'aaaaaaaaaaaa', file: 'Chats/Rate the labels', target: 'Acme/Orchard/Analysis', title: 'Rate the labels' });
    await open(app, `${drive.origin}/a/Acme%2FOrchard%2FAnalysis`);
    await open(app, `${drive.origin}/a/Chats%2FRate%20the%20labels`);
    await open(app, `${drive.origin}/a/Garden`);
    const s = await strip(app);
    await until(async () => (await titles(app)) === 'Home,Analysis,Rate the labels,Garden', 'the chat with the app it works on');
    // The conversation itself says it asks, so a stream that opens again
    // reads it from the list too.
    await until(async () => {
      drive.chat({ id: 'aaaaaaaaaaaa', asking: true });
      drive.ask('aaaaaaaaaaaa', true);
      return (await app.evaluate(() => globalThis.marbleDesktop.agents?.markFor('Chats/Rate the labels').mark)) === 'waiting';
    }, 'the chat waiting, as the app hears it');
    const orchard = s.locator('.group-head', { hasText: 'Orchard' });
    await orchard.click();
    await until(async () => (await orchard.getAttribute('data-state')) === 'folded', 'folded');
    assert.equal(await orchard.getAttribute('data-mark'), 'waiting');
    assert.equal(await orchard.locator('.n').textContent(), '2');
    assert.match(await orchard.getAttribute('aria-label'), /Orchard, 2 tabs, waiting on you/);
    // Its menu names each tab, with what its chat is doing.
    const items = await app.evaluate(() => globalThis.marbleDesktop.current().groupMenuItems('Acme/Orchard').filter((i) => i.label).map((i) => `${i.label} ${i.sublabel ?? ''}`));
    assert.ok(items.some((i) => i.startsWith('Rate the labels') && /waiting on you/i.test(i)), items.join('; '));
  } finally {
    await done(app, drive);
  }
});

test('Agents is pinned beside Home; closing a tab goes back to the one before it; ⌃Tab to the one used last', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    const s = await strip(app);
    await until(async () => !(await s.locator('[data-pin="agents"]').isHidden()), 'Agents beside Home');
    // Its address opens the pin, never a second tab.
    await open(app, `${drive.origin}/a/Agents`);
    await until(async () => (await state(app)).place === 'agents', 'Agents open');
    assert.equal((await state(app)).tabs.length, 1, 'no Agents tab beside the pin');
    await open(app, `${drive.origin}/a/Garden`);
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.select(w.agentsTab.id);
      w.close(w.agentsTab.id);
    });
    assert.equal((await state(app)).place, 'agents', 'Agents never closes');

    await open(app, `${drive.origin}/a/Plan`);
    await open(app, `${drive.origin}/a/Notes`);
    await until(async () => (await titles(app)) === 'Home,Garden,Plan,Notes', 'three tabs');
    // The open tab is always drawn in a colour you can see, even on a page
    // that paints no background of its own.
    await until(async () => (await (await strip(app)).locator('.tab[aria-selected="true"]').evaluate((el) => getComputedStyle(el).backgroundColor)) !== 'rgba(0, 0, 0, 0)', 'the open tab, drawn');
    // ⌘2 is Agents; this drive has no day, so ⌘4 is the first tab drawn.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(1));
    assert.equal((await state(app)).place, 'agents');
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(3));
    await until(async () => (await state(app)).active === 1, '⌘4 on Garden');

    // Garden, then Notes: closing Notes goes back to Garden, not to Plan
    // beside it.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(5));
    await until(async () => (await state(app)).active === 3, 'Notes open');
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.close(w.activeId);
    });
    await until(async () => (await titles(app)) === 'Home,Garden,Plan' && (await state(app)).active === 1, 'back on Garden');

    // A chat started from Home closes back to where you were before Home.
    await app.evaluate(() => globalThis.marbleDesktop.goPlace('home'));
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
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(4));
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

test('the tabs closed lately sit at the foot, with when, and open again', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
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
