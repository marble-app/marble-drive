// Which live streams a sprite keeps open. A stream counts as activity, so a
// tab left open and forgotten would keep a sprite awake forever: a stream is
// closed once its tab has gone 15 minutes without being used, and a forgotten
// tab's reconnect is answered 204, which tells EventSource to stop trying.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { createStreams } from '../server/streams.js';

const MIN = 60_000;
function setup() {
  const clock = { t: 1_000_000 };
  const said = [];
  const streams = createStreams({ unusedMs: 15 * MIN, now: () => clock.t, schedule: null, log: { log: (line) => said.push(line) } });
  // `socket`: carried over the tab's socket (server/socket.js), whose
  // requests know their tab.
  const open = (query = '', headers = {}, { path = '/events', socket = null } = {}) => {
    const url = new URL(`http://x${path}?${query}`);
    const req = socket ? { headers, marbleTab: () => socket } : { headers };
    const res = Object.assign(new EventEmitter(), {
      written: '',
      ended: false,
      write(s) { this.written += s; return true; },
      end() { this.ended = true; this.emit('close'); },
    });
    const admitted = streams.admit(req, url);
    if (admitted) streams.track(req, res, url);
    return { admitted, res };
  };
  return { clock, streams, open, said };
}

test('a used tab keeps its stream; a tab unused for 15 minutes loses it', () => {
  const { clock, streams, open } = setup();
  const used = open('tab=aaa');
  const forgotten = open('tab=bbb');
  assert.equal(used.admitted, true);
  assert.equal(streams.count, 2);
  clock.t += 10 * MIN;
  streams.alive('aaa');
  clock.t += 6 * MIN;
  streams.sweep();
  assert.equal(used.res.ended, false);
  assert.equal(forgotten.res.ended, true);
  assert.equal(streams.count, 1);
});

test('a forgotten tab reconnecting is told to stop; once used again it may open', () => {
  const { clock, streams, open } = setup();
  open('tab=bbb');
  clock.t += 16 * MIN;
  streams.sweep();
  assert.equal(open('tab=bbb').admitted, false, 'the automatic reconnect gets 204');
  streams.alive('bbb');
  assert.equal(open('tab=bbb').admitted, true, 'the tab woke, said so, and reopened');
});

test('a stream with no tab counts as unused: closed after 15 minutes, and its reconnect stopped', () => {
  const { clock, streams, open } = setup();
  const old = open('');
  assert.equal(old.admitted, true, 'a page from before tabs had ids still gets its stream');
  clock.t += 14 * MIN;
  streams.sweep();
  assert.equal(old.res.ended, false);
  clock.t += 1 * MIN;
  streams.sweep();
  assert.equal(old.res.ended, true);
  const marker = /^id: (.+)$/m.exec(old.res.written)?.[1];
  assert.ok(marker, 'the last frame gives EventSource an id to come back with');
  assert.equal(open('', { 'last-event-id': marker }).admitted, false);
});

test('a stream that closes itself is no longer counted', () => {
  const { streams, open } = setup();
  const s = open('tab=ccc');
  s.res.emit('close');
  assert.equal(streams.count, 0);
});

test('a tab holds three copies of a stream at most: the oldest past that is closed, and stays closed', () => {
  const { streams, open, said } = setup();
  const copies = [];
  for (let i = 0; i < 6; i += 1) copies.push(open(`app=Agents&client=c1&since=${i}&tab=ddd`));
  assert.deepEqual(copies.map((c) => c.res.ended), [true, true, true, false, false, false], 'the newest three stay');
  assert.equal(streams.count, 3);
  const marker = /^id: (.+)$/m.exec(copies[0].res.written)?.[1];
  assert.ok(marker, 'a closed copy is given an id to come back with');
  assert.equal(open('app=Agents&client=c1&since=0&tab=ddd', { 'last-event-id': marker }).admitted, false, 'and its reconnect gets 204');
  assert.equal(said.length, 1, 'said once in the log');
  assert.match(said[0], /tab ddd opened 4 copies of \/events\?app=Agents&client=c1/);
});

