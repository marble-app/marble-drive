import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  agentEntries, BOARD_SURFACES, composeBoard, fitBlocks, heightOf, lockState, planRules, readDesign, shapeOf, shortName, SURFACES,
} from '../server/glance-board.js';
import { clockOf, composeDrive, driveFacts, hoursOf, partOf, readDriveDesign, wallTime } from '../server/glance-drive.js';
import { createGlanceKeeper } from '../server/glance-keeper.js';
import { createLiveActivities, startPayload } from '../server/live-activities.js';
import { agentScenarios, DRIVE_TIMES, NOW, sampleDay, sampleProjects, sanDiego } from './fixtures/glance-scenarios.js';

const GAP = { lock: 7, island: 6, small: 6, medium: 7, large: 9 };
const stack = (blocks, board, surface) => {
  const hs = blocks.map((b) => heightOf(b, board, surface)).filter((h) => h > 0);
  return hs.reduce((s, h) => s + h, 0) + Math.max(0, hs.length - 1) * GAP[surface];
};

/** Every agent a block names, in its columns too. */
const named = (blocks) => blocks.flatMap((b) => [b.id, ...(b.ids ?? []), ...named(b.a ?? []), ...named(b.b ?? [])]).filter(Boolean);

function boardFor(scenario, design = null) {
  const entries = agentEntries(scenario.summaries, scenario.asks, { now: NOW });
  return composeBoard(entries, { now: NOW, design });
}

test('each arrangement of agents gets the mode it needs, and the question in front', () => {
  for (const s of agentScenarios()) {
    const board = boardFor(s);
    if (s.expect.mode) assert.equal(board.mode, s.expect.mode, s.name);
    if (s.expect.focus) assert.equal(board.focus, s.expect.focus, s.name);
    if (board.n.ask) {
      assert.equal(board.agents[0].ph, 'ask', `${s.name}: a question comes first`);
      assert.ok(['ask', 'hero'].includes(board.lock[0].k), `${s.name}: the lock leads with the question`);
      assert.match(board.agents[0].q, /\?|question/i);
    }
  }
});

test('every surface of every board fits its room, names only agents it has, and the lock fits in 4 KB', () => {
  for (const s of agentScenarios()) {
    const board = boardFor(s);
    const ids = new Set(board.agents.map((a) => a.id));
    for (const surface of BOARD_SURFACES) {
      const blocks = board[surface];
      assert.ok(blocks.length > 0, `${s.name} ${surface}: something to show`);
      assert.ok(stack(blocks, board, surface) <= SURFACES[surface].h, `${s.name} ${surface}: ${stack(blocks, board, surface)} > ${SURFACES[surface].h}`);
      for (const id of named(blocks)) assert.ok(ids.has(id), `${s.name} ${surface}: ${id} is on the board`);
    }
    const bytes = Buffer.byteLength(JSON.stringify({ aps: { timestamp: 1, event: 'update', 'content-state': { board: lockState(board) } } }));
    assert.ok(bytes <= 4096, `${s.name}: ${bytes} bytes`);
  }
});

test('the counts are true: every listed agent is counted once, under its own kind', () => {
  for (const s of agentScenarios()) {
    const board = boardFor(s);
    const n = board.n;
    assert.equal(n.ask + n.work + n.new + n.fail + n.done, board.agents.length, s.name);
    assert.equal(n.ask, board.agents.filter((a) => a.ph === 'ask').length, s.name);
  }
});

test('long finished and read work is left off; a working agent shows its running turn’s glance only', () => {
  const [old] = agentScenarios().filter((s) => s.name === 'old-unread-left-off');
  assert.equal(boardFor(old).agents.length, 0);
  const stale = { id: 'abcdef012345', title: 'X', running: true, lastStep: { turn: 'abcdef012345-t3' }, glance: { title: 'Old', done: 1, of: 2 }, glanceTurn: 'abcdef012345-t2', updatedAt: NOW };
  const [entry] = agentEntries([stale], [], { now: NOW });
  assert.equal(entry.g, undefined, 'the last turn’s drawing is not this turn’s');
});

test('a short name is the title’s first words, never cut on a small word or a comma', () => {
  assert.equal(shortName('Plan the slow day in Kyoto'), 'Plan the slow day');
  assert.equal(shortName('The grocery list for the week'), 'grocery list');
  assert.equal(shortName('in the agents view, and the widgets'), 'agents view');
  assert.ok(shortName('Supercalifragilisticexpialidocious').length <= 18);
});

