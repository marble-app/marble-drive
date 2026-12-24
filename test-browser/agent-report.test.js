// A turn that did work and ended on a report: the page is what is read, the
// card under it is one line and what to do next, and what the agent said along
// the way is behind Details.

import assert from 'node:assert/strict';
import test from 'node:test';

import { GARDEN, startDrive } from './harness.js';

const REPORT = process.env.REPORT_MD
  ? (await import('node:fs')).readFileSync(process.env.REPORT_MD, 'utf8')
  : `The garden has a new heading, at the top.

\`\`\`marble-visual page
<div data-marble-part="play" data-step="1">
<script type="application/json" data-marble-schema>{"fields":{"step":{"type":"number","min":1,"max":2,"step":1}}}</script>
<div class="stages"><button data-marble-do="set step=1">Before</button><button data-marble-do="set step=2">After</button></div>
<p id="one" data-when="step=1">Garden</p><p id="two" data-when="step=2">Backlog</p>
</div>
<p class="route"><span>Garden</span><span>Backlog</span></p>
<ul class="checked"><li class="not">Not seen on your phone.</li><li class="ok">Seen on this computer.</li></ul>
\`\`\``;
const WORK = [
  { say: 'I will look at the garden first.' },
  { call: 'read_document', args: { path: 'garden' } },
  { call: 'apply_ops', args: { path: 'garden', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
  { say: 'My patch landed. Checking it.' },
  { call: 'read_document', args: { path: 'garden' } },
];

const host = await startDrive({
  scripts: { report: [...WORK, { say: REPORT }], words: [...WORK, { say: 'The heading says Backlog now.' }] },
  documents: { garden: GARDEN },
});
test.after(() => host.close());

async function run(script, { width = 420, colorScheme = 'light' } = {}) {
  await host.reset();
  const { page, errors } = await host.newPage({ detail: 'simple', viewport: { width: 1200, height: 1300 }, colorScheme });
  await page.goto(`${host.base}/a/garden`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && customElements.get('marble-conversation')));
  await page.evaluate((w) => {
    const el = document.createElement('marble-conversation');
    el.setAttribute('data-marble-transient', '');
    el.style.cssText = `position:fixed;right:0;top:0;width:${w}px;height:100vh;`;
    document.body.append(el);
  }, width);
  const view = page.locator('body > marble-conversation');
  await view.locator('.editor').fill(`script:${script}`);
  await view.locator('.editor').press('Enter');
  await view.locator('.turn-footer[data-status="completed"]').waitFor({ state: 'attached' });
  // The turn's last drawing, as the drawer sends it after the end.
  await view.evaluate((el) => {
    const turn = [...el.turns.keys()].at(-1);
    el.receive({ type: 'progress.drawn', turn, t: Date.now(), html: '<p style="height:60px">The drawing</p>', state: 'done' });
  });
  return { page, view, errors };
}

test('a report takes the place of the turn\'s drawing, and what was said on the way folds behind Details', async () => {
  const { page, view, errors } = await run('report');
  const frame = page.frameLocator('body > marble-conversation figure.visual[data-page] iframe').frameLocator('iframe');
  await frame.locator('ul.checked').waitFor();
  const card = view.locator('.progress');
  assert.equal(await card.getAttribute('data-reported'), '');
  await view.locator('.progress[data-drawn]').waitFor({ state: 'attached' });
  assert.equal(await card.locator('.w-drawn').isVisible(), false, 'the page is the picture');
  assert.equal(await card.locator('.w-receipt').isVisible(), false);
  assert.equal(await card.locator('.progress-next').isVisible(), true, 'what to do next stays');
  const along = view.locator('.msg.agent', { hasText: 'I will look at the garden first.' });
  assert.equal(await along.isVisible(), false);
  assert.equal(await view.locator('.msg.agent', { hasText: 'The garden has a new heading' }).isVisible(), true);
  await card.locator('.progress-more').click();
  assert.equal(await along.isVisible(), true, 'Details brings it back');
  await card.locator('.progress-more').click();
  assert.equal(await along.isVisible(), false);
  // The page's own stages work.
  assert.equal(await frame.locator('#one').isVisible(), true);
  await frame.locator('.stages button').nth(1).click();
  await frame.locator('#two').waitFor();
  assert.equal(await frame.locator('#one').isVisible(), false);
  assert.deepEqual(errors, []);
});

test('a tile, which shows the drawing and no page, keeps the drawing', async () => {
  const { view } = await run('report');
  await view.evaluate((el) => el.setAttribute('data-chrome', 'widget'));
  await view.locator('.progress[data-reported] .w-drawn').waitFor();
});

test('a turn that ends in words keeps its drawing and its notes', async () => {
  const { view } = await run('words');
  await view.locator('.progress[data-drawn] .w-drawn').waitFor();
  assert.equal(await view.locator('.progress').getAttribute('data-reported'), null);
  assert.equal(await view.locator('.msg.agent', { hasText: 'I will look at the garden first.' }).isVisible(), true);
});

if (process.env.REPORT_SHOT) {
  test('pictures of it', async () => {
    for (const [width, colorScheme] of [[420, 'light'], [420, 'dark'], [760, 'light']]) {
      const { page, view } = await run('report', { width, colorScheme });
      await page.waitForTimeout(1500);
      await view.evaluate((el) => { el.logEl.scrollTop = 0; });
      await view.screenshot({ path: `${process.env.REPORT_SHOT}-${width}-${colorScheme}.png` });
      await view.evaluate((el) => { el.logEl.scrollTop = 1e6; });
      await page.waitForTimeout(200);
      await view.screenshot({ path: `${process.env.REPORT_SHOT}-${width}-${colorScheme}-end.png` });
    }
  });
}
