// The sidebar (runtime/frame.js): Home, Agents, the Drive and My Day pinned
// first, each open once; New tab and ⌘T, which take you to Home with the
// cursor in its box; back, forward and reload on the open tab; a dot on each
// tab whose chat is working or waiting on you, read from the drive's one
// agent stream; and the sidebar put away, when the page has the window.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeDrive } = require('./fake-drive');
const { Store } = require('../lib/store');
const { launch, state, until, strip, tabPage, homeReady, atRest, close, within: test } = require('./helpers');

const done = async (app, drive) => {
  await close(app);
  drive.server.closeAllConnections?.();
  drive.server.close();
};

test('+ and ⌘T go to Home with the cursor in its box; pressing Home there goes back to its launcher', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    const home = await tabPage(app, '/a/Home');
    // A box, as Home's composer is.
    await home.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="dock"><div class="field"><textarea></textarea></div></div>'));
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    await until(async () => (await state(app)).active === 1, 'Garden open');
    const s = await strip(app);
    await s.locator('.add').click();
    await until(async () => (await state(app)).active === 0, 'Home open after +');
    await until(() => home.evaluate(() => document.activeElement?.tagName === 'TEXTAREA'), 'the cursor in Home’s box');
    assert.equal((await state(app)).tabs.length, 2, '+ opened no new tab');

    // A chat left open on Home goes back to the launcher.
    await home.evaluate(() => { location.hash = '#0123456789ab'; document.activeElement.blur(); });
    await app.evaluate(() => { const w = globalThis.marbleDesktop.current(); w.select(w.tabs[0].id); });
    await app.evaluate(() => globalThis.marbleDesktop.newTab());
    await until(async () => (await state(app)).active === 0, 'Home open after ⌘T');
    await until(() => home.evaluate(() => location.hash === '' && document.activeElement?.tagName === 'TEXTAREA'), 'Home on its launcher, cursor in the box');

    await app.evaluate(() => { const w = globalThis.marbleDesktop.current(); w.select(w.tabs[0].id); });
    // Pressing Home shows it as you left it; pressed there, its launcher.
    await home.evaluate(() => { location.hash = '#0123456789ab'; });
    await s.locator('[data-pin="home"]').click();
    await until(async () => (await state(app)).active === 0, 'Home after a press');
    assert.equal(await home.evaluate(() => location.hash), '#0123456789ab', 'on the chat it was on');
    await s.locator('[data-pin="home"]').click();
    await until(() => home.evaluate(() => location.hash === ''), 'the launcher, pressed again');
  } finally {
    await done(app, drive);
  }
});

test('back, forward and reload act on the open tab, and say when they can’t', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    const s = await strip(app);
    const disabled = (which) => s.locator(`[data-nav="${which}"]`).isDisabled();
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden' && (await disabled('back')), 'Garden, with nowhere to go back to');
    assert.equal(await disabled('forward'), true);
    assert.equal(await disabled('reload'), false);

    // Garden goes on to Plan in place: now it can go back.
    await (await tabPage(app, '/a/Garden')).evaluate(() => { location.href = '/a/Plan'; });
    await until(async () => (await state(app)).tabs[1].title === 'Plan' && !(await disabled('back')), 'Plan, with Back');
    await s.locator('[data-nav="back"]').click();
    await until(async () => (await state(app)).tabs[1].title === 'Garden' && !(await disabled('forward')), 'back on Garden, with Forward');
    await s.locator('[data-nav="forward"]').click();
    await until(async () => (await state(app)).tabs[1].title === 'Plan', 'forward on Plan');

    const page = await tabPage(app, '/a/Plan');
    await page.evaluate(() => { window.mark = 'before'; });
    await s.locator('[data-nav="reload"]').click();
    await until(async () => (await tabPage(app, '/a/Plan')).evaluate(() => window.mark === undefined), 'Plan reloaded');
    // Home was never touched by any of it.
    assert.match((await state(app)).tabs[0].url, /\/a\/Home$/);
  } finally {
    await done(app, drive);
  }
});

