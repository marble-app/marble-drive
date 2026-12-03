// What the drive tells the owner's phone: the notices list, the phones that
// hear it, Apple's push, the taps that turn agent events into notices, the
// day's page read for the app's Today, and the routes the app calls.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const { createNotices, clip, plainReply } = await import('../server/notices.js');
const { createNoticeTaps } = await import('../server/notice-taps.js');
const { createApns, apnsToken, apnsPayload, apnsRetraction } = await import('../server/apns.js');
const { readDay, dayLine, attrsOf, textOf } = await import('../server/day.js');
const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

const quiet = { log() {}, info() {}, error() {} };
const tmp = (name) => fsp.mkdtemp(path.join(os.tmpdir(), `marble-${name}-`));
const TOKEN = 'ab'.repeat(32);

// ------------------------------------------------------------------ a day page

const DAY = `<!doctype html><html data-marble><head>
<meta name="day:date" content="2026-12-03">
<meta name="day:title" content="Two drafts before lunch">
<meta name="day:palette" content="Moss &amp; Buff">
<style id="nl-palette">
:root{--bg:#f4f3e7;--panel:#fbfbf2;--ink:#31332a;--muted:#71746a;--accent:#657439;--accent-soft:#e8ecda;--c1:#6b7a3a}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#181913;--ink:#e7e6da;--accent:#93a25e}}
</style>
</head><body>
<div class="fx-top" data-marble-id="t0">
<header class="masthead np" data-marble-id="m0">
<span class="date" data-marble-id="m1">Thursday 3 December</span><span class="np-no" data-marble-id="m2">No. 82</span>
<span class="np-ear" data-marble-id="m3">San Diego · sun, 70° by noon</span>
<h1 class="fx-title" data-marble-id="m4">Two drafts before lunch</h1>
<span class="greet" data-marble-id="m5" data-marble-editable>Good morning.</span>
</header>
<section class="comp bare" data-comp="focus" id="c-focus" data-marble-id="f0">
<ol class="list" data-marble-id="f1">
  <li class="row focus" data-marble-id="r1" data-key="send-update" data-marble-removable>
    <button class="chk" data-marble-transient data-act="done"></button>
    <div class="body"><div class="title" data-marble-editable>Send the team &amp; Ana your update</div>
    <div data-marble-id="w1" class="why" data-marble-editable>The test gives it news.</div>
    <div class="meta"><span class="ic-wrap" data-tip="Notion" data-marble-id="i1"><svg class="ic"><use href="#ic-notion"/></svg></span></div></div>
  </li>
  <li class="row focus" data-marble-id="r2" data-key="call" data-marble-removable data-done>
    <div class="body"><div class="title">Call the clinic</div></div>
  </li>
</ol></section>
<section class="comp fx-days" data-comp="today" id="c-today" data-marble-id="h0">
  <div class="fx-day" data-marble-id="h1"><p class="fx-k" data-marble-id="h2">Today</p><ol class="fx-hours" data-marble-id="h3"><li data-marble-id="h4"><span class="fx-t" data-marble-id="h5">1pm</span><span class="fx-w" data-marble-id="h6">Defense</span></li></ol></div>
</section>
<section class="comp tint" data-comp="push" id="c-push" data-marble-id="p0"><h3 class="push-h" data-marble-id="p1">The update, drafted</h3><p class="push-b" data-marble-id="p2">Week 10 went well.</p></section>
<nav class="comp fx-below" data-comp="rest" id="c-rest" data-marble-id="n0"><ul data-marble-id="n1"><li data-marble-id="n2">3 to-dos</li><li data-marble-id="n3">the weather</li></ul></nav>
</div>
<ol class="list" data-marble-id="d0"><li class="row todo" data-marble-id="r3" data-key="book"><div class="body"><div class="title">Book the flight</div></div></li></ol>
</body></html>`;

