import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { agentEntries, composeBoard, lockState, SURFACES } from '../server/glance-board.js';
import { createGlanceKeeper } from '../server/glance-keeper.js';
import { meterGlance, readWatchFiles, wantsMeters, watchEntries } from '../server/glance-watch.js';

const NOW = Date.parse('2026-12-18T17:30:00-08:00');
const S = Math.round(NOW / 1000);

const runs = (over = {}) => ({
  name: 'phase-runs',
  title: 'Phase search runs',
  short: 'Phase runs',
  place: 'Ai2/AstaUI/Building the Knowledge Base.mrbl',
  now: 'PC 5 · Pro 7 · Air 3 running',
  done: 212,
  of: 640,
  rows: [
    { t: 'PC: 5 of 5 running', s: 'now' },
    { t: 'astaui-pro: 7 of 7 running', s: 'now' },
    { t: 'astaui-air: 3 of 3 running', s: 'now' },
  ],
  since: S - 3600,
  at: S - 20,
  ...over,
});

const MAX_METER = {
  id: 'login:max',
  label: 'Claude',
  used: 42,
  windows: [
    { id: '5h', used: 42, resetsAt: '2026-12-19T03:00:00+00:00' },
    { id: 'week', used: 30, resetsAt: '2026-12-24T20:00:00+00:00' },
    { id: 'fable', used: 0, resetsAt: '2026-12-24T20:00:00+00:00' },
  ],
};

test('a watch is drawn as an agent at work: its line, its bar, its steps', () => {
  const [e] = watchEntries([runs()], { now: NOW });
  assert.equal(e.id, 'watch:phase-runs');
  assert.equal(e.ph, 'work');
  assert.equal(e.w, 1);
  assert.equal(e.s, 'Phase runs');
  assert.equal(e.p, 'AstaUI › Building the Knowledge Base');
  assert.equal(e.now, 'PC 5 · Pro 7 · Air 3 running');
  assert.deepEqual([e.g.done, e.g.of], [212, 640]);
  assert.equal(e.g.rows.length, 3);
  assert.equal(e.st, S - 3600);
});

test('a watch that went quiet says so, then leaves the board', () => {
  const [quiet] = watchEntries([runs({ at: S - 900 })], { now: NOW });
  assert.equal(quiet.ph, 'stop');
  assert.match(quiet.now, /^No word since /);
  assert.equal(quiet.st, undefined);
  assert.deepEqual(watchEntries([runs({ at: S - 3 * 3600 })], { now: NOW }), []);
  // A finished batch keeps its own state.
  const [done] = watchEntries([runs({ state: 'done', at: S - 900, now: '640 of 640 done' })], { now: NOW });
  assert.equal(done.ph, 'done');
  assert.equal(done.now, '640 of 640 done');
});

test('a meter watch shows the window nearest its limit, from the drive’s own reading', () => {
  const w = { name: 'claude-max', title: 'Claude Max', meter: 'login:max', at: S - 10 };
  assert.equal(wantsMeters([w]), true);
  assert.equal(wantsMeters([runs()]), false);
  const [e] = watchEntries([w], { now: NOW, meters: [MAX_METER] });
  assert.deepEqual([e.g.done, e.g.of], [42, 100]);
  assert.match(e.now, /^42% of the 5-hour window used · resets 7:00 PM$/);
  assert.deepEqual(e.g.rows.map((r) => r.t), ['5 hours: 42%', 'Week: 30%']);
  // No reading for that login: nothing to show rather than a made-up bar.
  assert.deepEqual(watchEntries([w], { now: NOW, meters: [] }), []);
  assert.equal(meterGlance({ windows: [] }), null);
});

test('watches sit among the agents by how pressing they are, and fit the Lock Screen', () => {
  const asking = { id: 'c1', title: 'Fix the queue', running: true, asking: true, updatedAt: NOW - 5000, turnStartedAt: NOW - 60_000 };
  const working = { id: 'c2', title: 'Label filed builds', running: true, updatedAt: NOW - 3000, turnStartedAt: NOW - 120_000 };
  const extra = watchEntries([runs(), { name: 'claude-max', title: 'Claude Max', meter: 'login:max', at: S - 10 }], { now: NOW, meters: [MAX_METER] });
  const entries = agentEntries([asking, working], [], { now: NOW, extra });
  assert.equal(entries[0].id, 'c1');
  assert.deepEqual(entries.map((e) => e.ph), ['ask', 'work', 'work', 'work']);
  const board = composeBoard(entries, { now: NOW });
  assert.equal(board.n.work, 3);
  const state = lockState(board);
  assert.ok(JSON.stringify(state).length < 4096);
  assert.ok(SURFACES.lock.h > 0);
  // Only the watches: the board is about them.
  const alone = composeBoard(agentEntries([], [], { now: NOW, extra }), { now: NOW });
  assert.ok(alone.agents.some((a) => a.id === 'watch:phase-runs'));
  assert.ok(JSON.stringify(alone.lock).includes('watch:phase-runs'));
});

test('watch files are read from their folder; a broken one is skipped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-'));
  fs.writeFileSync(path.join(dir, 'phase-runs.json'), JSON.stringify(runs()));
  fs.writeFileSync(path.join(dir, 'half.json'), '{"title": "Ha');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a watch');
  const files = await readWatchFiles(dir);
  assert.deepEqual(files.map((f) => f.name), ['phase-runs']);
  assert.deepEqual(await readWatchFiles(path.join(dir, 'missing')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the keeper puts the watches on the agents’ board', async () => {
  const keeper = createGlanceKeeper({
    readAll: async () => [],
    readWatches: async () => watchEntries([runs()], { now: NOW }),
    now: () => NOW,
    log: { error() {} },
  });
  const board = await keeper.agents({ fresh: true });
  assert.equal(board.agents[0].id, 'watch:phase-runs');
  assert.equal(board.n.work, 1);
  // A watch reader that fails leaves the agents' board as it was.
  const broken = createGlanceKeeper({ readAll: async () => [], readWatches: async () => { throw new Error('disk'); }, now: () => NOW, log: { error() {} } });
  const plain = await broken.agents({ fresh: true });
  assert.equal(plain.agents.length, 0);
  keeper.stop();
  broken.stop();
});