test('a tab’s chat working, waiting on you, and a reply not read show on its tab; Agents counts the rest', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    // A chat kept in its file, and a drawer chat changing Garden.
    drive.chat({ id: 'aaaaaaaaaaaa', file: 'Chats/Protein in a steak', target: 'Home', title: 'Protein in a steak' });
    drive.chat({ id: 'bbbbbbbbbbbb', file: 'Chats/Rename the beds', target: 'Garden', title: 'Rename the beds' });
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Chats%2FProtein%20in%20a%20steak`);
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    const s = await strip(app);
    const tab = (title) => s.locator('.tab', { has: s.locator('.title', { hasText: title }) });
    await until(async () => (await s.locator('.tabs > .tab').count()) === 2 && drive.agentStreams.size === 1, 'both tabs, and the app’s one stream');
    assert.match(drive.agentTab ?? '', /^mac-[0-9a-f]{12}$/, 'the stream names the app as its tab');
    assert.ok(drive.alive >= 1, 'and says it is in use');

    drive.chat({ id: 'aaaaaaaaaaaa', running: true });
    await until(async () => (await tab('Protein in a steak').getAttribute('data-mark')) === 'working', 'the chat’s tab working');
    assert.equal(await tab('Garden').getAttribute('data-mark'), null);

    drive.chat({ id: 'bbbbbbbbbbbb', running: true });
    await until(async () => (await tab('Garden').getAttribute('data-mark')) === 'working', 'Garden working, from its drawer chat');

    drive.ask('bbbbbbbbbbbb', true);
    await until(async () => (await tab('Garden').getAttribute('data-mark')) === 'waiting', 'Garden waiting on you');
    assert.match(await tab('Garden').getAttribute('aria-label'), /waiting on you/);

    drive.ask('bbbbbbbbbbbb', false);
    drive.chat({ id: 'bbbbbbbbbbbb', running: false });
    await until(async () => (await tab('Garden').getAttribute('data-mark')) === null, 'Garden at rest');

    // The chat finishes while Garden is open: its tab wears a still ink dot,
    // and its title is set in ink, until it is looked at.
    drive.chat({ id: 'aaaaaaaaaaaa', running: false, needsReview: true, lastFinishedAt: Date.now() + 1000 });
    await until(async () => (await tab('Protein in a steak').getAttribute('data-unread')) === '' && (await tab('Protein in a steak').getAttribute('data-mark')) === 'unread', 'a reply not read');
    await tab('Protein in a steak').click();
    await until(async () => (await tab('Protein in a steak').getAttribute('data-unread')) === null, 'read once looked at');

    // A chat waiting on you that isn't open is counted on Agents, pinned
    // beside Home; Home itself wears no mark.
    const agents = s.locator('[data-pin="agents"]');
    drive.chat({ id: 'cccccccccccc', file: 'Chats/Saturday plan', target: 'Home', title: 'Saturday plan' });
    drive.ask('cccccccccccc', true);
    await until(async () => (await agents.getAttribute('data-mark')) === 'waiting', 'Agents counting it');
    assert.match(await agents.getAttribute('aria-label'), /1 chat waits on you/);
    assert.equal(await agents.locator('.n').textContent(), '1');
    drive.chat({ id: 'dddddddddddd', file: 'Chats/Flights home', target: 'Home', asking: true });
    await until(async () => (await agents.locator('.n').textContent()) === '2', 'two');
    // Opened, it is the tab's to say, not Agents'.
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Chats%2FSaturday%20plan`);
    await until(async () => (await tab('Saturday plan').getAttribute('data-mark')) === 'waiting' && (await agents.locator('.n').textContent()) === '1', 'Saturday on its own tab; Agents counts one');
    assert.equal(await agents.getAttribute('data-mark'), 'waiting');
    // A chat asked on Home doesn't make Home look busy.
    drive.chat({ id: 'eeeeeeeeeeee', file: 'Chats/Tide times', target: 'Home', running: true });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await s.locator('[data-pin="home"]').getAttribute('data-mark'), null);
  } finally {
    await done(app, drive);
  }
});