test('the many-agents headline says what the tally does not', () => {
  const [many] = agentScenarios().filter((s) => s.name === 'many');
  const board = boardFor(many);
  assert.doesNotMatch(board.head, /\d+ at work/);
  assert.match(board.head, /ready to read/);
  assert.deepEqual(board.lock.map((b) => b.k), ['head', 'tally', 'rings']);
  assert.ok(board.lock[2].ids.length <= 5, 'rings fit across');
});

test('a model’s design is used where it holds, and the rules stand in where it does not', () => {
  const [s] = agentScenarios().filter((x) => x.name === 'ask-and-work');
  const entries = agentEntries(s.summaries, s.asks, { now: NOW });
  const [asking, kyoto, sync] = entries;
  const design = readDesign(`Here it is:\n\`\`\`json\n${JSON.stringify({
    mode: 'ask', focus: asking.id, head: 'Grocery list wants your aisle order',
    short: { [kyoto.id]: 'Kyoto plan', [sync.id]: 'Sync tests' },
    lock: [{ k: 'ask', id: asking.id }, { k: 'chips', ids: [kyoto.id, sync.id, 'nobody'] }, { k: 'pie', id: kyoto.id }],
    small: [{ k: 'tally', of: ['ask', 'work', 'bogus'] }],
    // Too tall for anything: one hero after another.
    island: [{ k: 'hero', id: 'nobody' }],
    large: Array.from({ length: 12 }, () => ({ k: 'hero', id: kyoto.id, rows: 4 })),
  })}\n\`\`\``);
  const board = composeBoard(entries, { now: NOW, design });
  assert.equal(board.by, 'model');
  assert.equal(board.head, 'Grocery list wants your aisle order');
  assert.deepEqual(board.lock.map((b) => b.k), ['ask', 'chips'], 'unknown kinds are dropped');
  assert.deepEqual(board.lock[1].ids, [kyoto.id, sync.id], 'unknown agents are dropped');
  assert.equal(board.agents.find((a) => a.id === kyoto.id).s, 'Kyoto plan');
  assert.deepEqual(board.small[0].of, ['ask', 'work']);
  assert.notEqual(board.island[0].id, 'nobody', 'a design with nothing true in it gives way to the rules');
  assert.ok(stack(board.large, board, 'large') <= SURFACES.large.h, 'trimmed to the room');
  assert.ok(board.large.length < 12);
  assert.equal(readDesign('no json here'), null);
  assert.equal(readDesign('[1,2]'), null);
});

test('room left on the Lock Screen names the agents a design left out', () => {
  const s = agentScenarios().find((x) => x.name === 'ask-and-work');
  const entries = agentEntries(s.summaries, s.asks, { now: NOW });
  const board = composeBoard(entries, { now: NOW, design: { mode: 'ask', focus: entries[0].id, lock: [{ k: 'ask', id: entries[0].id }], island: [{ k: 'ask', id: entries[0].id }] } });
  assert.equal(board.lock[0].k, 'ask');
  assert.equal(board.lock.at(-1).k, 'chips');
  assert.deepEqual(new Set([board.lock[0].id, ...board.lock.at(-1).ids, ...(board.lock.at(-1).more ? ['more'] : [])]).size >= 3, true);
  // By rule, three at work: the one in front, and the other two as chips.
  const ruled = composeBoard(agentEntries(agentScenarios().find((x) => x.name === 'focus-three').summaries, [], { now: NOW }), { now: NOW });
  assert.deepEqual(ruled.lock.map((b) => b.k), ['hero', 'chips']);
  assert.equal(ruled.lock[1].ids.length + (ruled.lock[1].more ?? 0), 2);
  // A tall hero gives up its steps so the others are named.
  const three = agentScenarios().find((x) => x.name === 'focus-three');
  const e3 = agentEntries(three.summaries, [], { now: NOW });
  const tall = composeBoard(e3, { now: NOW, design: { mode: 'focus', focus: e3[0].id, lock: [{ k: 'hero', id: e3[0].id, rows: 4 }] } });
  assert.deepEqual(tall.lock.map((b) => b.k), ['hero', 'chips']);
  // A tally counts everyone already: nothing is added to it.
  const many = agentScenarios().find((x) => x.name === 'many');
  const counted = composeBoard(agentEntries(many.summaries, [], { now: NOW }), { now: NOW });
  assert.ok(!counted.lock.some((b) => b.k === 'chips'));
});

