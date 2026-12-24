// Build mode: no chat. A new app is a place you go to, an app left in build
// mode opens in it (and one nobody has built here opens in normal use), the
// marks are kept on the host, and Build hands them to one agent
// that builds in the open. Every build is kept, and can be paused, stopped
// and gone back to.
import assert from 'node:assert/strict';
import test from 'node:test';

import { startDrive } from './harness.js';

const APP = `<!doctype html>
<html><head><meta charset="utf-8"><title>Reviews</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; margin: 0; }
  main { max-width: 900px; margin: 0 auto; padding: 40px; }
  .card { border: 1px solid #e6e2d8; border-radius: 12px; padding: 12px; margin: 12px 0; }
</style></head>
<body data-marble-id="b"><main data-marble-id="m">
  <h1 data-marble-id="h">Reviews</h1>
  <section class="card" data-marble-id="s1"><h2 data-marble-id="s1h">Invitations</h2><p data-marble-id="s1p">Five of them.</p></section>
  <section class="card" data-marble-id="s2"><h2 data-marble-id="s2h">This week</h2><p data-marble-id="s2p">Tue 6 · answer</p></section>
</main></body></html>
`;

const OTHER = `<!doctype html>
<html><head><meta charset="utf-8"><title>Calendar</title><style>.weeks { display: flex; gap: 8px; }</style></head>
<body data-marble-id="b">
  <section class="weeks" data-marble-id="w" aria-label="Weeks ahead">
    <h2 data-marble-id="w1">Weeks ahead</h2>
    <ol data-marble-id="w2"><li data-marble-id="w3">Fri 9 · Seed order due, with enough words to be a piece</li><li data-marble-id="w4">Mon 12 · second pass on all five</li></ol>
  </section>
</body></html>
`;

const LONG = `<!doctype html>
<html><head><meta charset="utf-8"><title>Long</title>
<style>body { font: 14px/1.5 system-ui, sans-serif; margin: 0; } main { max-width: 800px; margin: 0 auto; padding: 40px; } .card { border: 1px solid #ddd; border-radius: 12px; padding: 12px; margin: 12px 0; height: 160px; }</style></head>
<body data-marble-id="b"><main data-marble-id="m">${Array.from({ length: 24 }, (_, i) => `<section class="card" data-marble-id="r${i}"><h2 data-marble-id="r${i}h">Row ${i}</h2></section>`).join('')}</main></body></html>
`;

const at = (doc) => ({ call: 'apply_ops', args: { path: doc } });
const build = (doc) => [
  { call: 'build_plan', args: { parts: [{ title: 'Title', state: 'now' }, { title: 'Invitations list', state: 'ahead' }] } },
  { call: 'read_document', args: { path: doc } },
  { call: 'list_documents', args: {} },
  { call: 'apply_ops', args: { path: doc, note: 'Stage 1 of 2: ahead', ops: [], reach: ['h', 's1'], total: 2, marks: { verb: 'Building', unit: ['part', 'parts'], draw: [{ at: 's1', as: 'ahead', shape: 'ring' }] } } },
  { sleep: 900 },
  { call: 'apply_ops', args: { path: doc, note: 'Stage 1 of 2: the title', ops: [{ type: 'setText', id: 'h', text: 'Paper reviews' }] } },
  { call: 'build_plan', args: { parts: [{ title: 'Title', state: 'done' }, { title: 'Invitations list', state: 'done' }] } },
  { say: 'Built the title.' },
];
void at;

const SCRIPTS = {
  build: build('Reviews'),
  slow: [
    { call: 'build_plan', args: { parts: [{ title: 'Title', state: 'now' }, { title: 'List', state: 'ahead' }] } },
    { call: 'read_document', args: { path: 'Reviews' } },
    { call: 'apply_ops', args: { path: 'Reviews', note: 'Stage 1 of 2', ops: [{ type: 'setText', id: 'h', text: 'Half built' }] } },
    { sleep: 15000 },
    { say: 'late' },
  ],
  settle: [
    { call: 'build_plan', args: { parts: [{ title: 'Two weeks', state: 'now' }] } },
    { call: 'read_document', args: { path: 'Reviews' } },
    { call: 'build_plan', args: { parts: [{ title: 'Two weeks', state: 'done' }], settled: [{ id: 'mc1', said: 'It shows two weeks now.' }] } },
    { say: 'Showed two weeks.' },
  ],
  first: [
    { call: 'build_plan', args: { parts: [{ title: 'Title and summary', state: 'now' }], title: 'Paper reviews', folder: 'Campus' } },
    { call: 'read_document', args: { path: 'Untitled' } },
    { sleep: 600 },
    { call: 'build_plan', args: { parts: [{ title: 'Title and summary', state: 'done' }] } },
    { say: 'Made the title.' },
  ],
};

const host = await startDrive({ scripts: SCRIPTS, documents: { Reviews: APP, Calendar: OTHER, Long: LONG } });
await host.drive.store.mkdir('Campus').catch(() => {});
test.after(() => host.close());

const pages = [];
const closePages = async () => { for (const page of pages.splice(0)) await page.close().catch(() => {}); };
test.after(closePages);

