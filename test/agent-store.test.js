import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { conversationOf, createAgentStore, needsReview, summarize } from '../server/agent/store.js';

const fresh = async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-agents-'));
  const store = createAgentStore({ dir, defaultProvider: 'claude-subscription' });
  await store.ready();
  return { dir, store };
};

test('a conversation is created, read back and listed', async () => {
  const { store } = await fresh();
  const meta = await store.createConversation({ provider: 'cursor', model: 'composer-2.5' });
  assert.match(meta.id, /^[0-9a-f]{12}$/);
  assert.equal((await store.conversation(meta.id)).provider, 'cursor');
  const listed = await store.conversations();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].status, 'new');
  assert.equal(listed[0].needsReview, false);
  assert.equal(listed[0].queued, false);
});

test('events are numbered in order even when appended at once, and the first message titles the conversation', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  await Promise.all([
    store.appendEvent(id, { type: 'user', text: 'Turn the open questions into a sortable research backlog, please, today' }),
    store.appendEvent(id, { type: 'turn.queued' }),
    store.appendEvent(id, { type: 'text', text: 'ok' }),
  ]);
  const events = await store.events(id);
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3]);
  assert.deepEqual((await store.events(id, { after: 2 })).map((e) => e.seq), [3]);
  const meta = await store.conversation(id);
  assert.equal(meta.title, 'Turn the open questions into a sortable research backlog, pl');
  assert.equal(meta.titleAuto, true, 'a placeholder says so, so the namer may replace it');
});

test('a prompt that is only an attachment leaves no placeholder to show', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  assert.equal((await store.conversation(id)).titleAuto, false);
  await store.appendEvent(id, {
    type: 'user',
    text: '<pasted-image index="1" name="shot.png" bytes="12" path="/x" url="/y"></pasted-image>',
  });
  const meta = await store.conversation(id);
  assert.equal(meta.title, null, 'the row says New Chat until the namer answers');
  assert.equal(meta.titleAuto, true);
});

test('a user event records the document the conversation is editing', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  await store.appendEvent(id, { type: 'user', text: 'hello', context: { target: 'notes/garden' } });
  assert.equal((await store.conversation(id)).target, 'notes/garden');
  assert.equal((await store.summary(id)).target, 'notes/garden');
  await store.appendEvent(id, { type: 'user', text: 'again', context: { target: 'inbox' } });
  assert.equal((await store.conversation(id)).target, 'inbox');
});

test('turns are numbered per conversation and updated in place', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  const one = await store.createTurn(id, { prompt: 'a', context: { target: 'doc' } });
  const two = await store.createTurn(id, { prompt: 'b', context: { target: 'doc' } });
  assert.equal(one.id, `${id}-t1`);
  assert.equal(two.n, 2);
  assert.equal(conversationOf(two.id), id);
  await store.updateTurn(one.id, { status: 'completed', applied: 3 });
  assert.equal((await store.turn(one.id)).applied, 3);
  assert.deepEqual((await store.turns(id)).map((t) => t.n), [1, 2]);
});

