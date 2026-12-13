// A chat kept as a file (server/agent/chat-files.js, runtime/chat-file.js):
// its owner opens it on the live chat, and the chat goes on from there, about
// the app it was started in, filing each turn into the file as it ends.

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { chatSource } from '../server/agent/chat-files.js';
import { buildChat } from '../server/seed.js';
import { startDrive } from './harness.js';

const SCRIPTS = {
  hello: [{ say: 'About **59 g** in an 8 oz steak.' }],
  again: [{ say: 'Still about 59 g.' }],
};

const host = await startDrive({ scripts: SCRIPTS, documents: { Chat: await buildChat() } });
test.after(() => host.close());

const meta = async (id) => (await (await fetch(`${host.base}/agent/conversations/${id}?turns=0`)).json()).meta;
const turns = async (id) => (await (await fetch(`${host.base}/agent/conversations/${id}`)).json()).turns;
const read = (docPath) => fsp.readFile(path.join(host.root, `${docPath}.mrbl`), 'utf8').catch(() => null);
const until = async (check, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error('timed out');
};

test('a chat from the Chat app opens from its file on the live chat, and goes on there', async () => {
  await host.reset();
  const { page, errors } = await host.newPage();
  await page.goto(`${host.base}/a/Chat`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && window.marbleAgentUI));
  await page.locator('.field textarea').fill('script:hello protein?');
  await page.locator('.field textarea').press('Enter');
  await page.locator('.reply .md strong', { hasText: '59 g' }).waitFor();
  const id = await page.evaluate(() => location.hash.slice(1));
  const file = await until(async () => {
    const m = await meta(id);
    return m.file && (await read(m.file))?.includes('data-turn=') ? m.file : null;
  });
  assert.match(file, /^Chats\//);

  await page.goto(`${host.base}/a/${file.split('/').map(encodeURIComponent).join('/')}`);
  const view = page.locator('.marble-chat-room > marble-conversation');
  await view.waitFor();
  assert.equal(await view.getAttribute('conversation'), id);
  await view.locator('.msg', { hasText: '59 g' }).first().waitFor();
  assert.equal(await page.locator('main.marble-chat').isVisible(), false, 'the record steps aside for the live chat');

  await view.locator('.editor').fill('script:again and now?');
  await view.locator('.editor').press('Enter');
  await view.locator('.msg', { hasText: 'Still about 59 g.' }).first().waitFor();
  const [, second] = await until(async () => {
    const list = await turns(id);
    return list.length === 2 && !['queued', 'running'].includes(list[1].status) ? list : null;
  });
  // About the app it was started in, and answered as a chat: not this file.
  assert.equal(second.context.target, 'Chat');
  assert.equal(second.context.surface, 'chat');
  await until(async () => ((await read(file)) ?? '').match(/data-turn="/g)?.length === 2);
  assert.deepEqual(errors, []);
});

test('without the live chat, the file reads as a chat', async () => {
  await host.reset();
  // A conversation id the store has never held: the page keeps the record.
  const docPath = 'Chats/Read only copy';
  await fsp.mkdir(path.join(host.root, 'Chats'), { recursive: true });
  await fsp.writeFile(path.join(host.root, `${docPath}.mrbl`), chatSource({
    id: '000000000000',
    title: 'Read only copy',
    about: 'Chat',
    surface: 'chat',
    turns: [{ turnId: '000000000000-t1', at: Date.now(), prompt: 'How much protein?', says: ['Looking.', 'About 59 g.'], status: 'completed' }],
  }));
  const { page, errors } = await host.newPage();
  await page.goto(`${host.base}/a/${docPath.split('/').map(encodeURIComponent).join('/')}`);
  await page.locator('main.marble-chat .ask', { hasText: 'How much protein?' }).waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.locator('.marble-chat-room').count(), 0);
  assert.equal(await page.locator('main.marble-chat').isVisible(), true);
  assert.equal(await page.locator('main.marble-chat .ask').evaluate((el) => getComputedStyle(el).justifySelf), 'end');
  assert.deepEqual(errors.filter((e) => !/404|Failed to load resource/.test(e)), []);
});