test('fitting drops what does not fit from the end, and shortens rows and heroes first', () => {
  const s = agentScenarios().find((x) => x.name === 'many');
  const board = boardFor(s);
  const all = board.agents.map((a) => a.id);
  const fitted = fitBlocks([{ k: 'head', text: 'x' }, { k: 'rows', ids: all, show: 'bar' }], board, 'small');
  assert.equal(fitted.length, 2);
  assert.ok(fitted[1].ids.length < all.length);
  assert.ok(stack(fitted, board, 'small') <= SURFACES.small.h);
});

test('boards hold for any made-up arrangement of agents', () => {
  const phases = ['work', 'work', 'ask', 'new', 'fail', 'done', 'stop'];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const words = 'plan the trip fix tests draft talk sort photos compare desks write notes read papers tidy list book rooms'.split(' ');
  for (let run = 0; run < 300; run += 1) {
    const n = Math.floor(rand() * 12);
    const summaries = [];
    const asks = [];
    for (let i = 0; i < n; i += 1) {
      const ph = phases[Math.floor(rand() * phases.length)];
      const cid = `${String(run).padStart(4, '0')}${String(i).padStart(8, '0')}`;
      const title = Array.from({ length: 1 + Math.floor(rand() * 14) }, () => words[Math.floor(rand() * words.length)]).join(' ');
      const of = Math.floor(rand() * 30);
      summaries.push({
        id: cid, title, target: rand() > 0.3 ? `Folder ${i}/Doc ${i}.mrbl` : null,
        running: ph === 'work' || ph === 'ask', asking: ph === 'ask', activity: rand() > 0.2 ? title.toUpperCase() : null,
        lastStep: { turn: `${cid}-t1` }, glanceTurn: `${cid}-t1`, turnStartedAt: NOW - 60_000,
        glance: rand() > 0.4 ? { title, now: title, done: Math.floor(rand() * (of + 1)), of, rows: Array.from({ length: Math.floor(rand() * 6) }, (_, k) => ({ t: `${title} ${k}`, s: ['done', 'now', 'next'][k % 3] })) } : null,
        updatedAt: NOW - Math.floor(rand() * 200) * 60_000, lastFinishedAt: NOW - Math.floor(rand() * 100) * 60_000,
        lastOutcome: ph === 'fail' ? 'failed' : ph === 'stop' ? 'cancelled' : 'done', needsReview: ph === 'new' || ph === 'fail',
      });
      if (ph === 'ask' && rand() > 0.3) asks.push({ conversation: cid, request: rand() > 0.5 ? { tool: 'Bash' } : { input: { questions: [{ question: `${title}?` }] } } });
    }
    const board = boardFor({ summaries, asks });
    for (const surface of BOARD_SURFACES) {
      assert.ok(board[surface].length > 0, `run ${run} ${surface}`);
      assert.ok(stack(board[surface], board, surface) <= SURFACES[surface].h, `run ${run} ${surface} ${JSON.stringify(board[surface])}`);
    }
    const bytes = Buffer.byteLength(JSON.stringify({ aps: { 'content-state': { board: lockState(board) } } }));
    assert.ok(bytes <= 4096, `run ${run}: ${bytes} bytes`);
    assert.equal(planRules(board.agents).mode, board.mode);
  }
});

// MARK: - the drive's board

test('clock words and wall times read the way a day page writes them', () => {
  assert.deepEqual(clockOf('10am'), { h: 10, m: 0 });
  assert.deepEqual(clockOf('2:30pm'), { h: 14, m: 30 });
  assert.deepEqual(clockOf('12pm'), { h: 12, m: 0 });
  assert.deepEqual(clockOf('12am'), { h: 0, m: 0 });
  assert.deepEqual(clockOf('noon'), { h: 12, m: 0 });
  assert.equal(clockOf('later'), null);
  assert.equal(new Date(wallTime('2026-12-04', 15, 30, 'America/Los_Angeles')).toISOString(), '2026-12-04T23:30:00.000Z');
  assert.equal(new Date(wallTime('2026-07-04', 9, 0, 'America/Los_Angeles')).toISOString(), '2026-07-04T16:00:00.000Z', 'summer time');
  const hours = hoursOf(sampleDay(), 'America/Los_Angeles');
  assert.equal(hours.length, 6);
  assert.equal(hours.find((h) => h.t === 'Lab talk').at, Date.parse('2026-12-04T23:30:00Z') / 1000);
  assert.equal(hours.find((h) => h.t === 'Farmers market').day, 1);
  assert.deepEqual([5, 11, 18, 23, 3].map(partOf), ['morning', 'day', 'evening', 'night', 'night']);
});

