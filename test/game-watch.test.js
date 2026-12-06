import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { attributesOf, assetsOf, createGameWatch, findGame, newsOf, playKind, stateOf, tidyPlay } from '../server/game-watch.js';
import { createLiveActivities, gameStartPayload, livePayload } from '../server/live-activities.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'game-watch', name), 'utf8'));
const MOMENTS = ['1-drive.json', '2-big-play.json', '3-touchdown.json', '4-extra-point.json'];

/** The fixtures in order, each read with the one before it, as the watcher reads them. */
function replay(names = MOMENTS) {
  let previous = null;
  let attributes = null;
  const out = [];
  for (const name of names) {
    const event = findGame(fixture(name), 'SF');
    attributes = attributesOf(event, 'SF');
    const state = stateOf(event, attributes, { previous, now: 1_796_589_000_000 });
    out.push({ name, state, news: newsOf(previous, state, attributes) });
    previous = state;
  }
  return { attributes, out };
}

test('a game reads into the attributes the app decodes', () => {
  const event = findGame(fixture('1-drive.json'), 'SF');
  const a = attributesOf(event, 'SF');
  assert.equal(a.event, '401873095');
  assert.deepEqual(a.away, { id: '25', abbr: 'SF', name: '49ers', color: 'aa0000', alt: 'b3995d' });
  assert.equal(a.home.abbr, 'NYG');
  assert.equal(a.follow, 'SF');
  assert.equal(a.tv, 'Fox');
  assert.equal(a.venue, 'MetLife Stadium');
  assert.ok(a.kickoff > 1_700_000_000 && a.kickoff < 2_000_000_000, 'kickoff in Unix seconds');
  assert.equal(findGame(fixture('1-drive.json'), 'KC'), null);
});

test('the ball, the line to gain and the drive are yards from the away goal line', () => {
  const { out } = replay(['1-drive.json']);
  const s = out[0].state;
  // Giants' ball on their own 36, driving toward the away (left) end zone.
  assert.equal(s.phase, 'in');
  assert.equal(s.poss, 'home');
  assert.equal(s.ball, 64);
  assert.equal(s.down, '2nd & 3');
  assert.equal(s.first, 61);
  assert.equal(s.spot, 'NYG 36');
  assert.equal(s.detail, 'Q4 11:15');
  assert.equal(s.away.score, 26);
  assert.equal(s.home.to, 3);
  assert.ok(s.win > 0.5 && s.win < 1);
});

test('goal to go reads "& Goal", and a long gain is a big play with its yards', () => {
  const { out } = replay(['1-drive.json', '2-big-play.json']);
  const s = out[1].state;
  assert.equal(s.down, '1st & Goal');
  assert.equal(s.ball, 3);
  assert.equal(s.red, true);
  assert.equal(s.play.kind, 'big');
  assert.equal(s.play.yds, 57);
  assert.equal(s.play.side, 'home');
  assert.equal(s.play.who[0].n, 'D. Mooney');
  assert.equal(s.play.text, 'J.McCarthy pass deep left to D.Mooney to SF 3 for 57 yards.');
});

test('a touchdown alerts; the try after it moves the score without a second alert', () => {
  const { out } = replay();
  const td = out[2];
  assert.equal(td.state.play.kind, 'td');
  assert.equal(td.news.title, 'Touchdown Giants');
  assert.equal(td.news.alert, true);
  assert.equal(td.news.urgent, true);
  const xp = out[3];
  assert.equal(xp.state.home.score, td.state.home.score + 1);
  assert.match(xp.state.play.text, /TOUCHDOWN\. Extra point good\.$/);
  assert.equal(xp.state.play.id, td.state.play.id);
  assert.equal(xp.news.urgent, true);
  assert.equal(xp.news.alert, false);
  // A routine play wakes nobody.
  assert.equal(out[1].news, null);
});

