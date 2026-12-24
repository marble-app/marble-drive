// Agents settings has a row for Codex beside Claude, and an OpenAI key field
// beside the other keys: saving one puts Codex on the key, and the page never
// gets it back.

import assert from 'node:assert/strict';
import test from 'node:test';

import { GARDEN, startDrive } from './harness.js';

const host = await startDrive({ documents: { garden: GARDEN }, providers: ['claude-subscription', 'claude-api', 'codex'] });
test.after(() => host.close());

test('Codex has its own row, and an OpenAI key saved in settings is kept and never shown', async () => {
  const { page, errors } = await host.newPage();
  await page.goto(`${host.base}/a/garden`);
  await page.waitForFunction(() => Boolean(window.marble?.agent?.openSettings));
  await page.evaluate(() => window.marble.agent.openSettings('agents'));
  const settings = page.locator('marble-agent-settings');
  await settings.locator('h2', { hasText: 'Settings' }).waitFor();
  await settings.locator('input[name="default"][value="codex"]').waitFor({ state: 'attached' });

  assert.equal(await settings.locator('input[name="default"][value="codex"]').count(), 1, 'Codex can be the default');
  const field = settings.locator('.key input[name="key-openai"]');
  assert.equal(await field.count(), 1);
  assert.match(await settings.locator('[data-key="key-openai"]').textContent(), /OpenAI API key/);
  assert.equal(await field.getAttribute('placeholder'), 'Paste a key');

  // Save keeps it at once; nothing has to be pressed after.
  await field.fill('sk-proj-from-settings');
  await field.press('Enter');
  await page.waitForFunction(async () => (await (await fetch('/agent/settings')).json()).keys.openai === true);
  const saved = await (await fetch(`${host.base}/agent/settings`)).json();
  assert.ok(!JSON.stringify(saved).includes('sk-proj-from-settings'));
  await settings.locator('.key input[name="key-openai"][placeholder="Set — paste to replace"]').waitFor();
  assert.equal(await settings.locator('.key input[name="key-openai"]').inputValue(), '', 'the key is never shown back');
  assert.deepEqual(errors, []);
  await page.context().close();
});