test('undo records and raw lines are kept per turn', async () => {
  const { dir, store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  const turn = await store.createTurn(id, { prompt: 'a', context: {} });
  assert.equal(await store.undoRecords(turn.id), null);
  await store.saveUndo(turn.id, [{ path: 'doc', steps: [] }]);
  assert.deepEqual(await store.undoRecords(turn.id), [{ path: 'doc', steps: [] }]);
  await store.appendRaw(turn.id, '{"a":1}');
  assert.equal(await fsp.readFile(path.join(dir, id, 'raw', `${turn.id}.jsonl`), 'utf8'), '{"a":1}\n');
});

test('a restart turns unfinished work into interrupted work, and says so', async () => {
  const { dir, store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  const running = await store.createTurn(id, { prompt: 'a', context: {} });
  await store.updateTurn(running.id, { status: 'running' });
  await store.updateConversation(id, { running: true });
  const done = await store.createTurn(id, { prompt: 'b', context: {} });
  await store.updateTurn(done.id, { status: 'completed' });

  const again = createAgentStore({ dir, defaultProvider: 'fake' });
  await again.ready();
  const interrupted = await again.interruptUnfinished();
  assert.deepEqual(interrupted.map((t) => t.id), [running.id]);
  const meta = await again.conversation(id);
  assert.equal(meta.running, false);
  assert.equal(meta.lastOutcome, 'interrupted');
  assert.equal((await again.events(id)).at(-1).type, 'turn.interrupted');
  assert.equal((await again.conversations())[0].needsReview, true);
});

test('archived conversations are listed only when asked for', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  await store.updateConversation(id, { archived: true });
  assert.equal((await store.conversations()).length, 0);
  assert.equal((await store.conversations({ archived: true })).length, 1);
});

test('a conversation keeps the model and effort it was started with', async () => {
  const { store } = await fresh();
  const meta = await store.createConversation({ provider: 'fake', model: 'm1', effort: 'high' });
  assert.equal((await store.conversation(meta.id)).effort, 'high');
  await store.updateConversation(meta.id, { model: 'm2', effort: 'low' });
  const next = await store.conversation(meta.id);
  assert.equal(next.model, 'm2');
  assert.equal(next.effort, 'low');
});

test('a conversation keeps the CLI mode Shift+Tab picked', async () => {
  const { store } = await fresh();
  const meta = await store.createConversation({ provider: 'cursor', model: 'cursor-grok-4.6', effort: 'xhigh', mode: 'plan' });
  assert.equal((await store.conversation(meta.id)).mode, 'plan');
  await store.updateConversation(meta.id, { mode: 'ask' });
  assert.equal((await store.conversation(meta.id)).mode, 'ask');
  assert.equal((await store.summary(meta.id)).mode, 'ask');
});

test('settings have defaults and keep what was saved', async () => {
  const { store } = await fresh();
  assert.deepEqual(await store.settings(), {
    defaultProvider: 'claude-subscription',
    models: { 'claude-subscription': 'fable', 'claude-api': 'fable' },
    efforts: {}, modes: {}, projects: [], defaultProject: 'drive', skills: {},
  });
  await store.saveSettings({ defaultProvider: 'cursor', models: { cursor: 'composer-2.5' } });
  assert.equal((await store.settings()).models.cursor, 'composer-2.5');
  assert.equal((await store.settings()).models['claude-subscription'], 'fable', 'Claude starts on Fable until someone picks');
  await store.saveSettings({ models: { 'claude-subscription': 'opus' } });
  assert.equal((await store.settings()).models['claude-subscription'], 'opus', 'a pick wins over the default');
  // A permission mode is a standing default too, so a new conversation can
  // start somewhere other than `auto`.
  await store.saveSettings({ modes: { 'claude-subscription': 'acceptEdits' } });
  assert.equal((await store.settings()).modes['claude-subscription'], 'acceptEdits');
});

test('needs review: changes, failures and interruptions nobody has looked at', () => {
  const base = { lastFinishedAt: 100, lastReviewedAt: null, running: false };
  assert.equal(needsReview({ ...base, lastOutcome: 'changes' }), true);
  // An answered turn is something the person has not read yet. 'done' used to
  // fall straight through to Completed, which left the review column empty.
  assert.equal(needsReview({ ...base, lastOutcome: 'done' }), true);
  assert.equal(needsReview({ ...base, lastOutcome: 'done', lastReviewedAt: base.lastFinishedAt }), false);
  assert.equal(needsReview({ ...base, lastOutcome: 'cancelled' }), false);
  assert.equal(needsReview({ ...base, lastOutcome: 'failed', lastReviewedAt: 150 }), false);
  assert.equal(needsReview({ ...base, lastOutcome: 'watchdog', lastReviewedAt: 50 }), true);
  // Marked unread by hand: unread until read again, whatever the last outcome.
  assert.equal(needsReview({ ...base, lastOutcome: 'done', lastReviewedAt: 150, markedUnreadAt: 200 }), true);
  assert.equal(needsReview({ ...base, lastOutcome: 'cancelled', lastReviewedAt: 150, markedUnreadAt: 200 }), true);
  assert.equal(needsReview({ ...base, lastOutcome: 'done', lastReviewedAt: 250, markedUnreadAt: 200 }), false);
  assert.equal(needsReview({ ...base, lastOutcome: 'done', lastReviewedAt: 150, markedUnreadAt: null }), false);
  assert.equal(summarize({ ...base, running: true, lastOutcome: 'changes' }).status, 'running');
  assert.equal(summarize({ ...base }).queued, false);
  assert.equal(summarize({ ...base, queued: true }).queued, true);
  assert.equal(summarize({ ...base, queued: true }).status, 'new');
});

test('a conversation with a queued turn is listed as queued, even when it is not running', async () => {
  const { store } = await fresh();
  const running = await store.createConversation({ provider: 'fake' });
  const waiting = await store.createConversation({ provider: 'fake' });
  const active = await store.createTurn(running.id, { prompt: 'a', context: {} });
  await store.updateTurn(active.id, { status: 'running' });
  await store.updateConversation(running.id, { running: true });
  const queued = await store.createTurn(waiting.id, { prompt: 'b', context: {} });
  assert.equal(queued.status, 'queued');

  const listed = await store.conversations();
  const waitingSummary = listed.find((c) => c.id === waiting.id);
  const runningSummary = listed.find((c) => c.id === running.id);
  assert.equal(waitingSummary.running, false);
  assert.equal(waitingSummary.queued, true);
  assert.equal(waitingSummary.status, 'new');
  assert.equal(runningSummary.queued, false);
  assert.equal(runningSummary.status, 'running');
  assert.equal((await store.summary(waiting.id)).queued, true);
});

test('a listing kept between reads still sees a change, made by the store or beside it', async () => {
  const { dir, store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  const turn = await store.createTurn(id, { prompt: 'a', context: {} });
  // Old enough to be kept from one listing to the next.
  const past = new Date(Date.now() - 60_000);
  const metaFile = path.join(dir, id, 'meta.json');
  await fsp.utimes(metaFile, past, past);
  await fsp.utimes(path.join(dir, id, 'turns'), past, past);
  assert.equal((await store.conversations())[0].queued, true);
  assert.equal((await store.conversations())[0].queued, true);

  await store.updateTurn(turn.id, { status: 'done' });
  assert.equal((await store.conversations())[0].queued, false);

  // Replaced beside the store, as a restore from a backup would.
  const meta = JSON.parse(await fsp.readFile(metaFile, 'utf8'));
  await fsp.writeFile(`${metaFile}.tmp`, JSON.stringify({ ...meta, title: 'From outside' }));
  await fsp.rename(`${metaFile}.tmp`, metaFile);
  assert.equal((await store.conversations())[0].title, 'From outside');

  await store.discardConversation(id);
  assert.deepEqual(await store.conversations(), []);
});

test('listings asked for at once share one read, each with its own copy, and never across a write', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  const [a, b] = await Promise.all([store.conversations(), store.conversations()]);
  assert.deepEqual(a, b);
  a[0].title = 'Changed by one caller';
  assert.notEqual(b[0].title, 'Changed by one caller');

  const earlier = store.conversations();
  await store.updateConversation(id, { title: 'Renamed' });
  assert.equal((await store.conversations())[0].title, 'Renamed');
  await earlier;
});

test('destructured use works without this binding', async () => {
  const { store } = await fresh();
  const { saveSettings, settings, updateTurn, interruptUnfinished } = store;
  await saveSettings({ defaultProvider: 'cursor' });
  assert.equal((await settings()).defaultProvider, 'cursor');
  const { id } = await store.createConversation({ provider: 'fake' });
  const turn = await store.createTurn(id, { prompt: 'a', context: {} });
  await updateTurn(turn.id, { status: 'running' });
  assert.equal((await store.turn(turn.id)).status, 'running');
  await store.updateConversation(id, { running: true });
  const interrupted = await interruptUnfinished();
  assert.equal(interrupted.length, 1);
});

test('a new turn defaults to queue dispatch and a conversation defaults to sending individually', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  assert.equal((await store.conversation(id)).queueCombine, false);
  const turn = await store.createTurn(id, { prompt: 'a', context: { target: 'doc' } });
  assert.equal(turn.dispatch, 'queue');
  assert.equal(turn.behind, false);
  assert.equal(turn.bundle, null);
  const steered = await store.createTurn(id, {
    prompt: 'b', context: { target: 'doc' }, dispatch: 'steer', behind: true,
  });
  assert.equal(steered.dispatch, 'steer');
  assert.equal(steered.behind, true);
});