test('the drive’s board follows the day: the sky in the morning, the next thing by day, what is left at night', () => {
  const agents = boardFor(agentScenarios().find((x) => x.name === 'ask-and-work'));
  const boards = Object.fromEntries(DRIVE_TIMES.map(({ name, at }) => {
    const facts = driveFacts({ day: sampleDay(), agents, projects: sampleProjects(), now: sanDiego(at) });
    return [name, composeDrive(facts, { now: sanDiego(at) })];
  }));
  const kinds = (b, s) => JSON.stringify(b[s]);
  assert.equal(boards.morning.part, 'morning');
  assert.match(kinds(boards.morning, 'large'), /"k":"sky"/);
  assert.match(boards.midday.head, /need/, 'an agent waiting outranks the calendar');
  assert.match(kinds(boards['before-talk'], 'small'), /Lab talk|need/);
  assert.match(kinds(boards['before-talk'], 'large'), /"t":"Lab talk"/);
  assert.doesNotMatch(kinds(boards['before-talk'], 'large'), /Stand-up/, 'what has passed is not next');
  assert.doesNotMatch(kinds(boards['before-talk'], 'large'), /Farmers market/, 'the rest of today is today’s');
  assert.match(boards.evening.head, /left today|done/);
  assert.match(boards.night.head, /Tomorrow/);
  // Sections keep their names, and a name never ends a surface.
  assert.ok(boards.night.large.some((b) => b.k === 'label'), 'the night’s large widget names its sections');
  for (const board of Object.values(boards)) assert.notEqual(board.large.at(-1).k, 'label');
  for (const [name, board] of Object.entries(boards)) {
    for (const surface of ['small', 'medium', 'large']) {
      assert.ok(board[surface].length > 0, `${name} ${surface}`);
    }
    assert.ok(board.until > board.at, `${name}: holds until later`);
  }
});

test('a drive design keeps the calendar’s times and the page’s rows, never its own', () => {
  const facts = driveFacts({ day: sampleDay(), projects: sampleProjects(), now: sanDiego(13 * 60) });
  const design = readDriveDesign(JSON.stringify({
    head: 'Lab talk at 3:30', sub: null,
    small: [{ k: 'next', t: 'Lab talk', at: 1 }, { k: 'todo', items: ['r1', 'made-up'] }],
    large: [{ k: 'next', t: 'A meeting nobody has' }, { k: 'sky' }, { k: 'proj', items: ['Kyoto trip', 'Nothing'] }, { k: 'weather' }],
  }));
  const board = composeDrive(facts, { now: sanDiego(13 * 60), design });
  assert.equal(board.by, 'model');
  assert.equal(board.small[0].at, Date.parse('2026-12-04T23:30:00Z') / 1000, 'the time is the calendar’s');
  assert.deepEqual(board.small[1]?.items?.map((i) => i.id) ?? [], ['r1']);
  assert.equal(board.large[0].t, 'Lunch with Ana', 'an event that is not on the calendar becomes the next one that is');
  assert.ok(!board.large.some((b) => b.k === 'weather'));
  assert.deepEqual(board.large.find((b) => b.k === 'proj').items.map((p) => p.t), ['Kyoto trip']);
});

test('the weather the page read at dawn is not "now" in the afternoon', () => {
  const day = { ...sampleDay(), brief: { ...sampleDay().brief, weather: { ...sampleDay().brief.weather, sky: 'clear-night', now: 51 } }, modified: sanDiego(6 * 60 + 30) };
  const dawn = driveFacts({ day, now: sanDiego(7 * 60) });
  assert.equal(dawn.sky.now, 51);
  const afternoon = driveFacts({ day, now: sanDiego(14 * 60) });
  assert.equal(afternoon.sky.now, null, 'hours later, the reading is not now');
  assert.equal(afternoon.sky.sky, 'clear', 'and the day is not a night sky');
  assert.equal(afternoon.sky.hi, 68);
});

test('a page from yesterday says so instead of passing for today', () => {
  const day = { ...sampleDay(), date: '2026-12-03' };
  const facts = driveFacts({ day, now: sanDiego(9 * 60) });
  assert.equal(facts.stale, true);
  assert.match(composeDrive(facts, { now: sanDiego(9 * 60) }).head, /isn’t made yet/);
});

// MARK: - the keeper and the push

