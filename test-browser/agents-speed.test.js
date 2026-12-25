/** What keeps the Agents page quick with a long history: a row the filters
 *  hide is an empty shell until it shows, news is drawn in batches, and the
 *  shell's look for a drawer does not read the page at every key. */
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { GARDEN, startDrive } from './harness.js';

const AGENTS_TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'agents.mrbl');
const AGENTS = (await fsp.readFile(AGENTS_TEMPLATE, 'utf8'))
  .replaceAll('__TITLE__', 'Agents')
  .replaceAll('__ID__', () => Math.random().toString(36).slice(2, 10))
  .replace('__ICON__', '');

const host = await startDrive({ documents: { garden: GARDEN, Agents: AGENTS } });
test.after(() => host.close());

const openAgents = async () => {
  await host.reset();
  const { page } = await host.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${host.base}/a/Agents`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && customElements.get('marble-conversation')));
  return page;
};

test('a hidden row holds nothing until it shows, and then says what is so now', async () => {
  const page = await openAgents();
  const search = (words) => page.evaluate((words) => {
    const field = document.querySelector('input.search');
    field.value = words;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, words);
  await search('nothing is called this');
  const id = await page.evaluate(() => window.marble.agent.start({ provider: 'fake' }));
  await page.evaluate((id) => window.marble.agent.update(id, { title: 'Bulb list' }), id);
  const row = page.locator(`.conv[data-id="${id}"]`);
  await row.waitFor({ state: 'attached' });
  assert.equal(await row.evaluate((el) => el.hidden && el.childElementCount === 0), true);
  await search('');
  await page.waitForFunction((id) => {
    const el = document.querySelector(`.conv[data-id="${id}"]`);
    return el && !el.hidden && el.querySelector('.title')?.textContent === 'Bulb list';
  }, id);
  await row.locator('.more').click();
  await row.locator('.manage .menu button[data-act="archive"]').waitFor();
});

test('a burst of news ends on the newest word', async () => {
  const page = await openAgents();
  const id = await page.evaluate(() => window.marble.agent.start({ provider: 'fake' }));
  await page.evaluate(async (id) => { for (let i = 1; i <= 12; i += 1) await window.marble.agent.update(id, { title: `Draft ${i}` }); }, id);
  await page.waitForFunction((id) => document.querySelector(`.conv[data-id="${id}"] .title`)?.textContent === 'Draft 12', id);
  await page.locator('.views [data-view="folders"]').click();
  assert.equal((await page.locator(`.folder-tab[data-id="${id}"] .tab-title`).textContent()).trim(), 'Draft 12');
});

test('typing does not search the page for a drawer that is not there', async () => {
  const page = await openAgents();
  await page.evaluate(() => {
    window.asked = 0;
    const was = Document.prototype.querySelector;
    Document.prototype.querySelector = function (sel) { if (sel === 'marble-agent-drawer') window.asked += 1; return was.call(this, sel); };
  });
  await page.locator('marble-conversation .editor').first().click();
  await page.keyboard.type('plant the bulbs');
  assert.equal(await page.evaluate(() => window.asked), 0);
});