test('concurrent saves both land', async () => {
  const { store } = await fresh();
  await Promise.all([
    store.saveSettings({ defaultProvider: 'cursor' }),
    store.saveSettings({ models: { cursor: 'composer-2.5' } }),
  ]);
  const saved = await store.settings();
  assert.equal(saved.defaultProvider, 'cursor');
  assert.equal(saved.models.cursor, 'composer-2.5');
});

// --- Final review: a crash mid-append must not keep the host from booting. ---

test('a truncated last line in events.jsonl is skipped, and the log carries on after it', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-agents-'));
  const logged = [];
  const store = createAgentStore({ dir, defaultProvider: 'fake', log: { log() {}, error: (m) => logged.push(m) } });
  await store.ready();
  const { id } = await store.createConversation({ provider: 'fake' });
  await store.appendEvent(id, { type: 'user', text: 'hi' });
  await store.appendEvent(id, { type: 'turn.queued' });
  const turn = await store.createTurn(id, { prompt: 'hi', context: {} });
  await store.updateTurn(turn.id, { status: 'running' });
  // The host died halfway through writing event 3.
  await fsp.appendFile(path.join(dir, id, 'events.jsonl'), '{"seq":3,"t":1,"type":"te');

  // A fresh store, as a restarted host would make.
  const restarted = createAgentStore({ dir, defaultProvider: 'fake', log: { log() {}, error: (m) => logged.push(m) } });
  const interrupted = await restarted.interruptUnfinished();
  assert.equal(interrupted.length, 1);
  const next = await restarted.appendEvent(id, { type: 'text', text: 'after' });
  assert.equal(next.seq, 4, 'numbering continues from the last valid event');
  const events = await restarted.events(id);
  assert.deepEqual(events.map((e) => e.type), ['user', 'turn.queued', 'turn.interrupted', 'text']);
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3, 4]);
  assert.equal(logged.filter((m) => /events\.jsonl/.test(m)).length, 1, 'logged once, not on every read');
});

