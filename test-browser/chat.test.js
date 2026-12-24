// The Chat app: a plain chatbot over the conversations Agents runs. Served
// from the same build a fresh drive is seeded with.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChat } from '../server/seed.js';
import { startDrive } from './harness.js';

const ARRIVING = [
  '```marble-visual page',
  '<p class="say">Both are before ten; B. Patisserie first.</p>',
  '<h1 id="head">B. Patisserie, then Tartine</h1>',
  '<p id="one">The kouign-amann at B. Patisserie sells out by eleven.</p>',
  '<p id="two">At Tartine, the morning bun, warm.</p>',
  '<p id="three">Rest between: <button class="timer" id="rest" data-timer="0:03">0:03</button>.</p>',
  '```',
].join('\n');

const SCRIPTS = {
  hello: [{ say: 'Hello **there**.\n\n- one\n- two' }],
  tools: [
    { tool: 'Read', input: { file_path: '/Users/x/notes/plan.md' } },
    { tool: 'Bash', input: { command: 'ls', description: 'List the folder' } },
    { say: 'Two steps later.' },
  ],
  slow: [{ sleep: 4000 }, { say: 'finally' }],
  // A page answer arriving in pieces, as a writing answer streams.
  arriving: [{ stream: ARRIVING.match(/[\s\S]{1,48}/g), every: 160, say: ARRIVING }],
};

const host = await startDrive({ scripts: SCRIPTS, documents: { Chat: await buildChat() } });
test.after(() => host.close());

async function openChat(options) {
  const { page, errors } = await host.newPage(options);
  await page.goto(`${host.base}/a/Chat`);
  await page.waitForFunction(() => Boolean(window.marble?.agent && window.marbleAgentUI));
  return { page, errors };
}

const send = async (page, words) => {
  await page.locator('.field textarea').fill(words);
  await page.locator('.field textarea').press('Enter');
};

test('a fresh chat greets, then sends, streams a reply and files itself in the sidebar', async () => {
  await host.reset();
  const { page, errors } = await openChat();
  assert.equal(await page.locator('.hello').isVisible(), true);
  assert.equal(await page.locator('.field .send').isDisabled(), true);

  await send(page, 'script:hello');
  await page.locator('.thread .me', { hasText: 'script:hello' }).waitFor();
  await page.locator('.reply .md strong', { hasText: 'there' }).waitFor();
  assert.equal(await page.locator('.hello').isVisible(), false);
  assert.equal(await page.locator('.thread .me').count(), 1, 'the drawn bubble is the one the host confirmed');
  assert.equal(await page.locator('.reply .md li').count(), 2);

  const id = await page.evaluate(() => location.hash.slice(1));
  assert.match(id, /^[0-9a-f]{12}$/);
  await page.locator(`.row[data-id="${id}"] .pick[aria-current="page"]`).waitFor();

  // The turn was sent as a chat, so the agent is told to answer, not edit.
  const { turns } = await (await fetch(`${host.base}/agent/conversations/${id}`)).json();
  assert.equal(turns[0].context.surface, 'chat');
  assert.equal(turns[0].context.target, 'Chat');
  assert.deepEqual(errors, []);
});

test('an idea fills the field, and the work between words folds into one line', async () => {
  await host.reset();
  const { page, errors } = await openChat();
  await page.locator('.idea').first().click();
  assert.equal(await page.locator('.field textarea').inputValue(), 'Explain an idea simply');
  assert.equal(await page.locator('.field .send').isDisabled(), false);

  await send(page, 'script:tools');
  await page.locator('.reply .md', { hasText: 'Two steps later.' }).waitFor();
  const work = page.locator('.work');
  assert.equal(await work.count(), 1);
  assert.equal(await work.getAttribute('data-state'), 'done');
  assert.equal((await work.locator('.work-label').textContent()).trim(), '2 steps');
  await work.locator('summary').click();
  assert.equal(await work.locator('.steps li').count(), 2);
  assert.match(await work.locator('.steps li').first().textContent(), /Read\s*plan\.md/);
  assert.deepEqual(errors, []);
});

test('a reply can be stopped, and a reload reads the chat back', async () => {
  await host.reset();
  const { page, errors } = await openChat();
  await send(page, 'script:slow');
  await page.locator('.field .send[data-mode="stop"]').waitFor();
  await page.locator('.thread .dots').waitFor();
  await page.locator('.field .send').click();
  await page.locator('.note', { hasText: 'Stopped.' }).waitFor();
  assert.equal(await page.locator('.field .send').getAttribute('data-mode'), 'send');

  await page.reload();
  await page.locator('.thread .me', { hasText: 'script:slow' }).waitFor();
  await page.locator('.note', { hasText: 'Stopped.' }).waitFor();
  assert.equal(await page.locator('.hello').isVisible(), false);
  assert.deepEqual(errors, []);
});