const api = async (method, route, body) => {
  const response = await fetch(`${host.base}${route}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return response.json().catch(() => null);
};
const state = (doc = 'Reviews') => api('GET', `/agent/builds?path=${encodeURIComponent(doc)}`);

/** A fresh Reviews app with nothing marked on it, open with Build mode on.
 *  Unless `defaults` is asked for, it starts as these tests were written:
 *  the frame put away and the sidebar on the chat, so the marks are on the
 *  app rather than folded into Marks. */
const open = async ({ doc = 'Reviews', width = 1280, height = 820, colorScheme = 'light', reducedMotion = 'no-preference', defaults = false } = {}) => {
  await closePages();
  const marks = (await state(doc)).marks ?? [];
  if (marks.length) await api('DELETE', `/agent/builds/marks?path=${encodeURIComponent(doc)}`, { ids: marks.map((m) => m.id) });
  await host.reset();
  const { page, errors } = await host.newPage({ build: true, viewport: { width, height }, colorScheme, reducedMotion });
  if (!defaults) {
    await page.addInitScript((name) => {
      try {
        if (localStorage.getItem('marble-shell:open') === null) localStorage.setItem('marble-shell:open', '0');
        if (localStorage.getItem(`marble-build:side:${name}`) === null) localStorage.setItem(`marble-build:side:${name}`, 'none');
      } catch { /* opaque origin */ }
    }, doc);
  }
  pages.push(page);
  await page.goto(`${host.base}/a/${encodeURIComponent(doc)}`);
  await page.waitForFunction(() => Boolean(window.marbleBuild?.state()));
  return { page, errors };
};

/** Waits until the host's state for Reviews says so. (waitForFunction takes a
 *  promise for a yes, so a fetch in it is checked once and never again.) */
const hostSays = async (page, test, label = 'the host never said so') => {
  for (let i = 0; i < 100; i += 1) {
    const marks = await page.evaluate(() => fetch('/agent/builds?path=Reviews').then((x) => x.json()).then((s) => s.marks));
    if (test(marks)) return marks;
    await page.waitForTimeout(100);
  }
  throw new Error(label);
};

const bar = (page) => page.locator('.marble-marks-bar');
const tool = (page, id) => page.locator(`.marble-marks-tool[data-tool="${id}"]`);
const go = (page) => page.locator('.marble-build-go');
const box = (page, id) => page.locator(`[data-marble-id="${id}"]`).boundingBox();

const noteOn = async (page, id, text) => {
  await tool(page, 'text').click();
  const r = await box(page, id);
  await page.mouse.click(r.x + r.width - 80, r.y + 12);
  await page.keyboard.type(text);
  await page.locator('.marble-marks-note-body:focus').evaluate((node) => node.blur());
  await page.waitForFunction((words) => fetch(`/agent/builds?path=${encodeURIComponent(window.marble.app)}`).then((r) => r.json()).then((s) => s.marks.some((m) => m.text === words)), text);
};

test('an app nobody has built here opens in normal use, and turning build mode on is kept for it', async () => {
  await closePages();
  await host.reset();
  const { page, errors } = await host.newPage({ build: 'closed' });
  pages.push(page);
  await page.goto(`${host.base}/a/Reviews`);
  await page.waitForFunction(() => Boolean(window.marbleBuild?.state() && window.marbleWriting));
  assert.equal(await page.evaluate(() => window.marbleMarks.describing), false);
  assert.equal(await page.evaluate(() => window.marbleWriting.locked), true);
  await page.evaluate(() => window.marbleMarks.setDescribing(true));
  await page.reload();
  await page.waitForFunction(() => Boolean(window.marbleBuild?.state()));
  assert.equal(await page.evaluate(() => window.marbleMarks.describing), true, 'left in build mode, it opens in it');
  assert.deepEqual(errors.filter((e) => !/favicon|status of 404/.test(e)), []);
});

test('an app left in build mode opens in it: the toolbar is up, no ring, no notice, full size', async () => {
  const { page, errors } = await open();
  assert.equal(await page.evaluate(() => window.marbleMarks.describing), true);
  await bar(page).waitFor();
  // The tools, then the build's own controls in place of Explore.
  // Two things to write with: a note, kept for the next build, and a
  // comment, said now. The bar holds the build alone: no Builds, no Pieces
  // (they are on the shell's).
  assert.equal(await tool(page, 'comment').count(), 1, 'Comment is a tool');
  assert.equal(await tool(page, 'text').count(), 1, 'Note is a tool');
  assert.equal(await tool(page, 'explore').count(), 0, 'Explore is not on the bar');
  assert.equal(await page.locator('.marble-marks-tool[aria-label^="Pieces"], .marble-marks-tool[aria-label^="Builds"]').count(), 0);
  // Clear stays on the bar, dimmed with nothing to clear.
  assert.equal(await tool(page, 'clear').isVisible(), true);
  assert.equal(await tool(page, 'clear').isDisabled(), true);
  assert.equal(await page.locator('.marble-build-status').count(), 1);
  assert.equal(await go(page).textContent(), 'Build');
  assert.equal(await go(page).getAttribute('aria-disabled'), 'true', 'nothing to build yet');
  assert.equal(await page.locator('.marble-marks-ring').isVisible(), false, 'no green ring');
  assert.equal(await page.locator('.marble-marks-notice').isVisible(), false, 'no notice');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).transform), 'none', 'the app is not scaled');
  // The app still works under the cursor.
  assert.equal(await tool(page, 'use').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
});

/** Float the sidebar, or keep it beside the app, from the page's own menu. */
const dockFromMenu = async (page) => {
  const shell = page.locator('marble-shell');
  await shell.locator('.crumbs .here').click();
  await shell.locator('.menu button', { hasText: /the chat (over|beside) the page/ }).click();
};

test('a Build mode app opens with the drive\'s frame out and the sidebar on Marks', async () => {
  const { page, errors } = await open({ defaults: true });
  await page.waitForFunction(() => window.marbleShell?.layout?.open === true);
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer')?.viewName === 'marks');
  // The bar is shaded off the page's paper.
  const shade = await page.evaluate(() => getComputedStyle(document.querySelector('marble-shell').shadowRoot.querySelector('.bar')).backgroundColor);
  assert.notEqual(shade, 'rgba(0, 0, 0, 0)');
  // Docked or floating, from the page's menu; floating, Marks stays out while the hand moves.
  const dock = () => dockFromMenu(page);
  await dock();
  await page.waitForFunction(() => window.marbleShell.layout.pinChat === false);
  await page.mouse.move(300, 400);
  await page.mouse.move(520, 520, { steps: 8 });
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => document.querySelector('marble-agent-drawer').isOpen), true, 'still out');
  // Once the hand has been over it and left, it goes, as anything floating does.
  const mid = await page.evaluate(() => { const r = document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.panel').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(mid.x, mid.y, { steps: 6 });
  await page.waitForTimeout(300);
  await page.mouse.move(300, 400, { steps: 8 });
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer').isOpen === false, null, { timeout: 4000 });
  // Brought out again, × slides it away rather than dropping it.
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-comments')));
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer').isOpen === true);
  await page.waitForTimeout(700);
  const slid = await page.evaluate(() => new Promise((resolve) => {
    const panel = document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.panel');
    const seen = [];
    panel.querySelector('.close').click();
    const t0 = performance.now();
    const look = () => {
      seen.push([Math.round(performance.now() - t0), panel.style.transform, panel.style.visibility, Math.round(panel.getBoundingClientRect().left)]);
      if (performance.now() - t0 < 600) requestAnimationFrame(look); else resolve(seen);
    };
    requestAnimationFrame(look);
  }));
  const start = slid[0][3];
  const end = slid.at(-1)[3];
  const between = slid.filter(([, , , left]) => left > start + (end - start) * 0.1 && left < start + (end - start) * 0.9);
  assert.ok(between.length >= 5, `it slides out over several frames: ${between.length}`);
  await dock();
  await page.waitForFunction(() => window.marbleShell.layout.pinChat === true);
  // A note is a text box: no Send, no model, and nothing else under it.
  await page.evaluate(() => window.marbleBuild.setSide('none'));
  await tool(page, 'text').click();
  const r = await box(page, 's2');
  await page.mouse.click(r.x + 60, r.y + 30);
  await page.keyboard.type('Make the week two');
  await page.locator('.marble-marks-note[data-writing]').waitFor();
  assert.equal(await page.locator('.marble-marks-note[data-writing] :is(.marble-marks-note-act, .send, .model)').count(), 0);
  assert.deepEqual(errors.filter((e) => !/favicon|status of 404/.test(e)), []);
});

test('on a page slow to draw, the floating sidebar slides in and out without swinging back, and leaves the page alone while it moves', async () => {
  const { page, errors } = await open({ defaults: true });
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer')?.viewName === 'marks');
  await dockFromMenu(page);
  await page.waitForFunction(() => window.marbleShell.layout.pinChat === false);
  await page.mouse.move(300, 400);
  // Every frame takes 35ms: the spring is handed its longest step each time.
  await page.evaluate(() => { const burn = () => { const t = performance.now(); while (performance.now() - t < 35); requestAnimationFrame(burn); }; requestAnimationFrame(burn); });
  // Where the card's edge is on each frame, and how often the page itself was
  // touched, while `act` sends it in or out.
  const slide = (act) => page.evaluate(async (act) => {
    const drawer = document.querySelector('marble-agent-drawer');
    const panel = drawer.shadowRoot.querySelector('.panel');
    let touched = 0;
    const watch = new MutationObserver((records) => { touched += records.length; });
    watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    if (act === 'leave') {
      // As a hand leaving the card puts it away: the shell's quicker leave.
      const shell = document.querySelector('marble-shell');
      shell.shown.chat = false;
      shell.held.chat = false;
      shell.apply();
    } else dispatchEvent(new CustomEvent('marble-build:toggle-comments'));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    touched = 0;
    const lefts = [];
    const t0 = performance.now();
    await new Promise((resolve) => {
      const look = () => {
        lefts.push(Math.round(panel.getBoundingClientRect().left));
        if (performance.now() - t0 < 700) requestAnimationFrame(look); else resolve();
      };
      requestAnimationFrame(look);
    });
    watch.disconnect();
    return { open: drawer.isOpen, lefts, touched };
  }, act);
  const steady = ({ lefts }, dir) => lefts.every((x, i) => i === 0 || Math.sign(x - lefts[i - 1]) !== -dir);
  const out = await slide('toggle');
  assert.equal(out.open, false);
  assert.ok(steady(out, 1), `out, never back in: ${out.lefts.join(' ')}`);
  const into = await slide('toggle');
  assert.equal(into.open, true);
  assert.ok(steady(into, -1), `in, never back out: ${into.lefts.join(' ')}`);
  assert.ok(into.lefts.at(-1) < into.lefts[0], 'it came in');
  assert.equal(into.touched, 0, 'nothing in the page changes on the frames of the slide');
  const leave = await slide('leave');
  assert.equal(leave.open, false);
  assert.ok(steady(leave, 1), `out as the hand leaves, never back in: ${leave.lefts.join(' ')}`);
  assert.ok(leave.lefts.at(-1) > leave.lefts[0], 'it went');
  assert.deepEqual(errors.filter((e) => !/favicon|status of 404/.test(e)), []);
});

test('a note is kept on the host, survives a reload, and the status mark counts it', async () => {
  const { page } = await open();
  await noteOn(page, 's1', 'Group the overdue ones on top');
  await page.locator('.marble-build-status[data-run="pending"]').waitFor();
  assert.equal(await page.locator('.marble-build-status .g-pend .n').textContent(), '1');
  assert.equal(await go(page).getAttribute('aria-disabled'), 'false');
  await page.reload();
  await page.waitForFunction(() => Boolean(window.marbleBuild?.state()));
  await page.locator('.marble-marks-note-body', { hasText: 'Group the overdue ones on top' }).waitFor();
});

test('turning Describe off is remembered for the app, and folds the toolbar into one button; nothing comes up under a passing hand', async () => {
  const { page } = await open();
  await tool(page, 'done').click();
  await page.locator('.marble-build-handle:not([data-away])').waitFor();
  assert.equal(await page.evaluate(() => window.marbleMarks.describing), false);
  // Hovering a part of the app draws nothing on it.
  const r = await box(page, 's2');
  await page.mouse.move(r.x + 100, r.y + 40);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.marble-build-plus, .marble-build-plus-ring').count(), 0, 'no + and no ring on hover');
  // A reload opens it off.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.marbleBuild));
  assert.equal(await page.evaluate(() => window.marbleMarks.describing), false);
  await page.locator('.marble-build-handle').click();
  assert.equal(await page.evaluate(() => window.marbleMarks.describing), true);
});

test('with the chat open beside the app, the Describe button stands left of it, off its send button', async () => {
  const { page } = await open();
  await tool(page, 'done').click();
  const handle = page.locator('.marble-build-handle:not([data-away])');
  await handle.waitFor();
  await page.evaluate(() => document.querySelector('marble-agent-drawer').open());
  const panel = () => page.evaluate(() => {
    const r = document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.panel[data-open="true"]')?.getBoundingClientRect();
    return r && { left: r.left, width: r.width };
  });
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.panel[data-open="true"]')?.getBoundingClientRect().width > 0);
  await page.waitForTimeout(500);
  const p = await panel();
  const h = await handle.boundingBox();
  assert.ok(h.x + h.width <= p.left, `the handle (right edge ${h.x + h.width}) is left of the panel (${p.left})`);
  // Closed again, it goes back beside the chat's own button in the corner.
  await page.evaluate(() => document.querySelector('marble-agent-drawer').close());
  await page.waitForTimeout(500);
  const back = await handle.boundingBox();
  assert.ok(back.x > h.x, 'back in the corner once the chat is closed');
});

test('Build hands the marks to one agent: its status is three layers, nothing floats over the app, and History keeps it', async () => {
  const { page, errors } = await open();
  await noteOn(page, 's1', 'script:build Group the overdue ones on top');
  await go(page).click();
  // The build is the toolbar's now: its words and meter, with Pause and Stop.
  await page.locator('.marble-build-run:not([hidden])').waitFor();
  await page.locator('.marble-build-status[data-run="building"]').waitFor();
  // Nothing it reads floats over the app.
  assert.equal(await page.locator('.marble-build-found').count(), 0);
  // A rest on the status mark shows the build, not a chip.
  await page.locator('.marble-build-status').hover();
  await page.locator('.marble-build-peek:not([hidden])', { hasText: 'Build 1' }).waitFor();
  // The status mark opens Marks in the sidebar, headed by the build's status:
  // pressed, its stages; a stage pressed, its steps.
  await page.locator('.marble-build-status').click();
  await margin(page).locator('.marble-bst').waitFor();
  assert.match(await page.locator('.marble-margin .sum').textContent(), /1 in the build/);
  await page.locator('.marble-build-status[data-run="done"]').waitFor({ timeout: 15_000 });
  // Built is done with: it leaves the list and the app for Archived.
  await page.waitForFunction(() => !document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.marble-margin-card'));
  await page.locator('.marble-margin .tray', { hasText: '1' }).waitFor();
  // The build that ended stays at the head of Marks, and a hand on it lights
  // what it changed.
  const ended = margin(page).locator('.marble-bst[data-status="finished"]');
  await ended.locator('.bst-sub', { hasText: 'Build 1 · 2 parts made' }).waitFor();
  await ended.locator('.bst-top').hover();
  await page.locator('.marble-build-lit:not([hidden])').first().waitFor();
  await page.mouse.move(5, 400);
  assert.equal(await page.locator('[data-marble-id="h"]').textContent(), 'Paper reviews');
  const s = await state();
  assert.equal(s.builds.at(-1).status, 'finished');
  assert.equal(s.marks[0].archived, true);
  assert.ok(s.builds.at(-1).log.some((step) => step.kind === 'change' && step.ids.includes('h')), 'its steps are kept, with what each changed');
  assert.equal(await page.locator('.marble-marks-note').isVisible(), false, 'off the app, no faint note left');
  // History: the build and the app before it; a press lights what it changed
  // and goes back to a version.
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-history')));
  const history = page.locator('.marble-history');
  await history.locator('.ev[data-kind="build"]', { hasText: 'Build 1' }).waitFor();
  await history.locator('.ev[data-kind="build"] .eh').click();
  await page.locator('.marble-build-lit:not([hidden])').first().waitFor();
  // Its status, in three layers: pressed, its stages; a stage pressed, its
  // steps, kept with the build.
  const bst = history.locator('.marble-bst');
  await bst.locator('.bst-top').click();
  await bst.locator('.bst-stage', { hasText: 'Invitations list' }).waitFor();
  await bst.locator('.bst-stage', { hasText: 'Title' }).locator('button').click();
  await bst.locator('.bst-step', { hasText: 'Read this app' }).waitFor();
  await history.locator('.ev[data-kind="origin"] .eh').click();
  await history.locator('.ev[data-kind="origin"] .btn', { hasText: 'Go back to this' }).click();
  await page.waitForFunction(() => document.querySelector('[data-marble-id="h"]')?.textContent === 'Reviews');
  assert.deepEqual(errors.filter((e) => !/favicon|status of 404/.test(e)), []);
});

test('pause holds the build where it got to; stop goes back and keeps it in Builds', async () => {
  const { page } = await open();
  await noteOn(page, 's1', 'script:slow Make it');
  await go(page).click();
  await page.waitForFunction(() => document.querySelector('[data-marble-id="h"]')?.textContent === 'Half built');
  await page.locator('.marble-build-run button').first().click(); // Pause
  await page.locator('.marble-build-run[data-run="paused"]').waitFor();
  assert.equal(await page.locator('.marble-build-status').getAttribute('data-run'), 'paused');
  assert.equal(await page.locator('[data-marble-id="h"]').textContent(), 'Half built', 'what landed stays');
  await page.locator('.marble-build-run button').last().click(); // Stop
  await page.waitForFunction(() => document.querySelector('[data-marble-id="h"]')?.textContent === 'Reviews');
  const s = await state();
  assert.equal(s.builds.at(-1).status, 'stopped');
  assert.equal(s.marks.find((m) => m.text === 'script:slow Make it').state, 'waiting', 'its marks wait again');
});

/** Send is the arrow alone, in the card's colour on the accent: the layer's
 *  and the sidebar's own button rule does not turn it to the ink. */
const sendIsTheArrow = async (send) => {
  assert.equal(await send.locator('kbd').count(), 0, 'no key drawn on Send');
  const [arrow, card] = await send.evaluate((b) => {
    const probe = document.createElement('i');
    probe.style.color = getComputedStyle(b).getPropertyValue('--b-card');
    b.append(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(b).color, want];
  });
  assert.equal(arrow, card, 'the arrow is the card colour');
};

test('Select picks marks to build, archive or delete; on a part of the app it opens the comment line', async () => {
  const { page } = await open();
  await noteOn(page, 's1', 'One');
  await noteOn(page, 's2', 'Two');
  await page.keyboard.press('a');
  const note = page.locator('.marble-marks-note', { hasText: 'Two' });
  await note.locator('.marble-marks-note-body').click();
  await page.locator('.marble-build-sel:not([hidden])', { hasText: '1 mark' }).waitFor();
  assert.equal(await go(page).textContent(), 'Build selection');
  // Archive, from the bar: off the app, kept.
  await page.locator('.marble-build-sel button', { hasText: 'Archive' }).click();
  await hostSays(page, (marks) => marks.find((m) => m.text === 'Two')?.archived === true, 'archived from the bar');
  assert.equal(await note.isVisible(), false);
  // A pick hands the cursor back to the app; Select again to pick another.
  assert.equal(await page.evaluate(() => window.marbleMarks.mode), null);
  await tool(page, 'select').click();
  // Delete, from the bar, for the other.
  await page.locator('.marble-marks-note', { hasText: 'One' }).locator('.marble-marks-note-body').click();
  await page.locator('.marble-build-sel button', { hasText: 'Delete' }).click();
  await hostSays(page, (marks) => marks.length === 1, 'deleted from the bar');
  // A click on a part of the app picks the part, and the line a comment is
  // written in (the one ⌘J opens) comes up under it, not a note.
  await tool(page, 'select').click();
  const r = await box(page, 's2');
  await page.mouse.click(r.x + 300, r.y + 60);
  const line = page.locator('.marble-line:not([hidden])');
  await line.waitFor();
  assert.equal(await line.locator('.marble-line-input').getAttribute('data-placeholder'), 'Comment, or ask for a change');
  assert.equal(await page.locator('.marble-marks-note[data-writing]').count(), 0, 'no note');
  assert.equal(await page.locator('.marble-build-sel').isVisible(), false, 'no bar of its own');
  // With Save as piece among its actions.
  await line.locator('.marble-line-chip[data-more]', { hasText: 'Save as piece' }).click();
  await page.waitForFunction(() => fetch('/agent/pieces?path=Reviews').then((r) => r.json()).then((p) => p.saved.length >= 1));
  await page.keyboard.type('Bigger');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('and bolder');
  await page.keyboard.press('Enter');
  // Sent, it is a comment on what was picked.
  await hostSays(page, (marks) => marks.some((m) => m.type === 'comment' && m.anchorId?.startsWith('s2') && m.ids?.some((id) => id.startsWith('s2'))
    && m.thread?.[0]?.text === 'Bigger\nand bolder'), 'kept as a comment on the part');
});

test('a comment (C) is written in the ⌘J line itself; ⏎ sends it, and a change it asks for is made at once', async () => {
  const { page } = await open();
  // C picks the tool, as the other tools' letters do.
  await page.keyboard.press('c');
  assert.equal(await tool(page, 'comment').getAttribute('aria-pressed'), 'true');
  const r = await box(page, 's2');
  await page.mouse.click(r.x + 60, r.y + 30);
  // The line ⌘J opens, the whole of it: under the part, short, with the
  // caret in it and the actions under the words.
  const line = page.locator('.marble-line:not([hidden])');
  await line.waitFor();
  const lb = await line.boundingBox();
  const w = lb.width;
  assert.ok(w <= 441, `the line is short: ${w}`);
  // Beside the pin that was dropped, where the hand is, not under the part.
  const pin = await page.locator('.marble-marks-comment[aria-expanded="true"], .marble-marks-pin[aria-expanded="true"]').first().boundingBox().catch(() => null);
  const at = { x: r.x + 60, y: r.y + 30 };
  assert.ok(Math.abs(lb.y - (pin?.y ?? at.y)) < 40 && Math.abs(lb.x - (pin ? pin.x + pin.width : at.x)) < 60, `at the pin: ${JSON.stringify({ lb, pin, at })}`);
  assert.equal(await line.locator('.marble-line-input').getAttribute('data-placeholder'), 'Comment, or ask for a change');
  await line.locator('.marble-line-chip[data-act]').first().waitFor();
  assert.ok(await line.locator('.marble-line-chip[data-act]').count() >= 4, 'the same actions as ⌘J');
  await page.keyboard.type('script:build Can this show');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('two weeks?');
  await page.keyboard.press('Enter');
  // Sent, it is a thread at its pin.
  await page.locator('.marble-build-thread:not([hidden]) .marble-build-line[data-who="you"]', { hasText: 'two weeks?' }).waitFor();
  await sendIsTheArrow(page.locator('.marble-build-thread .marble-build-send'));
  // No model on a test host to tell a question from a change: it is made,
  // with nothing to take or press first.
  const marks = await hostSays(page, (list) => list.some((m) => m.type === 'comment' && m.thread.some((l) => l.text === 'Making this now.')), 'answered: making it');
  assert.equal(marks.find((m) => m.type === 'comment').thread[0].text, 'script:build Can this show\ntwo weeks?');
  const sent = marks.find((m) => m.type === 'note');
  assert.equal(sent.archived, true, 'its note is out of sight, kept as the build\'s brief');
  await page.locator('.marble-build-status[data-run="done"]').waitFor({ timeout: 15_000 });
  const done = await hostSays(page, (list) => list.find((m) => m.type === 'comment')?.resolved === true, 'the comment is settled');
  assert.match(done.find((m) => m.type === 'comment').thread.at(-1).text, /^Done in Build \d+\.$|^Built/);
});

test('a comment put away unsaid leaves no pin', async () => {
  const { page } = await open();
  await page.keyboard.press('c');
  const r = await box(page, 's1');
  await page.mouse.click(r.x + 40, r.y + 10);
  await page.locator('.marble-line:not([hidden])').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.marbleMarks.list().filter((m) => m.type === 'comment').length), 0);
});

test('a note is one press: the app is the app again after it, its × deletes it, and Undo puts it back', async () => {
  const { page } = await open();
  await tool(page, 'text').click();
  const r = await box(page, 's1');
  await page.mouse.click(r.x + 300, r.y + 12);
  await page.locator('.marble-marks-note-body:focus').waitFor();
  assert.equal(await page.evaluate(() => window.marbleMarks.mode), null, 'back to using the app');
  assert.equal(await tool(page, 'use').getAttribute('aria-pressed'), 'true');
  // It widens with what is typed, then wraps.
  const slip = (await page.locator('.marble-marks-note').boundingBox()).width;
  await page.keyboard.type('Group the overdue ones on top, and colour each by how many days late it is, with the worst first');
  const wide = await page.locator('.marble-marks-note').boundingBox();
  assert.ok(wide.width > slip && wide.width <= 381 && wide.height > 60, `${slip} → ${JSON.stringify(wide)}`);
  // A press away is the app's, not a second note.
  await page.mouse.click(r.x + 40, r.y + 400);
  assert.equal(await page.locator('.marble-marks-note').count(), 1);
  await hostSays(page, (marks) => marks.length === 1);
  // The × deletes it, and says so with Undo; ⌘Z does the same.
  await page.locator('.marble-marks-note-close').click();
  assert.equal(await page.locator('.marble-marks-note').count(), 0);
  await page.locator('.marble-marks-undo:not([hidden])', { hasText: 'Note deleted' }).waitFor();
  await hostSays(page, (marks) => marks.length === 0, 'deleted on the host');
  await page.locator('.marble-marks-undo button').click();
  await page.locator('.marble-marks-note-body', { hasText: 'Group the overdue' }).waitFor();
  await hostSays(page, (marks) => marks.length === 1 && marks[0].text.startsWith('Group the overdue'), 'kept again');
  await page.locator('.marble-marks-note-close').click();
  await page.keyboard.press('ControlOrMeta+z');
  await page.locator('.marble-marks-note-body', { hasText: 'Group the overdue' }).waitFor();
});

test('a note takes a pasted picture and a pasted part as themselves, and the build is told where they are', async () => {
  const { page } = await open();
  await tool(page, 'text').click();
  const r = await box(page, 's1');
  await page.mouse.click(r.x + 300, r.y + 12);
  await page.locator('.marble-marks-note-body:focus').waitFor();
  await page.keyboard.type('Like this');
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = 120;
    c.getContext('2d').fillRect(0, 0, 120, 60);
    const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const html = new DataTransfer();
    html.setData('text/html', '<div><button>Accept</button><button>Decline</button></div>');
    html.setData('text/plain', 'Accept Decline');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: html, bubbles: true, cancelable: true }));
  });
  await page.locator('.marble-marks-att[data-kind="image"]:not([data-loading]) img').waitFor();
  await page.locator('.marble-marks-att[data-kind="clip"]', { hasText: 'Accept Decline' }).waitFor();
  assert.equal(await page.locator('.marble-marks-note-body').textContent(), 'Like this', 'the pasted things are not in the words');
  await page.mouse.click(r.x + 40, r.y + 400);
  const [kept] = await hostSays(page, (marks) => marks[0]?.images?.length === 1 && marks[0]?.clips?.length === 1, 'the picture and the part are kept');
  assert.equal(kept.text, 'Like this');
  const type = await page.evaluate((name) => fetch(`/agent/builds/image?name=${name}`).then((x) => x.headers.get('content-type')), kept.images[0].name);
  assert.equal(type, 'image/png');
});

test('with the margin open, a note being written stays on the app, then folds into its pin', async () => {
  const { page } = await open();
  await openMargin(page);
  await page.waitForTimeout(400);
  await tool(page, 'text').click();
  const r = await box(page, 's2');
  await page.mouse.click(r.x + 200, r.y + 20);
  await page.locator('.marble-marks-note-body:focus').waitFor();
  await page.keyboard.type('Shown while I write it');
  assert.equal(await page.locator('.marble-marks-note').evaluate((n) => getComputedStyle(n).visibility), 'visible');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.marble-marks-note')).visibility === 'hidden');
  await page.locator('.marble-margin-card', { hasText: 'Shown while I write it' }).waitFor();
  assert.equal(await page.locator('.marble-margin-pin:not([hidden])').count(), 1);
});

test('done marks leave the app for Archived; a build clears the comments it settles; any mark can be archived and put back', async () => {
  const { page } = await open();
  await api('PUT', '/agent/builds/marks?path=Reviews', { mark: { id: 'mc1', type: 'comment', anchorId: 's2', u: 0.5, v: 0.2, at: Date.now(), thread: [{ who: 'you', text: 'Can this show two weeks?' }] } });
  await page.locator('.marble-marks-pin:not([data-archived])').waitFor();
  await noteOn(page, 's1', 'script:settle Show two weeks');
  await go(page).click();
  await page.locator('.marble-build-status[data-run="done"]').waitFor({ timeout: 15_000 });
  const marks = await hostSays(page, (list) => list.find((m) => m.id === 'mc1')?.resolved === true, 'the comment is settled');
  const comment = marks.find((m) => m.id === 'mc1');
  assert.equal(comment.archived, true);
  assert.equal(comment.thread.at(-1).text, 'It shows two weeks now.', 'answered in the app\'s name');
  assert.equal(marks.find((m) => m.type === 'note').archived, true);
  // Nothing done is left on the app: no faint note, no pin with a check.
  await page.waitForFunction(() => ![...document.querySelectorAll('.marble-marks-note, .marble-marks-pin')].some((n) => n.checkVisibility()));

  // The margin keeps them under Archived, to put back or delete.
  await openMargin(page);
  await page.locator('.marble-margin .tray', { hasText: '2' }).click();
  assert.equal(await page.locator('.marble-margin-old').count(), 2);
  await page.locator('.marble-margin-old', { hasText: 'Done in Build' }).locator('.sb', { hasText: 'Put back' }).click();
  await page.locator('.marble-margin .back').click();
  await page.locator('.marble-margin-card', { hasText: 'Show two weeks' }).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.marble-marks-note')].some((n) => n.checkVisibility()));
  // Archive on a card puts it away again, and Undo brings it back.
  await page.locator('.marble-margin-card .arc').click();
  await page.waitForFunction(() => !document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.marble-margin-card'));
  await hostSays(page, (list) => list.find((m) => m.type === 'note')?.archived === true, 'archived on the host');
  await page.locator('.marble-marks-undo button').click();
  await page.locator('.marble-margin-card', { hasText: 'Show two weeks' }).waitFor();
  await hostSays(page, (list) => !list.find((m) => m.type === 'note')?.archived, 'back on the host');
  // Delete all clears the Archived list.
  await page.locator('.marble-margin .tray').click();
  await page.locator('.marble-margin .gone').click();
  await hostSays(page, (list) => list.length === 1, 'the archived comment is deleted');
});

test('a pick hands the cursor back to the app; a press away lets it go, and a drag leaves a ghost where it would go', async () => {
  const { page } = await open();
  await tool(page, 'select').click();
  const r = await box(page, 's1');
  await page.mouse.click(r.x + 300, r.y + 20);
  assert.equal(await page.evaluate(() => window.marbleMarks.mode), null, 'Use, with the part still picked');
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => window.marbleMarks.parts()), ['s1'], 'leaving the box keeps the pick');
  // Dragged: a ghost of it, tinted, follows the hand; let go, it stays as a move.
  await page.mouse.move(r.x + 200, r.y + 30);
  await page.mouse.down();
  const to = await box(page, 's2');
  await page.mouse.move(to.x + 200, to.y + 50, { steps: 10 });
  await page.locator('.marble-marks-drag').waitFor();
  await page.mouse.up();
  await page.locator('.marble-marks-move').waitFor();
  const [move] = await hostSays(page, (marks) => marks.some((m) => m.type === 'move'), 'the move is kept');
  assert.equal(move.from, 's1');
  assert.match(move.anchorId, /^s2/);
  // A press away lets go of what is picked.
  await tool(page, 'select').click();
  await page.mouse.click(r.x + 300, r.y + 20);
  await page.keyboard.press('Escape');
  await page.mouse.click(8, 700);
  assert.deepEqual(await page.evaluate(() => window.marbleMarks.parts()), []);
});

test('while a build runs, Build starts another alongside it, or joins it when the marks are about the same parts; no queue', async () => {
  const { page } = await open();
  await noteOn(page, 'h', 'script:slow Half build it');
  await go(page).click();
  await page.locator('.marble-build-run:not([hidden])').waitFor();
  // The run says what it is doing in a line, over a dash for each stage.
  await page.locator('.marble-build-meter i[data-state="now"]').waitFor();
  assert.ok(await page.locator('.marble-build-run .w > span:first-child').textContent());
  const noteAt = async (id, text, x = 40) => {
    await tool(page, 'text').click();
    const at = await box(page, id);
    await page.mouse.click(at.x + x, at.y + at.height - 20);
    await page.locator('.marble-marks-note-body:focus').waitFor();
    await page.keyboard.type(text);
    await page.locator('.marble-marks-note-body:focus').evaluate((node) => node.blur());
    await hostSays(page, (marks) => marks.some((m) => m.text === text), 'kept');
  };
  // About another part: it starts at once, alongside.
  await noteAt('s2', 'Show two weeks');
  assert.equal(await go(page).textContent(), 'Build');
  await go(page).click();
  const running = async () => (await state()).builds.filter((b) => b.status === 'running');
  await page.waitForFunction(() => fetch('/agent/builds?path=Reviews').then((x) => x.json()).then((s) => s.builds.filter((b) => b.status === 'running').length === 2).catch(() => false));
  for (let i = 0; i < 50 && (await running()).length < 2; i += 1) await page.waitForTimeout(100);
  const both = await running();
  assert.equal(both.length, 2, 'two builds side by side');
  assert.notEqual(both[0].conversation, both[1].conversation, 'each in a conversation of its own');
  // About the same part as the first: it joins that build.
  await noteAt('h', 'And make it bigger', 200);
  await go(page).click();
  const joined = await hostSays(page, (marks) => marks.find((m) => m.text === 'And make it bigger')?.state === 'building', 'it joins');
  assert.equal(joined.find((m) => m.text === 'And make it bigger').build, joined.find((m) => m.text === 'script:slow Half build it').build);
  // In Marks each build heads the list; one opened pushes the rest down
  // rather than lie over them.
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-comments')));
  const side = page.locator('marble-agent-drawer .marble-margin');
  await side.waitFor();
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer').shadowRoot.querySelectorAll('.marble-margin .marble-bst').length >= 2);
  const heads = side.locator('.marble-bst');
  await heads.first().locator('.bst-top').click();
  await heads.first().locator('.bst-stages').waitFor();
  await page.waitForTimeout(400);
  const overlaps = await page.evaluate(() => {
    const root = document.querySelector('marble-agent-drawer').shadowRoot;
    const boxes = [...root.querySelectorAll('.marble-margin .marble-bst, .marble-margin-card:not([hidden])')].map((n) => n.getBoundingClientRect()).filter((r) => r.height).sort((a, b) => a.top - b.top);
    return boxes.slice(1).filter((r, i) => r.top < boxes[i].bottom - 1).length;
  });
  assert.equal(overlaps, 0, 'no card lies over another');
  // A build takes a reply from its status: a change, while it runs, is
  // worked into it.
  const live = side.locator('.marble-bst[data-status="running"]').first();
  await live.locator('.bst-talk .field').click();
  await page.keyboard.type('Make the weeks start on Monday');
  await page.keyboard.press('ControlOrMeta+Enter');
  await live.locator('.marble-build-line[data-who="you"]', { hasText: 'Make the weeks start on Monday' }).waitFor();
  await live.locator('.marble-build-line[data-who="agent"]', { hasText: /Working it into build \d+ now\./ }).waitFor({ timeout: 15_000 });
  for (const b of await running()) await api('POST', `/agent/builds/${b.id}/stop?path=Reviews`, {});
});

test('with Marks open, a mark folded into its pin can be dragged to another part', async () => {
  const { page } = await open();
  await noteOn(page, 's1', 'Move me');
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-comments')));
  await page.locator('.marble-margin').waitFor();
  await page.waitForTimeout(600);
  const pin = page.locator('.marble-margin-pin:not([hidden])').first();
  const p = await pin.boundingBox();
  const to = await box(page, 's2');
  await page.mouse.move(p.x + 8, p.y + 8);
  await page.mouse.down();
  await page.mouse.move(to.x + 120, to.y + 40, { steps: 8 });
  await page.mouse.up();
  const marks = await hostSays(page, (list) => list.find((m) => m.text === 'Move me')?.anchorId?.startsWith('s2'), 'put on the other part');
  assert.ok(marks.length);
  assert.equal(await page.locator('.marble-margin-card[aria-expanded="true"]').count(), 0, 'a drag is not a pick');
});

// Marks, Pieces and History are views of the chat's sidebar, in the
// drawer's shadow root: locators reach in; page.evaluate reads it through
// `side()`.
const margin = (page) => page.locator('.marble-margin');
const openMargin = async (page) => {
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-comments')));
  await margin(page).waitFor();
};
const dock = (page) => page.evaluate(() => getComputedStyle(document.documentElement).marginRight);
const SIDE = `const side = () => document.querySelector('marble-agent-drawer').shadowRoot;`;
void SIDE;

test('Marks: a view of the chat\'s sidebar, a card beside each mark, level with its pin', async () => {
  const { page, errors } = await open();
  await noteOn(page, 's1', 'Group the overdue ones on top');
  await noteOn(page, 's2', 'Show two weeks');
  await openMargin(page);
  // In the chat's sidebar, in place of the chat, at its width.
  assert.equal(await page.evaluate(() => document.querySelector('marble-agent-drawer').viewName), 'marks');
  assert.ok((await margin(page).boundingBox()).width >= 380, 'wider than the old margin');
  const cards = page.locator('.marble-margin-card:not([hidden])');
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer').shadowRoot.querySelectorAll('.marble-margin-card:not([hidden])').length === 2);
  assert.match(await cards.first().textContent(), /Note · on Invitations/);
  // With the margin open the notes fold into their points; numbered pins stay.
  await page.waitForTimeout(700);
  assert.equal(await page.locator('.marble-marks-note').first().evaluate((n) => getComputedStyle(n).visibility), 'hidden');
  assert.equal(await page.locator('.marble-margin-pin:not([hidden])').count(), 2);
  const level = await page.evaluate(() => {
    const root = document.querySelector('marble-agent-drawer').shadowRoot;
    // The last build stays at the head, folded to its line once marking
    // for the next has begun; a card may sit just under it.
    const head = [...root.querySelectorAll('.marble-margin .marble-bst')].map((n) => n.getBoundingClientRect().bottom);
    let floor = head.length ? Math.max(...head) : -Infinity;
    return [...root.querySelectorAll('.marble-margin-card')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((card) => {
      const pin = document.querySelector(`.marble-margin-pin[data-id="${card.dataset.id}"]`);
      const r = card.getBoundingClientRect();
      const off = Math.round(r.top - (pin.getBoundingClientRect().top - 10));
      const under = r.top - floor >= 0 && r.top - floor <= 24;
      floor = r.bottom;
      return off > 8 && under ? 0 : off;
    });
  });
  // Level, or pushed down only as far as the card above it needs.
  for (const off of level) assert.ok(off >= -2 && off <= 8, `level with its pin: ${level}`);
  const folded = margin(page).locator('.marble-bst[data-folded]');
  if (await folded.count()) assert.equal(await folded.locator('.bst-pic').evaluate((n) => getComputedStyle(n).display), 'none', 'the last build is folded to its line');

  // A press picks it: it steps 12px toward the app, shaded in the accent as
  // its pin is. Esc lets go.
  const second = cards.nth(1);
  const before = (await second.boundingBox()).x;
  await second.click();
  assert.equal(await second.getAttribute('aria-expanded'), 'true');
  await page.waitForTimeout(450);
  assert.equal(Math.round(before - (await second.boundingBox()).x), 12);
  assert.equal(await page.locator('.marble-margin-pin[data-picked]').count(), 1);
  const shade = await second.evaluate((n) => getComputedStyle(n).backgroundColor);
  assert.notEqual(shade, await cards.first().evaluate((n) => getComputedStyle(n).backgroundColor), 'the picked card is shaded');
  await page.keyboard.press('Escape');
  assert.equal(await second.getAttribute('aria-expanded'), 'false');

  // Hold back: the mark says so on its card and its pin, and is kept so.
  assert.match(await second.locator('.stl').textContent(), /Waits for the next build/);
  await second.locator('.sb', { hasText: 'Hold back' }).click();
  await page.locator('.marble-margin-card[data-key="held"]', { hasText: 'Put back' }).waitFor();
  assert.equal(await page.locator('.marble-margin-pin[data-key="held"]').count(), 1);
  assert.equal((await state()).marks.find((m) => m.text === 'Show two weeks').held, true);
  assert.match(await page.locator('.marble-margin .sum').textContent(), /2 open/);

  // A note's words can be changed on its card, and are kept.
  const words = cards.first().locator('.words[contenteditable]');
  await words.click();
  await page.keyboard.press('End');
  await page.keyboard.type(', then the rest');
  await page.keyboard.press('Escape');
  await hostSays(page, (marks) => marks.some((m) => m.text === 'Group the overdue ones on top, then the rest'), 'edited on its card');

  // The view survives a reload.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.marbleBuild?.state()));
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer')?.viewName === 'marks');

  // Pieces and the chat take the same sidebar, one at a time; Describe off
  // puts Marks away for the chat.
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-pieces')));
  await page.locator('.marble-build-pieces').waitFor();
  await margin(page).waitFor({ state: 'hidden' });
  await openMargin(page);
  await page.evaluate(() => window.marbleMarks.setDescribing(false));
  await margin(page).waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.querySelector('marble-agent-drawer').viewName), 'chat');
  assert.equal(await page.evaluate(() => window.marbleBuild.side), 'none');
  assert.deepEqual(errors.filter((e) => !/favicon|status of 404/.test(e)), []);
});

test('a picked card stands level with its mark after the page comes to it, with marks crowding the top', async () => {
  const { page } = await open({ doc: 'Long', width: 1440, height: 900 });
  // Four marks near the top, two at one height, as on a long spec page;
  // and two far down, the way the whole page is anchored by a note on <main>.
  const marks = [['a', 0.6, 0.022], ['b', 0.3, 0.03], ['c', 0.4, 0.032], ['d', 0.55, 0.032], ['e', 0.5, 0.55], ['f', 0.45, 0.8]];
  for (const [id, u, v] of marks) {
    await api('PUT', '/agent/builds/marks?path=Long', { mark: { id: `m${id}`, type: 'note', anchorId: 'm', u, v, at: id.charCodeAt(0), text: `Mark ${id}` } });
  }
  await page.waitForFunction(() => window.marbleMarks.list().length === 6);
  await openMargin(page);
  await page.waitForTimeout(800);
  for (const id of ['me', 'mf', 'ma', 'me']) {
    await page.locator(`.marble-margin-card[data-id="${id}"]`).evaluate((card) => card.click());
    await page.waitForTimeout(1300);
    const off = await page.evaluate((mark) => {
      const card = document.querySelector('marble-agent-drawer').shadowRoot.querySelector(`.marble-margin-card[data-id="${mark}"]`).getBoundingClientRect();
      const pin = document.querySelector(`.marble-margin-pin[data-id="${mark}"]`).getBoundingClientRect();
      return { off: Math.round(card.top - (pin.top - 10)), pin: Math.round(pin.top), inView: pin.top > 44 && pin.bottom < innerHeight - 80 };
    }, id);
    assert.ok(Math.abs(off.off) <= 6 && off.inView, `${id}: ${JSON.stringify(off)}`);
  }
  await api('DELETE', '/agent/builds/marks?path=Long', { ids: marks.map(([id]) => `m${id}`) });
});

test('in the margin a comment is a card: the app answers in its own name, and a reply goes on in the card', async () => {
  const { page } = await open();
  await api('PUT', '/agent/builds/marks?path=Reviews', { mark: { id: 'mq', type: 'comment', anchorId: 's2', u: 0.3, v: 0.3, at: Date.now(), thread: [{ who: 'you', text: 'Can this show two weeks?' }] } });
  await openMargin(page);
  const card = page.locator('.marble-margin-card', { hasText: 'Can this show two weeks?' });
  await card.click();
  // Words, pasted pictures, and Send: ⏎ sends, ⇧⏎ breaks the line.
  await card.locator('.reply .field').click();
  await sendIsTheArrow(card.locator('.reply .marble-build-send'));
  await page.keyboard.type('And next month?');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Or the one after.');
  await page.keyboard.press('Enter');
  // No model on a test host: it is made, and the thread says so.
  await card.locator('.marble-build-line[data-who="agent"] p', { hasText: 'Making this now.' }).waitFor();
  // Q and A, not a chat: the question slanted and faded, no faces, no names.
  assert.equal(await card.locator('.marble-build-line[data-who="you"] p').first().evaluate((n) => getComputedStyle(n).fontStyle), 'italic');
  assert.equal(await card.locator('.av, .who').count(), 0);
  assert.doesNotMatch(await margin(page).textContent(), /\bAgent\b/);
  await hostSays(page, (marks) => marks.find((m) => m.type === 'comment')?.thread.some((l) => l.text === 'And next month?\nOr the one after.'), 'the reply is kept, its lines with it');
  // Its build answers it and puts it away under Archived; Put back there
  // opens it again.
  await hostSays(page, (marks) => marks.find((m) => m.type === 'comment')?.resolved === true, 'settled by its build');
  await page.waitForFunction(() => !document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.marble-margin-card[data-id="mq"]'));
  await page.locator('.marble-margin .tray').click();
  await page.locator('.marble-margin-old', { hasText: 'Resolved' }).locator('.sb', { hasText: 'Put back' }).click();
  await hostSays(page, (marks) => marks.find((m) => m.type === 'comment')?.resolved === false, 'opened again');
});

test('a long comment opens on its latest line, folds what was pasted, and reads at full size with the way back', async () => {
  const { page } = await open();
  const pasted = Array.from({ length: 30 }, (_, i) => `Pasted line ${i + 1} of the log`).join('\n');
  const thread = [];
  for (let i = 0; i < 8; i += 1) thread.push({ who: 'you', text: `Question ${i + 1}?` }, { who: 'agent', text: `Answer ${i + 1}.` });
  thread.push({ who: 'you', text: pasted }, { who: 'agent', text: 'The latest answer.' });
  await api('PUT', '/agent/builds/marks?path=Reviews', { mark: { id: 'mlong', type: 'comment', anchorId: 's2', u: 0.3, v: 0.3, at: Date.now(), thread } });
  await openMargin(page);
  const card = page.locator('.marble-margin-card', { hasText: 'Question 1?' });
  await card.waitFor();
  await page.waitForTimeout(200);
  // In its card: scrolled to the latest line.
  const inCard = await card.locator('.lines').evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight);
  assert.ok(n0(inCard) < 4, `the card's lines end on the latest: ${inCard}`);
  // Opened, what was pasted is still folded to a few lines, with Show all.
  await card.locator('.k').click();
  assert.equal(await card.getAttribute('aria-expanded'), 'true');
  const long = card.locator('.marble-build-line[data-folded]');
  assert.equal(await long.count(), 1);
  const folded = (await long.locator('p').boundingBox()).height;
  assert.ok(folded < 140, `folded: ${folded}`);
  await long.locator('.more', { hasText: 'Show all' }).click();
  const shown = (await card.locator('.marble-build-line', { hasText: 'Pasted line 1 ' }).locator('p').boundingBox()).height;
  assert.ok(shown > folded * 2, `opened: ${shown}`);
  // Out to full size: the comment as a chat, its box at the foot, and Back.
  await card.locator('.arc[aria-label^="Open comment"]').click();
  const full = margin(page).locator('.full');
  await full.waitFor();
  assert.equal(await margin(page).getAttribute('data-view'), 'thread');
  assert.match(await margin(page).locator('.mh .ft').textContent(), /^Comment \d+ · on /);
  await full.locator('.ff .marble-build-write').waitFor();
  // Its Send is the small round arrow in the box's corner, not a bar.
  const send = await full.locator('.ff .marble-build-send').boundingBox();
  assert.ok(send.width <= 30 && send.height <= 30 && send.width >= 22, `Send: ${JSON.stringify(send)}`);
  await page.waitForTimeout(200);
  const atEnd = await full.locator('.fl').evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight);
  assert.ok(atEnd < 4, `the full view opens on the latest line: ${atEnd}`);
  assert.equal(await page.locator('.marble-margin-card').first().isVisible(), false, 'the list is put by');
  await margin(page).locator('.mh .back', { hasText: 'Marks' }).click();
  assert.equal(await margin(page).getAttribute('data-view'), 'marks');
  await card.locator('.reply .marble-build-write').waitFor({ state: 'attached' });
  // The floating thread on the app opens on its latest line too.
  await page.evaluate(() => window.marbleBuild.setSide('none'));
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-marks:comment', { detail: { id: 'mlong' } })));
  const floating = page.locator('.marble-build-thread:not([hidden]) .lines');
  await floating.waitFor();
  await page.waitForTimeout(200);
  const there = await floating.evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight);
  assert.ok(there < 4, `the thread opens on the latest line: ${there}`);
  // Its sidebar button takes it out to the sidebar at full size, with Marks
  // to go back to the list; the floating thread goes.
  await page.locator('.marble-build-thread:not([hidden]) .marble-build-x[aria-label="Open in the sidebar"]').click();
  await page.waitForFunction(() => document.querySelector('marble-agent-drawer').shadowRoot.querySelector('.marble-margin')?.dataset.view === 'thread');
  await margin(page).locator('.full .fl .marble-build-line', { hasText: 'Question 8?' }).waitFor();
  await page.waitForFunction(() => document.querySelector('.marble-build-thread')?.hidden === true, null, { timeout: 2000 });
  await margin(page).locator('.mh .back', { hasText: 'Marks' }).click();
  assert.equal(await margin(page).getAttribute('data-view'), 'marks');
  await api('DELETE', '/agent/builds/marks?path=Reviews', { ids: ['mlong'] });
});
const n0 = (v) => Math.max(0, Math.round(v));

