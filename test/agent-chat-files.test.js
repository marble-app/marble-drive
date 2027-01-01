// Every chat is a file (server/agent/chat-files.js): made at the first
// message, each turn filed as it ends, renamed and shelved with the chat,
// and followed when the person moves it. Runs the host has no file.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-chat-files-'));
const WORK = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-chat-files-work-'));
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_APPS = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';
process.env.MARBLE_DRIVE_AGENT_KEYS = path.join(WORK, 'agent-keys.local');

const { chatName, chatSource, turnHtml, turnsOf, isRun } = await import('../server/agent/chat-files.js');
const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { createFakeProvider } = await import('./fixtures/fake-provider.js');
const { parsePath } = await import('../server/paths.js');

// ------------------------------------------------------------ the pieces

test('a title becomes a name the drive takes', () => {
  assert.equal(chatName('Protein in a steak'), 'Protein in a steak');
  assert.equal(chatName('How much protein is in an 8 oz NY strip?'), 'How much protein is in an 8 oz NY strip');
  assert.equal(chatName('In Progress, Paused (for now)'), 'In Progress Paused for now');
  assert.equal(chatName('Dora’s day: 9/12'), "Dora's day 9 12");
  assert.equal(chatName('...hello'), 'hello');
  assert.equal(chatName('<pasted-image>'), 'pasted-image');
  assert.equal(chatName('   '), 'Chat');
  assert.equal(chatName('???'), 'Chat');
  const long = chatName('word '.repeat(40));
  assert.ok(long.length <= 60 && !long.endsWith(' '), long);
  for (const title of ['A. B.', 'x'.repeat(90), 'Ünïcödé café', 'tab\there', 'Ends with a dot.']) {
    assert.doesNotThrow(() => parsePath(`Chats/${chatName(title)}`), title);
  }
});

test('runs are told from chats', () => {
  assert.equal(isRun({ title: 'Kept alive · Projects · hubrun01' }), true);
  assert.equal(isRun({ title: 'Today’s day' }), true);
  assert.equal(isRun({ title: 'Saturday plan', run: true }), true);
  assert.equal(isRun({ title: 'Saturday plan' }), false);
  assert.equal(isRun({ title: null }), false);
});

test('turns are read from events, ended ones only, in order', () => {
  const events = [
    { turn: 'c-t1', type: 'user', text: 'first?', t: 1 },
    { turn: 'c-t1', type: 'text', text: 'Looking.' },
    { turn: 'c-t1', type: 'tool.call', name: 'read_document' },
    { turn: 'c-t1', type: 'text', text: 'The answer.' },
    { turn: 'c-t1', type: 'turn.completed' },
    { turn: 'c-t10', type: 'user', text: 'tenth?', t: 3 },
    { turn: 'c-t10', type: 'turn.failed', error: 'no login' },
    { turn: 'c-t2', type: 'user', text: 'second?', t: 2 },
    { turn: 'c-t3', type: 'user', text: 'still going', t: 4 },
  ];
  const records = [{ id: 'c-t2', status: 'interrupted' }, { id: 'c-t3', status: 'running' }];
  const turns = turnsOf(events, records);
  assert.deepEqual(turns.map((t) => [t.turnId, t.status]), [['c-t1', 'completed'], ['c-t2', 'interrupted'], ['c-t10', 'failed']]);
  assert.deepEqual(turns[0].says, ['Looking.', 'The answer.']);
  assert.equal(turns[2].error, 'no login');
});