test('the four places are pinned, each open once, and links go to their pins', async () => {
  const drive = await fakeDrive();
  drive.day = 'Notes/Today';
  const { app } = await launch({ drive: drive.origin });
  try {
    const s = await strip(app);
    const drawn = () => s.locator('.pin .title').allTextContents();
    await until(async () => (await drawn()).join() === 'Home,Agents,Drive,My Day', 'four places').catch(async (e) => { throw new Error(`${e.message}: ${await drawn()}`); });
    await homeReady(app);
    // Home's page has said which page the Drive is.
    await until(() => app.evaluate(() => globalThis.marbleDesktop.store.data.driveDoc === 'Drive'), 'the Drive known');

    // Go's items, by the keys the menu holds.
    const key = (k) => app.evaluate(({ Menu }, k) => {
      const walk = (items) => items.flatMap((i) => [i, ...(i.submenu ? walk(i.submenu.items) : [])]);
      const item = walk(Menu.getApplicationMenu().items).find((i) => i.accelerator === k);
      item.click(item);
    }, k);
    for (const [n, place] of [[2, 'agents'], [3, 'drive'], [4, 'day'], [1, 'home']]) {
      await key(`CmdOrCtrl+${n}`);
      await until(async () => (await state(app)).place === place, `\u2318${n} on ${place}`);
      assert.equal(await s.locator(`[data-pin="${place}"]`).getAttribute('aria-selected'), 'true');
    }
    assert.equal((await state(app)).tabs.length, 1, 'no tab opened for any of them');
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.current().agentsTab.url.endsWith('/a/Agents')), true, 'Agents kept its page');

    // A tab's link to a folder of the Drive goes to the Drive, at that folder;
    // the tab keeps its page.
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    const garden = await tabPage(app, '/a/Garden');
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden', 'Garden open');
    await garden.evaluate(() => { location.href = '/a/Drive#/Notes'; });
    await until(async () => (await state(app)).place === 'drive', 'the Drive, from a link');
    // Its first load may still be ending, which says the plain address once more.
    await until(() => app.evaluate(() => globalThis.marbleDesktop.current().active().url.endsWith('/a/Drive#/Notes')), 'at that folder');
    assert.deepEqual((await state(app)).tabs.map((t) => t.title), ['Home', 'Garden']);
    // Pressed again there, its top folder.
    await s.locator('[data-pin="drive"]').click();
    await until(() => app.evaluate(() => /#\/$/.test(globalThis.marbleDesktop.current().active().url)), 'the top of the Drive');

    // A new day: My Day opens the new page the next time it is gone to.
    drive.day = 'Notes/Tomorrow';
    await app.evaluate(() => globalThis.marbleDesktop.checkDay());
    await key('CmdOrCtrl+4');
    await until(() => app.evaluate(() => globalThis.marbleDesktop.current().active().url.endsWith('/a/Notes/Tomorrow')), 'the new day');
    // A drive with no day has no My Day, and \u23184 is then the first tab.
    drive.day = null;
    await app.evaluate(() => globalThis.marbleDesktop.checkDay());
    await until(async () => (await drawn()).join() === 'Home,Agents,Drive', 'three places');
    assert.equal((await state(app)).place, 'home', 'and you are on Home');
    await key('CmdOrCtrl+4');
    await until(async () => (await state(app)).active === 1, '\u23184 on Garden');
  } finally {
    await done(app, drive);
  }
});

const placed = (app) => app.evaluate(() => {
  const w = globalThis.marbleDesktop.current();
  return { strip: w.strip.getBounds(), page: w.active().view.getBounds(), size: w.win.getContentSize(), top: w.win.contentView.children.at(-1) === w.strip };
});