test('a long build summary is folded to its first lines with Show all, and its rows keep their width', async () => {
  const { page } = await open();
  const got = await page.evaluate(async () => {
    const card = window.marbleBuild.statusCard();
    document.querySelector('.marble-build-layer').append(card.node);
    Object.assign(card.node.style, { position: 'fixed', left: '20px', top: '20px', width: '360px', zIndex: 9, pointerEvents: 'auto' });
    const rows = Array.from({ length: 14 }, (_, i) => `<div class="pw-rw"><span>Row ${i + 1} of what changed</span></div>`).join('');
    // An Asked row drawn the old way: the answer a second child, no rule
    // for it in the drawing's own style.
    const asked = '<div class="pw-rw ask" id="asked"><span class="q">Will it upload?</span><span>Yes, every report has the bar pinned at the bottom.</span></div>';
    const html = `<style>.pw-rw { display: grid; grid-template-columns: 7px minmax(0, 1fr); gap: 8px; } .pw-rw::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }</style>${asked}${rows}`;
    card.update({ id: 'bx', n: 9, status: 'finished', title: 'A long one', startedAt: Date.now() - 60_000, endedAt: Date.now(), plan: { parts: [] }, summary: { html, at: 1 }, thread: [] }, []);
    return true;
  });
  assert.equal(got, true);
  const card = page.locator('.marble-bst[data-summary]');
  const more = card.locator('.bst-more');
  await more.waitFor();
  const folded = (await card.locator('.bst-pic').boundingBox()).height;
  assert.ok(folded <= 221, `folded: ${folded}`);
  // The answer runs across the row, not a word to a line.
  const answer = await page.frameLocator('.marble-bst[data-summary] .bst-pic iframe').frameLocator('iframe').locator('#asked span').nth(1).boundingBox();
  assert.ok(answer.width > 150 && answer.height < 60, JSON.stringify(answer));
  await more.click();
  assert.equal(await more.textContent(), 'Show less');
  await page.waitForTimeout(100);
  const whole = (await card.locator('.bst-pic').boundingBox()).height;
  assert.ok(whole > folded + 40, `opened: ${whole}`);
});