test('the keeper composes from what the hub publishes, designs once per shape, and pushes the board', async () => {
  const s = agentScenarios().find((x) => x.name === 'focus-three');
  let clock = NOW;
  const designs = [];
  const pushes = [];
  const activities = {
    pushing: true,
    hasBoard: async () => pushes.some((p) => p.kind === 'start'),
    startBoard: async (state) => pushes.push({ kind: 'start', state }),
    updateBoard: async (state, { urgent }) => pushes.push({ kind: 'update', state, urgent }),
    endBoard: async (state) => pushes.push({ kind: 'end', state }),
  };
  const keeper = createGlanceKeeper({
    readAll: async () => s.summaries,
    design: async ({ prompt }) => {
      designs.push(prompt);
      const ids = [...prompt.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]);
      return JSON.stringify({ mode: 'focus', focus: ids[1], head: 'Sync tests are two thirds through', lock: [{ k: 'hero', id: ids[1], rows: 1 }, { k: 'chips', ids: [ids[0], ids[2]] }] });
    },
    skill: async () => 'skill',
    activities,
    now: () => clock,
    settleMs: 5,
    designGapMs: 0,
    routineMs: 0,
  });
  const first = await keeper.agents();
  assert.equal(first.by, 'rules');
  await new Promise((r) => setTimeout(r, 30));
  await keeper.settled();
  await new Promise((r) => setTimeout(r, 30));
  const designed = await keeper.agents();
  assert.equal(designs.length, 1);
  assert.equal(designed.by, 'model');
  assert.equal(designed.head, 'Sync tests are two thirds through');
  assert.equal(designed.lock[0].id, s.summaries[1].id);
  assert.ok(pushes.some((p) => p.kind === 'start'), 'work with nothing on the Lock Screen is started by push');

  // A moved bar is the same shape: no new design, and the board shows the new number.
  clock += 30_000;
  const moved = { ...s.summaries[1], glance: { ...s.summaries[1].glance, done: 50 }, updatedAt: clock };
  keeper.hear(moved);
  await new Promise((r) => setTimeout(r, 30));
  const again = await keeper.agents();
  assert.equal(designs.length, 1, 'no new design for a moved bar');
  assert.equal(again.agents.find((a) => a.id === moved.id).g.done, 50);
  assert.equal(again.by, 'model');

  // An agent finishing is a new shape: a new design is asked for.
  clock += 60_000;
  keeper.hear({ ...s.summaries[0], running: false, status: 'done', lastOutcome: 'done', needsReview: true, lastFinishedAt: clock, updatedAt: clock });
  await new Promise((r) => setTimeout(r, 40));
  await keeper.settled();
  assert.equal(designs.length, 2);
  keeper.stop();
});

test('the drive keeps board tokens, start tokens per phone, and starts the board by push', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glance-live-'));
  const sent = [];
  const apns = { live: async (activity, body, priority) => { sent.push({ activity, body, priority }); return { ok: true, env: activity.env }; } };
  const live = createLiveActivities({ dir, apns, now: () => NOW });
  const token = (n) => n.toString(16).padStart(64, '0');
  await live.register({ token: token(1), kind: 'start', device: 'phone-a' });
  await live.register({ token: token(2), kind: 'start', device: 'phone-a' });
  await live.register({ token: token(3), kind: 'start', device: 'phone-b' });
  assert.equal(await live.hasBoard(), false);
  await live.startBoard({ head: 'Two at work' }, { title: 'Agents at work' });
  assert.deepEqual(sent.map((s) => s.activity.token), [token(2), token(3)], 'one start token per phone');
  assert.equal(sent[0].body.aps.event, 'start');
  assert.equal(sent[0].body.aps['attributes-type'], 'AgentsBoardAttributes');
  assert.ok(sent[0].body.aps.alert.title);
  await live.register({ token: token(4), kind: 'board' });
  assert.equal(await live.hasBoard(), true);
  sent.length = 0;
  await live.updateBoard({ head: 'x' }, { urgent: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].priority, 10);
  assert.deepEqual(sent[0].body.aps['content-state'], { board: { head: 'x' } });
  await live.endBoard({ head: 'done' });
  assert.equal(await live.hasBoard(), false);
  const kept = JSON.parse(fs.readFileSync(path.join(dir, 'live-activities.json'), 'utf8')).activities;
  assert.equal(kept.filter((a) => a.kind === 'start').length, 2, 'start tokens outlast the board');
  assert.equal(startPayload({ state: {}, title: 't' }).aps.attributes.drive, 'Marble');
});

