// The frame (runtime/frame.js, Marble around Home stage 3): Home pinned first,
// with + and ⌘T taking you there and the cursor in its box; back, forward and
// reload on the open tab; a dot on each tab whose chat is working or waiting
// on you, read from the drive's one agent stream; and the tabs along the top
// or down the side.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, state, until, strip, tabPage, close, within: test } = require('./helpers');

const done = async (app, drive) => {
  await close(app);
  drive.server.closeAllConnections?.();
  drive.server.close();
};

test('+ and ⌘T go to Home with the cursor in its box; Go › Home too', async () => {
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
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(1));
    await app.evaluate(() => globalThis.marbleDesktop.newTab());
    await until(async () => (await state(app)).active === 0, 'Home open after ⌘T');
    await until(() => home.evaluate(() => location.hash === '' && document.activeElement?.tagName === 'TEXTAREA'), 'Home on its launcher, cursor in the box');

    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(1));
    await app.evaluate(() => globalThis.marbleDesktop.goHome());
    await until(async () => (await state(app)).active === 0, 'Home after Go › Home');
    // Pressing the Home tab shows it.
    await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(1));
    await s.locator('.home-tab').click();
    await until(async () => (await state(app)).active === 0, 'Home after a press');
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
    const agents = s.locator('.agents-tab');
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
    assert.equal(await s.locator('.home-tab').getAttribute('data-mark'), null);
  } finally {
    await done(app, drive);
  }
});

test('tabs go down the side and back to the top, and drag down the column', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    for (const name of ['Garden', 'Plan', 'Idea']) await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/${name}`);
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Garden,Plan,Idea', 'three tabs after Home');
    const s = await strip(app);
    await app.evaluate(() => globalThis.marbleDesktop.setTabsOnSide(true));
    await until(() => s.evaluate(() => document.documentElement.hasAttribute('data-side')), 'the frame on the side');
    const bounds = await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      return { strip: w.strip.getBounds(), page: w.active().view.getBounds(), size: w.win.getContentSize() };
    });
    assert.equal(bounds.strip.x, 0);
    assert.equal(bounds.strip.height, bounds.size[1], 'the column runs the window’s height');
    assert.equal(bounds.page.x, bounds.strip.width, 'the page beside it');
    assert.equal(bounds.page.y, 0);
    // One tab to a row, Home first.
    const rows = await s.evaluate(() => [document.querySelector('.home-tab'), ...document.querySelectorAll('.tabs > .tab')].map((el) => el.getBoundingClientRect().top));
    for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i] > rows[i - 1], `row ${i} below row ${i - 1}`);
    assert.equal(await s.locator('.home-tab .title').isVisible(), true, 'Home named on the side');

    // Drag Garden down past Idea: it lands last.
    const garden = await s.locator('.tab').nth(0).boundingBox();
    const idea = await s.locator('.tab').nth(2).boundingBox();
    await s.mouse.move(garden.x + 40, garden.y + 12);
    await s.mouse.down();
    await s.mouse.move(garden.x + 40, garden.y + 30, { steps: 3 });
    await s.mouse.move(garden.x + 40, idea.y + idea.height - 6, { steps: 6 });
    await s.mouse.up();
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Plan,Idea,Garden', 'Garden moved down the column');

    // The choice is this Mac's: kept, and back along the top on asking.
    assert.equal(await app.evaluate(() => globalThis.marbleDesktop.store.data.tabsOnSide), true);
    await app.evaluate(() => globalThis.marbleDesktop.setTabsOnSide(false));
    await until(() => s.evaluate(() => !document.documentElement.hasAttribute('data-side')), 'the frame on top again');
    const top = await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      return { strip: w.strip.getBounds(), page: w.active().view.getBounds() };
    });
    assert.equal(top.strip.height, 40);
    assert.equal(top.page.y, 40);
  } finally {
    await done(app, drive);
  }
});
