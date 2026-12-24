import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ANSWER_ALLOWED, ANSWER_TOOLS, WRITE_PROMPT, WRITE_SIGNAL, answerInstructions, answerPrompt, fitsAnswer, isWriteSignal, mayBeWriteSignal, readAbout, readsAsQuestion } from '../server/agent/answer.js';
import { replyLook } from '../server/agent/answer-looks.js';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-answer-root-'));
const WORK = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-answer-work-'));
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_APPS = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { createFakeProvider } = await import('./fixtures/fake-provider.js');

const quiet = { log() {}, error() {}, warn() {} };
const SOURCE = '<!doctype html>\n<html><body data-marble-id="b"><h1 data-marble-id="h">Hi</h1></body></html>\n';

// The ways people ask, and the ways they set work.
test('questions read as questions, and work reads as work', () => {
  for (const q of [
    'what can i cook with two leeks and some rice? any thing?',
    'show me pics',
    'how do you roast or steam 감자',
    'give me links to those sources please',
    'find me the doc with all the seed orders and stuff',
    'is it safe to leave a slow cooker on overnight?',
    'A Field Guide to Backyard Mosses  tell me more about this and link the book',
    'so i have a bike with disc brakes, and when i ride in the rain, the front one sometimes doesn\'t grip',
  ]) assert.equal(readsAsQuestion(q), true, q);
  for (const q of [
    'make me a new note for the meeting',
    'can you fix the sidebar on ipad',
    'please add this to my calendar',
    'yea let\'s just get it all in and merged',
    'remind me tomorrow to water the ferns',
    'push the garden commits please',
    'what\'s on my calendar tomorrow?',
    'Compile my projects.',
    '<pasted-slides index="1" name="Deck" slides="3"></pasted-slides> turn these into slides',
    'okay, also then can you update the page so it uses more colors',
  ]) assert.equal(readsAsQuestion(q), false, q);
});

test('only a Chat app message on a provider that answers runs as an answer', () => {
  const provider = { answers: true };
  const turn = (prompt, context = { surface: 'chat', target: 'Chat' }, extra = {}) => ({ prompt, context, ...extra });
  assert.equal(fitsAnswer({ provider, turn: turn('how tall is the eiffel tower?') }), true);
  assert.equal(fitsAnswer({ provider, turn: turn('how tall is the eiffel tower?', { target: 'Notes' }) }), false, 'the drawer on a document');
  assert.equal(fitsAnswer({ provider: {}, turn: turn('how tall is the eiffel tower?') }), false, 'a provider that cannot');
  assert.equal(fitsAnswer({ provider, settings: { answers: false }, turn: turn('how tall?') }), false, 'turned off');
  assert.equal(fitsAnswer({ provider, turn: turn('how tall?', undefined, { handedOff: true }) }), false, 'the turn an answer handed on');
  assert.equal(fitsAnswer({ provider, turn: turn('how tall?', undefined, { from: { conversation: 'x' } }) }), false, 'a message from another agent');
  assert.equal(fitsAnswer({ provider, turn: turn('how tall?', { surface: 'chat', target: 'Chat', brief: 'Build mode' }) }), false, 'a brief');
  // A bare go-ahead answers whatever came before it.
  assert.equal(fitsAnswer({ provider, turn: turn('yes go ahead'), previous: { answer: false } }), false);
  assert.equal(fitsAnswer({ provider, turn: turn('yes'), previous: { answer: true } }), true);
});

