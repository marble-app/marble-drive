import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createBrowserSession, shotsFromEnv } from '../server/agent/browser.js';
import { createPhonePages, isPhoneApp } from '../server/agent/phone-page.js';
import { createShots, readShot, shotsIn } from '../server/agent/shots.js';
import { holdPictures } from '../runtime/chat-visual.js';

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const setup = async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-shots-'));
  return createShots({ dir: path.join(root, 'agents'), workdir: path.join(root, 'work') });
};
const turn = { id: 'abc123-t3', n: 3, conversationId: 'abc123' };
const browserFor = (shots) => {
  const asked = [];
  const page = {
    url: () => 'http://127.0.0.1/a/garden', async title() { return 'garden'; }, async goto() {}, isClosed: () => false, on() {},
    locator: (selector) => ({ async screenshot() { asked.push(selector); return PNG; } }),
    async screenshot() { asked.push('page'); return PNG; },
  };
  const context = { async newPage() { return page; }, pages: () => [], on() {}, async addCookies() {}, async close() {} };
  const chromium = { async launch() { return { async newContext() { return context; }, async close() {} }; } };
  return { asked, session: createBrowserSession({ chromium, shots: shotsFromEnv(shots.env(turn)) }) };
};

test('a screenshot comes with an address, and only the ones a reply shows are kept', async () => {
  const shots = await setup();
  const { session, asked } = browserFor(shots);
  await session.call('browser_navigate', { url: 'http://127.0.0.1/a/garden' });
  const first = await session.call('browser_take_screenshot', {});
  const second = await session.call('browser_take_screenshot', { ref: 'e4' });
  assert.equal(first.picture, 'shot:abc123/t3-1.png');
  assert.equal(second.picture, 'shot:abc123/t3-2.png');
  assert.deepEqual(asked, ['page', 'aria-ref=e4'], 'a ref takes only that element');
  assert.ok(await shots.read(first.picture), 'shown while the turn still runs');
  shots.said(turn, `Done.\n\n\`\`\`marble-visual page\n<img src="${second.picture}">\n\`\`\``);
  await shots.end(turn);
  assert.equal(await shots.read(first.picture), null);
  assert.deepEqual(await shots.read(second.picture), PNG);
});

test('a shot is read by its own kind of name and nothing else', async () => {
  const shots = await setup();
  for (const bad of ['shot:abc/../../x.png', 'shot:abc/meta.json', 'shot:../t1-1.png', 'https://x.example/t1-1.png', '']) {
    assert.equal(readShot(bad), null, bad);
    assert.equal(await shots.read(bad), null, bad);
  }
  assert.deepEqual(shotsIn('shot:abc/t1-1.png shot:other/t1-2.png shot:abc/t1-1.png', 'abc'), ['t1-1.png']);
});

test('a page holds a shot back for the host to fetch, like any other picture', () => {
  const { source, pictures } = holdPictures('<img src="shot:abc/t1-1.png" alt="It">');
  assert.deepEqual(pictures, ['shot:abc/t1-1.png']);
  assert.match(source, /data-picture="shot:abc\/t1-1\.png"/);
  assert.doesNotMatch(source, /\ssrc=/);
});

test('the iPhone app is sent a page as a card that brings its sheet, its scripts and its screenshots', async () => {
  assert.equal(isPhoneApp({ headers: { 'user-agent': 'Marble/12 CFNetwork/3860.100.1 Darwin/25.0.0' } }), true);
  assert.equal(isPhoneApp({ headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' } }), false);
  assert.equal(isPhoneApp({ headers: {} }), false);
  const shots = await setup();
  const { session } = browserFor(shots);
  await session.call('browser_navigate', { url: 'http://127.0.0.1/a/garden' });
  const { picture } = await session.call('browser_take_screenshot', {});
  const kit = path.join(await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-kit-')), 'kit.js');
  await fsp.writeFile(kit, 'window.kit = "</script>";\n```\n');
  const pages = createPhonePages({ files: { kit: () => kit }, shots });
  const text = `It is done.\n\n\`\`\`marble-visual page\n<p>Look</p><img src="${picture}"><img src="shot:abc123/t3-99.png">\n\`\`\`\n\nAfter.`;
  const event = await pages.event({ type: 'text', seq: 4, text });
  assert.match(event.text, /^It is done\.\n\n```marble-visual\n<style>/);
  assert.match(event.text, /src="data:image\/png;base64,iVBORw0KGgo="/);
  assert.equal((event.text.match(/<img/g) ?? []).length, 1, 'a shot that is gone leaves no empty box');
  assert.equal((event.text.match(/^```/gm) ?? []).length, 2, 'nothing inside ends the block early');
  assert.match(event.text, /\n\nAfter\.$/);
  const other = { type: 'text', text: 'Plain words.' };
  assert.equal(await pages.event(other), other);
  const line = `id: 4\ndata: ${JSON.stringify({ type: 'text', seq: 4, text })}\n\n`;
  const sent = await pages.payload(line);
  assert.match(sent, /^id: 4\ndata: \{/);
  assert.equal(JSON.parse(sent.split('\n')[1].slice(6)).text, event.text);
});