test('a day page reads as its title, rows, hours, draft and colours', () => {
  const day = readDay(DAY, { path: 'Days/today' });
  assert.equal(day.date, '2026-12-03');
  assert.equal(day.title, 'Two drafts before lunch');
  assert.equal(day.ear, 'San Diego · sun, 70° by noon');
  assert.equal(day.edition, 'No. 82');
  assert.deepEqual(day.focus.map((r) => [r.id, r.title, r.done]), [['r1', 'Send the team & Ana your update', false], ['r2', 'Call the clinic', true]]);
  assert.equal(day.focus[0].why, 'The test gives it news.');
  assert.equal(day.focus[0].source, 'Notion');
  assert.deepEqual(day.todos.map((r) => r.id), ['r3']);
  assert.deepEqual(day.hours, [{ day: 'Today', items: [{ time: '1pm', what: 'Defense' }] }]);
  assert.deepEqual(day.push, { title: 'The update, drafted', body: 'Week 10 went well.' });
  assert.deepEqual(day.rest, ['3 to-dos', 'the weather']);
  assert.equal(day.palette.name, 'Moss & Buff');
  assert.equal(day.palette.light.accent, '#657439');
  assert.equal(day.palette.light.accentSoft, '#e8ecda');
  assert.equal(day.palette.dark.bg, '#181913');
  assert.equal(day.brief, null);
  assert.deepEqual(dayLine(day), { title: 'Two drafts before lunch', body: 'Send the team & Ana your update' });
});

test('a page that is not a day reads as nothing; a brief rides along', () => {
  assert.equal(readDay('<html><body><p>hi</p></body></html>'), null);
  const brief = JSON.stringify({ front: [{ head: 'A "quoted" head' }] }).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const day = readDay(DAY.replace('</head>', `<meta name="day:brief" content="${brief}"></head>`));
  assert.equal(day.brief.front[0].head, 'A "quoted" head');
  assert.equal(readDay(DAY.replace('</head>', '<meta name="day:brief" content="{nope"></head>')).brief, null);
  // How the day was last read on a phone rides along, page unless it says story.
  assert.equal(readDay(DAY).read ?? 'page', 'page');
  assert.equal(readDay(DAY.replace('<body>', '<body><main class="page" data-marble-id="nl-root" data-read="story"></main>')).read, 'story');
});

test('attributes and text are read the way a browser would', () => {
  const a = attrsOf('<li class="row focus" data-done data-key=\'k&amp;1\' data-x=y>');
  assert.equal(a.get('class'), 'row focus');
  assert.equal(a.get('data-done'), '');
  assert.equal(a.get('data-key'), 'k&1');
  assert.equal(a.get('data-x'), 'y');
  assert.equal(textOf('<b>Dev&rsquo;s</b>\n <i>talk</i><svg><text>x</text></svg>'), 'Dev’s talk');
});

// ------------------------------------------------------------------ notices

test('clip and plainReply keep a notification short and plain', () => {
  assert.equal(clip('short'), 'short');
  assert.ok(clip('word '.repeat(100), 40).length <= 40);
  assert.ok(clip('word '.repeat(100), 40).endsWith('…'));
  assert.equal(plainReply('## Done\n\nI **changed** the `focus` rows, see [the page](https://x).\n\n```js\ncode\n```'), 'Done I changed the focus rows, see the page.');
});

test('notices are kept, deduped by key, announced, and read back by time', async () => {
  const dir = await tmp('notices');
  const heard = [];
  let t = 1000;
  const notices = createNotices({ dir, announce: (event, n) => heard.push(n), log: quiet, now: () => t });
  const a = await notices.add({ kind: 'reply', title: 'Chat', body: 'Answered', route: { conversation: 'c1' }, key: 'turn:1' });
  assert.match(a.id, /^[0-9a-f-]{36}$/);
  assert.equal(await notices.add({ kind: 'reply', title: 'Chat again', key: 'turn:1' }), null);
  assert.equal(await notices.add({ kind: 'nonsense', title: 'x' }), null);
  t = 2000;
  await notices.add({ kind: 'today', title: 'Your day is ready' });
  assert.deepEqual(heard.map((n) => n.title), ['Chat', 'Your day is ready']);
  assert.deepEqual((await notices.list({ since: 1500 })).map((n) => n.kind), ['today']);
  await notices.settled();
  const again = createNotices({ dir, log: quiet });
  assert.equal((await again.list()).length, 2);
});