test('a folder is created with exclusive membership, unused color, and a name from targets', async () => {
  const { store } = await fresh();
  const a = await store.createConversation({ provider: 'fake' });
  const b = await store.createConversation({ provider: 'fake' });
  await store.updateConversation(a.id, { target: 'Research/Marble/uist' });
  await store.updateConversation(b.id, { target: 'Research/Marble/notes' });
  const folder = await store.createFolder({ conversationIds: [a.id, b.id] });
  assert.match(folder.id, /^[0-9a-f]{12}$/);
  assert.equal(folder.name, 'Marble');
  assert.equal(folder.color, 'research');
  assert.equal((await store.conversation(a.id)).folderId, folder.id);
  assert.equal((await store.conversation(b.id)).folderId, folder.id);
  assert.deepEqual(folder.openIds, [a.id, b.id]);
});

test('moving the last member out dissolves the folder', async () => {
  const { store } = await fresh();
  const a = await store.createConversation({ provider: 'fake' });
  const folder = await store.createFolder({ conversationIds: [a.id], name: 'Solo', color: 'fun' });
  await store.updateConversation(a.id, { folderId: null });
  assert.equal((await store.listFolders()).folders.find((f) => f.id === folder.id), undefined);
  assert.equal((await store.conversation(a.id)).folderId, null);
});

test('createConversation starts ungrouped and unpinned', async () => {
  const { store } = await fresh();
  const meta = await store.createConversation({ provider: 'fake' });
  assert.equal(meta.folderId, null);
  assert.equal(meta.pinned, false);
  assert.equal(meta.focusX, null);
  assert.equal(meta.lastInteractedAt, meta.createdAt);
});