test('on a phone Marks is in the sidebar\'s sheet from the foot, in page order, and docks nothing', async () => {
  const { page } = await open({ width: 390, height: 800 });
  await noteOn(page, 's1', 'On a phone');
  await openMargin(page);
  assert.equal(await margin(page).getAttribute('data-sheet'), '');
  assert.equal(await dock(page), '0px');
  await page.waitForTimeout(500);
  const sheet = await margin(page).boundingBox();
  assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= 391, JSON.stringify(sheet));
  await page.locator('.marble-margin-card').first().click();
  assert.equal(await page.locator('.marble-margin-card').first().getAttribute('aria-expanded'), 'true');
});

test('Pieces: parts of other apps, incorporated onto this one as a card that waits for a build', async () => {
  const { page } = await open();
  await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-pieces')));
  const card = page.locator('.marble-build-pc', { hasText: 'Weeks ahead' }).first();
  await card.waitFor();
  await card.hover();
  await card.locator('.inc').click();
  await page.locator('.marble-marks-piece', { hasText: 'Weeks ahead' }).waitFor();
  await page.waitForFunction(() => fetch('/agent/builds?path=Reviews').then((r) => r.json()).then((s) => s.marks.some((m) => m.type === 'piece')));
  await page.locator('.marble-build-pc[data-in]', { hasText: 'Weeks ahead' }).first().waitFor();
});

