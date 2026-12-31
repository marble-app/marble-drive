// The drive in Finder (lib/finder.js), with a stand-in for macOS: what is
// asked of it, in what order. The extension itself runs only on a Mac.
const test = require('node:test');
const assert = require('node:assert/strict');
const { FinderFolder, domainOf, docOf } = require('../lib/finder');

function mac({ enabled = true, answer = '' } = {}) {
  const said = [];
  const folders = new Map();
  const m = { said, folders, enabled, answer, kept: '' };
  m.native = async (action, id, ...rest) => {
    if (action !== 'list') said.push([action, id, ...rest].join(' '));
    if (action === 'list') return JSON.stringify([...folders.keys()].map((d) => ({ id: d, enabled: m.enabled })));
    if (action === 'add') folders.set(id, true);
    if (action === 'remove') { folders.delete(id); return m.kept; }
    if (action === 'connect') return m.answer;
    if (action === 'identify') return id.startsWith('/F/') ? JSON.stringify({ domain: 'pc.example', id: id.slice(3) }) : '';
    return '';
  };
  return m;
}

function folder(m, { origin = 'https://pc.example', key = 'mdk_1', finder = false } = {}) {
  const store = { data: { finder }, saveSoon() {} };
  const at = { origin, key };
  const f = new FinderFolder({ store, origin: () => at.origin, key: () => at.key, native: m.native, log() {}, wait: 5, every: 15 });
  return { f, at, store };
}
const later = (ms) => new Promise((go) => setTimeout(go, ms));

test('turning it on adds the folder, waits for the person, then connects it', async () => {
  const m = mac({ enabled: false });
  const { f, store } = folder(m);
  const on = f.show();
  await later(25);
  assert.equal(f.state, 'waiting');
  assert.deepEqual(m.said, ['add pc.example Drive']);
  m.enabled = true;
  await on;
  assert.equal(f.state, 'on');
  assert.equal(m.said[1], 'connect pc.example https://pc.example mdk_1');
  assert.equal(store.data.finder, true);
  await later(40);
  assert.ok(m.said.includes('check pc.example'));
  await f.hide();
});

test('turning it off drops the key before the folder, and stays off', async () => {
  const m = mac();
  const { f, store } = folder(m);
  await f.show();
  m.said.length = 0;
  m.kept = '/Users/me/left';
  let kept = null;
  f.on('kept', (at) => { kept = at; });
  await f.hide();
  assert.deepEqual(m.said, ['forget pc.example', 'remove pc.example']);
  assert.equal(kept, '/Users/me/left');
  assert.equal(store.data.finder, false);
  await later(40);
  assert.equal(m.said.length, 2, 'nothing is asked of it after');
});

test('signing out takes the folder away, and signing in brings it back', async () => {
  const m = mac();
  const { f, at, store } = folder(m, { finder: true });
  await f.start();
  at.key = null;
  await f.signedOut();
  assert.equal(m.folders.size, 0);
  assert.equal(store.data.finder, true);
  at.key = 'mdk_2';
  await f.start();
  assert.equal(m.said.at(-1), 'connect pc.example https://pc.example mdk_2');
  await f.hide();
});

test('another drive gets a folder of its own, and the first one goes', async () => {
  const m = mac();
  const { f, at } = folder(m);
  await f.show();
  at.origin = 'http://192.168.1.20:4401';
  await f.start();
  assert.deepEqual([...m.folders.keys()], ['192.168.1.20_4401']);
  await f.hide();
});

test('a drive that doesn’t answer is tried again; a turned-down key is not', async () => {
  const m = mac({ answer: 'unreachable' });
  const { f } = folder(m);
  await f.show();
  assert.equal(f.state, 'unreachable');
  m.answer = 'signed-out';
  await later(40);
  assert.equal(f.state, 'signed-out');
  const n = m.said.length;
  await later(40);
  assert.equal(m.said.length, n);
  await f.hide();
});

test('nothing happens at launch until it is asked for, or off a Mac', async () => {
  const m = mac();
  await folder(m).f.start();
  assert.deepEqual(m.said, []);
  const { f } = folder({ native: null }, { finder: true });
  assert.equal(f.available, false);
  await f.start();
  await f.signedOut();
});

test('a page opened from Finder is its page here; other files are not', async () => {
  const { f } = folder(mac());
  assert.equal(await f.docAt('/F/Notes/Plan.mrbl'), 'Notes/Plan');
  assert.equal(await f.docAt('/F/Notes/photo.png'), null);
  assert.equal(await f.docAt('/Users/me/Downloads/Plan.mrbl'), null);
  assert.equal(docOf('A.mrbl'), 'A');
  assert.equal(domainOf('https://pc-x.marbledrive.app'), 'pc-x.marbledrive.app');
});
