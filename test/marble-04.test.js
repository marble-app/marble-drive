// What a page made with Marble 0.4 asks of this host (marble docs/LANGUAGE.md,
// "What a host provides"): one element's versions and the way back to each,
// batches sent before the last one was answered, and an answer that says what
// became of each edit.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-04-'));
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_APPS = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { examine } = await import('../server/engine.js');
const { STARTERS, starter } = await import('./fixtures/marble-starters.js');

const quiet = { log() {}, error() {} };
let drive;
let base;
const start = async () => {
  drive = await createDrive(loadConfig(), { log: quiet });
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  base = `http://127.0.0.1:${port}`;
};
const restart = async () => {
  await drive.close();
  await start();
};
await start();
after(async () => {
  await drive.close();
  await fsp.rm(ROOT, { recursive: true, force: true });
});

const DOC = '<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title>t</title></head><body data-marble-id="b"><h1 data-marble-id="t">Title</h1><p data-marble-id="p">one two three</p><ul data-marble-id="l"><li data-marble-id="a">A</li><li data-marble-id="c">C</li></ul></body></html>';
const TABLE = DOC.replace(/<ul.*<\/ul>/, '<table data-marble-id="g"><tbody data-marble-id="gb"><tr data-marble-id="r"><td data-marble-id="d">old</td></tr></tbody></table>');
const file = (n) => path.join(ROOT, `${n}.mrbl`);
const read = (n) => fsp.readFile(file(n), 'utf8');
const version = async (n) => Number((await fetch(`${base}/a/${n}`)).headers.get('x-marble-version'));
const make = async (n, html = DOC) => {
  await fsp.writeFile(file(n), html);
  return version(n);
};
const post = async (n, ops, q = {}) => {
  const res = await fetch(`${base}/ops?${new URLSearchParams({ app: n, client: 'one', ...q })}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ops) });
  return { status: res.status, ...(await res.json()) };
};
const element = async (q) => (await fetch(`${base}/element?${new URLSearchParams(q)}`)).json();
const text = (id, t) => ({ type: 'setText', id, text: t });
const li = (id, t, beforeId = null) => ({ type: 'insert', parentId: 'l', beforeId, html: `<li data-marble-id="${id}">${t}</li>` });

test('each change of an element is a version of it, also the ones made in one breath, with who made it', async () => {
  const v = await make('el');
  // One session: the drive keeps a copy before the first of these and none after.
  await post('el', [text('a', 'A2')], { base: v });
  await post('el', [text('c', 'C2')], { base: v + 1 });
  await post('el', [text('a', 'A3')], { base: v + 2 });
  await post('el', [text('a', 'A4')], { client: 'tool-1', by: 'agent:claude', base: v + 3 });
  const { versions } = await element({ app: 'el', id: 'a' });
  assert.deepEqual(versions.map((x) => x.by), [['agent:claude'], ['person'], ['person'], []]);
  assert.equal(versions[0].now, true);
  assert.ok(versions.every((x) => x.t > 1e12), 'each says when');
  const texts = await Promise.all(versions.map((x) => element({ app: 'el', id: 'a', sha: x.sha }).then((r) => r.html.replace(/<[^>]*>/g, ''))));
  assert.deepEqual(texts, ['A4', 'A3', 'A2', 'A']);
  assert.deepEqual((await element({ app: 'el', id: 'c' })).versions.map((x) => x.by), [['person'], []]);

  const plan = await element({ app: 'el', id: 'a', sha: versions[2].sha, plan: '' });
  assert.deepEqual(plan.ops, [text('a', 'A2')]);
  assert.deepEqual(plan.undo, [text('a', 'A4')]);
  // Asked for after a restart, with nothing kept in memory.
  await restart();
  assert.deepEqual((await element({ app: 'el', id: 'a', sha: versions[2].sha, plan: '' })).ops, [text('a', 'A2')]);
  assert.deepEqual((await element({ app: 'el', id: 'a' })).versions.map((x) => x.sha), versions.map((x) => x.sha));
});

test('a removed element, a row of a table and a changed file have versions too', async () => {
  const v = await make('gone');
  await post('gone', [li('x', 'X', 'c')], { base: v });
  await post('gone', [text('x', 'X2')], { base: v + 1 });
  await post('gone', [{ type: 'remove', id: 'x' }], { base: v + 2 });
  const { versions } = await element({ app: 'gone', id: 'x' });
  assert.deepEqual(versions.map((x) => x.gone), [true, false, false]);
  const plan = await element({ app: 'gone', id: 'x', sha: versions[1].sha, plan: '' });
  assert.deepEqual(plan.ops, [li('x', 'X2', 'c')]);

  const w = await make('rows', TABLE);
  await post('rows', [text('d', 'new')], { base: w });
  for (const id of ['r', 'd', 'g']) assert.equal((await element({ app: 'rows', id })).versions.length, 2, id);

  await make('outside');
  await fsp.writeFile(file('outside'), DOC.replace('one two three', 'said by a script'));
  await version('outside');
  const out = await element({ app: 'outside', id: 'p' });
  assert.deepEqual(out.versions.map((x) => x.by), [['outside'], []]);
  assert.equal((await element({ app: 'outside', id: 'a' })).versions.length, 1);
});

test('a question about a version that cannot be answered says so', async () => {
  await make('ask');
  assert.equal((await element({ app: 'ask', id: 'a', sha: 'nope' })).error, 'bad version');
  assert.equal((await element({ app: 'ask', id: '../x' })).error, 'bad element id');
  assert.equal((await element({ app: 'ask', id: 'a', sha: 'f'.repeat(64), plan: '' })).error, 'that version is no longer kept');
  assert.equal((await fetch(`${base}/element?app=none&id=a`)).status, 404);
});

test('the source is the file as it is, with its version', async () => {
  const v = await make('src');
  const res = await fetch(`${base}/source?app=src`);
  assert.equal(await res.text(), DOC);
  assert.equal(res.headers.get('x-marble-version'), String(v));
  assert.match(res.headers.get('content-type'), /^text\/plain/);
});

test('a batch made before the last one was answered is measured from what that one said', async () => {
  const cases = [['one two three fo', 'one two three four five', 'zero one two three four five'], ['one two three four', 'one two three', 'zero one two three'], ['one two three red', 'one two three blue', 'zero one two three blue']];
  for (const [i, [first, then, want]] of cases.entries()) for (const early of [true, false]) for (const across of [false, true]) {
    const n = `quick${i}${early}${across}`;
    const v = await make(n);
    const ben = () => post(n, [text('p', 'zero one two three')], { client: 'two', base: v });
    if (early) await ben();
    await post(n, [text('p', first)], { base: v });
    if (!early) await ben();
    // The host restarting in between has it all in the op log.
    if (across) await restart();
    const r = await post(n, [text('p', then)], { base: v });
    assert.ok((await read(n)).includes(`>${want}<`), `${n}: ${(await read(n)).match(/<p.*<\/p>/)[0]}`);
    assert.deepEqual(r.forks, []);
  }
});

test('after a clash, what its sender sends next goes to the sender’s own version', async () => {
  const v = await make('clash');
  await post('clash', [text('p', 'Ben wrote this')], { client: 'ben', base: v });
  assert.equal((await post('clash', [text('p', 'Ada typed')], { client: 'ada', base: v })).forks.length, 1);
  await post('clash', [text('p', 'Ada typed this instead')], { client: 'ada', base: v });
  const src = await read('clash');
  assert.match(src, /data-marble-id="p"[^>]*>Ben wrote this</);
  assert.match(src, /data-marble-client="ada"[^>]*>Ada typed this instead</);
});

test('the answer says what gave way: a removal of a row somebody worked in, and a value that took another’s place', async () => {
  const v = await make('table', TABLE);
  await post('table', [text('d', 'Ada was here')], { client: 'ada', base: v });
  const r = await post('table', [{ type: 'remove', id: 'r' }], { client: 'ben', base: v });
  assert.deepEqual([r.dropped.map((d) => [d.index, d.reason]), r.fixes.length], [[[0, 'conflict']], 1]);
  assert.match(await read('table'), /Ada was here/);
  // A cell has nowhere to keep two answers: the later one stands.
  const at = r.v;
  await post('table', [text('d', 'red')], { client: 'ada', base: at });
  const over = await post('table', [text('d', 'blue')], { client: 'ben', base: at, batch: 'b1' });
  assert.deepEqual(over.over, ['d']);
  assert.deepEqual((await post('table', [text('d', 'blue')], { client: 'ben', base: at, batch: 'b1' })).over, ['d'], 'and a retry is told the same');
});

test('a list’s template is not called unused, and a declared part is checked', async () => {
  for (const name of STARTERS) assert.deepEqual(examine(`${name}.mrbl`, await starter(name)).map((f) => f.message), [], name);
  const bills = await starter('bills');
  const broken = bills.replace(/amount: money/, 'amount: nonsense');
  assert.notEqual(broken, bills);
  assert.ok(examine('bills.mrbl', broken).length > 0);
});