test('New goes to the app: the prompt is its first note, the first build names it and offers a folder', async () => {
  await closePages();
  const { page, errors } = await host.newPage({ build: true });
  pages.push(page);
  await page.goto(`${host.base}/a/Reviews`);
  await page.waitForFunction(() => Boolean(document.querySelector('marble-shell')?.buildApp));
  await page.evaluate(() => document.querySelector('marble-shell').buildApp('script:first Track my paper review invitations'));
  await page.waitForURL(/\/a\/Untitled/);
  // The sidebar opens on Marks, so the prompt is read there as its card.
  await page.locator('.marble-marks-note[data-first]', { hasText: 'Track my paper review invitations' }).waitFor({ state: 'attached' });
  assert.ok(!page.url().includes('#build='), 'the prompt is read once and taken off the address');
  await page.waitForURL(/\/a\/Paper%20reviews/, { timeout: 15_000 });
  await page.waitForFunction(() => Boolean(window.marbleBuild?.state()));
  const s = await state('Paper reviews');
  assert.equal(s.builds[0].status, 'finished');
  assert.equal(s.folder, 'Campus');
  const chip = await page.evaluate(() => document.querySelector('marble-shell').shadowRoot.querySelector('.offer:not([hidden])')?.textContent ?? '');
  assert.match(chip, /Move to Campus/);
  // The frame is out on a Build mode app, and its tree asks for the drive's
  // own page, which a test drive does not have: that one 404 is the frame's.
  assert.deepEqual(errors.filter((e) => !/favicon|status of 404/.test(e)), []);
});