test('one column down the left, a tab to a row, and tabs drag along it', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    for (const name of ['Garden', 'Plan', 'Idea']) await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/${name}`);
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Garden,Plan,Idea', 'three tabs after Home');
    const s = await strip(app);
    const at = await placed(app);
    assert.equal(at.strip.x, 0);
    assert.equal(at.strip.height, at.size[1], 'the column runs the window\u2019s height');
    assert.equal(at.page.x, at.strip.width, 'the page beside it');
    assert.equal(at.page.y, 0);
    await atRest(s);
    const rows = await s.evaluate(() => [...document.querySelectorAll('.pin, .tabs > .tab, .add')].map((el) => el.getBoundingClientRect().top));
    for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i] > rows[i - 1], `row ${i} below row ${i - 1}`);

    // Drag Garden down past Idea: it lands last.
    const garden = await s.locator('.tab').nth(0).boundingBox();
    const idea = await s.locator('.tab').nth(2).boundingBox();
    await s.mouse.move(garden.x + 40, garden.y + 12);
    await s.mouse.down();
    await s.mouse.move(garden.x + 40, garden.y + 30, { steps: 3 });
    await s.mouse.move(garden.x + 40, idea.y + idea.height - 6, { steps: 6 });
    await s.mouse.up();
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Plan,Idea,Garden', 'Garden moved down the column');
  } finally {
    await done(app, drive);
  }
});

test('put away, the page has the window and the sidebar\u2019s head sits in its bar, or over it where it has none', async () => {
  const drive = await fakeDrive();
  const { app, data } = await launch({ drive: drive.origin });
  let again = null;
  try {
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    const page = await tabPage(app, '/a/Garden');
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden', 'Garden open');
    const s = await strip(app);
    await s.locator('.side-toggle').click();
    // This page has no bar of its own: the head is one, with its name.
    await until(() => s.evaluate(() => document.documentElement.hasAttribute('data-away')), 'the sidebar away');
    let at = await placed(app);
    assert.deepEqual([at.strip.x, at.strip.width, at.strip.height], [0, at.size[0], 44]);
    assert.deepEqual([at.page.x, at.page.y, at.page.width, at.page.height], [0, 44, at.size[0], at.size[1] - 44]);
    assert.equal(await s.locator('.where').textContent(), 'Garden');
    assert.equal(await s.locator('.pins').isVisible(), false);

    // Its bar comes up (runtime/shell.js says so on the page): the page takes
    // the whole window, and leaves room in its bar for the head over it.
    const inset = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--marble-frame-inset').trim());
    assert.equal(await inset(), '');
    await page.evaluate(() => document.documentElement.classList.add('marble-shell-open'));
    await until(async () => (await placed(app)).page.y === 0, 'the page under the head');
    at = await placed(app);
    assert.equal(at.page.height, at.size[1]);
    assert.equal(at.top, true, 'the head over the page');
    await until(async () => parseInt(await inset(), 10) === at.strip.width - 8, 'the room its bar leaves');
    const right = await s.evaluate(() => Math.max(...[...document.querySelectorAll('.nav button')].map((b) => b.getBoundingClientRect().right)));
    assert.ok(right <= at.strip.width, 'every button of the head in sight');
    // A new page asks for its room again.
    await page.evaluate(() => { location.href = '/a/Plan'; });
    const plan = await tabPage(app, '/a/Plan');
    await plan.evaluate(() => document.documentElement.classList.add('marble-shell-open'));
    await until(() => plan.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--marble-frame-inset').trim() !== ''), 'Plan\u2019s bar told too');

    // Kept for the next launch, and back with the same button.
    await close(app);
    again = await launch({ drive: drive.origin, data });
    const s2 = await strip(again.app);
    await until(() => s2.evaluate(() => document.documentElement.hasAttribute('data-away')), 'still away');
    await s2.locator('.side-toggle').click();
    await until(() => s2.evaluate(() => !document.documentElement.hasAttribute('data-away')), 'the sidebar back');
    at = await placed(again.app);
    assert.equal(at.page.x, at.strip.width);
  } finally {
    await done(again?.app ?? app, drive);
  }
});

test('what an earlier app saved opens here: tabs in their places, the open one open, and its file kept', async () => {
  const drive = await fakeDrive();
  drive.day = 'Days/Thursday';
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-desktop-test-'));
  const a = (doc) => `${drive.origin}/a/${doc}`;
  // As 0.2 wrote it: Agents opened as a tab of its own before it was pinned,
  // the tabs along the top, one window on Home and one on a tab.
  const old = {
    drive: drive.origin, key: null, tabsOnSide: false, sideWidth: 300,
    windows: [
      { bounds: { x: 40, y: 40, width: 1000, height: 700 }, tabs: [a('Agents'), a('Garden'), a('Drive'), a('Days%2FThursday'), a('Notes%2FPlan')], active: 4, home: false, pinned: null },
      { bounds: { x: 80, y: 80, width: 1000, height: 700 }, tabs: [a('Notes%2FDeep%2FIdea')], active: 0, home: true, pinned: 'home' },
      { bounds: { x: 90, y: 90, width: 1000, height: 700 }, tabs: [a('Garden'), `${a('Drive')}#Notes`], active: 1, home: false, pinned: null },
    ],
    closed: [a('Old'), { url: a('Garden'), title: 'Garden', closedAt: 1 }],
  };
  const text = JSON.stringify(old, null, 2);
  fs.writeFileSync(path.join(data, 'marble.json'), text);
  const { app } = await launch({ drive: drive.origin, data });
  try {
    const windows = () => app.evaluate(() => [...globalThis.marbleDesktop.windows].map((w) => ({ tabs: w.tabs.map((t) => decodeURIComponent(new URL(t.url).pathname)), open: w.active()?.pin ?? decodeURIComponent(new URL(w.active().url).pathname), places: [...w.places.keys()] })));
    const got = await until(async () => { const w = await windows(); return w.length === 3 && w.every((x) => x.places.length === 4 && !x.tabs.some((t) => ['/a/Drive', '/a/Days/Thursday'].includes(t))) && w; }, 'the windows, the Drive and the day in their places');
    assert.deepEqual(got.map((w) => w.tabs), [['/a/Garden', '/a/Notes/Plan'], ['/a/Notes/Deep/Idea'], ['/a/Garden']]);
    assert.deepEqual(got.map((w) => w.open), ['/a/Notes/Plan', 'home', 'drive']);
    assert.ok(await app.evaluate(() => [...globalThis.marbleDesktop.windows][2].active().url.endsWith('/a/Drive#Notes')), 'the Drive at the folder it was on');
    for (const w of got) assert.deepEqual([...w.places].sort(), ['agents', 'day', 'drive', 'home']);
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.store.recentClosed(5).length), 2);
    assert.equal(fs.readFileSync(path.join(data, 'marble-before-0.4.json'), 'utf8'), text);
  } finally {
    await done(app, drive);
  }
  // Opened again, the kept file is still the earlier app's.
  assert.equal(new Store(data).data.layout, 'sidebar');
  assert.equal(fs.readFileSync(path.join(data, 'marble-before-0.4.json'), 'utf8'), text);
});