test('a drive with no agents answers a quiet board, not nothing', async () => {
  const keeper = createGlanceKeeper({ readAll: async () => null, now: () => NOW });
  const board = await keeper.agents();
  assert.equal(board.mode, 'quiet');
  assert.deepEqual(board.lock, [{ k: 'note', text: 'No agents at work' }]);
  keeper.stop();
});

test('what a design is about is who is listed and how each stands', () => {
  assert.equal(shapeOf([{ id: 'a', ph: 'work' }, { id: 'b', ph: 'ask' }]), 'a:work,b:ask');
});

// MARK: - end to end

test('a real ask and a real finished turn reach the boards a phone reads', async (t) => {
  const fsp = await import('node:fs/promises');
  const { createDrive } = await import('../server/app.js');
  const { loadConfig } = await import('../server/config.js');
  const { createFakeProvider } = await import('./fixtures/fake-provider.js');
  const quiet = { log() {}, info() {}, error() {} };
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-glance-'));
  const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-glance-work-'));
  const config = loadConfig({
    ...process.env,
    MARBLE_DRIVE_ROOT: root,
    MARBLE_DRIVE_AGENTS: '1',
    MARBLE_DRIVE_AGENT_NAMING: '0',
    MARBLE_DRIVE_AGENT_DRAWING: '0',
    MARBLE_DRIVE_GLANCE_DESIGN: '0',
    MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
    MARBLE_DRIVE_AGENT_WORKDIR: work,
    MARBLE_DRIVE_AGENT_KEYS: path.join(work, 'keys.local'),
  });
  const scripts = {
    edit: [{ call: 'read_document', args: { path: 'pond' } }, { say: 'Renamed it.' }],
    permission: [{ ask: { tool: 'Bash', input: { command: 'rm -rf build' } } }, { say: 'after' }],
  };
  const drive = await createDrive(config, { log: quiet, agentProviders: new Map([['fake', createFakeProvider({ scripts })]]) });
  t.after(() => drive.close());
  await drive.createDocument('pond', '<!doctype html><html><head><title>Pond</title></head><body data-marble-id="b"><h1 data-marble-id="h">Pond</h1></body></html>');
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const api = async (method, route, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  const until = async (check) => {
    for (let i = 0; i < 250; i += 1) {
      const value = await check();
      if (value) return value;
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error('timed out');
  };
  const say = async (prompt) => {
    const { body: c } = await api('POST', '/agent/conversations', { provider: 'fake' });
    await api('POST', `/agent/conversations/${c.id}/turns`, { prompt, context: { target: 'pond', viewing: 'pond', selection: [] } });
    return c.id;
  };

  const empty = (await api('GET', '/drive/glance/agents')).body;
  assert.equal(empty.kind, 'agents');
  assert.equal(empty.mode, 'quiet');

  const edited = await say('script:edit rename it');
  const finished = await until(async () => {
    const b = (await api('GET', '/drive/glance/agents?fresh=1')).body;
    return b.agents.find((a) => a.id === edited && (a.ph === 'new' || a.ph === 'done')) ? b : null;
  });
  assert.ok(['review', 'wrap'].includes(finished.mode));

  const asked = await say('script:permission clean up');
  const asking = await until(async () => {
    const b = (await api('GET', '/drive/glance/agents?fresh=1')).body;
    return b.n.ask ? b : null;
  });
  assert.equal(asking.mode, 'ask');
  assert.equal(asking.focus, asked);
  assert.equal(asking.agents[0].q, 'Allow Bash?');
  assert.equal(asking.lock[0].k, 'ask');
  assert.equal(asking.agents[0].p, 'pond');

  assert.equal((await api('POST', '/drive/push/live', { token: 'ab'.repeat(32), kind: 'board' })).status, 200);
  assert.equal((await api('POST', '/drive/push/live', { token: 'cd'.repeat(32), kind: 'start', device: 'phone' })).status, 200);
  assert.equal((await api('POST', '/drive/push/live', { token: 'cd'.repeat(32) })).status, 400, 'a conversation’s activity still needs its conversation');

  const sent = await api('POST', '/drive/glance/projects', { items: [{ t: 'Kyoto trip', state: 'moving', f: 0.8 }, { t: '' }] });
  assert.deepEqual(sent.body, { ok: true, items: 1 });
  const day = (await api('GET', '/drive/glance/drive')).body;
  assert.equal(day.kind, 'drive');
  assert.ok(day.small.length && day.medium.length && day.large.length);
  assert.equal(day.n.ask, 1, 'the day’s board knows an agent is waiting');
});