test('the shell New offers App first, and Enter builds it there', async () => {
  await closePages();
  const { page } = await host.newPage({ build: true });
  pages.push(page);
  await page.goto(`${host.base}/a/Reviews`);
  await page.waitForFunction(() => Boolean(document.querySelector('marble-shell')));
  const tiles = await page.evaluate(() => [...document.querySelector('marble-shell').shadowRoot.querySelectorAll('.apps > .to')].filter((t) => !t.hidden).map((t) => t.dataset.app));
  assert.deepEqual(tiles, ['App', 'Chat', 'Agents', 'Board']);
  assert.equal(await page.evaluate(() => document.querySelector('marble-shell').chosenApp()), 'App');
});

test('Build mode off: Describe is the mode you turn on, and New is the chat\'s', async () => {
  await closePages();
  const { page } = await host.newPage({ build: false });
  pages.push(page);
  await page.goto(`${host.base}/a/Reviews`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && document.querySelector('.marble-marks-layer')));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => Boolean(window.marbleBuild)), false);
  assert.equal(await page.evaluate(() => window.marbleMarks?.building ?? false), false);
  assert.equal(await page.locator('.marble-marks-layer[data-describing]').count(), 0);
  assert.equal(await page.evaluate(() => document.querySelector('marble-shell').chosenApp()), 'Chat');
});

test('both schemes, desk and phone: nothing runs off the side', async () => {
  for (const [width, scheme] of [[1100, 'dark'], [390, 'light'], [390, 'dark']]) {
    const { page } = await open({ width, height: 800, colorScheme: scheme });
    await noteOn(page, 's1', `At ${width}`);
    const wide = await page.evaluate(() => {
      const r = document.querySelector('.marble-marks-bar').getBoundingClientRect();
      return { left: r.left, right: r.right, vw: innerWidth };
    });
    assert.ok(wide.left >= 0 && wide.right <= wide.vw + 1, `the toolbar fits at ${width}: ${JSON.stringify(wide)}`);
    await page.evaluate(() => dispatchEvent(new CustomEvent('marble-build:toggle-pieces')));
    await page.waitForTimeout(600);
    const sheet = await page.locator('.marble-build-pieces').boundingBox();
    assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= width + 1, `Pieces fits at ${width}`);
  }
});