test('copies are counted per tab and per stream; resuming elsewhere is the same stream', () => {
  const { streams, open } = setup();
  for (let i = 0; i < 3; i += 1) open(`drive=1&client=c1&tab=eee`);
  for (let i = 0; i < 3; i += 1) open(`all=1&tab=eee`, {}, { path: '/agent/events' });
  for (let i = 0; i < 3; i += 1) open(`conversation=x&after=${i}&tab=eee`, {}, { path: '/agent/events' });
  for (let i = 0; i < 3; i += 1) open(`drive=1&client=c1&tab=fff`);
  assert.equal(streams.count, 12, 'three of each, in each tab, all kept');
  assert.equal(streams.mostInOneTab, 9);
  open(`conversation=x&after=9&tab=eee`, {}, { path: '/agent/events' });
  assert.equal(streams.count, 12, 'a fourth with another resume point is still a fourth copy');
});

test('streams over the tab\'s socket take no room in the browser and are not counted as copies', () => {
  const { streams, open } = setup();
  const carried = [];
  for (let i = 0; i < 5; i += 1) carried.push(open('drive=1&client=c1&tab=ggg', {}, { socket: 'ggg' }));
  assert.equal(carried.some((c) => c.res.ended), false);
  assert.equal(streams.mostInOneTab, 0);
});

// The tabs the host has heard from (GET /tabs): a tab says which page code it
// runs and where it is at each ping, so one left open across a release shows
// as stale until it reloads itself (runtime/tab-rest.js).

test('a tab is listed with its page, load time, code and streams; one on other code is stale', () => {
  const { clock, streams, open } = setup();
  // An id ends with its page's load time in base 36, as tab-rest.js makes it.
  const loaded = Date.UTC(2026, 11, 8, 21, 21);
  const tab = `d2lvwoea${loaded.toString(36)}`;
  streams.alive(tab, { release: 'r1', page: '/a/Acme%2FOrchard%2FOrchard%20Spring%20Paper' });
  open(`app=Acme%2FOrchard%2FOrchard+Spring+Paper&tab=${tab}`);
  open(`drive=1&tab=${tab}`);
  clock.t += 1000;
  streams.alive('zzz', { release: 'r2', page: '/a/Agents' });

  const [first, second] = streams.tabs('r2');
  assert.equal(first.tab, 'zzz');
  assert.equal(first.stale, false);
  assert.equal(first.streams, 0, 'a tab that opened nothing holds nothing');
  assert.equal(first.page, 'Agents');
  assert.equal(first.loaded, null, 'an id without a time has no load time');

  assert.equal(second.tab, tab);
  assert.equal(second.page, 'Acme/Orchard/Orchard Spring Paper');
  assert.equal(second.loaded, new Date(loaded).toISOString());
  assert.equal(second.release, 'r1');
  assert.equal(second.stale, true);
  assert.equal(second.streams, 2);
  assert.equal(second.opened, 2);
  assert.deepEqual(streams.tabCounts('r2'), { known: 2, open: 1, stale: 1 });
  assert.deepEqual(streams.tabCounts('r1'), { known: 2, open: 1, stale: 1 }, 'zzz runs r2, not r1');

  // A tab that never said which code it runs is not called stale.
  streams.alive('quiet');
  assert.equal(streams.tabs('r2').find((t) => t.tab === 'quiet').stale, false);
});

test('a leaking tab shows the copies it was made to close, and its page from its streams', () => {
  const { streams, open } = setup();
  for (let i = 0; i < 5; i += 1) open('app=Notes&since=1&tab=leaky');
  const [leaky] = streams.tabs('r');
  assert.equal(leaky.page, 'Notes', 'a tab that never pinged is placed by what it opened');
  assert.equal(leaky.opened, 5);
  assert.equal(leaky.closed, 2);
  assert.equal(leaky.streams, 3);
});

test('a tab not heard from in a day is dropped from the list', () => {
  const { clock, streams } = setup();
  streams.alive('old', { release: 'r' });
  clock.t += 23 * 60 * MIN;
  streams.sweep();
  assert.equal(streams.tabs().length, 1);
  clock.t += 2 * 60 * MIN;
  streams.sweep();
  assert.equal(streams.tabs().length, 0);
});
