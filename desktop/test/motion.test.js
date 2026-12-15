// How the frame moves (runtime/frame.js, choreograph; lib/crossfade.js): a
// tab that opens opens its own room, one that closes closes its room from a
// copy where it was, with Reduce Motion nothing moves, and the tabs turning
// between the top and the side crossfade the whole window.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, state, until, strip, tabPage, close, within: test, atRest } = require('./helpers');

const done = async (app, drive) => {
  await close(app);
  drive.server.closeAllConnections?.();
  drive.server.close();
};

// Every motion the frame starts, by what it moved.
const record = (s) =>
  s.evaluate(() => {
    window.__moves = [];
    const A = Element.prototype.animate;
    Element.prototype.animate = function (k, o) {
      if (o && o.id === 'frame-motion') window.__moves.push({ id: this.dataset?.id ?? null, title: this.querySelector?.('.title')?.textContent ?? this.textContent, ghost: this.classList.contains('marble-ghost') || this.classList.contains('ghost'), from: k[0] });
      return A.call(this, k, o);
    };
  });
const moves = (s) => s.evaluate(() => window.__moves);

test('a tab that opens opens its room, and one that closes closes its own', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    for (const name of ['Garden', 'Plan']) await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/${name}`);
    await until(async () => (await state(app)).tabs.map((t) => t.title).join() === 'Home,Garden,Plan', 'two tabs after Home');
    const s = await strip(app);
    await atRest(s);
    await record(s);
    // By its id: on a Mac its page's name can arrive after its room opens.
    const idea = String(await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url).id, `${drive.origin}/a/Idea`));
    const growing = async () => (await moves(s)).find((m) => m.id === idea && !m.ghost);
    await until(growing, 'Idea opening its room').catch(async (e) => {
      const frame = await s.evaluate(() => ({ still: document.documentElement.hasAttribute('data-still'), hidden: document.hidden, tabs: [...document.querySelectorAll('.tabs > *')].map((t) => `${t.className}:${t.dataset.id ?? ''}:${t.textContent}`) }));
      throw new Error(`${e.message}; moves ${JSON.stringify(await moves(s))}; frame ${JSON.stringify(frame)}`);
    });
    const opened = await growing();
    assert.equal(opened.from.width, '0px', 'from nothing');
    await atRest(s);
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.close(w.tabs.find((t) => t.name === 'Garden').id);
    });
    await until(async () => (await moves(s)).some((m) => m.title === 'Garden' && m.ghost), 'Garden closing its room');
    assert.equal(await s.locator('.tabs > .ghost').count(), 1, 'a copy where Garden was');
    await atRest(s);
    assert.equal(await s.locator('.tabs > .ghost').count(), 0, 'and gone once closed');
    assert.equal(await s.locator('.tab', { hasText: 'Garden' }).count(), 0);
  } finally {
    await done(app, drive);
  }
});

test('with Reduce Motion, every change still happens and nothing moves', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    const s = await strip(app);
    await until(async () => (await s.locator('.tab').count()) === 1, 'Garden drawn');
    await s.emulateMedia({ reducedMotion: 'reduce' });
    await record(s);
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Plan`);
    await until(async () => (await s.locator('.tab', { hasText: 'Plan' }).count()) === 1, 'Plan drawn');
    await app.evaluate(() => {
      const w = globalThis.marbleDesktop.current();
      w.close(w.tabs.find((t) => t.name === 'Garden').id);
    });
    await until(async () => (await s.locator('.tab').count()) === 1, 'Garden gone');
    assert.deepEqual(await moves(s), []);
    assert.equal(await s.locator('.tabs > .ghost').count(), 0);
  } finally {
    await done(app, drive);
  }
});

test('tabs turning between the top and the side crossfade the whole window', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Garden`);
    await until(async () => (await state(app)).tabs.length === 2, 'Garden open');
    const s = await strip(app);
    await until(() => s.evaluate(() => document.querySelectorAll('.tab').length === 1), 'Garden drawn');
    // A page can be photographed once it has painted; one that hasn't turns
    // with no fade.
    const garden = await tabPage(app, '/a/Garden');
    await garden.waitForLoadState('load');
    await until(() => app.evaluate(async () => {
      const w = globalThis.marbleDesktop.current();
      try {
        await w.active().view.webContents.capturePage();
        return true;
      } catch {
        return false;
      }
    }), 'Garden painted');
    // Watched from the app itself: a picture of the window lies over it,
    // over the tabs and the page, for the length of the fade, then is gone.
    const seen = await app.evaluate(async () => {
      const c = globalThis.marbleDesktop;
      const w = c.current();
      const views = () => w.win.contentView.children.length;
      const before = views();
      c.setTabsOnSide(true);
      // A page that changes while the window is photographed tells the
      // frame again; it must still be drawn along the top until the turn.
      w.changed();
      let most = before;
      let turnedUnder = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 1500) {
        most = Math.max(most, views());
        if (w.side && turnedUnder == null) turnedUnder = views();
        await new Promise((r) => setTimeout(r, 2));
      }
      return { before, most, after: views(), turnedUnder, side: w.strip.getBounds().height > 40 };
    });
    assert.equal(seen.most, seen.before + 1, 'a picture over the window');
    assert.equal(seen.turnedUnder, seen.before + 1, 'turned only under the picture');
    assert.equal(seen.after, seen.before, 'gone after the fade');
    assert.ok(seen.side, 'the tabs down the side under it');
    await until(() => s.evaluate(() => document.documentElement.hasAttribute('data-side')), 'the frame on the side');
  } finally {
    await done(app, drive);
  }
});