test('the final names the winner and alerts', () => {
  const sb = fixture('4-extra-point.json');
  const event = findGame(sb, 'SF');
  const a = attributesOf(event, 'SF');
  const before = stateOf(event, a);
  event.status = { ...event.status, period: 4, type: { ...event.status.type, state: 'post', completed: true, detail: 'Final', shortDetail: 'Final' } };
  const after = stateOf(event, a, { previous: before });
  assert.equal(after.phase, 'post');
  assert.equal(after.detail, 'Final');
  assert.equal(after.play.text, '49ers win 26–23');
  assert.equal(after.play.side, 'away');
  assert.equal(after.ball, undefined);
  const news = newsOf(before, after, a);
  assert.equal(news.alert, true);
  assert.equal(news.body, 'Final: SF 26, NYG 23');
});

test('every state fits a Live Activity push, start included', () => {
  const { attributes, out } = replay();
  for (const { state } of out) {
    const update = JSON.stringify(livePayload({ state, alert: { title: 'Touchdown Giants', body: state.play?.text ?? '' } }));
    const start = JSON.stringify(gameStartPayload({ attributes, state, title: '49ers at Giants', body: state.detail }));
    assert.ok(Buffer.byteLength(update) < 4096, `update ${Buffer.byteLength(update)} bytes`);
    assert.ok(Buffer.byteLength(start) < 4096, `start ${Buffer.byteLength(start)} bytes`);
  }
});

test('play text loses the formation, the tacklers, the snapper and the holder', () => {
  assert.equal(tidyPlay('(Shotgun) B.Purdy pass short right to G.Kittle to NYG 15 for 12 yards (A.Phillips; A.Reese).'), 'B.Purdy pass short right to G.Kittle to NYG 15 for 12 yards.');
  assert.equal(tidyPlay('(No Huddle, Shotgun) B.Purdy pass deep left to K.Allen to NYG 25 for 26 yards (A.Phillips).'), 'B.Purdy pass deep left to K.Allen to NYG 25 for 26 yards.');
  assert.equal(tidyPlay('E.Pineiro 21 yard field goal is GOOD, Center-J.Weeks, Holder-C.Waitman.'), 'E.Pineiro 21 yard field goal is GOOD.');
  assert.equal(tidyPlay('A.Stinnie reported in as eligible.  J.Winston up the middle for 1 yard, TOUCHDOWN. D.Zvada extra point is GOOD, Center-B.Mann, Holder-J.Stout.'), 'J.Winston up the middle for 1 yard, TOUCHDOWN. D.Zvada extra point is GOOD.');
  assert.equal(tidyPlay('(Shotgun) J.McCarthy pass short middle to I.Likely to NYG 48 for 16 yards (R.Green) [D.Buckner].PENALTY on NYG-D.Mooney, Offensive Pass Interference, 10 yards.').startsWith('J.McCarthy pass short middle to I.Likely to NYG 48 for 16 yards. PENALTY on NYG-D.Mooney'), true);
});

test('a play\'s kind', () => {
  assert.equal(playKind({ type: { text: 'Passing Touchdown' }, text: '' }), 'td');
  assert.equal(playKind({ type: { text: 'Field Goal Good' }, text: '' }), 'fg');
  assert.equal(playKind({ type: { text: 'Interception Return' }, text: '' }), 'int');
  assert.equal(playKind({ type: { text: 'Fumble Recovery (Opponent)' }, text: '' }), 'fumble');
  assert.equal(playKind({ type: { text: 'Sack' }, text: '' }), 'sack');
  assert.equal(playKind({ type: { text: 'Rush' }, text: '', statYardage: 39 }), 'big');
  assert.equal(playKind({ type: { text: 'Kickoff' }, text: '', statYardage: 34 }), '');
  assert.equal(playKind({ type: { text: 'Rush' }, text: '', statYardage: 4 }), '');
});

