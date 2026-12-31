import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-agents-http-'));
const WORK = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-agents-work-'));
const KEYS = path.join(WORK, 'agent-keys.local');
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_APPS = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';
process.env.MARBLE_DRIVE_AGENT_KEYS = KEYS;

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { agentsAllowed } = await import('../server/agent/index.js');
const { isLoopback } = await import('../server/agent/routes.js');
const { createFakeProvider } = await import('./fixtures/fake-provider.js');

const quiet = { log() {}, error() {} };

const SOURCE = `<!doctype html>
<html><head><title>Garden</title></head>
<body data-marble-id="b">
  <h1 data-marble-id="h">Research Garden</h1>
  <ul data-marble-id="q">
    <li data-marble-id="q1">Why?</li>
  </ul>
</body></html>
`;

const SCRIPTS = {
  edit: [
    { call: 'read_document', args: { path: 'garden' } },
    { call: 'apply_ops', args: { path: 'garden', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed the heading.' },
  ],
  // The two timing tests below work in their own document so the garden
  // stays as the undo tests expect it.
  orchard: [
    { call: 'read_document', args: { path: 'orchard' } },
    { call: 'apply_ops', args: { path: 'orchard', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed the heading.' },
  ],
  orchardLate: [
    { sleep: 600 },
    { call: 'read_document', args: { path: 'orchard' } },
    { call: 'apply_ops', args: { path: 'orchard', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed late.' },
  ],
  // Reads, then takes its time: a person's edit lands after its read.
  orchardRace: [
    { call: 'read_document', args: { path: 'orchard' } },
    { sleep: 800 },
    { call: 'apply_ops', args: { path: 'orchard', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed after a while.' },
  ],
  wait: [{ sleep: 2500 }, { say: 'waited' }],
  // A turn of its own page, for the status widgets' reads.
  status: [
    { call: 'read_document', args: { path: 'status' } },
    { call: 'apply_ops', args: { path: 'status', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed the heading.' },
  ],
  // Writes, then stays: long enough to ask what zones are standing while one is.
  park: [
    { sleep: 700 },
    { call: 'read_document', args: { path: 'watched' } },
    { call: 'apply_ops', args: { path: 'watched', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { sleep: 1500 },
    { say: 'parked' },
  ],
  hold: [{ silent: 20_000 }],
  permission: [{ ask: { tool: 'Bash', input: { command: 'rm -rf build' } } }, { say: 'after' }],
  // Two documents of its own, so the review tests (keep; undo/redo) never
  // race the undo test above, which expects `garden` untouched by anyone else.
  review: [
    { call: 'read_document', args: { path: 'meadow' } },
    { call: 'apply_ops', args: { path: 'meadow', note: 'add a row and rename the heading', ops: [
      { type: 'insert', parentId: 'q', beforeId: null, html: '<li data-marble-id="q2">Where?</li>' },
      { type: 'setText', id: 'h', text: 'Backlog' },
    ] } },
    { say: 'Added a row and renamed the heading.' },
  ],
  // One heading renamed, in a page of its own, for each test of what an
  // undo leaves to redo.
  ...Object.fromEntries(['meadow3', 'meadow4'].map((doc) => [doc, [
    { call: 'read_document', args: { path: doc } },
    { call: 'apply_ops', args: { path: doc, note: 'rename the heading', ops: [{ type: 'setText', id: 'h', text: 'Backlog' }] } },
    { say: 'Renamed the heading.' },
  ]])),
  reviewAgain: [
    { call: 'read_document', args: { path: 'meadow2' } },
    { call: 'apply_ops', args: { path: 'meadow2', note: 'add a row and rename the heading', ops: [
      { type: 'insert', parentId: 'q', beforeId: null, html: '<li data-marble-id="r2">Where?</li>' },
      { type: 'setText', id: 'h', text: 'Backlog' },
    ] } },
    { say: 'Added a row and renamed the heading.' },
  ],
};

const config = loadConfig({
  ...process.env,
  MARBLE_DRIVE_AGENTS: '1',
  MARBLE_DRIVE_AGENT_NAMING: '0',
  MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
  MARBLE_DRIVE_AGENT_WORKDIR: WORK,
  MARBLE_DRIVE_AGENT_KEYS: KEYS,
});
const USAGE = {
  meters: [{
    id: 'claude-subscription',
    label: 'Claude',
    available: true,
    used: 23,
    left: 77,
    window: '5h',
    resetsAt: '2026-09-17T22:30:00Z',
    detail: '5h 23% used · week 41% used',
  }],
};
let usageAnswer = USAGE;
// Echoes what the route asked for, so the test can see the weeks it was given.
let failHistory = false;
const usageHistory = async ({ weeks } = {}) => {
  if (failHistory) throw new Error('scan failed');
  return { source: 'claude-code-local', tz: 'UTC', from: '2026-09-18', to: '2026-09-18', asked: weeks ?? null, days: [{ date: '2026-09-18', messages: 3, tokens: 90, cacheRead: 9, byModel: {} }] };
};
const drive = await createDrive(config, {
  log: quiet,
  agentProviders: new Map([['fake', createFakeProvider({ scripts: SCRIPTS })]]),
  usage: async () => usageAnswer,
  usageHistory,
});
await drive.createDocument('garden', SOURCE);
await drive.createDocument('watched', SOURCE);

const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
const base = `http://127.0.0.1:${port}`;

const api = async (method, route, body, headers = {}) => {
  const response = await fetch(base + route, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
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

const finished = (conversationId, turnId) =>
  until(async () => {
    const { body } = await api('GET', `/agent/conversations/${conversationId}`);
    const turn = body.turns.find((t) => t.id === turnId);
    return turn && !['queued', 'running'].includes(turn.status) ? { turn, body } : null;
  });

/** Frames from an SSE route, until `stop(frames)` or the deadline. */
async function frames(route, stop, ms = 10_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const seen = [];
  try {
    const response = await fetch(base + route, { signal: controller.signal, headers: { Accept: 'text/event-stream' } });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (!stop(seen)) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop();
      for (const part of parts) {
        const data = part.match(/^data: (.*)$/m)?.[1];
        if (data !== undefined) seen.push(data);
      }
    }
  } catch {
    // aborted
  }
  clearTimeout(timer);
  controller.abort();
  return seen;
}

const start = async (prompt, target = 'garden', extra = {}) => {
  const conversation = await api('POST', '/agent/conversations', { provider: 'fake', ...extra });
  const turn = await api('POST', `/agent/conversations/${conversation.body.id}/turns`, {
    prompt,
    context: { target, viewing: target, selection: [] },
  });
  return { conversationId: conversation.body.id, turnId: turn.body.turnId, status: turn.status };
};

let edited = null;

test('providers are listed, with the default marked', async () => {
  const { status, body } = await api('GET', '/agent/providers');
  assert.equal(status, 200);
  assert.deepEqual(body, [{
    id: 'fake',
    label: 'Fake',
    defaultModel: null,
    models: [{ id: 'fake', label: 'Fake' }, { id: 'alt', label: 'Alt' }],
    efforts: ['low', 'high'],
    modes: [{ id: 'default', label: 'Default' }, { id: 'plan', label: 'Plan' }],
    installed: true,
    signedIn: true,
    detail: 'scripted',
    default: true,
  }]);
});

test('the workspace where-line is the drive path and git branch', async () => {
  const { status, body } = await api('GET', '/agent/workspace');
  assert.equal(status, 200);
  assert.equal(typeof body.path, 'string');
  assert.ok(body.path.length > 1);
  assert.ok(body.branch === null || typeof body.branch === 'string');
});

test('usage is used percent per signed-in agent, never a secret', async () => {
  const { status, body } = await api('GET', '/agent/usage');
  assert.equal(status, 200);
  assert.deepEqual(body, USAGE);
  assert.equal(JSON.stringify(body).includes('sk-'), false);
});

// The wire shape has to keep "we could not ask" apart from "you have used
// nothing". Flattening `used` to 0 and dropping `available` made an
// unavailable meter arrive as a confident 0%, which reads as full quota.
test('an unavailable meter stays unavailable over the wire, not 0%', async () => {
  const previous = usageAnswer;
  usageAnswer = {
    meters: [{
      id: 'claude-subscription', label: 'Claude', available: false, used: null, left: null,
      window: null, resetsAt: null, reason: 'rate-limited', detail: 'Rate limited — try again shortly', windows: [],
    }],
  };
  try {
    const { body } = await api('GET', '/agent/usage');
    assert.equal(body.meters[0].available, false);
    assert.equal(body.meters[0].used, null);
    assert.equal(body.meters[0].left, null);
    assert.equal(body.meters[0].reason, 'rate-limited');
  } finally {
    usageAnswer = previous;
  }
});

test('a stale meter keeps its number and says when it was true', async () => {
  const previous = usageAnswer;
  usageAnswer = {
    meters: [{
      id: 'claude-subscription', label: 'Claude', available: true, stale: true,
      at: '2026-09-19T12:00:00Z', used: 23, left: 77, window: '5h', resetsAt: null, detail: '', windows: [],
    }],
  };
  try {
    const { body } = await api('GET', '/agent/usage');
    assert.equal(body.meters[0].used, 23);
    assert.equal(body.meters[0].stale, true);
    assert.equal(body.meters[0].at, '2026-09-19T12:00:00Z');
  } finally {
    usageAnswer = previous;
  }
});

test('usage history is the host\'s daily counts, with the weeks the page asked for', async () => {
  const some = await api('GET', '/agent/usage/history?weeks=8');
  assert.equal(some.status, 200);
  assert.equal(some.body.asked, 8);
  assert.equal(some.body.days[0].messages, 3);
  assert.equal((await api('GET', '/agent/usage/history')).body.asked, null);
  assert.equal((await api('GET', '/agent/usage/history?weeks=abc')).body.asked, null);
});

test('a failing history scan is an empty history, not an error', async () => {
  failHistory = true;
  try {
    const { status, body } = await api('GET', '/agent/usage/history');
    assert.equal(status, 200);
    assert.deepEqual(body.days, []);
  } finally {
    failHistory = false;
  }
});

test('an agent edits a document through the bridge, and the open tab hears it', async () => {
  const heard = frames('/events?app=garden&client=tab1', (seen) => seen.includes('changed'));
  edited = await start('script:edit\nRename the heading');
  assert.equal(edited.status, 202);
  const { turn, body } = await finished(edited.conversationId, edited.turnId);

  assert.equal(turn.status, 'completed');
  assert.equal(turn.applied, 1);
  assert.match(await drive.store.read('garden'), />Backlog</);
  const types = body.events.map((e) => e.type);
  for (const type of ['user', 'turn.started', 'tool.call', 'tool.result', 'ops.applied', 'text', 'turn.completed']) {
    assert.ok(types.includes(type), type);
  }
  assert.equal(body.meta.needsReview, true);
  const framesSeen = await heard;
  assert.ok(framesSeen.includes('changed'));
  const presence = framesSeen.flatMap((s) => {
    try {
      const payload = JSON.parse(s);
      return payload?.client ? [payload] : [];
    } catch {
      return [];
    }
  });
  assert.ok(presence.some((p) => p.phase === 'writing' && p.ids?.includes('h')), 'apply_ops tapes the heading');
  assert.ok(presence.some((p) => p.phase === 'reading' || p.phase === 'working'), 'the turn announced itself before the write');
});

// Reset through the host, so it knows the document's new state. A raw
// store.write is an edit from outside, and the next batch takes it in first
// (merging it against what was touched earlier) before landing on top.
const freshOrchard = () => drive.createDocument('orchard', SOURCE.replace('Garden', 'Orchard'), { label: 'test' });

const personWrites = (ops, client = 'you') =>
  fetch(`${base}/ops?app=orchard&client=${client}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ops),
  });

test('an edit you made before the turn began does not fork the agent’s rewrite', async () => {
  await freshOrchard();
  assert.equal((await personWrites([{ type: 'setText', id: 'h', text: 'Mine' }])).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 20));

  const run = await start('script:orchard\nRename the heading', 'orchard');
  const { turn } = await finished(run.conversationId, run.turnId);
  assert.equal(turn.status, 'completed');

  const after = await drive.store.read('orchard');
  assert.doesNotMatch(after, /<marble-alt/, 'the agent read your version before writing; that is not a conflict');
  assert.match(after, />Backlog</);
});

test('an edit you made before the agent read it is the version its rewrite is made on: no fork', async () => {
  await freshOrchard();
  const run = await start('script:orchardLate\nRename the heading', 'orchard');
  await until(async () => {
    const { body } = await api('GET', `/agent/conversations/${run.conversationId}`);
    return body.turns.find((t) => t.id === run.turnId)?.status === 'running' ? true : null;
  });
  // The agent is still asleep: it reads after this.
  assert.equal((await personWrites([{ type: 'setText', id: 'h', text: 'Mine' }])).status, 200);

  const { turn } = await finished(run.conversationId, run.turnId);
  assert.equal(turn.status, 'completed');

  const after = await drive.store.read('orchard');
  assert.doesNotMatch(after, /<marble-alt/, 'it read your words and changed them knowingly');
  assert.match(after, />Backlog</);
});

test('an edit you made after the agent read it stays, with the agent’s words for the same place kept beside it', async () => {
  await freshOrchard();
  const run = await start('script:orchardRace\nRename the heading', 'orchard');
  // Once it has read the page, and before it writes.
  await until(async () => {
    const { body } = await api('GET', `/agent/conversations/${run.conversationId}`);
    return body.events?.some((e) => e.type === 'tool.result') ? true : null;
  });
  assert.equal((await personWrites([{ type: 'setText', id: 'h', text: 'Mine' }])).status, 200);

  const { turn } = await finished(run.conversationId, run.turnId);
  assert.equal(turn.status, 'completed');

  const after = await drive.store.read('orchard');
  assert.match(after, /<h1[^>]*data-marble-both="[^"]*&quot;Backlog&quot;[^"]*"[^>]*>Mine</, 'both of you changed it, from the same version');
  assert.doesNotMatch(after, /<marble-alt/);
});

test('the conversation stream replays what happened and follows what happens next', async () => {
  const { conversationId, turnId } = await start('script:wait');
  const seen = await frames(`/agent/events?conversation=${conversationId}&after=0`, (s) =>
    s.some((d) => d.includes('"turn.completed"')),
  );
  const events = seen.map((d) => JSON.parse(d));
  assert.equal(events[0].type, 'user', 'replayed from the start');
  assert.ok(events.some((e) => e.type === 'text.delta'), 'live deltas arrive');
  assert.ok(events.some((e) => e.type === 'turn.completed'));
  const seqs = events.map((e) => e.seq).filter((seq) => seq !== undefined);
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1), 'every stored event exactly once, in order');
  await finished(conversationId, turnId);
});

// What a tab joining now is told is standing on a document: an undo that has
// finished is not one of those things.
const undoFrames = async (docPath) => (await api('GET', `/presence?app=${docPath}`)).body.frames
  .filter((frame) => String(frame.client).startsWith('agent-undo:'));

test('undo over HTTP puts the heading back, once', async () => {
  const first = await api('POST', `/agent/turns/${edited.turnId}/undo`);
  assert.deepEqual(first.body, { reverted: 1, kept: 0, errors: [] });
  assert.match(await drive.store.read('garden'), />Research Garden</);
  assert.deepEqual(await undoFrames('garden'), [], 'a finished undo leaves no presence standing');
  const again = await api('POST', `/agent/turns/${edited.turnId}/undo`);
  assert.equal(again.status, 409);
  const { body } = await api('GET', `/agent/conversations/${edited.conversationId}`);
  assert.equal(body.events.at(-1).type, 'turn.undone');
});

test('reviewed and archived', async () => {
  const reviewed = await api('PATCH', `/agent/conversations/${edited.conversationId}`, { reviewed: true });
  assert.equal(reviewed.body.needsReview, false);
  // Marked unread, it is unread again until it is read.
  const unread = await api('PATCH', `/agent/conversations/${edited.conversationId}`, { reviewed: false });
  assert.equal(unread.body.needsReview, true);
  const reread = await api('PATCH', `/agent/conversations/${edited.conversationId}`, { reviewed: true });
  assert.equal(reread.body.needsReview, false);
  assert.equal(reread.body.markedUnreadAt, null);
  await api('PATCH', `/agent/conversations/${edited.conversationId}`, { archived: true });
  const listed = await api('GET', '/agent/conversations');
  assert.ok(!listed.body.some((c) => c.id === edited.conversationId));
  const archived = await api('GET', '/agent/conversations?archived=1');
  assert.ok(archived.body.some((c) => c.id === edited.conversationId));
});

test('a handoff links both conversations and briefs the next agent', async () => {
  const next = await start('Carry on', 'garden', { handoffFrom: edited.conversationId });
  const { body } = await finished(next.conversationId, next.turnId);
  assert.equal(body.meta.handoffFrom, edited.conversationId);
  assert.match(body.events.find((e) => e.type === 'text').text, /^prompt:This continues an earlier conversation/);
  const old = await api('GET', `/agent/conversations/${edited.conversationId}`);
  assert.equal(old.body.meta.handoffTo, next.conversationId);
});

test('tools answer only a running turn’s token, and the token dies with the turn', async () => {
  assert.equal((await api('GET', '/agent/tools')).status, 401);
  assert.equal((await api('POST', '/agent/tools/read_document', { arguments: {} }, { Authorization: 'Bearer nope' })).status, 401);

  const held = await start('script:hold');
  const token = await until(() => drive.agents.runner.running()[0]?.token);
  const listed = await api('GET', '/agent/tools', null, { Authorization: `Bearer ${token}` });
  assert.equal(listed.body.tools.length, 13);
  assert.ok(listed.body.tools.some((tool) => tool.name === 'check_document'));
  // Every agent may find pictures; only an answer may hand its message on.
  assert.ok(listed.body.tools.some((tool) => tool.name === 'find_images'));
  assert.ok(!listed.body.tools.some((tool) => tool.name === 'hand_off'));

  const cancelled = await api('POST', `/agent/turns/${held.turnId}/cancel`);
  assert.deepEqual(cancelled.body, { cancelled: true });
  assert.equal((await finished(held.conversationId, held.turnId)).turn.status, 'cancelled');
  assert.equal((await api('GET', '/agent/tools', null, { Authorization: `Bearer ${token}` })).status, 401);
});

test('only loopback is loopback', () => {
  assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.1' } }), true);
  assert.equal(isLoopback({ socket: { remoteAddress: '::ffff:127.0.0.1' } }), true);
  assert.equal(isLoopback({ socket: { remoteAddress: '100.64.0.8' } }), false);
  // A drive the PC hosts listens on an address of its own, and its bridge
  // calls back from there once that address is on lo.
  assert.equal(isLoopback({ socket: { remoteAddress: '127.0.0.37' } }), true);
  assert.equal(isLoopback({ socket: { remoteAddress: '::ffff:127.0.0.37' } }), true);
  assert.equal(isLoopback({ socket: { remoteAddress: '10.0.0.37' } }), false);
});

test('a mutation from another origin is refused', async () => {
  const { status } = await api('POST', '/agent/conversations', { provider: 'fake' }, { Origin: 'http://evil.example' });
  assert.equal(status, 403);
});

test('an unknown provider and a turn with no target are refused up front', async () => {
  assert.equal((await api('POST', '/agent/conversations', { provider: 'nope' })).status, 400);
  const { body } = await api('POST', '/agent/conversations', { provider: 'fake' });
  assert.equal((await api('POST', `/agent/conversations/${body.id}/turns`, { prompt: 'x', context: {} })).status, 400);
});

test('a turn keeps other documents that were also in view', async () => {
  const conversation = await api('POST', '/agent/conversations', { provider: 'fake' });
  const id = conversation.body.id;
  const sent = await api('POST', `/agent/conversations/${id}/turns`, {
    prompt: 'script:edit',
    context: { target: 'garden', viewing: 'garden', selection: [], also: ['watched', 'garden'] },
  });
  assert.equal(sent.status, 202);
  const { body } = await finished(id, sent.body.turnId);
  const user = body.events.find((e) => e.type === 'user');
  assert.deepEqual(user.context.also, ['watched']);
});

test('settings are read and saved', async () => {
  const saved = await api('PUT', '/agent/settings', { models: { fake: 'm1' }, efforts: { fake: 'high' } });
  assert.equal(saved.body.models.fake, 'm1');
  assert.equal(saved.body.efforts.fake, 'high');
  assert.equal((await api('GET', '/agent/settings')).body.defaultProvider, 'fake');
  assert.deepEqual((await api('GET', '/agent/settings')).body.keys, { anthropic: false, claude: false, cursor: false, openai: false });
});

test('a new conversation can name its effort, and a later patch changes model and effort', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake', model: 'm-start', effort: 'high' });
  assert.equal(created.body.effort, 'high');
  assert.equal(created.body.model, 'm-start');
  const patched = await api('PATCH', `/agent/conversations/${created.body.id}`, { model: 'm-later', effort: 'low' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.model, 'm-later');
  assert.equal(patched.body.effort, 'low');
});

test('a conversation can name and later change its CLI mode', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake', mode: 'plan' });
  assert.equal(created.body.mode, 'plan');
  const patched = await api('PATCH', `/agent/conversations/${created.body.id}`, { mode: 'default' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.mode, 'default');
});

// A permission mode is a standing choice the way the model and the effort
// are: someone who works in Accept edits should not have to cycle every new
// conversation out of Auto by hand.
test('a saved mode is the default a new conversation starts in', async () => {
  const saved = await api('PUT', '/agent/settings', { modes: { fake: 'acceptEdits' } });
  assert.equal(saved.body.modes.fake, 'acceptEdits');

  const started = await api('POST', '/agent/conversations', { provider: 'fake' });
  assert.equal(started.body.mode, 'acceptEdits');

  // Naming one still wins over the default.
  const named = await api('POST', '/agent/conversations', { provider: 'fake', mode: 'plan' });
  assert.equal(named.body.mode, 'plan');

  // An empty value clears the default rather than storing a blank mode.
  const cleared = await api('PUT', '/agent/settings', { modes: { fake: '' } });
  assert.equal(cleared.body.modes.fake, undefined);
  assert.equal((await api('POST', '/agent/conversations', { provider: 'fake' })).body.mode, null);
});

test('a conversation can change its CLI', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake', model: 'm-start' });
  const patched = await api('PATCH', `/agent/conversations/${created.body.id}`, { provider: 'fake', model: 'alt' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.provider, 'fake');
  assert.equal(patched.body.model, 'alt');
  const nope = await api('PATCH', `/agent/conversations/${created.body.id}`, { provider: 'nope' });
  assert.equal(nope.status, 400);
});

test('a conversation title can be renamed', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake' });
  const patched = await api('PATCH', `/agent/conversations/${created.body.id}`, { title: '  Backlog pass  ' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.title, 'Backlog pass');
  assert.equal(patched.body.titleAuto, false, 'a name someone typed is theirs to keep');
});

test('skills are listed without their bodies', async () => {
  const { status, body } = await api('GET', '/agent/skills');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body));
  for (const skill of body) {
    assert.equal(typeof skill.id, 'string');
    assert.ok(!JSON.stringify(skill).includes('---\n'));
  }
});

test('an API key is stored outside the drive and never returned', async () => {
  const secret = 'sk-ant-test-secret-do-not-echo';
  const saved = await api('PUT', '/agent/settings', { keys: { anthropic: secret }, defaultProvider: 'fake' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.keys.anthropic, true);
  assert.equal(JSON.stringify(saved.body).includes(secret), false);
  const got = await api('GET', '/agent/settings');
  assert.equal(got.body.keys.anthropic, true);
  assert.equal(got.body.defaultProvider, 'fake');
  assert.equal(JSON.stringify(got.body).includes(secret), false);
  assert.match(await fsp.readFile(KEYS, 'utf8'), /sk-ant-test-secret-do-not-echo/);
  const underDrive = await fsp.readdir(ROOT, { recursive: true });
  assert.equal(
    underDrive.some((name) => String(name).includes('sk-ant-test-secret')),
    false,
    'the secret must not land under the drive root',
  );
});

test('when agents are allowed, and when not', () => {
  const base = { agents: true, multiTenant: false, secret: null, host: '127.0.0.1', root: '/data/drive', agentWorkdir: '/cache/agents' };
  assert.equal(agentsAllowed(base).ok, true);
  assert.match(agentsAllowed({ ...base, agents: false }).why, /MARBLE_DRIVE_AGENTS/);
  assert.match(agentsAllowed({ ...base, multiTenant: true }).why, /multi-tenant/);
  assert.equal(agentsAllowed({ ...base, host: '0.0.0.0' }).ok, false);
  assert.equal(agentsAllowed({ ...base, host: '0.0.0.0', secret: 'x' }).ok, true);
  assert.match(agentsAllowed({ ...base, agentWorkdir: '/data/drive/.work' }).why, /inside the drive/);
  assert.match(agentsAllowed({ ...base, agentKeysFile: '/data/drive/.agent-keys.local' }).why, /inside the drive/);
  assert.equal(agentsAllowed({ ...base, agentKeysFile: '/cache/agent-keys.local' }).ok, true);
});

test('a workdir named like a parent is still inside the drive; a host bound where loopback cannot reach is refused', () => {
  const base = { agents: true, multiTenant: false, secret: 'x', host: '127.0.0.1', root: '/data/drive', agentWorkdir: '/cache/agents' };
  assert.match(agentsAllowed({ ...base, agentWorkdir: '/data/drive/..work' }).why, /inside the drive/);
  assert.equal(agentsAllowed({ ...base, agentWorkdir: '/data/drive-work' }).ok, true);
  assert.equal(agentsAllowed({ ...base, host: '::' }).ok, true);
  assert.equal(agentsAllowed({ ...base, host: '::1' }).ok, true);
  assert.equal(agentsAllowed({ ...base, host: 'localhost' }).ok, true);
  assert.match(agentsAllowed({ ...base, host: '100.64.0.8' }).why ?? '', /loopback/);
  // A drive the PC hosts, on its own loopback address.
  assert.equal(agentsAllowed({ ...base, host: '127.0.0.37' }).ok, true);
  assert.equal(agentsAllowed({ ...base, host: '127.0.0.37', secret: null }).ok, true);
});

test('a host with agents off answers 404 to all of it', async () => {
  const off = await createDrive(loadConfig({ ...process.env, MARBLE_DRIVE_AGENTS: '' }), { log: quiet });
  const offPort = await new Promise((resolve) => off.server.listen(0, '127.0.0.1', () => resolve(off.server.address().port)));
  assert.equal(off.agents, null);
  assert.equal((await fetch(`http://127.0.0.1:${offPort}/agent/providers`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${offPort}/agent/tools`)).status, 404);
  await off.createDocument('plain', SOURCE);
  const plain = await (await fetch(`http://127.0.0.1:${offPort}/a/plain`)).text();
  assert.ok(!plain.includes('/runtime/agent'), 'no agent scripts when agents are off');
  await off.close();
});

test('a document changed outside Marble during a turn is flagged, with a way back', async () => {
  const running = await start('script:wait', 'watched');
  await until(() => drive.agents.runner.running().some((turn) => turn.id === running.turnId));

  const file = path.join(ROOT, 'watched.mrbl');
  const before = await fsp.readFile(file, 'utf8');
  await fsp.writeFile(file, before.replace('Research Garden', 'Scribbled from outside'));

  const { body } = await finished(running.conversationId, running.turnId);
  const flagged = body.events.find((e) => e.type === 'watchdog');
  assert.ok(flagged, 'the turn was flagged');
  // The document as the turn found it is a restore point of its own: ops
  // writes are paced, so undo cannot count on the first write keeping one.
  const points = await drive.store.history('watched');
  assert.ok(points.some((p) => p.label === 'turn-start' || p.sha === flagged.sha), 'a restore point from before the turn');
  assert.equal(flagged.path, 'watched');
  assert.equal(body.meta.lastOutcome, 'watchdog');
  assert.equal(body.meta.needsReview, true);

  const restored = await fetch(`${base}/restore?app=watched&sha=${flagged.sha}`, { method: 'POST' });
  assert.equal(restored.status, 200);
  assert.match(await drive.store.read('watched'), />Research Garden</);
});

// --- Final review: one host runs agents on a drive; nothing else touches its turns. ---

test('a second host on the same drive leaves the first one’s running turn alone, and runs no agents', async () => {
  const held = await start('script:hold');
  await until(() => drive.agents.runner.running().some((t) => t.id === held.turnId));

  const second = await createDrive(config, {
    log: quiet,
    agentProviders: new Map([['fake', createFakeProvider({ scripts: SCRIPTS })]]),
  });
  assert.equal(second.agents, null);
  assert.match(second.agentsWhy, new RegExp(`another host \\(pid ${process.pid}\\)`));
  await second.close();

  const utility = await createDrive(config, { log: quiet, agents: false });
  assert.equal(utility.agents, null, 'a utility command never starts agents');
  await utility.close();

  const { body } = await api('GET', `/agent/conversations/${held.conversationId}`);
  assert.equal(body.turns.find((t) => t.id === held.turnId).status, 'running', 'not marked interrupted');
  assert.ok(!body.events.some((e) => e.type === 'turn.interrupted'));
  assert.ok(await fsp.stat(path.join(ROOT, '.marble', 'agents', 'host.lock')), 'the first host still holds the drive');

  await api('POST', `/agent/turns/${held.turnId}/cancel`);
  await finished(held.conversationId, held.turnId);
});

test('a lock left by a host that is no longer running does not keep agents off', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-agents-stale-'));
  const { spawnSync } = await import('node:child_process');
  const gone = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
  await fsp.mkdir(path.join(root, '.marble', 'agents'), { recursive: true });
  await fsp.writeFile(path.join(root, '.marble', 'agents', 'host.lock'), `${gone}\n`);
  const other = await createDrive(loadConfig({ ...process.env, MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_AGENTS: '1', MARBLE_DRIVE_AGENT_NAMING: '0', MARBLE_DRIVE_AGENT_WORKDIR: WORK }), {
    log: quiet,
    agentProviders: new Map([['fake', createFakeProvider({ scripts: SCRIPTS })]]),
  });
  assert.ok(other.agents, 'the stale lock was taken over');
  await other.close();
  await assert.rejects(fsp.stat(path.join(root, '.marble', 'agents', 'host.lock')), { code: 'ENOENT' }, 'released on close');
});

// --- Final review: who counts as this machine, and which host a page came from. ---

/** A raw request, for the headers fetch will not let a caller set. */
const raw = (method, route, headers = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: route, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });

test('a tool call that came through a proxy is refused, even with a live token', async () => {
  const held = await start('script:hold');
  const token = await until(() => drive.agents.runner.running().find((t) => t.id === held.turnId)?.token);
  assert.equal(await raw('GET', '/agent/tools', { Authorization: `Bearer ${token}` }), 200);
  for (const header of ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host']) {
    assert.equal(await raw('GET', '/agent/tools', { Authorization: `Bearer ${token}`, [header]: '100.64.0.8' }), 403, header);
  }
  await api('POST', `/agent/turns/${held.turnId}/cancel`);
  await finished(held.conversationId, held.turnId);
});

test('an ungated host answers the agent routes only to a page served as localhost', async () => {
  assert.equal(await raw('GET', '/agent/settings', { Host: 'evil.example' }), 403);
  assert.equal(await raw('GET', '/agent/settings', { Host: `evil.example:${port}` }), 403);
  assert.equal(await raw('GET', '/agent/events', { Host: 'evil.example' }), 403);
  assert.equal(await raw('GET', '/agent/usage/history', { Host: 'evil.example' }), 403);
  assert.equal(await raw('GET', '/agent/settings', { Host: `127.0.0.1:${port}` }), 200);
  assert.equal(await raw('GET', '/agent/settings', { Host: `localhost:${port}` }), 200);
  assert.equal(await raw('GET', '/agent/settings', { Host: `[::1]:${port}` }), 200);
});

test('two undos of the same turn at once: one runs, the other is refused', async () => {
  // An earlier test leaves the heading at Backlog; a rename to Backlog then
  // changes nothing, records no undo step, and there is nothing to revert.
  await drive.store.write('garden', SOURCE, { label: 'test' });
  const again = await start('script:edit\nRename the heading');
  assert.equal((await finished(again.conversationId, again.turnId)).turn.status, 'completed');
  const [a, b] = await Promise.all([
    api('POST', `/agent/turns/${again.turnId}/undo`),
    api('POST', `/agent/turns/${again.turnId}/undo`),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.match(await drive.store.read('garden'), />Research Garden</);
  const { body } = await api('GET', `/agent/conversations/${again.conversationId}`);
  assert.equal(body.events.filter((e) => e.type === 'turn.undone').length, 1);
});

test('folders can be created, listed, joined, and dissolved over HTTP', async () => {
  const a = await api('POST', '/agent/conversations', { provider: 'fake' });
  const b = await api('POST', '/agent/conversations', { provider: 'fake' });
  await api('PATCH', `/agent/conversations/${a.body.id}`, { title: 'A' });
  const created = await api('POST', '/agent/folders', { conversationIds: [a.body.id, b.body.id], name: 'Garden', color: 'fun' });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'Garden');
  const listed = await api('GET', '/agent/folders');
  assert.equal(listed.body.folders.length, 1);
  const moved = await api('PATCH', `/agent/conversations/${a.body.id}`, { folderId: null });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.folderId, null);
});

test('PATCH rejects an unknown folderId', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake' });
  const nope = await api('PATCH', `/agent/conversations/${created.body.id}`, { folderId: 'ffffffffffff' });
  assert.equal(nope.status, 400);
});

test('a removed turn cannot be undone', async () => {
  const running = await start('script:wait');
  const queued = await api('POST', `/agent/conversations/${running.conversationId}/turns`, {
    prompt: 'script:hello', context: { target: 'garden', selection: [] },
  });
  assert.equal((await api('DELETE', `/agent/turns/${queued.body.turnId}`)).body.removed, true);
  assert.equal((await api('POST', `/agent/turns/${queued.body.turnId}/undo`)).status, 409);
  await finished(running.conversationId, running.turnId);
});

test('a turn can be sent as steer and a queued turn can be patched', async () => {
  const running = await start('script:wait');
  const queued = await api('POST', `/agent/conversations/${running.conversationId}/turns`, {
    prompt: 'later', context: { target: 'garden', selection: [] }, dispatch: 'steer',
  });
  assert.equal(queued.status, 202);
  const edited = await api('PATCH', `/agent/turns/${queued.body.turnId}`, { prompt: 'later still' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.prompt, 'later still');
  const steered = await api('PATCH', `/agent/turns/${queued.body.turnId}`, { dispatch: 'steer' });
  assert.equal(steered.body.dispatch, 'steer');
  const bad = await api('POST', `/agent/conversations/${running.conversationId}/turns`, {
    prompt: 'x', context: { target: 'garden', selection: [] }, dispatch: 'yell',
  });
  assert.equal(bad.status, 400);
  const combine = await api('PATCH', `/agent/conversations/${running.conversationId}`, { queueCombine: true });
  assert.equal(combine.body.queueCombine, true);
  await api('POST', `/agent/turns/${running.turnId}/cancel`);
  await api('DELETE', `/agent/turns/${queued.body.turnId}`);
});

test("a document is served with the agent scripts after the Drive's, when agents are on", async () => {
  const page = await (await fetch(`${base}/a/garden`)).text();
  const drive = page.indexOf('/runtime/drive.js');
  const api = page.search(/<script src="\/runtime\/agent\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/);
  const words = page.search(/<script src="\/runtime\/agent-words\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/);
  const ui = page.search(/<script src="\/runtime\/agent-ui\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/);
  assert.ok(drive > 0 && api > drive && ui > api, 'drive.js, then agent.js, then agent-ui.js');
  assert.ok(words > api && words < ui, 'the card reads its words from agent-words.js, so it comes first');
  const voice = page.search(/<script src="\/runtime\/voice\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/);
  assert.ok(voice > api && voice < ui, 'the composer listens through voice.js, so it comes first');
  for (const file of ['agent.js', 'agent-words.js', 'voice.js', 'agent-ui.js']) {
    const response = await fetch(`${base}/runtime/${file}`);
    assert.equal(response.status, 200, file);
    assert.match(response.headers.get('content-type'), /javascript/);
  }
  assert.equal((await fetch(`${base}/runtime/choice-question.js`)).status, 200);
  assert.match(
    page,
    /<script src="\/runtime\/collab\.js\?v=[0-9a-f]{12}"[^>]*><\/script>\n<script src="\/runtime\/agent-scope\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-offer\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-callout\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/,
    'the callout script follows collab.js when agents are on',
  );
  assert.match(
    page,
    /<script src="\/runtime\/agent-scope\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-offer\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-callout\.js\?v=[0-9a-f]{12}"[^>]*><\/script>\n<script src="\/runtime\/agent-glints\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-notes\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-nudge\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-text\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/change-morph\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/change-marks\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/change-line\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/change-review\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/change-rules\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-work\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-run\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-marks-geometry\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-marks\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/build-mode\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/build-margin\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/build-history\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>\n<script src="\/runtime\/agent-variations\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/,
    'the scope finder and the offer come before the callout that uses them, the glints follow the callout they ask, the notes, the offers after edits and the caret in the text follow the callout and collab.js, the engine comes before the change marks that hand it their batches, the change marks follow the caret they defer to, the line follows the marks its tint gives way to, the review follows the line its Change more opens, the rules follow the review and the line whose words they try first, the marks layer follows the callout it hands its ids to, its geometry is read on the way in, and the variations surface comes after both',
  );
  // The marks layer asks the drawer's tray for its slots at boot and takes
  // itself down if nothing answers, and it hangs its observers on the drawer's
  // shadow root. There is nothing to ask and nothing to observe until
  // agent-ui.js has mounted the drawer: put agent-marks.js first and Select
  // and Sketch quietly stop existing, with every marks test still passing.
  assert.ok(
    ui < page.search(/<script src="\/runtime\/agent-marks\.js\?v=[0-9a-f]{12}" data-marble-transient><\/script>/),
    'agent-ui.js mounts the drawer before agent-marks.js asks it for a slot',
  );
  for (const file of ['agent-scope.js', 'agent-offer.js', 'agent-callout.js', 'agent-glints.js', 'agent-notes.js', 'agent-nudge.js', 'agent-text.js', 'change-morph.js', 'change-marks.js', 'change-line.js', 'change-review.js', 'change-rules.js', 'agent-work.js', 'agent-run.js', 'agent-marks-geometry.js', 'agent-marks.js', 'build-mode.js', 'build-margin.js', 'build-history.js', 'agent-variations.js']) {
    const response = await fetch(`${base}/runtime/${file}`);
    assert.equal(response.status, 200, file);
    assert.match(response.headers.get('content-type'), /javascript/);
  }
});

test('a document that presents agents itself gets the API and the conversation element, not a second drawer script skip', async () => {
  await drive.createDocument('custom-agents', SOURCE.replace('<title>', '<meta name="marble-agent" content="custom"><title>'));
  const page = await (await fetch(`${base}/a/custom-agents`)).text();
  assert.ok(page.includes('/runtime/agent.js'));
  assert.ok(page.includes('/runtime/agent-ui.js'), 'custom chrome still needs <marble-conversation>');
  assert.ok(page.includes('/runtime/agent-folders.js'), 'custom chrome still needs folder helpers');
});

test('providers say which model they use unless told otherwise', async () => {
  const { body } = await api('GET', '/agent/providers');
  assert.equal(body[0].defaultModel, null, 'the fake provider has none');
});

test.after(() => drive.close());

test('projects: the drive is listed first, a directory can be added once and removed, and the drive cannot', async () => {
  const repo = await fsp.mkdtemp(path.join(WORK, 'repo-'));
  const listed = await api('GET', '/agent/projects');
  assert.equal(listed.status, 200);
  assert.equal(listed.body[0].id, 'drive');
  assert.equal(listed.body[0].path, ROOT);

  const added = await api('POST', '/agent/projects', { name: 'Repo', path: repo });
  assert.equal(added.status, 201);
  assert.match(added.body.id, /^[0-9a-f]{12}$/);
  assert.equal(added.body.path, repo);
  const again = await api('POST', '/agent/projects', { name: 'Other name', path: `${repo}/` });
  assert.equal(again.status, 200, 'the same path is the same project');
  assert.equal(again.body.id, added.body.id);

  assert.equal((await api('POST', '/agent/projects', { name: 'x', path: 'relative' })).status, 400);
  assert.equal((await api('POST', '/agent/projects', { name: 'x', path: ROOT })).status, 400);

  const conv = await api('POST', '/agent/conversations', { provider: 'fake', project: added.body.id });
  assert.equal(conv.status, 201);
  assert.equal(conv.body.project, added.body.id);
  assert.equal((await api('POST', '/agent/conversations', { provider: 'fake', project: 'nope' })).status, 400);
  assert.equal((await api('POST', '/agent/conversations', { provider: 'fake' })).body.project, 'drive');

  assert.equal((await api('DELETE', '/agent/projects/drive')).status, 400);
  assert.equal((await api('DELETE', `/agent/projects/${added.body.id}`)).status, 200);
  assert.equal((await api('DELETE', `/agent/projects/${added.body.id}`)).status, 404);
  assert.equal((await api('GET', '/agent/projects')).body.length, 1);
});

test('POST /agent/turns/:id/answer answers an open ask once', async () => {
  const conv = (await api('POST', '/agent/conversations', { provider: 'fake' })).body;
  await api('POST', `/agent/conversations/${conv.id}/turns`, { prompt: 'script:permission', context: { target: 'garden' } });
  const ask = await until(async () => (await drive.agents.store.events(conv.id)).find((e) => e.type === 'ask'));
  assert.equal((await api('GET', `/agent/conversations/${conv.id}`)).body.meta.asking, true);
  assert.equal((await api('POST', `/agent/turns/${conv.id}-t1/answer`, { requestId: 'nope', response: {} })).status, 404);
  const ok = await api('POST', `/agent/turns/${conv.id}-t1/answer`, { requestId: ask.requestId, response: { behavior: 'allow' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { answered: true });
  assert.equal((await api('POST', `/agent/turns/${conv.id}-t1/answer`, { requestId: ask.requestId, response: { behavior: 'allow' } })).status, 409);
  assert.equal((await api('POST', `/agent/turns/${conv.id}-t9/answer`, { requestId: 'x', response: {} })).status, 409);
});

test('GET /agent/skills prefers what the CLI reported for that provider', async () => {
  await drive.agents.store.saveSettings({ skills: { fake: [{ id: 'superpowers:brainstorming', name: 'superpowers:brainstorming', description: 'Design first' }] } });
  const forFake = await api('GET', '/agent/skills?provider=fake');
  assert.deepEqual(forFake.body, [{ id: 'superpowers:brainstorming', name: 'superpowers:brainstorming', description: 'Design first' }]);
  const plain = await api('GET', '/agent/skills');
  assert.equal(plain.status, 200);
  assert.ok(Array.isArray(plain.body));
});

test('GET /agent/asks lists open asks with a lead, and the * stream announces them', async () => {
  // An `ask` frame carries the request; an `ask.resolved` frame only names it.
  const stream = frames('/agent/events?all=1', (seen) => seen.some((d) => d.includes('"requestId"') && !d.includes('"request"')));
  const conv = (await api('POST', '/agent/conversations', { provider: 'fake' })).body;
  await api('POST', `/agent/conversations/${conv.id}/turns`, { prompt: 'script:permission', context: { target: 'garden' } });
  const ask = await until(async () => (await drive.agents.store.events(conv.id)).find((e) => e.type === 'ask'));
  const listed = (await api('GET', '/agent/asks')).body.asks;
  assert.equal(listed.length, 1);
  assert.equal(listed[0].conversation, conv.id);
  assert.equal(listed[0].turn, `${conv.id}-t1`);
  assert.equal(listed[0].requestId, ask.requestId);
  assert.equal(listed[0].request.kind, 'permission');
  assert.deepEqual(listed[0].request.input, { command: 'rm -rf build' });
  assert.ok(Array.isArray(listed[0].lead));
  assert.equal(listed[0].title, 'script:permission');
  await api('POST', `/agent/turns/${conv.id}-t1/answer`, { requestId: ask.requestId, response: { behavior: 'allow' } });
  const seen = await stream;
  assert.ok(seen.some((d) => d.includes('"request"') && d.includes(ask.requestId)), 'an ask frame with the request');
  assert.ok(seen.some((d) => !d.includes('"request"') && d.includes(ask.requestId)), 'an ask.resolved frame');
  assert.equal((await api('GET', '/agent/asks')).body.asks.length, 0);
  await finished(conv.id, `${conv.id}-t1`);
});

test('a zone is asked for by the document and told to the conversation', async () => {
  const conversation = await api('POST', '/agent/conversations', { provider: 'fake' });
  const heard = frames(
    `/agent/events?conversation=${conversation.body.id}`,
    (seen) => seen.some((s) => s.includes('"type":"zone"') && s.includes('"writing"')),
  );
  const turn = await api('POST', `/agent/conversations/${conversation.body.id}/turns`, {
    prompt: 'script:park',
    context: { target: 'watched', viewing: 'watched', selection: [] },
  });

  // A tab that opens mid-turn missed the broadcast; this is how it catches up.
  const standing = await until(async () => {
    const { body } = await api('GET', '/presence?app=watched');
    return body.frames.find((frame) => frame.phase === 'writing') ?? null;
  });
  assert.equal(standing.client, `agent:${conversation.body.id}`);
  assert.equal(standing.phase, 'writing');
  assert.equal(standing.note, 'rename');

  // The same frame, on the conversation's own stream: the chat can say where
  // its hands are wherever it is being read.
  const zone = (await heard).flatMap((s) => {
    try {
      return [JSON.parse(s)];
    } catch {
      return [];
    }
  }).find((event) => event.type === 'zone' && event.phase === 'writing');
  assert.equal(zone.path, 'watched');
  assert.equal(zone.note, 'rename');

  await finished(conversation.body.id, turn.body.turnId);
  assert.deepEqual((await api('GET', '/presence?app=watched')).body.frames, [], 'a turn that is over holds no zone');
});

test('a new conversation starts on auto, and pause is the only other failover', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake' });
  assert.equal(created.body.failover, 'auto');
  const paused = await api('PATCH', `/agent/conversations/${created.body.id}`, { failover: 'pause' });
  assert.equal(paused.status, 200);
  assert.equal(paused.body.failover, 'pause');
  const reloaded = await api('GET', `/agent/conversations/${created.body.id}`);
  assert.equal(reloaded.body.meta.failover, 'pause');
  const bad = await api('PATCH', `/agent/conversations/${created.body.id}`, { failover: 'later' });
  assert.equal(bad.status, 400);
});

test('a chat can be put on a Claude login by hand, and only on one the drive has', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake' });
  const url = `/agent/conversations/${created.body.id}`;
  const personal = await api('PATCH', url, { account: 'personal' });
  assert.equal(personal.status, 200);
  assert.equal(personal.body.account, 'personal');
  assert.equal((await api('PATCH', url, { account: 'nobody' })).status, 400);
  const cleared = await api('PATCH', url, { account: null });
  assert.equal(cleared.body.account, null, 'null goes back to the folder rule');
  const listed = await api('GET', '/agent/accounts');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.accounts[0].id, 'personal');
  assert.equal('configDir' in listed.body.accounts[0], false, 'no host paths reach the page');
});

test('a login can be paused by hand, which puts its folder on Personal, and unpaused', async () => {
  const before = (await drive.agents.store.settings()).claudeAccounts;
  await drive.agents.store.saveSettings({ claudeAccounts: [{ folder: 'Acme', configDir: os.tmpdir(), label: 'Acme', fallback: 'personal' }] });
  try {
    const paused = await api('POST', '/agent/accounts/acme', { paused: true });
    assert.equal(paused.status, 200);
    assert.equal(paused.body.account.paused, true);
    assert.equal(paused.body.account.fallback, 'personal');
    assert.equal((await drive.agents.store.settings()).claudeAccounts[0].paused, true);
    const listed = await api('GET', '/agent/accounts');
    assert.equal(listed.body.accounts.find((item) => item.id === 'acme').paused, true);
    const back = await api('POST', '/agent/accounts/acme', { paused: false, out: false });
    assert.equal(back.body.account.paused, false);
    assert.equal('paused' in (await drive.agents.store.settings()).claudeAccounts[0], false);
    assert.equal((await api('POST', '/agent/accounts/personal', { paused: true })).status, 400, 'Personal has no folders to pause');
    assert.equal((await api('POST', '/agent/accounts/personal', { out: false })).status, 200, 'but it can be tried again after running out');
    assert.equal((await api('POST', '/agent/accounts/nobody', { out: false })).status, 404);
    assert.equal((await api('POST', '/agent/accounts/acme', { paused: 'yes' })).status, 400);
  } finally {
    await drive.agents.store.saveSettings({ claudeAccounts: before });
  }
});

test('Leave it is still on the conversation after a reload', async () => {
  const created = await api('POST', '/agent/conversations', { provider: 'fake' });
  const left = await api('POST', `/agent/conversations/${created.body.id}/usage-left`, { turn: `${created.body.id}-t1` });
  assert.equal(left.status, 200);
  assert.equal(left.body.type, 'usage.left');
  const reloaded = await api('GET', `/agent/conversations/${created.body.id}`);
  assert.equal(reloaded.body.events.some((event) => event.type === 'usage.left' && event.turn === `${created.body.id}-t1`), true);
});

test('Switch starts a Continue turn and a second call returns it', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-failover-http-'));
  const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-failover-work-'));
  const local = loadConfig({
    ...process.env,
    MARBLE_DRIVE_ROOT: root,
    MARBLE_APPS: root,
    MARBLE_DRIVE_AGENTS: '1',
    MARBLE_DRIVE_AGENT_NAMING: '0',
    MARBLE_DRIVE_AGENT_PROVIDER: 'claude-subscription',
    MARBLE_DRIVE_AGENT_WORKDIR: work,
    MARBLE_DRIVE_AGENT_KEYS: path.join(work, 'keys'),
  });
  const claude = createFakeProvider({
    id: 'claude-subscription',
    scripts: { spent: [{ fail: 'You have hit your limit' }] },
  });
  const cursor = createFakeProvider({ id: 'cursor', scripts: { hello: [{ say: 'picked up' }] } });
  const cursorSpawn = cursor.spawn.bind(cursor);
  cursor.spawn = (opts) => cursorSpawn({ ...opts, prompt: `script:hello\n${opts.prompt}` });
  cursor.detect = async () => ({ installed: true, signedIn: true });
  cursor.listModels = async () => [
    { id: 'auto', label: 'Auto' },
    { id: 'grok-4.7-high', label: 'Grok 4.7 High' },
    { id: 'grok-4.7-xhigh', label: 'Grok 4.7 Extra High' },
  ];
  const localDrive = await createDrive(local, {
    log: quiet,
    agentProviders: new Map([['claude-subscription', claude], ['cursor', cursor]]),
  });
  await localDrive.createDocument('garden', SOURCE);
  const localPort = await new Promise((resolve) => localDrive.server.listen(0, '127.0.0.1', () => resolve(localDrive.server.address().port)));
  const call = async (method, route, body) => {
    const response = await fetch(`http://127.0.0.1:${localPort}${route}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  try {
    const created = await call('POST', '/agent/conversations', { provider: 'claude-subscription', model: 'opus', effort: 'max', failover: 'pause' });
    assert.equal(created.body.failover, 'pause');
    const sent = await call('POST', `/agent/conversations/${created.body.id}/turns`, {
      prompt: 'script:spent',
      context: { target: 'garden', viewing: 'garden', selection: [] },
    });
    const done = await until(async () => {
      const { body } = await call('GET', `/agent/conversations/${created.body.id}`);
      const turn = body.turns.find((item) => item.id === sent.body.turnId);
      return turn && turn.status === 'failed' ? body : null;
    });
    assert.equal(done.turns[0].usageStopped, true);
    assert.equal(done.meta.provider, 'claude-subscription');
    const switched = await call('POST', `/agent/conversations/${created.body.id}/failover`);
    assert.equal(switched.status, 200);
    const again = await call('POST', `/agent/conversations/${created.body.id}/failover`);
    assert.equal(again.status, 200);
    assert.equal(again.body.turnId, switched.body.turnId);
    const after = await until(async () => {
      const { body } = await call('GET', `/agent/conversations/${created.body.id}`);
      return body.meta.provider === 'cursor' ? body : null;
    });
    assert.equal(after.meta.model, 'grok-4.7');
    assert.equal(after.meta.effort, 'xhigh');
    assert.equal(after.turns.some((turn) => turn.prompt === 'Continue'), true);
  } finally {
    await localDrive.close();
    await fsp.rm(root, { recursive: true, force: true });
    await fsp.rm(work, { recursive: true, force: true });
  }
});

test('a run the host starts itself is named, aimed, and under way', async () => {
  const { id, turn } = await drive.agents.startRun({ prompt: 'script:edit', target: 'garden', title: 'Today’s day' });
  const { body } = await finished(id, turn.turnId);
  assert.equal(body.meta.title, 'Today’s day');
  assert.equal(body.meta.provider, 'fake');
  assert.equal(body.events.find((e) => e.type === 'user').context.target, 'garden');
});

test('review lists what a turn changed, and Keep clears it and the launcher dot', async () => {
  await drive.store.write('meadow', SOURCE.replace('Garden', 'Meadow'), { label: 'test' });
  const run = await start('script:review\nAdd a row and rename the heading', 'meadow');
  const { turn } = await finished(run.conversationId, run.turnId);
  assert.equal(turn.status, 'completed');

  const listed = await api('GET', '/agent/review?path=meadow');
  assert.equal(listed.body.turns.length, 1);
  const reviewed = listed.body.turns[0];
  assert.equal(reviewed.id, run.turnId);
  assert.equal(reviewed.conversationId, run.conversationId);
  assert.deepEqual(reviewed.parts.map((p) => p.kind).sort(), ['added', 'words']);

  const kept = await api('POST', `/agent/turns/${run.turnId}/keep`);
  assert.deepEqual(kept.body, { ok: true });

  assert.deepEqual((await api('GET', '/agent/review?path=meadow')).body.turns, []);
  const conv = await api('GET', `/agent/conversations/${run.conversationId}`);
  assert.equal(conv.body.meta.needsReview, false);
});

test('undo drops a turn from the review list, and redo brings it — and the row — back', async () => {
  await drive.store.write('meadow2', SOURCE.replace('Garden', 'Meadow'), { label: 'test' });
  const run = await start('script:reviewAgain\nAdd a row and rename the heading', 'meadow2');
  const { turn } = await finished(run.conversationId, run.turnId);
  assert.equal(turn.status, 'completed');
  assert.equal((await api('GET', '/agent/review?path=meadow2')).body.turns.length, 1);

  const undone = await api('POST', `/agent/turns/${run.turnId}/undo`);
  assert.equal(undone.status, 200);
  assert.deepEqual((await api('GET', '/agent/review?path=meadow2')).body.turns, []);
  assert.doesNotMatch(await drive.store.read('meadow2'), /r2/);

  assert.deepEqual(await undoFrames('meadow2'), [], 'a finished undo leaves no presence standing');

  const redone = await api('POST', `/agent/turns/${run.turnId}/redo`);
  assert.equal(redone.status, 200);
  assert.deepEqual(redone.body, { reverted: 2, kept: 0 });
  assert.deepEqual(await undoFrames('meadow2'), [], 'nor does a finished redo');
  assert.match(await drive.store.read('meadow2'), /r2/, 'the row an agent added is back in the file');

  const afterRedo = await api('GET', '/agent/review?path=meadow2');
  assert.equal(afterRedo.body.turns.length, 1, 'the turn is listed again');
  assert.deepEqual(afterRedo.body.turns[0].parts.map((p) => p.kind).sort(), ['added', 'words']);

  const redoneAgain = await api('POST', `/agent/turns/${run.turnId}/redo`);
  assert.equal(redoneAgain.status, 409);

  // A person's own later edit to the heading takes just that part off the
  // list — it is theirs now — and leaves the row the agent added alone.
  await fetch(`${base}/ops?app=meadow2&client=you`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ type: 'setText', id: 'h', text: 'Mine' }]),
  });

  const afterPersonEdit = await api('GET', '/agent/review?path=meadow2');
  assert.equal(afterPersonEdit.body.turns.length, 1);
  assert.deepEqual(afterPersonEdit.body.turns[0].parts.map((p) => p.kind), ['added']);
});

test('an undo that only put the page back leaves nothing to redo, even where a redo was left before', async () => {
  const original = SOURCE.replace('Garden', 'Meadow');
  await drive.store.write('meadow3', original, { label: 'test' });
  const run = await start('script:meadow3\nRename the heading', 'meadow3');
  assert.equal((await finished(run.conversationId, run.turnId)).turn.status, 'completed');
  assert.match(await drive.store.read('meadow3'), /Backlog/);

  // As a turn that rewrote the page with its own tools is undone: by the
  // point it started from, and nothing else.
  let sha = null;
  for (const checkpoint of await drive.store.history('meadow3')) {
    if ((await drive.store.snapshot('meadow3', checkpoint.sha)) === original) sha = checkpoint.sha;
  }
  assert.ok(sha, 'the page as it was is a checkpoint');
  await drive.agents.store.saveUndo(run.turnId, { steps: [], restores: [{ path: 'meadow3', sha }] });
  await drive.agents.store.saveRedo(run.turnId, {
    steps: [{ path: 'meadow3', steps: [{ inverse: { type: 'setText', id: 'h', text: 'Stale' }, id: 'h', expect: null, absent: null }] }],
    restores: [],
  });

  const undone = await api('POST', `/agent/turns/${run.turnId}/undo`);
  assert.equal(undone.status, 200);
  assert.equal(await drive.store.read('meadow3'), original);
  assert.equal(await drive.agents.store.redoRecords(run.turnId), null, 'no redo is kept, and the old one is gone');

  const redone = await api('POST', `/agent/turns/${run.turnId}/redo`);
  assert.equal(redone.status, 409);
  assert.equal(await drive.store.read('meadow3'), original);

  // A record with no steps in it, however it got there, is nothing to redo.
  await drive.agents.store.saveRedo(run.turnId, { steps: [], restores: [] });
  assert.equal((await api('POST', `/agent/turns/${run.turnId}/redo`)).status, 409);
});

test('an undo whose redo could not be kept is still an undo', async () => {
  const original = SOURCE.replace('Garden', 'Meadow');
  await drive.store.write('meadow4', original, { label: 'test' });
  const run = await start('script:meadow4\nRename the heading', 'meadow4');
  assert.equal((await finished(run.conversationId, run.turnId)).turn.status, 'completed');

  const saveRedo = drive.agents.store.saveRedo;
  drive.agents.store.saveRedo = async () => {
    throw new Error('disk full');
  };
  let undone;
  try {
    undone = await api('POST', `/agent/turns/${run.turnId}/undo`);
  } finally {
    drive.agents.store.saveRedo = saveRedo;
  }
  assert.equal(undone.status, 200);
  assert.deepEqual(undone.body, { reverted: 1, kept: 0, errors: [] });
  assert.equal(await drive.store.read('meadow4'), original);
  assert.ok((await drive.agents.store.turn(run.turnId)).undoneAt, 'the turn is marked undone');
  assert.equal((await api('POST', `/agent/turns/${run.turnId}/undo`)).status, 409, 'and is not undone twice');
});

test('a summary carries the last step in plain words, and every chat\'s turns since a time come in one request', async () => {
  await drive.createDocument('status', SOURCE);
  const before = Date.now();
  const made = await start('script:status\nRename the heading', 'status');
  const { turn } = await finished(made.conversationId, made.turnId);
  assert.equal(turn.status, 'completed');

  const { body: listed } = await api('GET', '/agent/conversations');
  const summary = listed.find((s) => s.id === made.conversationId);
  assert.equal(summary.lastStep.kind, 'change');
  assert.equal(summary.lastStep.words, 'Updating status', 'the card\'s words');
  assert.equal(summary.lastStep.turn, made.turnId);
  assert.ok(summary.lastStep.t >= before);
  assert.equal(summary.turnStartedAt, null, 'a finished chat has no running turn');
  assert.equal(summary.lastStep.input, undefined, 'none of the step\'s input');

  const { status, body } = await api('GET', `/agent/turns?since=${before}&paths=1`);
  assert.equal(status, 200);
  assert.ok(Number.isFinite(body.now));
  const mine = body.turns.find((t) => t.id === made.turnId);
  assert.ok(mine, 'the new turn is in range');
  assert.equal(mine.conversationId, made.conversationId);
  assert.equal(mine.status, 'completed');
  assert.equal(mine.applied, 1);
  assert.equal(mine.target, 'status');
  assert.deepEqual(mine.changed, ['status']);
  assert.equal(mine.prompt, undefined, 'a turn is cut to its times, outcome and page');
  assert.ok(body.turns.every((t) => (t.finishedAt ?? t.startedAt ?? Infinity) >= before || ['running', 'queued'].includes(t.status)));

  const { body: later } = await api('GET', `/agent/turns?since=${Date.now() + 60_000}`);
  assert.equal(later.turns.find((t) => t.id === made.turnId), undefined, 'a turn that ended before the time is left out');
  assert.equal((await api('GET', '/agent/turns')).status, 400);
});