test('a phone hears only the kinds it asked for, and a dead token is forgotten', async () => {
  const dir = await tmp('push');
  const sent = [];
  const apns = {
    async send(device, notice) {
      sent.push([device.name, notice.kind]);
      if (device.name === 'old') return { ok: false, gone: true, env: 'production' };
      return { ok: true, gone: false, env: 'sandbox' };
    },
  };
  const notices = createNotices({ dir, apns, log: quiet });
  assert.equal(notices.pushing, true);
  await assert.rejects(notices.register({ token: 'not hex!' }));
  await notices.register({ token: TOKEN, name: 'phone', kinds: { reply: false } });
  await notices.register({ token: 'cd'.repeat(32), name: 'old' });
  await notices.add({ kind: 'reply', title: 'Chat' });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent, [['old', 'reply']]);
  await notices.settled();
  assert.deepEqual((await notices.devices()).map((d) => d.name), ['phone']);
  await notices.add({ kind: 'ask', title: 'Needs you' });
  await new Promise((r) => setTimeout(r, 20));
  await notices.settled();
  const [phone] = await notices.devices();
  assert.equal(phone.env, 'sandbox', 'the server that took it is remembered');
  assert.equal(phone.kinds.reply, false);
  assert.equal(phone.kinds.today, true);
  assert.equal(await notices.unregister(TOKEN), true);
  assert.deepEqual(await notices.devices(), []);
});

// ------------------------------------------------------------------ taps

function tapsWith(day = null) {
  const made = [];
  const notices = { add: async (n) => { made.push(n); return n; } };
  const taps = createNoticeTaps({ notices, readDay: async () => day, log: quiet });
  const settle = () => new Promise((r) => setTimeout(r, 10));
  return { made, taps, settle };
}

test('a turn ending is a reply with the last thing it said', async () => {
  const { made, taps, settle } = tapsWith();
  const summary = { title: 'Fix the chart', target: 'Work/Charts' };
  taps.event('c1', { turn: 't1', type: 'user', text: 'fix it' }, summary);
  taps.event('c1', { turn: 't1', type: 'text', text: 'Looking at it.' }, summary);
  taps.event('c1', { turn: 't1', type: 'text', text: 'I **fixed** the axis.' }, summary);
  taps.event('c1', { turn: 't1', type: 'turn.completed', applied: 2 }, summary);
  await settle();
  assert.equal(made.length, 1);
  assert.equal(made[0].kind, 'reply');
  assert.equal(made[0].title, 'Fix the chart');
  assert.equal(made[0].subtitle, 'Charts');
  assert.equal(made[0].body, 'I fixed the axis.');
  assert.deepEqual(made[0].route, { conversation: 'c1' });
});

test('stopped turns and agent-to-agent turns tell nobody; failures say why', async () => {
  const { made, taps, settle } = tapsWith();
  taps.event('c1', { turn: 't1', type: 'turn.cancelled' }, { title: 'A' });
  taps.event('c2', { turn: 't2', type: 'user', from: { conversation: 'c9' } }, { title: 'B' });
  taps.event('c2', { turn: 't2', type: 'turn.completed' }, { title: 'B' });
  taps.event('c3', { turn: 't3', type: 'turn.failed', error: 'usage limit' }, { title: 'C' });
  await settle();
  assert.deepEqual(made.map((n) => [n.title, n.body]), [['C', 'Stopped: usage limit']]);
});

test('a scheduled run is news only when it changed something', async () => {
  const { made, taps, settle } = tapsWith();
  const summary = { title: 'Kept alive · Projects · prj-run', target: 'Work/Projects' };
  taps.event('c1', { turn: 't1', type: 'text', text: 'Nothing new.' }, summary);
  taps.event('c1', { turn: 't1', type: 'turn.completed', applied: 0 }, summary);
  taps.event('c2', { turn: 't2', type: 'ops.applied', count: 3 }, summary);
  taps.event('c2', { turn: 't2', type: 'text', text: 'Added two notes.' }, summary);
  taps.event('c2', { turn: 't2', type: 'turn.completed', applied: 3 }, summary);
  await settle();
  assert.equal(made.length, 1);
  assert.equal(made[0].kind, 'scheduled');
  assert.equal(made[0].title, 'Projects was updated');
  assert.equal(made[0].body, 'Added two notes.');
  assert.deepEqual(made[0].route, { path: 'Work/Projects', conversation: 'c2' });
});

test('the day run ending says the day is ready, with what to do', async () => {
  const day = readDay(DAY, { path: 'Days/today' });
  const { made, taps, settle } = tapsWith(day);
  taps.event('c1', { turn: 't1', type: 'turn.completed' }, { title: 'Today’s day', target: 'Days/today' });
  await settle();
  assert.equal(made[0].kind, 'today');
  assert.equal(made[0].title, 'Your day is ready');
  assert.equal(made[0].subtitle, 'Two drafts before lunch');
  assert.equal(made[0].body, 'Send the team & Ana your update');
  assert.deepEqual(made[0].route, { today: true, path: 'Days/today' });
  assert.equal(made[0].key, 'today:2026-12-03:Two drafts before lunch');
});