test('assets: dark logos and the rostered players\' faces, not the injured list', () => {
  const event = findGame(fixture('1-drive.json'), 'SF');
  const a = attributesOf(event, 'SF');
  const assets = assetsOf(a, [fixture('roster-sf.json')]);
  assert.match(assets.logos.SF, /500-dark\/sf\.png/);
  assert.match(assets.logos.NYG, /500-dark\/nyg\.png/);
  const roster = fixture('roster-sf.json');
  const injured = roster.athletes.find((g) => g.position === 'injuredReserveOrOut').items.map((x) => x.id);
  const active = roster.athletes.filter((g) => g.position !== 'injuredReserveOrOut').flatMap((g) => g.items.map((x) => x.id));
  for (const id of active) assert.match(assets.people[id], /combiner\/i\?img=\/i\/headshots\/nfl\/players\/full\/\d+\.png&w=132&h=96&scale=crop/);
  for (const id of injured) assert.equal(assets.people[id], undefined);
});

/** An APNs stand-in that records what it was asked to send. */
function fakeApns() {
  const sent = [];
  return {
    sent,
    async live(activity, body, priority) {
      sent.push({ token: activity.token, body, priority });
      return { ok: true, gone: false, env: activity.env };
    },
  };
}

test('game tokens: one start token per phone, an activity\'s token names its game', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'game-live-'));
  const apns = fakeApns();
  const live = createLiveActivities({ dir, apns, log: { error() {} } });
  await assert.rejects(() => live.register({ token: 'a'.repeat(64), kind: 'game' }), /names its game/);
  await live.register({ token: 'b'.repeat(64), kind: 'game-start', device: 'phone' });
  await live.register({ token: 'c'.repeat(64), kind: 'game-start', device: 'phone' });
  await live.register({ token: 'd'.repeat(64), kind: 'start', device: 'phone' });
  await live.register({ token: 'e'.repeat(64), kind: 'game', event: '401873095' });
  await live.register({ token: 'f'.repeat(64), kind: 'game', event: 'other' });
  assert.equal(await live.hasGame('401873095'), true);
  assert.equal(await live.hasGame('nope'), false);

  const { attributes, out } = replay();
  await live.startGame(attributes, out[0].state, { title: '49ers at Giants' });
  assert.deepEqual(apns.sent.map((x) => x.token), ['c'.repeat(64)], 'only the newest game start token');
  assert.equal(apns.sent[0].body.aps['attributes-type'], 'GameActivityAttributes');

  apns.sent.length = 0;
  await live.updateGame('401873095', out[2].state, { urgent: true, alert: out[2].news });
  assert.equal(apns.sent.length, 1);
  assert.equal(apns.sent[0].token, 'e'.repeat(64));
  assert.equal(apns.sent[0].priority, 10);
  assert.equal(apns.sent[0].body.aps.alert.title, 'Touchdown Giants');
  assert.equal(apns.sent[0].body.aps.alert.sound, 'default');

  apns.sent.length = 0;
  await live.updateGame('401873095', out[1].state);
  assert.equal(apns.sent[0].priority, 5);
  assert.equal(apns.sent[0].body.aps.alert, undefined);

  apns.sent.length = 0;
  await live.endGame('401873095', out[3].state);
  assert.equal(apns.sent[0].body.aps.event, 'end');
  assert.equal(await live.hasGame('401873095'), false);
  assert.equal(await live.hasGame('other'), true);
});