test('the model menu sets what new chats start on, in the file', async () => {
  await host.reset();
  const { page, errors } = await openChat();
  await page.locator('.model:not([hidden])').waitFor();
  await page.locator('.model').click();
  await page.locator('#models button', { hasText: 'Alt' }).click();
  assert.equal(await page.locator('.model').textContent(), 'Alt');
  await page.waitForFunction(async () => (await (await fetch('/a/Chat', { cache: 'no-store' })).text()).includes('data-model="alt"'));
  assert.deepEqual(errors, []);
});

test('on a phone the list comes first and a chat is pushed in over it', async () => {
  await host.reset();
  const seed = await openChat();
  await send(seed.page, 'script:hello');
  await seed.page.locator('.reply .md strong').waitFor();
  const id = await seed.page.evaluate(() => location.hash.slice(1));

  const { page, errors } = await host.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.goto(`${host.base}/a/Chat`);
  await page.waitForFunction(() => Boolean(window.marble?.agent));
  const row = page.locator(`.row[data-id="${id}"] .pick`);
  await row.waitFor();
  const offscreen = await page.locator('.room').evaluate((el) => el.getBoundingClientRect().left);
  assert.ok(offscreen >= 380, `the room waits off to the right (${offscreen})`);

  await row.tap();
  await page.waitForFunction(() => Math.abs(document.querySelector('.room').getBoundingClientRect().left) < 1);
  await page.locator('.reply .md strong', { hasText: 'there' }).waitFor();
  await page.locator('.room .back').tap();
  await page.waitForFunction(() => document.querySelector('.room').getBoundingClientRect().left >= 380);
  assert.deepEqual(errors, []);
});

// Whatever the host slips into <body> (the key prompt, <marble-agent-setup>)
// must not take a row of the page's grid and a share of the window with it.
test('the sidebar and the chat fill the window, whatever else is in <body>', async () => {
  await host.reset();
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { page, errors } = await host.newPage({ viewport });
    await page.goto(`${host.base}/a/Chat`);
    await page.waitForFunction(() => Boolean(window.marble?.agent));
    await page.evaluate(() => {
      const extra = document.createElement('div');
      extra.setAttribute('data-marble-transient', '');
      extra.textContent = 'injected';
      document.body.append(extra);
    });
    const heights = await page.evaluate(() =>
      ['.side', '.room'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
    assert.deepEqual(heights, [viewport.height, viewport.height], `${viewport.width}px wide`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// The Drive's New menu hands over what was typed as #ask=…: it is sent as the
// first message of a fresh chat, and the address is spent so a reload does not
// send it again.
test('words handed over as #ask= are the first message, sent once', async () => {
  await host.reset();
  const { page, errors } = await host.newPage();
  await page.goto(`${host.base}/a/Chat#ask=${encodeURIComponent('script:hello')}`);
  await page.locator('.thread .me', { hasText: 'script:hello' }).waitFor();
  await page.locator('.reply .md strong', { hasText: 'there' }).waitFor();
  assert.doesNotMatch(await page.evaluate(() => location.hash), /ask=/);
  const count = async () => {
    const list = await (await fetch(`${host.base}/agent/conversations`)).json();
    return (Array.isArray(list) ? list : list.conversations).length;
  };
  const before = await count();
  await page.reload();
  await page.waitForFunction(() => Boolean(window.marble?.agent));
  await page.waitForTimeout(500);
  assert.equal(await count(), before, 'a reload sent nothing');
  assert.equal(await page.locator('.thread .me').count(), 1);
  assert.deepEqual(errors, []);
});

test('a page answer is drawn as it arrives, and the finished page takes its place with its parts working', async () => {
  await host.reset();
  const { page, errors } = await openChat();
  await send(page, 'script:arriving');
  const arriving = page.locator('.reply figure.visual[data-arriving]');
  await arriving.waitFor();
  const early = page.frameLocator('.reply figure.visual[data-arriving] iframe').frameLocator('iframe');
  await early.locator('#head').waitFor();
  assert.equal(await early.locator('#three').count(), 0, 'the headline shows before the rest has been written');
  assert.match(await early.locator('body').evaluate(() => getComputedStyle(document.querySelector('h1')).fontFamily), /sans-serif/i, 'in the page sheet already');
  // Once the reply is in, the finished page replaces the arriving one.
  await arriving.waitFor({ state: 'detached', timeout: 15000 });
  assert.equal(await page.locator('.reply figure.visual[data-page]').count(), 1, 'one page, not two');
  const done = page.frameLocator('.reply figure.visual[data-page] iframe').frameLocator('iframe');
  await done.locator('#three').waitFor();
  // The finished page runs the kit: its timer counts down.
  await done.locator('#rest').click();
  await page.waitForFunction(() => true);
  const counted = async () => /^0:0[0-2]$/.test((await done.locator('#rest').textContent()).trim());
  const until = Date.now() + 5000;
  while (!(await counted()) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  assert.equal(await counted(), true);
  assert.deepEqual(errors, []);
});