test('a question is a notice with its question; a permission says what it would run', async () => {
  const { made, taps, settle } = tapsWith();
  taps.ask('ask', { conversation: 'c1', turn: 't1', requestId: 'q1', request: { kind: 'question', tool: 'AskUserQuestion', input: { questions: [{ question: 'Which layout?' }] } } }, { title: 'Board' });
  taps.ask('ask', { conversation: 'c1', turn: 't1', requestId: 'q2', request: { kind: 'permission', tool: 'Bash', displayName: 'Bash', input: { command: 'npm test' } } }, { title: 'Board' });
  taps.ask('ask', { conversation: 'c1', turn: 't1', requestId: 'q3', request: { kind: 'permission', tool: 'mcp__claude_ai_Gmail__send_message', input: {} } }, { title: 'Board' });
  taps.ask('ask', { conversation: 'c1', turn: 't1', requestId: 'q4', request: { kind: 'permission', tool: 'ExitPlanMode', input: { plan: '## Plan\n1. **Move** the rows' } } }, { title: 'Board' });
  await settle();
  assert.deepEqual(made.map((n) => [n.title, n.subtitle ?? null, n.body, n.category, n.key]), [
    ['Board asks you', null, 'Which layout?', 'question', 'ask:q1'],
    ['Allow Bash?', 'Board', 'npm test', 'permission', 'ask:q2'],
    ['Allow send message?', 'Board', 'Board wants to use send message.', 'permission', 'ask:q3'],
    ['Go ahead with the plan?', 'Board', 'Its plan: Plan Move the rows', 'permission', 'ask:q4'],
  ]);
  assert.deepEqual(made[1].ask, { conversation: 'c1', turn: 't1', requestId: 'q2' });
  assert.deepEqual(made[1].route, { conversation: 'c1' });
});

test('an answered ask is taken back down, once, on the feed and from the phones', async () => {
  const dir = await tmp('retract');
  const said = [];
  const pulled = [];
  const apns = { send: async () => ({ ok: true, gone: false, env: 'production' }), retract: async (device, notice) => { pulled.push([device.name, notice.id]); return { ok: true }; } };
  const notices = createNotices({ dir, apns, announce: (event, payload) => said.push([event, payload]), log: quiet });
  await notices.register({ token: TOKEN, name: 'phone' });
  await notices.register({ token: 'cd'.repeat(32), name: 'quiet', kinds: { ask: false } });
  const taps = createNoticeTaps({ notices, log: quiet });
  taps.ask('ask', { conversation: 'c1', turn: 't1', requestId: 'q2', request: { tool: 'Bash', input: { command: 'ls' } } }, { title: 'Board' });
  await new Promise((r) => setTimeout(r, 20));
  const [posted] = await notices.list();
  taps.ask('ask.resolved', { conversation: 'c1', requestId: 'q2' });
  taps.ask('ask.resolved', { conversation: 'c1', requestId: 'q2' });
  await new Promise((r) => setTimeout(r, 20));
  await notices.settled();
  assert.deepEqual(said.map(([event]) => event), ['notice', 'notice.retract']);
  assert.deepEqual(said[1][1], { id: posted.id, key: 'ask:q2', ask: { conversation: 'c1', turn: 't1', requestId: 'q2' } });
  assert.deepEqual(pulled, [['phone', posted.id]]);
  assert.ok((await notices.list())[0].retractedAt);
  assert.equal(await notices.retract('ask:nothing'), null);
});

// ------------------------------------------------------------------ Apple

test('the APNs token is an ES256 JWT Apple can check with the key', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwt = apnsToken({ key: privateKey, keyId: 'KEY1234567', teamId: 'TEAM123456', now: () => 1_800_000_000_000 });
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'KEY1234567' });
  assert.deepEqual(JSON.parse(Buffer.from(c, 'base64url')), { iss: 'TEAM123456', iat: 1_800_000_000 });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});

