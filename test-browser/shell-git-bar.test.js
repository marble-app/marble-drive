// On the Drive the bar's Publish follows the folder the Drive is showing: a
// folder that is its own git repository, or anything inside one, shows it;
// a plain folder doesn't.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { buildDrive } from '../server/seed.js';
import { GARDEN, startDrive } from './harness.js';

const SECRET = 'hunter2';
const host = await startDrive({
  agents: false,
  documents: { drive: await buildDrive(), garden: GARDEN, 'Code/app/notes': GARDEN, 'Plain/notes': GARDEN },
  env: { MARBLE_DRIVE_SECRET: SECRET, MARBLE_DRIVE_GIT: '1' },
});
test.after(() => host.close());

execFileSync('git', ['init', '-q', path.join(host.root, 'Code/app')]);
await fsp.mkdir(path.join(host.root, 'Code/app/src'), { recursive: true });

async function visit(where) {
  const { page, errors } = await host.newPage();
  assert.equal((await page.request.post(`${host.base}/gate`, { data: { secret: SECRET } })).status(), 200);
  await page.goto(`${host.base}/a/${where}`);
  await page.waitForFunction(() => document.querySelector('marble-shell')?.shadowRoot);
  return { page, errors, shell: page.locator('marble-shell') };
}

const waitShown = (page, want) => page.waitForFunction((want) => {
  const button = document.querySelector('marble-shell').shadowRoot.querySelector('[data-act="publish"]');
  return Boolean(button) && button.hidden === !want;
}, want);

test('on the Drive, Publish is in the bar inside a repository and gone outside one', async () => {
  const { page, errors } = await visit('drive#/Code/app');
  await waitShown(page, true);
  assert.equal(await page.evaluate(() => document.querySelector('marble-shell').shadowRoot.querySelector('[data-act="publish"]').title), 'Publish app to GitHub');
  // A folder inside the repository is still in it.
  await page.evaluate(() => { location.hash = '#/Code/app/src'; });
  await waitShown(page, true);
  // A folder that is not a repository, and the one above it, aren't.
  await page.evaluate(() => { location.hash = '#/Plain'; });
  await waitShown(page, false);
  await page.evaluate(() => { location.hash = '#/Code'; });
  await waitShown(page, false);
  await page.evaluate(() => { location.hash = '#/Code/app'; });
  await waitShown(page, true);
  // The bar's button opens the popover for that repository.
  await page.locator('marble-shell').evaluate((el) => el.shadowRoot.querySelector('[data-act="publish"]').click());
  await page.waitForFunction(() => {
    const pop = document.querySelector('marble-shell').shadowRoot.querySelector('.pop.publishing');
    return !pop.hidden && pop.querySelector('h3').textContent === 'Publish app';
  });
  assert.deepEqual(errors.filter((e) => !/favicon|sandboxed/.test(e)), []);
  await page.context().close();
});