test('a conversation belongs to the drive project unless told otherwise, and a summary says whether it is asking', async () => {
  const { store } = await fresh();
  const plain = await store.createConversation({ provider: 'fake' });
  assert.equal(plain.project, 'drive');
  const repo = await store.createConversation({ provider: 'fake', project: 'aabbccddeeff' });
  assert.equal(repo.project, 'aabbccddeeff');
  assert.equal((await store.summary(plain.id)).asking, false);
  await store.updateConversation(plain.id, { asking: true });
  assert.equal((await store.summary(plain.id)).asking, true);
});

test('the inbox appends, reads without taking, then takes and is empty', async () => {
  const { store } = await fresh();
  const a = await store.createConversation({ provider: 'fake' });
  const b = await store.createConversation({ provider: 'fake' });
  const m1 = store.createMessage({ from: a.id, to: b.id, text: 'first' });
  const m2 = store.createMessage({ from: a.id, to: b.id, text: 'second', inReplyTo: m1.id, hop: 1 });
  assert.match(m1.id, /^[0-9a-f]{12}$/);
  assert.equal(typeof m1.t, 'number');
  assert.equal(m1.hop, 0);
  assert.equal(m2.hop, 1);
  assert.deepEqual(await store.inbox(b.id), []);
  await store.appendInbox(b.id, m1);
  await store.appendInbox(b.id, m2);
  assert.deepEqual((await store.inbox(b.id)).map((m) => m.text), ['first', 'second']);
  assert.deepEqual((await store.inbox(b.id)).map((m) => m.text), ['first', 'second'], 'inbox() does not take');
  assert.deepEqual((await store.takeInbox(b.id)).map((m) => m.text), ['first', 'second']);
  assert.deepEqual(await store.takeInbox(b.id), []);
  assert.deepEqual(await store.inbox(b.id), []);
});

test('the inbox survives reopening the store', async () => {
  const { dir, store } = await fresh();
  const a = await store.createConversation({ provider: 'fake' });
  const b = await store.createConversation({ provider: 'fake' });
  await store.appendInbox(b.id, store.createMessage({ from: a.id, to: b.id, text: 'kept' }));
  const again = createAgentStore({ dir, defaultProvider: 'claude-subscription' });
  await again.ready();
  assert.deepEqual((await again.inbox(b.id)).map((m) => m.text), ['kept']);
});

test('a torn last inbox line is skipped, not fatal', async () => {
  const { dir, store } = await fresh();
  const b = await store.createConversation({ provider: 'fake' });
  await store.appendInbox(b.id, store.createMessage({ from: 'x', to: b.id, text: 'whole' }));
  await fsp.appendFile(path.join(dir, b.id, 'inbox.jsonl'), '{"id":"tor');
  assert.deepEqual((await store.inbox(b.id)).map((m) => m.text), ['whole']);
});