test('the sidebar dragged wide in a small window stops where the page needs the room, and stays', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    const s = await strip(app);
    await app.evaluate(() => globalThis.marbleDesktop.current().win.setContentSize(1000, 600));
    await until(async () => (await placed(app)).size[0] === 1000, 'a window 1000 wide');
    for (const px of [260, 300, 360, 440]) await app.evaluate((_, w) => globalThis.marbleDesktop.setSideWidth(w), px);
    const at = await placed(app);
    assert.equal(at.strip.width, 280);
    assert.equal(at.page.x, 280);
    assert.equal(at.page.width, 720);
    assert.equal(await s.evaluate(() => document.documentElement.hasAttribute('data-away')), false);
    // The width you asked for is kept for a window with the room.
    await app.evaluate(() => globalThis.marbleDesktop.setSideWidth(330));
    await app.evaluate(() => globalThis.marbleDesktop.current().win.setContentSize(1100, 600));
    await until(async () => (await placed(app)).strip.width === 330, 'its own width again');
  } finally {
    await done(app, drive);
  }
});

test('in a window too narrow for both, the sidebar goes by itself and comes out over the page', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    const s = await strip(app);
    const away = () => s.evaluate(() => document.documentElement.hasAttribute('data-away'));
    await until(async () => (await state(app)).tabs[1]?.title === 'Garden' && !(await away()), 'the sidebar beside Garden');
    await app.evaluate(() => globalThis.marbleDesktop.current().win.setContentSize(820, 600));
    await until(away, 'away for want of room');
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.sidebarAway()), false, 'not by your choice');
    const wide = (await placed(app)).page.width;
    await s.locator('.side-toggle').click();
    await until(async () => !(await away()), 'out over the page');
    const at = await placed(app);
    assert.equal(at.page.width, wide, 'the page did not move for it');
    assert.equal(at.top, true);
    assert.equal(at.strip.height, at.size[1]);
    await s.locator('[data-pin="agents"]').click();
    await until(async () => (await state(app)).place === 'agents' && (await away()), 'Agents, and the sidebar gone back');
    await app.evaluate(() => globalThis.marbleDesktop.current().win.setContentSize(1280, 700));
    await until(async () => !(await away()), 'back beside the page');
  } finally {
    await done(app, drive);
  }
});