test('the watcher follows a team, starts its game once, and pushes each change', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'game-watch-'));
  const calls = [];
  const live = {
    pushing: true,
    games: new Set(),
    async hasGame(event) { return this.games.has(event); },
    async startGame(attributes, state) { calls.push(['start', attributes.event, state.detail]); },
    async updateGame(event, state, opts) { calls.push(['update', event, state.detail, opts.urgent, opts.alert?.title ?? null]); },
    async endGame(event, state) { calls.push(['end', event, state.detail]); },
  };
  let board = fixture('1-drive.json');
  const fetchJson = async (url) => {
    if (url.endsWith('/scoreboard')) return structuredClone(board);
    if (url.includes('/roster')) return fixture('roster-sf.json');
    throw new Error(`unexpected ${url}`);
  };
  const now = () => 1_796_589_000_000;
  const watch = createGameWatch({ dir, live, fetchJson, now, log: { error() {} } });

  // Following nobody, it reads nothing.
  assert.equal((await watch.answer()).game, null);
  await assert.rejects(() => watch.setFollow('XYZ'), /not an NFL team/);

  await watch.setFollow('sf');
  await watch.tick();
  const answer = await watch.answer();
  assert.equal(answer.follow, 'SF');
  assert.equal(answer.teams.length, 32);
  assert.equal(answer.game.live, true);
  assert.equal(answer.game.state.ball, 64);
  assert.ok(Object.keys(answer.game.assets.people).length > 0);
  assert.deepEqual(calls, [['start', '401873095', 'Q4 11:15']]);
  const saved = JSON.parse(await fsp.readFile(path.join(dir, 'games.json'), 'utf8'));
  assert.equal(saved.follow, 'SF');
  assert.ok(saved.started['401873095']);

  // The phone's activity gave its token: the next plays are updates, never a second start.
  live.games.add('401873095');
  calls.length = 0;
  board = fixture('2-big-play.json');
  await watch.tick();
  board = fixture('3-touchdown.json');
  await watch.tick();
  await watch.tick(); // nothing changed: nothing sent
  board = fixture('4-extra-point.json');
  await watch.tick();
  assert.deepEqual(calls, [
    ['update', '401873095', 'Q4 9:40', false, null],
    ['update', '401873095', 'Q4 8:09', true, 'Touchdown Giants'],
    ['update', '401873095', 'Q4 8:09', true, null],
  ]);

  // The final ends it.
  calls.length = 0;
  board = fixture('4-extra-point.json');
  const ev = board.events[0];
  ev.status = { ...ev.status, type: { ...ev.status.type, state: 'post', completed: true, detail: 'Final', shortDetail: 'Final' } };
  await watch.tick();
  assert.deepEqual(calls, [['end', '401873095', 'Final']]);

  // A restart remembers the team and that this game was started.
  const again = createGameWatch({ dir, live: { ...live, pushing: false }, fetchJson, now, log: { error() {} } });
  assert.equal(await again.follow(), 'SF');
  await again.setFollow(null);
  assert.equal((await again.answer()).game, null);
});

test('the drive answers the phone: its team, the teams it can follow, and game tokens', async (t) => {
  const { createDrive } = await import('../server/app.js');
  const { loadConfig } = await import('../server/config.js');
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-game-'));
  const config = loadConfig({ ...process.env, MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_AGENTS: '0' });
  const drive = await createDrive(config, { log: { log() {}, info() {}, error() {} } });
  t.after(() => drive.close());
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const api = async (method, route, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  const first = await api('GET', '/drive/glance/game');
  assert.equal(first.status, 200);
  assert.equal(first.body.follow, null);
  assert.equal(first.body.game, null);
  assert.equal(first.body.teams.length, 32);
  assert.equal(first.body.pushing, false);
  assert.equal((await api('POST', '/drive/glance/game', { follow: 'XYZ' })).status, 400);
  assert.deepEqual((await api('POST', '/drive/glance/game', { follow: null })).body, { follow: null });
  assert.equal((await api('POST', '/drive/push/live', { token: 'a'.repeat(64), kind: 'game' })).status, 400);
  assert.equal((await api('POST', '/drive/push/live', { token: 'a'.repeat(64), kind: 'game', event: '401873095' })).status, 200);
  assert.equal((await api('POST', '/drive/push/live', { token: 'b'.repeat(64), kind: 'game-start', device: 'phone' })).status, 200);
});