test('events read again after more are appended: only the new lines are parsed, and a line mid-write waits', async () => {
  const { dir, store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  await store.appendEvent(id, { type: 'user', text: 'one' });
  await store.appendEvent(id, { type: 'text', text: 'two' });
  const first = await store.events(id);
  assert.deepEqual(first.map((e) => e.seq), [1, 2]);
  await store.appendEvent(id, { type: 'text', text: 'three' });
  assert.deepEqual((await store.events(id)).map((e) => e.text), ['one', 'two', 'three']);
  // What a caller was handed is its own: a later read does not grow it.
  assert.equal(first.length, 2);
  // Half a line on disk, as a read racing an append would find it.
  const file = path.join(dir, id, 'events.jsonl');
  await fsp.appendFile(file, '{"seq":4,"t":1,"type":"text","te');
  assert.deepEqual((await store.events(id)).map((e) => e.seq), [1, 2, 3]);
  await fsp.appendFile(file, 'xt":"four"}\n');
  assert.deepEqual((await store.events(id)).map((e) => e.text), ['one', 'two', 'three', 'four']);
  assert.deepEqual((await store.events(id, { after: 3 })).map((e) => e.seq), [4]);
});

test('a discarded conversation leaves nothing behind in what the store remembers', async () => {
  const { store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  await store.appendEvent(id, { type: 'turn.queued' });
  assert.equal((await store.events(id)).length, 1);
  await store.discardConversation(id);
  assert.deepEqual(await store.events(id), []);
});

test('a summary carries the last step and when the running turn began, and the last step outlives the host when written on', async () => {
  const { dir, store } = await fresh();
  const { id } = await store.createConversation({ provider: 'fake' });
  assert.equal((await store.summary(id)).lastStep, null);

  const turn = await store.createTurn(id, { prompt: 'go', context: { target: 'Plan' } });
  await store.updateTurn(turn.id, { status: 'running', startedAt: 1_000 });
  await store.updateConversation(id, { running: true });
  await store.appendEvent(id, { type: 'turn.started', turn: turn.id });
  let summary = await store.summary(id);
  assert.equal(summary.turnStartedAt, 1_000);
  assert.equal(summary.lastStep, null, 'a turn starting is not a step');

  await store.appendEvent(id, { type: 'tool.call', turn: turn.id, name: 'Bash', input: { command: 'npm test' } });
  await store.appendEvent(id, { type: 'tool.result', turn: turn.id, ok: true });
  await store.appendEvent(id, { type: 'text', turn: turn.id, text: 'Tests pass.' });
  summary = await store.summary(id);
  assert.equal(summary.lastStep.kind, 'run');
  assert.equal(summary.lastStep.words, 'Testing that it works', 'in the card\'s words');
  assert.equal(summary.lastStep.turn, turn.id);
  assert.deepEqual(store.lastStep(id), summary.lastStep);

  // The turn ends; the runner writes the step on, and a new host reads it.
  await store.updateTurn(turn.id, { status: 'completed', finishedAt: 2_000 });
  await store.updateConversation(id, { running: false, lastStep: store.lastStep(id) });
  const again = createAgentStore({ dir, defaultProvider: 'claude-subscription' });
  await again.ready();
  summary = await again.summary(id);
  assert.equal(summary.turnStartedAt, null);
  assert.equal(summary.lastStep.words, 'Testing that it works', 'in the card\'s words');
});

test('turns since a time: every chat\'s, archived too, cut to times, outcome and page', async () => {
  const { store } = await fresh();
  const a = await store.createConversation({ provider: 'fake' });
  const b = await store.createConversation({ provider: 'fake' });
  const old = await store.createTurn(a.id, { prompt: 'old', context: { target: 'Old page' } });
  await store.updateTurn(old.id, { status: 'completed', startedAt: 100, finishedAt: 200 });
  const done = await store.createTurn(a.id, { prompt: 'new', context: { target: 'Plan' } });
  await store.updateTurn(done.id, { status: 'completed', startedAt: 5_000, finishedAt: 6_000, applied: 2 });
  await store.appendEvent(a.id, { type: 'ops.applied', turn: done.id, path: 'Plan', count: 2 });
  await store.appendEvent(a.id, { type: 'document.changed', turn: done.id, path: 'Notes/Other' });
  const live = await store.createTurn(b.id, { prompt: 'live', context: { target: 'Plan' } });
  await store.updateTurn(live.id, { status: 'running', startedAt: 50 });
  await store.updateConversation(b.id, { running: true, archived: true });

  const turns = await store.turnsSince(1_000);
  assert.deepEqual(turns.map((t) => t.id), [live.id, done.id]);
  assert.deepEqual(turns[1], {
    id: done.id, conversationId: a.id, n: 2, status: 'completed',
    createdAt: done.createdAt, startedAt: 5_000, finishedAt: 6_000, applied: 2, target: 'Plan',
  });
  assert.equal(turns[0].archived, true);
  assert.equal(turns[0].prompt, undefined);

  const withPaths = await store.turnsSince(1_000, { paths: true });
  assert.deepEqual(withPaths.find((t) => t.id === done.id).changed, ['Plan', 'Notes/Other']);
  assert.deepEqual(withPaths.find((t) => t.id === live.id).changed, []);

  // Nothing written since then and nothing running: left out without reading.
  await store.updateConversation(b.id, { running: false });
  await store.updateTurn(live.id, { status: 'completed', finishedAt: 7_000 });
  assert.deepEqual(await store.turnsSince(Date.now() + 60_000), []);
});