test('the instructions say the day in the drive\'s zone, who is asking, and how to link a document', () => {
  // 23:30 on the 10th in Los Angeles is already the 11th in UTC.
  const now = Date.UTC(2026, 11, 11, 7, 30);
  const text = answerInstructions({ now, zone: 'America/Los_Angeles', about: 'Lives in Portland.' });
  assert.match(text, /Today is Thursday, December 10, 2026, in their time zone, America\/Los_Angeles\./);
  assert.match(text, /About them: Lives in Portland\./);
  assert.match(text, /\[Title\]\(\/a\/</, 'a drive link that works on any address');
  assert.match(text, /call hand_off straight away/);
  assert.doesNotMatch(answerInstructions({ now }), /About them/);
  assert.match(answerPrompt('how tall?', { now, zone: 'America/Los_Angeles' }), /^how tall\?\n\n---\nSent Thu 11:30 PM\.$/);
});

test('about.md beside the chats is read, headings and all whitespace folded', async () => {
  const dir = await fsp.mkdtemp(path.join(WORK, 'about-'));
  assert.equal(await readAbout(dir), '');
  await fsp.writeFile(path.join(dir, 'about.md'), '# About me\n\nI live in Portland.\n\nI use a MacBook Pro.\n');
  assert.equal(await readAbout(dir), 'I live in Portland. I use a MacBook Pro.');
});

test('an answer may use the lookups, the two document reads and hand_off, and nothing that writes', () => {
  assert.deepEqual([...ANSWER_TOOLS].sort(), ['find_images', 'hand_off', 'list_documents', 'read_document']);
  assert.ok(!ANSWER_ALLOWED.includes('Bash'), 'Bash is left to the person\'s mode');
  assert.ok(!ANSWER_ALLOWED.some((t) => /apply_ops|Write|Edit/.test(t)));
});

const until = async (check, ms = 8_000) => {
  for (let waited = 0; waited < ms; waited += 40) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error('timed out');
};

async function host() {
  const root = await fsp.mkdtemp(path.join(ROOT, 'd-'));
  const scripts = {};
  const spawned = [];
  const prepared = [];
  const provider = createFakeProvider({ scripts });
  provider.capability = 'full';
  provider.answers = true;
  const spawn = provider.spawn.bind(provider);
  provider.spawn = (opts) => {
    spawned.push({ answer: opts.answer, prompt: opts.prompt, mcp: opts.mcp, cwd: opts.cwd, look: opts.look });
    return spawn(opts);
  };
  provider.prepare = async (opts) => { prepared.push({ browser: opts.browser ?? null, connections: opts.connections ?? [], look: opts.look }); };
  const config = loadConfig({
    ...process.env,
    MARBLE_DRIVE_ROOT: root,
    MARBLE_DRIVE_AGENTS: '1',
    MARBLE_DRIVE_AGENT_NAMING: '0',
    MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
    MARBLE_DRIVE_AGENT_WORKDIR: await fsp.mkdtemp(path.join(WORK, 'w-')),
    HOST: '127.0.0.1',
  });
  const drive = await createDrive(config, { log: quiet, agentProviders: new Map([['fake', provider]]) });
  await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', resolve));
  await drive.createDocument('Chat', SOURCE);
  return { drive, scripts, spawned, prepared, port: drive.server.address().port };
}

async function chat(h, script, { surface = 'chat', words = '', target = 'Chat' } = {}) {
  const name = `s${Math.random().toString(36).slice(2, 10)}`;
  h.scripts[name] = script;
  const conversation = await h.drive.agents.store.createConversation({ provider: 'fake' });
  const { turnId } = await h.drive.agents.runner.send(conversation.id, {
    prompt: `script:${name}${words}`,
    context: { target, viewing: target, selection: [], ...(surface ? { surface } : {}) },
  });
  const turn = await until(async () => {
    const t = await h.drive.agents.store.turn(turnId);
    return t && !['queued', 'running'].includes(t.status) ? t : null;
  });
  return { conversationId: conversation.id, turn, events: await h.drive.agents.store.events(conversation.id) };
}

test('a question in the Chat app runs as an answer: its own instructions, no browser, the answer tools', async () => {
  const h = await host();
  try {
    let listed = null;
    // While the turn runs, ask the drive for its tools with the turn's token, as the bridge would.
    const name = 'listing';
    h.scripts[name] = [{ sleep: 400 }, { say: 'It is 330 m.' }];
    const conversation = await h.drive.agents.store.createConversation({ provider: 'fake' });
    const { turnId } = await h.drive.agents.runner.send(conversation.id, {
      prompt: `script:${name} how tall is the eiffel tower?`,
      context: { target: 'Chat', viewing: 'Chat', selection: [], surface: 'chat' },
    });
    await until(() => h.spawned.length === 1);
    const token = h.spawned[0].mcp.env.MARBLE_AGENT_TOKEN;
    const res = await fetch(`http://127.0.0.1:${h.port}/agent/tools`, { headers: { Authorization: `Bearer ${token}` } });
    listed = (await res.json()).tools.map((t) => t.name).sort();
    await until(async () => (await h.drive.agents.store.turn(turnId))?.status === 'completed');
    assert.deepEqual(listed, ['find_images', 'hand_off', 'list_documents', 'read_document']);
    assert.match(h.spawned[0].answer.instructions, /You answer one person's questions/);
    assert.match(h.spawned[0].answer.instructions, /The answer comes first, plainly/, 'the Chat app answers with a page');
    assert.equal(h.spawned[0].look, 'page');
    assert.match(h.spawned[0].prompt, /how tall is the eiffel tower\?\n\n---\nSent /);
    assert.doesNotMatch(h.spawned[0].prompt, /Context from Marble Drive/);
    assert.equal(h.prepared[0].browser, null);
    assert.equal((await h.drive.agents.store.turn(turnId)).answer, true);
  } finally {
    await h.drive.close();
  }
});

test('a question from the phone\'s Agents tab is answered quickly, in words under the widget', async () => {
  const h = await host();
  try {
    const { turn } = await chat(h, [{ say: 'About 330 m.' }], { target: 'Agents', words: ' how tall is the eiffel tower?' });
    assert.equal(turn.answer, true, 'the quick answer path');
    assert.equal(h.spawned[0].look, 'widget');
    assert.match(h.spawned[0].answer.instructions, /host draws this turn as a widget/);
    assert.doesNotMatch(h.spawned[0].answer.instructions, /The answer comes first, plainly/);
  } finally {
    await h.drive.close();
  }
});

test('handed on from the phone\'s Agents tab, the full agent is told where it was asked and to end on a report', async () => {
  const h = await host();
  try {
    await chat(h, [{ call: 'hand_off', args: { why: 'build it' } }, { say: 'Built.' }], { target: 'Agents', words: ' how would a live score widget look' });
    assert.equal(h.spawned.length, 2);
    const full = h.spawned[1];
    assert.equal(full.answer, null);
    assert.equal(full.look, 'report');
    assert.equal(h.prepared[1].look, 'report');
    assert.match(full.prompt, /Sent from their list of agents \(the Agents tab on their phone, or this chat's own page\)/);
    assert.doesNotMatch(full.prompt, /Sent from the Chat app/);
    assert.match(full.prompt, /the reply is a report if you built/);
  } finally {
    await h.drive.close();
  }
});

test('the same words from a document\'s drawer run the full agent', async () => {
  const h = await host();
  try {
    await chat(h, [{ say: 'ok' }], { surface: null, words: ' how tall is the eiffel tower?' });
    assert.equal(h.spawned[0].answer, null);
  } finally {
    await h.drive.close();
  }
});

test('hand_off starts the same turn again as the full agent, in the same conversation', async () => {
  const h = await host();
  try {
    // The answer agent hands it on; the full agent (same script, second run)
    // is refused hand_off and does the work.
    const { turn, events } = await chat(h, [{ call: 'hand_off', args: { why: 'add it to the calendar' } }, { say: 'Added.' }], { words: ' when is my dentist appointment' });
    // The answer agent's own words after handing off are not shown: only the full agent's "Added." is.
    assert.equal(turn.status, 'completed');
    assert.equal(h.spawned.length, 2);
    assert.ok(h.spawned[0].answer, 'first as an answer');
    assert.equal(h.spawned[1].answer, null, 'then as the full agent');
    assert.match(h.spawned[1].prompt, /Context from Marble Drive/);
    assert.equal(turn.handedOff, true);
    const types = events.map((e) => e.type);
    assert.ok(types.includes('turn.answering'));
    const handoff = events.find((e) => e.type === 'turn.handoff');
    assert.equal(handoff?.why, 'add it to the calendar');
    assert.equal(types.filter((t) => t === 'turn.completed').length, 1, 'one turn, one end');
    assert.equal(events.filter((e) => e.type === 'text' && e.text === 'Added.').length, 1);
  } finally {
    await h.drive.close();
  }
});

test('a reply is a page in the Chat app, a report from an agent at work anywhere else, and words for a quick answer or a spoken turn', () => {
  assert.equal(replyLook({ surface: 'chat', target: 'Chat' }), 'page');
  assert.equal(replyLook({ surface: 'chat', target: 'System/Chat' }), 'page', 'a Chat app kept in a folder');
  assert.equal(replyLook({ surface: 'chat', target: 'Chat' }, { answer: true }), 'page');
  assert.equal(replyLook({ target: 'garden', viewing: 'garden' }), 'report', 'a drawer');
  assert.equal(replyLook({ target: 'Chat' }), 'report', 'the Chat app worked on as a document');
  assert.equal(replyLook({ surface: 'chat', target: 'Chatter' }), 'report');
  // The phone sends every message as `chat`, aimed at Agents or at the chat's document.
  assert.equal(replyLook({ surface: 'chat', target: 'Agents' }), 'report', 'work sent from the phone');
  assert.equal(replyLook({ surface: 'chat', target: 'Agents' }, { answer: true }), 'widget', 'a question from the phone');
  assert.equal(replyLook({ target: 'garden', spoken: true }), 'widget', 'a page cannot be heard');
  assert.equal(replyLook(undefined), 'report');
});

test('an answer for the phone\'s Agents tab is words under the widget, not a page', () => {
  const text = answerInstructions({ now: Date.parse('2026-12-12T17:00:00Z'), look: 'widget' });
  assert.match(text, /You answer one person's questions/);
  assert.match(text, /host draws this turn as a widget/);
  assert.match(text, /Write no `marble-visual page`/);
  assert.doesNotMatch(text, /The answer comes first, plainly/);
  assert.doesNotMatch(text, /answers written this way, for the shape/);
  assert.match(text, /as markdown images, each on its own line/, 'under the widget, pictures are a row after the words');
  assert.doesNotMatch(text, /Pictures sit with their words/);
  assert.match(answerInstructions({ now: Date.parse('2026-12-12T17:00:00Z') }), /The answer comes first, plainly/, 'the Chat app keeps its pages');
});

test('an answer is written as a page: talk and parts together, a line kept a line', () => {
  const text = answerInstructions({ now: Date.parse('2026-12-12T17:00:00Z') });
  assert.match(text, /marble-visual page/);
  assert.match(text, /The answer comes first, plainly/);
  assert.match(text, /The opening line, in your own voice/);
  assert.match(text, /inside the sentence that uses it/);
  assert.match(text, /question answered by a press/);
  assert.match(text, /data-marble-part/, 'parts that change are Marble records, not script');
  assert.match(text, /A reply is not a build/);
  assert.match(text, /links inside the page, in the notes and captions that name them/, 'a page carries its sources beside what they back');
  assert.match(text, /button class="timer" data-timer/, 'a wait is a real timer');
  assert.match(text, /data-marble-schema="todo"/, 'a checklist schema carries the list name');
  assert.doesNotMatch(text, /Keep it tight: most answers/);
  // v13: photos of real things inside the page, links out, more one press away, margins that fit.
  assert.match(text, /show the photos inside the answer beside the words about them/);
  assert.match(text, /Pictures sit with their words/);
  assert.match(text, /Every real thing links out/);
  assert.match(text, /More is one press away/);
  assert.match(text, /Margins fit what they hold/);
  assert.match(text, /Every address is a link they can click/);
  assert.doesNotMatch(text, /one serif/i, 'answers are set in a chat\'s sans');
});

test('the signal that the looking-up is done is read loosely, and only ever whole', () => {
  for (const said of [WRITE_SIGNAL, ` ${WRITE_SIGNAL}.\n`, `\`${WRITE_SIGNAL}\``, `**${WRITE_SIGNAL}**`]) assert.equal(isWriteSignal(said), true, said);
  for (const said of ['Ready to write', `${WRITE_SIGNAL} Here is the answer.`, '', '```marble-visual page']) assert.equal(isWriteSignal(said), false, said);
  assert.equal(mayBeWriteSignal(''), true, 'nothing yet could still be it');
  assert.equal(mayBeWriteSignal('READY_'), true);
  assert.equal(mayBeWriteSignal('```'), true, 'a fence opening is not enough to tell');
  assert.equal(mayBeWriteSignal('```marble'), false);
  assert.equal(mayBeWriteSignal('About 59 g'), false);
});

test('a page answer is told to look things up first and then write; one under the widget is not', () => {
  assert.match(answerInstructions({ now: Date.parse('2026-12-14T17:00:00Z') }), new RegExp(`end that step with exactly ${WRITE_SIGNAL} and nothing else`));
  assert.doesNotMatch(answerInstructions({ now: Date.parse('2026-12-14T17:00:00Z'), look: 'widget' }), new RegExp(WRITE_SIGNAL));
});

test('a page answer that looked things up is asked to write on the same session, and only the writing reaches the chat', async () => {
  const h = await host();
  try {
    const PAGE = '```marble-visual page\n<h1>B. Patisserie</h1>\n```';
    const { turn, events } = await chat(h, [
      { stream: ['READY', '_TO_', 'WRITE'], say: WRITE_SIGNAL },
      { done: true },
      { awaitUser: true, echo: true },
      { stream: ['```marble-visual page\n', '<h1>B. Patisserie</h1>\n', '```'], say: PAGE },
    ], { words: ' where should I get pastries' });
    assert.equal(turn.status, 'completed', turn.error);
    assert.equal(turn.answer, true);
    assert.equal(h.spawned.length, 1, 'one process for both exchanges');
    const said = events.filter((e) => e.type === 'text').map((e) => e.text);
    assert.ok(!said.some((t) => t.includes(WRITE_SIGNAL)), 'the signal never reaches the transcript');
    assert.ok(said.includes(`asked:${WRITE_PROMPT}`), 'the runner asked for the answer');
    assert.equal(said.at(-1), PAGE);
  } finally {
    await h.drive.close();
  }
});

test('a page answer that needs no lookup is said straight away, and nothing more is asked', async () => {
  const h = await host();
  try {
    const PAGE = '```marble-visual page\n<h1>About 59 g</h1>\n```';
    const { turn, events } = await chat(h, [{ stream: ['```marble', '-visual page\n<h1>About 59 g</h1>\n```'], say: PAGE }], { words: ' how much protein in a steak' });
    assert.equal(turn.status, 'completed');
    const said = events.filter((e) => e.type === 'text').map((e) => e.text);
    assert.equal(said.at(-1), PAGE);
    assert.ok(!said.some((t) => t.startsWith('asked:')));
  } finally {
    await h.drive.close();
  }
});

test('an answer under the widget never takes the two steps', async () => {
  const h = await host();
  try {
    const { turn, events } = await chat(h, [{ say: WRITE_SIGNAL }], { words: ' is it raining', target: 'Agents' });
    assert.equal(turn.status, 'completed');
    assert.equal(h.spawned[0].look, 'widget');
    assert.ok(events.some((e) => e.type === 'text' && e.text === WRITE_SIGNAL), 'its words are its words');
  } finally {
    await h.drive.close();
  }
});
