// Several people in one document, on the drive's own host: both sides of a clash
// kept, whose each change is, versions somebody keeps to themselves, parts they
// hold, taking a change back, and what somebody with a share link may do of it.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.MARBLE_TOGETHER_TICK = '60';
const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

const DOC = `<!doctype html>
<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">Potluck</title></head>
<body data-marble-id="b"><h1 data-marble-id="title" data-marble-editable="write">Potluck</h1>
<section data-marble-id="food"><p data-marble-id="p1" data-marble-editable="write">Bring a salad.</p><p data-marble-id="p2" data-marble-editable="write">And bread.</p></section>
<ul data-marble-id="list"><li data-marble-id="r1" data-amount="10">Ana</li><li data-marble-id="r2" data-amount="20">Bo</li></ul></body></html>
`;
const NAME = 'Home/Pot luck';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, says = 'what was waited for', ms = 4000) {
  const end = Date.now() + ms;
  for (;;) { const got = await what(); if (got) return got; if (Date.now() > end) assert.fail(`timed out: ${says}`); await sleep(20); }
}

async function boot(t, { root = null } = {}) {
  const dir = root ?? await fsp.mkdtemp(path.join(os.tmpdir(), 'together-'));
  if (!root) { await fsp.mkdir(path.join(dir, 'Home')); await fsp.writeFile(path.join(dir, `${NAME}.mrbl`), DOC); }
  const errors = [];
  const drive = await createDrive(loadConfig({ MARBLE_DRIVE_ROOT: dir, MARBLE_DRIVE_SECRET: 'hunter2' }), { log: { log() {}, info() {}, warn() {}, error: (m) => errors.push(String(m)) }, agents: false });
  const port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
  const base = `http://127.0.0.1:${port}`;
  const signIn = await fetch(`${base}/gate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: 'hunter2' }) });
  const cookie = signIn.headers.get('set-cookie').split(';')[0];
  const people = [];
  let closed = false;
  const stop = async () => { if (closed) return; closed = true; for (const p of people) p.leave(); await drive.close(); };
  t.after(async () => { await stop(); if (!root) await fsp.rm(dir, { recursive: true, force: true }); });
  const file = (name = NAME) => fsp.readFile(path.join(dir, `${name}.mrbl`), 'utf8');

  /** One tab of somebody's: what it sends and hears. */
  function tab(client, { as = cookie, me = client, who = null, by = null } = {}) {
    let n = 0, stream = null;
    const headers = { Cookie: as, 'Content-Type': 'application/json' };
    const q = (more) => new URLSearchParams({ app: p.at, client, me, ...(who ? { who } : {}), ...(by ? { by } : {}), ...more });
    const p = {
      at: NAME, v: null, heard: [], together: null,
      get: (route, more = {}) => fetch(`${base}${route}?${q(more)}`, { headers, redirect: 'manual' }),
      async read() { const res = as === cookie ? await p.get('/source') : await p.get(`/a/${encodeURIComponent(p.at)}`); p.v = Number(res.headers.get('x-marble-version')); return res.text(); },
      async post(ops, more = {}) {
        if (p.v === null) await p.read();
        const res = await fetch(`${base}/ops?${q({ base: p.v, both: 1, batch: `${client}-${n += 1}`, ...more })}`, { method: 'POST', headers, body: JSON.stringify([ops].flat()) });
        const data = await res.json();
        if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
        if (data.drafted) { p.at = data.drafted.key; await p.read(); } else if (data.moved) { p.at = data.moved; await p.read(); } else p.v = data.v;
        return data;
      },
      async ask(what, more = {}) {
        const res = await fetch(`${base}/together?${q({ app: NAME })}`, { method: 'POST', headers, body: JSON.stringify({ do: what, ...more }) });
        const data = await res.json();
        if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
        return data;
      },
      state: async () => (await p.get('/together', { app: NAME })).json(),
      async listen() {
        stream = new AbortController();
        const res = await fetch(`${base}/events?${q({ since: p.v ?? 0 })}`, { headers, signal: stream.signal });
        (async () => {
          let buf = ''; const dec = new TextDecoder();
          for await (const c of res.body) {
            buf += dec.decode(c, { stream: true });
            for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
              const type = buf.slice(0, i).match(/^event: (.*)$/m)?.[1], data = buf.slice(0, i).match(/^data: (.*)$/m)?.[1];
              if (!type || !data) continue;
              const frame = JSON.parse(data);
              if (type === 'together') p.together = frame;
              p.heard.push({ type, ...frame });
            }
          }
        })().catch(() => {});
        return p;
      },
      leave() { stream?.abort(); stream = null; },
    };
    people.push(p);
    return p;
  }
  /** Somebody with a link of this level. */
  async function guest(client, role = 'modify', more = {}) {
    const { link } = await (await fetch(`${base}/drive/shares`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: NAME, role }) })).json();
    const res = await fetch(new URL(link.href, base), { redirect: 'manual', headers: { Accept: 'text/html' } });
    return tab(client, { as: res.headers.get('set-cookie').split(';')[0], ...more });
  }
  return { dir, base, cookie, drive, file, tab, guest, errors, stop };
}
const text = (id, words) => ({ type: 'setText', id, text: words });
const attr = (id, name, value) => ({ type: 'setAttr', id, name, value });
const both = (html, id) => { const m = new RegExp(`<[^>]*data-marble-id="${id}"[^>]*>`).exec(html)?.[0].match(/data-marble-both="([^"]*)"/); return m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&')) : []; };

test('a page is told what this host does, and an owner’s page whose it is', async (t) => {
  const { base, cookie, guest } = await boot(t);
  const page = await (await fetch(`${base}/a/${encodeURIComponent(NAME)}`, { headers: { Cookie: cookie } })).text();
  assert.match(page, /<meta name="marble-version" content="0" data-marble-live="140" data-marble-together data-marble-draws="agents" data-marble-transient>/);
  assert.match(page, /<meta name="marble-me" content="owner" data-marble-transient>/);
  assert.match(page, /people\.js[^"]*" data-layer="[^"]*marble-people\.js/);
  const cleo = await guest('cleo1', 'view');
  assert.doesNotMatch(await (await cleo.get(`/a/${encodeURIComponent(NAME)}`)).text(), /marble-me/);
});

test('two amounts for one thing: the first stays, the other is kept beside it, signed', async (t) => {
  const { file, tab, guest } = await boot(t);
  const a = tab('pc'), c = await guest('cleo1', 'modify', { who: 'Cleo' });
  await a.read(); await c.read();
  await a.post(attr('r1', 'data-amount', '15'));
  const said = await c.post(attr('r1', 'data-amount', '12'));
  assert.deepEqual(said.sides.map((s) => [s.id, s.of]), [['r1', 'data-amount']]);
  const html = await file();
  assert.match(html, /data-amount="15"/);
  assert.deepEqual(both(html, 'r1').map(({ of, v, who }) => ({ of, v, who })), [{ of: 'data-amount', v: '12', who: 'Cleo' }]);
  assert.doesNotMatch(html, /marble-alt/);
});

test('a page from before keeps the rules it had', async (t) => {
  const { file, tab } = await boot(t);
  const a = tab('pc'), b = tab('old');
  await a.read(); await b.read();
  await a.post(attr('r1', 'data-amount', '15'));
  await b.post(attr('r1', 'data-amount', '12'), { both: 0 });
  assert.match(await file(), /data-amount="12"/);
  assert.doesNotMatch(await file(), /data-marble-both/);
});

test('whose a change is: one owner on two devices, a guest by name, and nobody’s private name', async (t) => {
  const { tab, guest } = await boot(t);
  const pc = await tab('pc').listen(), phone = await tab('phone', { me: 'other' }).listen(), cleo = await (await guest('cleo1', 'modify', { who: 'Cleo', me: 'secret-1' })).listen();
  await sleep(60);
  await phone.post(text('p2', 'And good bread.'));
  const on = (p, v) => until(() => p.heard.find((f) => f.type === 'batch' && f.v === v), 'the batch');
  assert.equal((await on(pc, 1)).mine, true);
  assert.equal((await on(cleo, 1)).mine, undefined);
  await cleo.read(); await cleo.post(text('p1', 'Bring two salads.'));
  const heard = await on(pc, 2);
  assert.equal(heard.who, 'Cleo'); assert.equal(heard.mine, undefined);
  for (const p of [pc, phone, cleo]) assert.doesNotMatch(JSON.stringify(p.heard), /secret-1|"me"|owner/);
  const catchUp = await (await pc.get('/ops', { since: 0 })).json();
  assert.deepEqual(catchUp.batches.map((b) => [b.v, b.mine ?? false, b.who ?? null]), [[1, true, null], [2, false, 'Cleo']]);
  assert.doesNotMatch(JSON.stringify(catchUp), /secret-1|"record"|"own"/);
});

test('somebody else opening the page is said to both, once', async (t) => {
  const { tab, guest } = await boot(t);
  const pc = await tab('pc').listen(), phone = await tab('phone').listen();
  await sleep(80);
  assert.equal(pc.heard.filter((f) => f.type === 'presence').length, 0, 'the owner’s own phone is no company');
  const cleo = await (await guest('cleo1', 'edit')).listen();
  await until(() => pc.heard.some((f) => f.type === 'presence' && f.client === 'cleo1') && phone.heard.some((f) => f.type === 'presence') && cleo.heard.some((f) => f.type === 'presence'), 'each to hear of the other');
  cleo.leave();
  await until(() => pc.heard.some((f) => f.type === 'presence' && f.gone), 'and that they left');
});

test('a version of your own: apart until it is shared, kept over a restart and a rename, and gone without a trace', async (t) => {
  const first = await boot(t);
  const a = first.tab('pc'), c = await first.guest('cleo1');
  await a.read();
  const { draft } = await a.ask('keep mine');
  a.at = draft.key; await a.read();
  await a.post(text('p1', 'Bring a warm salad.'));
  await c.read(); await c.post(attr('r2', 'data-amount', '25'));
  assert.match(await first.file(), /Bring a salad\./);
  const mine = await a.read();
  assert.match(mine, /Bring a warm salad\./); assert.match(mine, /data-amount="25"/);
  assert.equal((await first.drive.store.list({ recursive: true })).filter((e) => e.kind === 'doc').length, 1, 'it is not a document in the drive');
  await first.stop();

  const again = await boot(t, { root: first.dir });
  const b = again.tab('pc');
  assert.deepEqual((await b.state()).drafts.map((d) => [d.id, d.mine, d.n]), [[draft.id, true, 1]]);
  const moved = await fetch(`${again.base}/drive/move`, { method: 'POST', headers: { Cookie: again.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'Home', to: 'House' }) });
  assert.equal(moved.status, 200);
  const now = 'House/Pot luck', ask = (what) => fetch(`${again.base}/together?${new URLSearchParams({ app: now, client: 'pc' })}`, { method: 'POST', headers: { Cookie: again.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, draft: draft.id }) });
  assert.match(await (await fetch(`${again.base}/source?app=${encodeURIComponent(`${now}~${draft.id}`)}`, { headers: { Cookie: again.cookie } })).text(), /warm salad/);
  const shared = await (await ask('share')).json();
  assert.equal(shared.ok, true, JSON.stringify(shared));
  const html = await again.file(now);
  assert.match(html, /Bring a warm salad\./); assert.match(html, /data-amount="25"/);
  assert.deepEqual((await fsp.readdir(path.join(first.dir, '.marble'), { recursive: true })).filter((n) => n.includes('~')), []);
  const old = await fetch(`${again.base}/a/${encodeURIComponent(`${now}~${draft.id}`)}`, { headers: { Cookie: again.cookie }, redirect: 'manual' });
  assert.equal(old.status, 302);
  await fsp.rm(first.dir, { recursive: true, force: true });
});

test('a part the owner holds: a guest’s and an agent’s changes to it are offered, and nothing in it moves until it is taken', async (t) => {
  const { drive, dir, file, tab, guest } = await boot(t);
  const a = await tab('pc').listen(), c = await (await guest('cleo1', 'modify', { who: 'Cleo' })).listen();
  await a.read(); await c.read();
  await a.ask('hold', { ids: ['food'], label: 'Food' });
  await until(() => c.together?.areas.length === 1, 'the guest to hear of it');
  assert.equal(c.together.areas[0].mine, false);
  const said = await c.post(text('p1', 'Bring a pie.'));
  assert.ok(said.drafted, JSON.stringify(said));
  await c.post(text('title', 'Potluck on Friday'));
  assert.match(await file(), /Bring a salad\./); assert.match(await file(), /Potluck on Friday/, 'outside the part it goes on to everyone');

  const agent = await drive.writeOps(NAME, [text('p2', 'And two loaves.')], { client: 'agent:conv1' });
  assert.ok(agent.drafted);
  // And one that writes the file itself.
  await fsp.writeFile(path.join(dir, `${NAME}.mrbl`), (await file()).replace('And bread.', 'And crackers.'));
  await until(async () => /And bread\./.test(await file()) && (await a.state()).drafts.length === 3, 'the file to be as it was, and the change offered');

  await c.ask('offer', { draft: said.drafted.id });
  const see = await (await a.get('/together', { draft: said.drafted.id })).json();
  assert.equal(see.pieces.length, 1);
  await a.ask('take', { draft: said.drafted.id });
  assert.match(await file(), /Bring a pie\./);
  await a.ask('let go');
  assert.equal((await a.state()).areas.length, 0);
});

test('a part whose holder has gone is let go of', async (t) => {
  const { tab } = await boot(t);
  const a = await tab('pc').listen(), b = tab('mac', { by: null });
  await a.read(); await a.ask('hold', { ids: ['food'] });
  await sleep(200); assert.equal((await b.state()).areas.length, 1);
  a.leave();
  await until(async () => (await b.state()).areas.length === 0, 'it to be let go of', 12_000);
});

test('somebody with a link: no version but their own, no holding, and no more than their link allows', async (t) => {
  const { tab, guest, base } = await boot(t);
  const a = tab('pc'), c = await guest('cleo1', 'edit', { me: 'one' }), d = await guest('dan1', 'edit', { me: 'two' }), r = await guest('rae1', 'view');
  await a.read(); await c.read(); await d.read();
  const { draft } = await a.ask('keep mine');
  a.at = draft.key; await a.read(); await a.post(text('p1', 'A secret plan.'));
  assert.deepEqual((await c.state()).drafts, []);
  assert.deepEqual(await (await c.get('/together', { draft: draft.id })).json(), { pieces: [], gone: true });
  await assert.rejects(c.ask('take', { draft: draft.id }), { status: 409 });
  await assert.rejects(c.ask('share', { draft: draft.id }), { status: 409 });
  await assert.rejects(c.ask('hold', { ids: ['food'] }), { status: 403 });
  await assert.rejects(r.ask('keep mine'), { status: 403 });
  assert.equal((await c.get('/changes')).status, 403);
  assert.equal((await r.get('/source')).status, 403);
  // Saying they are the owner does not make them so.
  const sly = await guest('sly1', 'edit', { me: 'owner' });
  assert.deepEqual((await sly.state()).drafts, []);
  assert.deepEqual(await (await sly.get('/together', { draft: draft.id })).json(), { pieces: [], gone: true });
  await assert.rejects(sly.ask('drop', { draft: draft.id }), { status: 409 });
  // An add-only link hears nothing of who is here.
  const box = await guest('box1', 'drop');
  assert.equal((await box.get('/together')).status, 403);
  // Their own version takes what their link lets them change, and no more.
  const own = await c.ask('keep mine');
  c.at = own.draft.key; await c.read();
  await c.post(text('p2', 'And cake.'));
  await assert.rejects(c.post({ type: 'remove', id: 'list' }), { status: 403 });
  await assert.rejects(c.post({ type: 'insert', parentId: 'food', beforeId: null, html: '<script>1</script>' }), { status: 403 });
  d.at = own.draft.key; d.v = c.v;
  await assert.rejects(d.post(text('p2', 'And pie.')), { status: 403 });
});

test('what has changed, by whom, and taking one of them back', async (t) => {
  const { file, tab, guest } = await boot(t);
  const a = tab('pc'), c = await guest('cleo1', 'modify', { who: 'Cleo' });
  await a.read(); await a.post(text('p1', 'Bring a pie.'));
  await c.read(); await c.post(attr('r1', 'data-amount', '99'));
  const { changes, v } = await (await a.get('/changes')).json();
  assert.equal(v, 2); assert.equal(changes.length, 2);
  const theirs = changes.find((x) => x.who === 'Cleo');
  const plan = await (await a.get('/changes', { take: theirs.vs.join() })).json();
  await a.read(); await a.post(plan.ops, { back: theirs.vs.join(), note: 'Took back' });
  assert.match(await file(), /data-marble-id="r1" data-amount="10"/); assert.match(await file(), /Bring a pie\./);
  const after = await (await a.get('/changes')).json();
  assert.ok(after.changes.some((x) => x.takenBack), JSON.stringify(after.changes));
  assert.equal((await c.get('/changes')).status, 403, 'the list is the owner’s');
});

test('the log says as much after a restart: whose, both sides, and what a late page had not seen', async (t) => {
  const first = await boot(t);
  const a = first.tab('pc'), late = await first.guest('cleo1', 'modify', { who: 'Cleo' });
  await a.read(); await late.read();
  await a.post(text('p1', 'Bring a green salad.')); await a.post(attr('r1', 'data-amount', '15'));
  await first.stop();
  const again = await boot(t, { root: first.dir });
  const b = await again.guest('cleo1', 'modify', { who: 'Cleo' });
  b.v = late.v;
  await b.post([text('p1', 'Bring a salad and forks.'), attr('r1', 'data-amount', '12')]);
  const html = await again.file();
  assert.match(html, /Bring a green salad and forks\./);
  assert.deepEqual(both(html, 'r1').map((x) => [x.v, x.who]), [['12', 'Cleo']]);
  await fsp.rm(first.dir, { recursive: true, force: true });
});
