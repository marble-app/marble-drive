// What this Mac keeps of the drive, and what happens when the PC doesn't
// answer: pages read from the kept copy, edits wait on the Mac and reach the
// PC when it answers, kept pages and folders open without ever having been
// opened, and an edit the PC refuses is listed rather than lost.

const assert = require('node:assert/strict');
const { fakeDrive } = require('./fake-drive');
const { launch, state, until, strip, tabPage, close, within: test } = require('./helpers');

const offline = (app) => app.evaluate(() => globalThis.marbleDesktop.offline.state());
const text = async (app, suffix) => (await tabPage(app, suffix)).evaluate(() => document.querySelector('#text')?.textContent);
const reload = (app) => app.evaluate(() => globalThis.marbleDesktop.current().active().view.webContents.reload());

/** What a page's runtime posts for one edit. */
const post = (page, batch, ops) =>
  page.evaluate(
    async ({ batch, ops }) => {
      const res = await fetch(`/ops?app=Home&client=c1&batch=${batch}&base=3`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ops) });
      return { status: res.status, body: await res.json() };
    },
    { batch, ops },
  );

test('a page you opened reads from this Mac when the PC stops answering', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    drive.down = true;
    await reload(app);
    await until(async () => (await text(app, '/a/Home')) === 'Written on the PC', 'the kept Home');
    assert.equal((await offline(app)).online, false);
    const s = await strip(app);
    await until(async () => (await s.locator('.status span').textContent()) === 'Offline', 'Offline in the strip');
    // Its script came from this Mac too, and ran.
    await until(async () => (await tabPage(app, '/a/Home')).evaluate(() => window.ranRuntime === true), 'the kept script to run');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

// The PC has a few seconds to answer before the page is answered from this
// Mac. That is a wait for its answer, not a limit on how long the answer may
// run: a page's live stream (an agent at work, the drive's changes) is one
// answer that goes on for as long as the page is open.
test('a page’s live stream keeps coming once the PC has answered, however long it runs', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => {
      globalThis.marbleDesktop.offline.wait.read = 1000;
    });
    const page = await tabPage(app, '/a/Home');
    await page.evaluate(() => {
      window.ticks = [];
      window.streamErrors = 0;
      const es = (window.stream = new EventSource('/events'));
      es.onmessage = (e) => window.ticks.push(e.data);
      es.onerror = () => window.streamErrors++;
    });
    // Three times the wait, at a tick every 200 ms.
    await until(() => page.evaluate(() => window.ticks.length >= 15), 'three seconds of the stream', 8000);
    assert.equal(await page.evaluate(() => window.streamErrors), 0);
    assert.equal(drive.seen.filter((r) => r.url === '/events').length, 1, 'one stream, never cut and opened again');
    // And it ends at the PC when the page lets it go, or goes itself.
    await page.evaluate(() => window.stream.close());
    await until(() => drive.streaming === 0, 'the stream the page closed to end at the PC');
    await page.evaluate(() => {
      window.stream = new EventSource('/events');
    });
    await until(() => drive.streaming === 1, 'a second stream');
    await reload(app);
    await until(() => drive.streaming === 0, 'the stream of the page that went to end at the PC');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a page kept offline opens with no connection though it was never opened', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => globalThis.marbleDesktop.offline.keepDoc('Notes/Plan', true));
    const kept = await offline(app);
    assert.deepEqual(kept.keptDocs.map((d) => [d.path, d.ready]), [['Notes/Plan', true]]);
    // Kept with a read that the drive does not count as the page being opened.
    assert.ok(drive.seen.some((r) => r.url === '/a/Notes/Plan' && r.dest === 'empty'), JSON.stringify(drive.seen.map((r) => r.url)));
    drive.down = true;
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Notes/Plan`);
    await until(async () => (await state(app)).tabs[1]?.title === 'Plan', 'Plan from this Mac');
    const s = await strip(app);
    assert.equal(await s.locator('.tab[data-kept]').count(), 1, 'the kept tab wears its mark');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a folder kept offline keeps every page in it, and in the folders inside it', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => globalThis.marbleDesktop.offline.keepFolder('Notes', true));
    const kept = await offline(app);
    assert.deepEqual(kept.keptFolders[0].docs.map((d) => [d.path, d.ready]), [['Notes/Plan', true], ['Notes/Deep/Idea', true]]);
    drive.down = true;
    await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Notes/Deep/Idea`);
    await until(async () => (await state(app)).tabs[1]?.title === 'Idea', 'Idea from this Mac');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('an edit made offline is kept, is there after a reload, and reaches the PC when it answers', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    drive.down = true;
    const page = await tabPage(app, '/a/Home');
    const answer = await post(page, 'b1', [{ type: 'setText', id: 'p1', text: 'Written on a plane' }]);
    assert.equal(answer.status, 503, 'the runtime is told it is not saved yet, so it keeps the edit too');
    assert.equal(answer.body.kept, true);
    // Sent again by the runtime's retry: kept once.
    await post(page, 'b1', [{ type: 'setText', id: 'p1', text: 'Written on a plane' }]);
    assert.deepEqual((await offline(app)).waiting.map((w) => w.batch), ['b1']);
    const s = await strip(app);
    await until(async () => (await s.locator('.status span').textContent()) === 'Offline · 1 edit waiting', 'the waiting edit in the strip');

    await reload(app);
    await until(async () => (await text(app, '/a/Home')) === 'Written on a plane', 'the edit on the kept copy');

    drive.down = false;
    await app.evaluate(() => globalThis.marbleDesktop.offline.check());
    await until(async () => (await offline(app)).waiting.length === 0, 'the outbox sent');
    const sent = drive.ops.filter((o) => o.batch === 'b1');
    assert.ok(sent.length >= 1);
    assert.equal(sent[0].app, 'Home');
    assert.equal(sent[0].base, '3', 'sent on the version it was made on, for the PC to rebase');
    assert.deepEqual(JSON.parse(sent[0].body), [{ type: 'setText', id: 'p1', text: 'Written on a plane' }]);
    // The tab that showed the kept copy shows the PC's again.
    await until(async () => (await text(app, '/a/Home')) === 'Written on the PC', 'the PC’s page again');
    await until(async () => (await s.locator('.status').isHidden()), 'nothing left to say in the strip');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('a page’s changes reach the PC as its own, online and when sent later', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    const page = await tabPage(app, '/a/Home');
    const online = await post(page, 'b9', [{ type: 'setText', id: 'p1', text: 'Online' }]);
    assert.equal(online.status, 200, JSON.stringify(online.body));
    const other = await page.evaluate(async () => (await fetch('/tab/alive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status);
    assert.notEqual(other, 403, 'any change, not only an edit, goes as the page’s own');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('an edit the PC turns down is listed with its reason, and can be let go', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    drive.down = true;
    await post(await tabPage(app, '/a/Home'), 'b2', [{ type: 'setText', id: 'p1', text: 'Too late' }]);
    drive.refuse.add('b2');
    drive.down = false;
    await app.evaluate(() => globalThis.marbleDesktop.offline.check());
    const refused = await until(async () => (await offline(app)).notSent[0], 'the refusal');
    assert.match(refused.reason, /no node/);
    const s = await strip(app);
    await until(async () => (await s.locator('.status span').textContent()) === '1 edit not sent', 'the refusal in the strip');
    await app.evaluate(() => globalThis.marbleDesktop.offline.discard('b2'));
    assert.equal((await offline(app)).notSent.length, 0);
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});

test('the Offline tab lists what is kept and keeps more from the drive’s folders', async () => {
  const drive = await fakeDrive();
  const { app } = await launch({ drive: drive.origin });
  try {
    await until(async () => (await state(app))?.tabs[0]?.title === 'Home', 'the Home tab');
    await app.evaluate(() => globalThis.marbleDesktop.openOffline());
    const page = await tabPage(app, '/ui/offline.html');
    await until(async () => (await page.locator('#tree .row').count()) === 3, 'the drive’s top level');
    assert.match(await page.textContent('#now'), /Your PC is answering/);
    // Keep Garden from the tree.
    await page.locator('#tree .row', { hasText: 'Garden' }).locator('.keep').click();
    await until(async () => (await page.locator('#kept .row').count()) === 1, 'Garden kept');
    assert.match(await page.textContent('#kept'), /Garden/);
    assert.equal(await page.locator('#tree .row', { hasText: 'Garden' }).locator('.keep').textContent(), 'Kept');
    // And let it go again.
    await page.locator('#kept .row', { hasText: 'Garden' }).getByText('Remove download').click();
    await until(async () => (await page.locator('#kept .row').count()) === 0, 'Garden removed');
  } finally {
    await close(app);
    drive.server.close();
    drive.server.closeAllConnections?.();
  }
});