test('the payload carries the alert, the thread, the buttons and where a tap goes', () => {
  const ask = { conversation: 'c1', turn: 't1', requestId: 'q2' };
  const p = apnsPayload({ id: 'x', kind: 'ask', title: 'Allow Bash?', subtitle: 'Board', body: 'ls', route: { conversation: 'c1' }, thread: 'chat:c1', category: 'permission', ask });
  assert.deepEqual(p.aps.alert, { title: 'Allow Bash?', subtitle: 'Board', body: 'ls' });
  assert.equal(p.aps['thread-id'], 'chat:c1');
  assert.equal(p.aps['interruption-level'], 'time-sensitive');
  assert.equal(p.aps.category, 'permission');
  assert.deepEqual(p.notice.route, { conversation: 'c1' });
  assert.deepEqual(p.notice.ask, ask);
  assert.deepEqual(apnsRetraction({ id: 'x', ask }), { aps: { 'content-available': 1 }, retract: { id: 'x', requestId: 'q2' } });
  assert.equal(apnsPayload({ id: 'y', kind: 'reply', title: 'Chat' }).aps.category, undefined);
});

function fakeApple(answers) {
  const asked = [];
  const connect = (host) => {
    const session = new EventEmitter();
    session.request = (headers) => {
      const req = new EventEmitter();
      req.setEncoding = () => {};
      req.setTimeout = () => {};
      req.end = (body) => {
        asked.push({ host, headers, body: JSON.parse(body) });
        const [status, reason] = answers.shift() ?? [200, ''];
        setImmediate(() => {
          req.emit('response', { ':status': status });
          if (reason) req.emit('data', JSON.stringify({ reason }));
          req.emit('end');
        });
      };
      return req;
    };
    session.close = () => {};
    return session;
  };
  return { asked, connect };
}

test('a push goes to the device token with the topic, and tries the other server once', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const apple = fakeApple([[400, 'BadDeviceToken'], [200, '']]);
  const apns = createApns({ keyFile: 'k.p8', keyId: 'K', teamId: 'T', topic: 'app.marbledrive.Marble', readKey: () => pem, connect: apple.connect, log: quiet });
  const id = crypto.randomUUID();
  const r = await apns.send({ token: TOKEN, env: 'production' }, { id, kind: 'reply', title: 'Chat', body: 'Done' });
  assert.deepEqual(r, { ok: true, gone: false, env: 'sandbox' });
  assert.deepEqual(apple.asked.map((a) => a.host), ['https://api.push.apple.com', 'https://api.sandbox.push.apple.com']);
  const { headers, body } = apple.asked[1];
  assert.equal(headers[':path'], `/3/device/${TOKEN}`);
  assert.equal(headers['apns-topic'], 'app.marbledrive.Marble');
  assert.equal(headers['apns-push-type'], 'alert');
  assert.equal(headers['apns-id'], id);
  assert.match(headers.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(body.aps.alert.title, 'Chat');

  const silent = fakeApple([[200, '']]);
  const apns3 = createApns({ keyFile: 'k.p8', keyId: 'K', teamId: 'T', topic: 't', readKey: () => pem, connect: silent.connect, log: quiet });
  assert.deepEqual(await apns3.retract({ token: TOKEN, env: 'sandbox' }, { id, kind: 'ask', ask: { requestId: 'q2' } }), { ok: true });
  assert.equal(silent.asked[0].host, 'https://api.sandbox.push.apple.com');
  assert.equal(silent.asked[0].headers['apns-push-type'], 'background');
  assert.equal(silent.asked[0].headers['apns-priority'], '5');
  assert.equal(silent.asked[0].headers['apns-id'], undefined);
  assert.deepEqual(silent.asked[0].body, { aps: { 'content-available': 1 }, retract: { id, requestId: 'q2' } });

  const gone = fakeApple([[410, 'Unregistered']]);
  const apns2 = createApns({ keyFile: 'k.p8', keyId: 'K', teamId: 'T', topic: 't', readKey: () => pem, connect: gone.connect, log: quiet });
  assert.deepEqual(await apns2.send({ token: TOKEN, env: 'sandbox' }, { kind: 'reply', title: 'x' }), { ok: false, gone: true, env: 'sandbox' });
  assert.equal(createApns({ keyFile: null, keyId: 'K', teamId: 'T', topic: 't' }), null);
});

// ------------------------------------------------------------------ routes

async function host() {
  const root = await tmp('notices-host');
  await fsp.mkdir(path.join(root, 'Days'), { recursive: true });
  await fsp.writeFile(path.join(root, 'Days', 'today.mrbl'), DAY);
  const config = loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_LATEST_DOC: 'Days/today' });
  const drive = await createDrive(config, { log: quiet });
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const call = async (route, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { root, call, close: () => drive.close() };
}

