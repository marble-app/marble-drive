// Storage, under Trash in the Drive's sidebar: what this drive takes on its
// disk, and the disk's room left of its size. Pressed, it opens This drive.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDrive } from '../server/seed.js';
import { GARDEN, startDrive } from './harness.js';

const host = await startDrive({ agents: false, documents: { drive: await buildDrive(), garden: GARDEN } });
test.after(() => host.close());

const SIZE = /\d+(\.\d)? (B|KB|MB|GB|TB)/.source;

test('the sidebar says how much the drive uses and how much of the disk is free', async () => {
  const { page, errors } = await host.newPage();
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`${host.base}/a/drive`);
  const disk = page.locator('.foot .disk');
  await disk.waitFor();

  assert.match(await disk.locator('.disk-used').textContent(), new RegExp(`^${SIZE} used by this drive$`));
  assert.match(await disk.locator('.disk-free').textContent(), new RegExp(`^${SIZE} free of ${SIZE}$`));
  assert.match(await disk.getAttribute('aria-label'), /^Storage: .* used by this drive, .* by everything else, .* free of /);
  const width = await disk.locator('.mine').evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(width > 0, 'the drive has a sliver of the bar');

  if (process.env.SHOT) await page.locator('marble-shell').first().screenshot({ path: process.env.SHOT }).catch(() => page.screenshot({ path: process.env.SHOT }));

  await disk.click();
  const me = page.locator('.mepop');
  await me.waitFor();
  assert.match(await me.locator('.on-disk').textContent(), new RegExp(`^${SIZE} used by this drive · [\\d,]+ files$`));
  assert.match(await me.locator('.room').textContent(), new RegExp(`^${SIZE} free of ${SIZE} · ${SIZE} used on the disk$`));
  // Previews of documents draw in sandboxed frames that say so; not this.
  assert.deepEqual(errors.filter((e) => !/frame is sandboxed/.test(e)), []);
});
