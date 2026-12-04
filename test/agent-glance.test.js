import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { glanceOf, tidyGlance } from '../server/agent/glance.js';
import { contentState, createLiveActivities, createLiveTaps, livePayload, questionOf } from '../server/live-activities.js';

test('a drawing that marks its glance gives it, checked and cut to size', () => {
  const html = `<div class="pw"><h3>April 10</h3></div>
<script type="application/json" data-glance>{"title":"April 10","now":"Placing the tea house","done":5,"of":4,
"rows":[{"t":"Nishiki market","s":"done"},{"t":"Tea at Hakusasonso","s":"now"},{"t":"x","s":"weird"},"Plain row",{"t":""},{"t":"Fifth"}]}</script>`;
  const g = glanceOf(html);
  assert.equal(g.title, 'April 10');
  assert.equal(g.now, 'Placing the tea house');
  assert.equal(g.done, 4, 'never more done than there are');
  assert.equal(g.of, 4);
  assert.deepEqual(g.rows.map((r) => r.s), ['done', 'now', 'next', 'next']);
  assert.equal(g.rows[3].t, 'Plain row', 'a row may be a bare string; past four, rows are cut');
});

test('a drawing without a glance is read for what it plainly says', () => {
  const html = '<style>.pw-a{color:red}</style><div><h4>Chapter two</h4><p>3 of 5 passages placed</p><ul><li class="done">p. 41 &amp; more</li><li class="now">p. 47</li><li>p. 52</li></ul></div><script>for(let i=0;i<3;i++){}</script>';
  const g = glanceOf(html);
  assert.equal(g.title, 'Chapter two');
  assert.equal(g.done, 3);
  assert.equal(g.of, 5);
  assert.deepEqual(g.rows, [{ t: 'p. 41 & more', s: 'done' }, { t: 'p. 47', s: 'now' }, { t: 'p. 52', s: 'next' }]);
  assert.equal(glanceOf('<div></div>'), null);
  assert.equal(glanceOf(''), null);
  assert.equal(tidyGlance({ title: '   ' }), null);
});

test('a broken glance falls back to the drawing', () => {
  const g = glanceOf('<h2>Tests</h2><script type="application/json" data-glance>{nope</script>');
  assert.equal(g.title, 'Tests');
});

test('a Live Activity state carries the chat line, the turn start in seconds and the glance', () => {
  const s = contentState({ state: 'working', summary: { activity: 'Reading the page', turnStartedAt: 1_796_000_000_000, glance: { title: 'T' } }, turn: 'c1-t2' });
  assert.deepEqual(s, { state: 'working', now: 'Reading the page', startedAt: 1_796_000_000, glance: { title: 'T' }, turn: 'c1-t2' });
  const iso = contentState({ state: 'working', summary: { turnStartedAt: '2026-12-03T10:00:00.000Z' } });
  assert.equal(iso.startedAt, Date.parse('2026-12-03T10:00:00.000Z') / 1000);
  const p = livePayload({ event: 'end', state: s, at: 2_000_000, dismissAt: 3_000_000 });
  assert.deepEqual(p, { aps: { timestamp: 2000, event: 'end', 'content-state': s, 'dismissal-date': 3000 } });
  assert.equal(questionOf({ input: { questions: [{ question: 'Which aisle first?' }] } }), 'Which aisle first?');
  assert.equal(questionOf({ tool: 'mcp__marble__apply_ops' }), 'Allow apply ops?');
});

test('a registered activity hears its turn: routine news collapsed, asks and the end at once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
  const sent = [];
  const apns = { live: async (activity, body, priority) => { sent.push({ token: activity.token, body, priority }); return { ok: true, env: activity.env }; } };
  let clock = 1_000_000;
  const live = createLiveActivities({ dir, apns, now: () => clock });
  await assert.rejects(live.register({ token: 'nope', conversation: 'c1' }));
  await live.register({ token: 'ab'.repeat(32), conversation: 'c1', turn: 'c1-t1' });
  const taps = createLiveTaps({ live, now: () => clock, routineMs: 30 });
  taps.event('c1', { turn: 'c1-t1', type: 'progress.drawn', glance: { title: 'A' } }, { activity: 'one' });
  taps.event('c1', { turn: 'c1-t1', type: 'tool.call' }, { activity: 'two' });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(sent.length, 1, 'two pieces of news in a burst are one push');
  assert.equal(sent[0].priority, 5);
  assert.equal(sent[0].body.aps['content-state'].now, 'two');
  taps.ask('ask', { conversation: 'c1', turn: 'c1-t1', requestId: 'r', request: { input: { questions: [{ question: 'Left or right?' }] } } }, { activity: 'two' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sent[1].priority, 10);
  assert.equal(sent[1].body.aps['content-state'].state, 'asking');
  assert.equal(sent[1].body.aps['content-state'].question, 'Left or right?');
  taps.event('c1', { turn: 'c1-t1', type: 'turn.completed' }, { activity: 'Done' });
  await new Promise((r) => setTimeout(r, 20));
  const end = sent.at(-1).body.aps;
  assert.equal(end.event, 'end');
  assert.equal(end['content-state'].state, 'done');
  assert.ok(end['dismissal-date'] > end.timestamp);
  assert.equal(await live.watched('c1'), false, 'an ended activity is forgotten');
  // Without an APNs key nothing is attempted.
  const quiet = createLiveTaps({ live: createLiveActivities({ dir, apns: null }) });
  quiet.event('c1', { turn: 't', type: 'progress.drawn' }, {});
});