test('a chat file holds its turns, escaped, with an id on every element', () => {
  const source = chatSource({
    id: 'abcdef012345',
    title: 'Tags & <b>',
    about: 'Chat',
    surface: 'chat',
    turns: [{ turnId: 'abcdef012345-t1', at: 0, prompt: 'Is <b> bold?', says: ['Checking.', 'Yes & no.'], status: 'completed' }],
  });
  assert.match(source, /<meta name="marble-conversation" content="abcdef012345">/);
  assert.match(source, /<title>Tags &amp; &lt;b&gt;<\/title>/);
  assert.match(source, /data-about="Chat" data-surface="chat"/);
  assert.match(source, /<div class="ask" data-marble-id="[a-z][a-z0-9]{7}">Is &lt;b&gt; bold\?<\/div>/);
  assert.match(source, /class="reply marble-chat-along"[^>]*>Checking\.</);
  assert.match(source, /class="reply" [^>]*>Yes &amp; no\.</);
  const tags = source.match(/<(?:body|main|h1|article|div)\b[^>]*>/g);
  assert.ok(tags.every((tag) => /data-marble-id="/.test(tag)), 'every element is addressed');
  const ids = [...source.matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(turnHtml({ turnId: 'x-t2', prompt: 'p', says: [], status: 'failed', error: 'stalled' }), /marble-chat-error[^>]*>stalled</);
});

// ------------------------------------------------------------ in a host

const config = loadConfig({
  ...process.env,
  MARBLE_DRIVE_AGENTS: '1',
  MARBLE_DRIVE_AGENT_NAMING: '0',
  MARBLE_DRIVE_AGENT_DRAWING: '0',
  MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
  MARBLE_DRIVE_AGENT_WORKDIR: WORK,
});
const quiet = { log() {}, error() {}, info() {} };
const SCRIPTS = {
  hello: [{ say: 'Looking it up.' }, { say: 'About 59 g in an 8 oz steak.' }],
  again: [{ say: 'Still about 59 g.' }],
  edit: [
    { call: 'read_document', args: { path: 'garden' } },
    { call: 'apply_ops', args: { path: 'garden', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed the heading.' },
  ],
};
const drive = await createDrive(config, { log: quiet, agentProviders: new Map([['fake', createFakeProvider({ scripts: SCRIPTS })]]) });
await drive.createDocument('garden', '<!doctype html>\n<html><head><title>Garden</title></head>\n<body data-marble-id="b"><h1 data-marble-id="h">Garden</h1></body></html>\n');
const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
const base = `http://127.0.0.1:${port}`;
const chats = () => drive.agents.chatFiles;

test.after(async () => {
  await drive.close?.();
  drive.server.close();
});

const api = async (method, route, body) => {
  const response = await fetch(base + route, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};
const until = async (check, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error('timed out');
};
const meta = async (id) => (await api('GET', `/agent/conversations/${id}?turns=0`)).body.meta;
const read = (docPath) => fsp.readFile(path.join(ROOT, `${docPath}.mrbl`), 'utf8').catch(() => null);
const exists = async (docPath) => (await read(docPath)) !== null;
const ended = async (id, turnId) => {
  await until(async () => {
    const { body } = await api('GET', `/agent/conversations/${id}`);
    const turn = body.turns.find((t) => t.id === turnId);
    return turn && !['queued', 'running'].includes(turn.status);
  });
  await chats().idle();
};
const start = async () => (await api('POST', '/agent/conversations', { provider: 'fake' })).body.id;
const send = async (id, prompt, target = 'garden', extra = {}) =>
  (await api('POST', `/agent/conversations/${id}/turns`, { prompt, context: { target, ...extra } })).body.turnId;

test('a chat opened and closed unused leaves no file', async () => {
  const id = await start();
  await chats().idle();
  assert.equal((await meta(id)).file ?? null, null);
  assert.equal(await exists('Chats'), false);
});

test('the first message makes the file, and each turn is filed as it ends', async () => {
  const id = await start();
  const t1 = await send(id, 'script:hello how much protein?', 'garden', { surface: 'chat' });
  await ended(id, t1);
  const m = await meta(id);
  assert.equal(m.file, 'Chats/script hello how much protein');
  let source = await read(m.file);
  assert.match(source, new RegExp(`<meta name="marble-conversation" content="${id}">`));
  assert.match(source, /data-about="garden" data-surface="chat"/);
  assert.match(source, /class="ask"[^>]*>script:hello how much protein\?</);
  assert.match(source, /class="reply marble-chat-along"[^>]*>Looking it up\.</);
  assert.match(source, /class="reply" [^>]*>About 59 g in an 8 oz steak\.</);
  assert.equal(source.match(/data-turn="/g).length, 1);

  const t2 = await send(id, 'script:again and now?');
  await ended(id, t2);
  source = await read(m.file);
  assert.equal(source.match(/data-turn="/g).length, 2);
  assert.ok(source.indexOf(`data-turn="${t1}"`) < source.indexOf(`data-turn="${t2}"`), 'in the order they ended');
  assert.match(source, /Still about 59 g\./);

  // Filed once: hearing the end again changes nothing.
  await chats().file(id, t2);
  assert.equal((await read(m.file)).match(/data-turn="/g).length, 2);

  // History says the conversation's agent filed it.
  const history = await fsp.readFile(path.join(ROOT, '.marble', `${m.file.replaceAll('/', '%2F')}.ops.jsonl`), 'utf8').catch(() => '');
  assert.match(history, new RegExp(`agent:${id}`));
});

test('an agent that edits its app still edits the app, and the chat file only records it', async () => {
  const id = await start();
  const t1 = await send(id, 'script:edit rename it');
  await ended(id, t1);
  assert.match(await read('garden'), />Backlog</);
  const m = await meta(id);
  assert.equal(m.target, 'garden');
  assert.match(await read(m.file), /Renamed the heading\./);
});

test('a title renames the file and its heading; a typed one does too', async () => {
  const id = await start();
  const t1 = await send(id, 'script:hello steak');
  await ended(id, t1);
  const before = (await meta(id)).file;
  await api('PATCH', `/agent/conversations/${id}`, { title: 'Protein in a steak' });
  await until(async () => (await meta(id)).file === 'Chats/Protein in a steak');
  await chats().idle();
  assert.equal(await exists(before), false);
  const source = await read('Chats/Protein in a steak');
  assert.match(source, /<h1 [^>]*>Protein in a steak<\/h1>/);
  assert.match(source, /<title>Protein in a steak<\/title>/);
  assert.equal((await meta(id)).title, 'Protein in a steak', 'the move did not rename the chat back');

  // A second chat with the same title gets a name of its own.
  const other = await start();
  await ended(other, await send(other, 'script:hello also steak'));
  await api('PATCH', `/agent/conversations/${other}`, { title: 'Protein in a steak' });
  await until(async () => (await meta(other)).file === 'Chats/Protein in a steak 1');
});

test('archiving shelves the file in Chats/Archived, and bringing it back returns it', async () => {
  const id = await start();
  await ended(id, await send(id, 'script:hello shelve me'));
  const name = (await meta(id)).file.split('/').pop();
  await api('PATCH', `/agent/conversations/${id}`, { archived: true });
  await until(async () => (await meta(id)).file === `Chats/Archived/${name}`);
  assert.ok(await exists(`Chats/Archived/${name}`));
  await api('PATCH', `/agent/conversations/${id}`, { archived: false });
  await until(async () => (await meta(id)).file === `Chats/${name}`);
});

test('a file the person moves or renames takes the chat with it', async () => {
  const id = await start();
  await ended(id, await send(id, 'script:hello move me'));
  const from = (await meta(id)).file;
  const moved = await api('POST', '/drive/move', { from, to: 'Notes/Steak notes' });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  await until(async () => (await meta(id)).file === 'Notes/Steak notes');
  const m = await meta(id);
  assert.equal(m.title, 'Steak notes');
  // Its next turn is filed where it now is.
  const t2 = await send(id, 'script:again more?');
  await ended(id, t2);
  assert.match(await read('Notes/Steak notes'), /Still about 59 g\./);
  // And archiving leaves a file kept outside Chats where the person put it.
  await api('PATCH', `/agent/conversations/${id}`, { archived: true });
  await chats().idle();
  assert.equal((await meta(id)).file, 'Notes/Steak notes');
});

test('a chat follows the page it is about, and is not news for having moved', async () => {
  const id = await start();
  await ended(id, await send(id, 'script:hello about the garden'));
  await chats().idle();
  const before = await meta(id);
  assert.equal(before.target, 'garden');
  await api('POST', '/drive/move', { from: 'garden', to: 'Drive/garden' });
  await until(async () => (await meta(id)).target === 'Drive/garden');
  assert.equal((await meta(id)).updatedAt, before.updatedAt);
  await api('POST', '/drive/move', { from: 'Drive/garden', to: 'garden' });
});

test('words sent to a page by the name it had are about the page where it is now', async () => {
  await api('POST', '/drive/move', { from: 'garden', to: 'Apps/garden' });
  const id = await start();
  // A phone, or a tab left open, that has not heard of the move.
  await ended(id, await send(id, 'script:hello still the garden', 'garden', { viewing: 'garden' }));
  assert.equal((await meta(id)).target, 'Apps/garden');
  // A name nothing ever had stays what was said.
  const other = await start();
  await ended(other, await send(other, 'script:hello nowhere', 'never-there'));
  assert.equal((await meta(other)).target, 'never-there');
  await api('POST', '/drive/move', { from: 'Apps/garden', to: 'garden' });
});

test('two chats begun with the same words at once get a file each', async () => {
  const [a, b] = [await start(), await start()];
  const [ta, tb] = await Promise.all([send(a, 'script:hello same words'), send(b, 'script:hello same words')]);
  await Promise.all([ended(a, ta), ended(b, tb)]);
  const [fa, fb] = [(await meta(a)).file, (await meta(b)).file];
  assert.notEqual(fa, fb);
  assert.match(await read(fa), new RegExp(`content="${a}"`));
  assert.match(await read(fb), new RegExp(`content="${b}"`));
});

test('a chat handed on to another agent goes on in the same file', async () => {
  const first = await start();
  const t1 = await send(first, 'script:hello hand me on');
  await ended(first, t1);
  const file = (await meta(first)).file;
  const next = (await api('POST', '/agent/conversations', { provider: 'fake', handoffFrom: first })).body.id;
  const t2 = await send(next, 'script:again carried on?');
  await ended(next, t2);
  assert.equal((await meta(next)).file, file);
  const source = await read(file);
  assert.ok(source.includes(`data-turn="${t1}"`) && source.includes(`data-turn="${t2}"`));
});

test('a run the host starts has no file', async () => {
  const { id, turn } = await drive.agents.startRun({ prompt: 'script:hello scheduled', target: 'garden', title: 'Nightly tidy', run: true });
  await ended(id, turn.turnId);
  assert.equal((await meta(id)).file ?? null, null);
  const kept = await drive.agents.startRun({ prompt: 'script:hello kept', target: 'garden', title: 'Kept alive · garden · x1' });
  await ended(kept.id, kept.turn.turnId);
  assert.equal((await meta(kept.id)).file ?? null, null);
});

test('a chat whose file went to the Trash is not given a new one', async () => {
  const id = await start();
  await ended(id, await send(id, 'script:hello trash me'));
  const file = (await meta(id)).file;
  const trashed = await api('POST', '/drive/trash', { path: file });
  assert.equal(trashed.status, 200, JSON.stringify(trashed.body));
  const t2 = await send(id, 'script:again after?');
  await ended(id, t2);
  assert.equal(await exists(file), false);
  const listing = await fsp.readdir(path.join(ROOT, 'Chats')).catch(() => []);
  assert.ok(!listing.some((name) => name.startsWith('script hello trash me')), listing.join(', '));
});

test('a chat file is served with its look, and with the live chat for its owner', async () => {
  const id = await start();
  await ended(id, await send(id, 'script:hello serve me'));
  const file = (await meta(id)).file;
  const page = await (await fetch(`${base}/a/${file.split('/').map(encodeURIComponent).join('/')}`)).text();
  assert.match(page, /\/runtime\/chat-file\.css/);
  assert.match(page, /\/runtime\/chat-file\.js/);
  const garden = await (await fetch(`${base}/a/garden`)).text();
  assert.doesNotMatch(garden, /chat-file\./);
  for (const file of ['chat-file.css', 'chat-file.js']) {
    const response = await fetch(`${base}/runtime/${file}`);
    assert.equal(response.status, 200, file);
  }
});