test('the app reads the day, ticks a row on it, and registers for notices', async (t) => {
  const h = await host();
  t.after(() => h.close());

  const { body: read } = await h.call('/drive/day');
  assert.equal(read.day.title, 'Two drafts before lunch');
  assert.equal(read.day.path, 'Days/today');
  assert.equal(read.day.focus[0].done, false);

  assert.equal((await h.call('/drive/day/tick', { id: 'h4', done: true })).status, 404, 'only a row can be ticked');
  const ticked = await h.call('/drive/day/tick', { id: 'r1', done: true });
  assert.deepEqual(ticked, { status: 200, body: { id: 'r1', done: true } });
  const { body: after } = await h.call('/drive/day');
  assert.equal(after.day.focus[0].done, true);
  await h.call('/drive/day/tick', { id: 'r2', done: false });
  assert.equal((await h.call('/drive/day')).body.day.focus[1].done, false);

  assert.equal((await h.call('/drive/push/devices', { token: 'zz' })).status, 400);
  const reg = await h.call('/drive/push/devices', { token: TOKEN, env: 'sandbox', kinds: { scheduled: false }, name: 'iPhone' });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.pushing, false);
  assert.equal(reg.body.kinds.scheduled, false);
  const { body: listed } = await h.call('/drive/notices?since=0');
  assert.deepEqual(listed, { notices: [], pushing: false });
  assert.deepEqual((await h.call('/drive/push/devices/off', { token: TOKEN })).body, { removed: true });
});

// ------------------------------------------------------------------ end to end

test('a real turn ending and a real ask become notices the app can read', async (t) => {
  const { createFakeProvider } = await import('./fixtures/fake-provider.js');
  const root = await tmp('notices-agents');
  const work = await tmp('notices-work');
  const config = loadConfig({
    ...process.env,
    MARBLE_DRIVE_ROOT: root,
    MARBLE_DRIVE_AGENTS: '1',
    MARBLE_DRIVE_AGENT_NAMING: '0',
    MARBLE_DRIVE_AGENT_DRAWING: '0',
    MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
    MARBLE_DRIVE_AGENT_WORKDIR: work,
    MARBLE_DRIVE_AGENT_KEYS: path.join(work, 'keys.local'),
  });
  const scripts = {
    edit: [
      { call: 'read_document', args: { path: 'pond' } },
      { call: 'apply_ops', args: { path: 'pond', note: 'rename', ops: [{ type: 'setText', id: 'h', text: 'Lilies' }] } },
      { say: 'Renamed the **heading** to Lilies.' },
    ],
    permission: [{ ask: { tool: 'Bash', input: { command: 'rm -rf build' } } }, { say: 'after' }],
  };
  const drive = await createDrive(config, { log: quiet, agentProviders: new Map([['fake', createFakeProvider({ scripts })]]) });
  t.after(() => drive.close());
  await drive.createDocument('pond', '<!doctype html><html><head><title>Pond</title></head><body data-marble-id="b"><h1 data-marble-id="h">Pond</h1></body></html>');
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const api = async (method, route, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    return res.json();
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
    const c = await api('POST', '/agent/conversations', { provider: 'fake' });
    await api('POST', `/agent/conversations/${c.id}/turns`, { prompt, context: { target: 'pond', viewing: 'pond', selection: [] } });
    return c.id;
  };

  const edited = await say('script:edit rename it');
  const reply = await until(async () => (await api('GET', '/drive/notices')).notices.find((n) => n.kind === 'reply'));
  assert.equal(reply.body, 'Renamed the heading to Lilies.');
  assert.deepEqual(reply.route, { conversation: edited });

  const asked = await say('script:permission clean up');
  const ask = await until(async () => (await api('GET', '/drive/notices')).notices.find((n) => n.kind === 'ask'));
  assert.equal(ask.title, 'Allow Bash?');
  assert.equal(ask.body, 'rm -rf build');
  assert.equal(ask.category, 'permission');
  assert.deepEqual(ask.route, { conversation: asked });
  assert.equal(ask.ask.conversation, asked);

  // Allowed the way the phone's Allow button does it: the turn goes on, and
  // the notice is taken down.
  const allowed = await api('POST', `/agent/turns/${ask.ask.turn}/answer`, { requestId: ask.ask.requestId, response: { behavior: 'allow' } });
  assert.ok(allowed.ok ?? true);
  const down = await until(async () => (await api('GET', '/drive/notices')).notices.find((n) => n.id === ask.id && n.retractedAt));
  assert.ok(down.retractedAt >= ask.at);
});
