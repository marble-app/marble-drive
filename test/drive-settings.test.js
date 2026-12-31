// The drive's own settings: choices that belong to one drive rather than to the
// machine it runs on or to one document in it. `<drive>/.marble/drive.json`,
// optional, and never able to break the host by being wrong.

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const { followSettings, readDriveSettings, updateDriveSettings } = await import('../server/drive-settings.js');
const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

const EMPTY = { realms: {}, latest: null, root: null, workspace: null, apps: [] };

async function marbleDirWith(contents) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-settings-'));
  if (contents !== undefined) await fsp.writeFile(path.join(dir, 'drive.json'), contents);
  return dir;
}

test('no drive.json is no settings', async () => {
  assert.deepEqual(await readDriveSettings(await marbleDirWith()), EMPTY);
});

test('a drive.json that is not JSON is no settings, not a crash', async () => {
  assert.deepEqual(await readDriveSettings(await marbleDirWith('{ realms: nope')), EMPTY);
  assert.deepEqual(await readDriveSettings(await marbleDirWith('[1, 2]')), EMPTY);
});

test('only well-formed entries survive', async () => {
  const dir = await marbleDirWith(JSON.stringify({
    realms: { Research: 'research', Bad: 7, '': 'x', Days: 'days' },
    latest: 42,
  }));
  assert.deepEqual(await readDriveSettings(dir), { ...EMPTY, realms: { Research: 'research', Days: 'days' } });
  const listed = await marbleDirWith(JSON.stringify({ realms: ['research'], latest: 'Days/today' }));
  assert.deepEqual(await readDriveSettings(listed), { ...EMPTY, latest: 'Days/today' });
});

test('apps are pages in the order given, each once, named by the page unless it says otherwise', async () => {
  const dir = await marbleDirWith(JSON.stringify({
    root: ' Marble ', workspace: 7,
    apps: [{ path: 'Days/today', name: 'My day', glyph: 'day' }, 'Tools/Agents', { path: 'Tools/Agents', name: 'Twice' }, { name: 'nowhere' }, 4],
  }));
  assert.deepEqual(await readDriveSettings(dir), {
    ...EMPTY,
    root: 'Marble',
    apps: [{ path: 'Days/today', name: 'My day', glyph: 'day' }, { path: 'Tools/Agents', name: 'Agents' }],
  });
});

test('a change keeps what this host does not know, one after another, and never writes over a file it cannot read', async () => {
  const dir = await marbleDirWith(JSON.stringify({ later: { kept: true }, latest: 'a' }));
  await Promise.all(['b', 'c', 'd'].map((next) => updateDriveSettings(dir, (raw) => ({ ...raw, latest: raw.latest + next }))));
  assert.deepEqual(JSON.parse(await fsp.readFile(path.join(dir, 'drive.json'), 'utf8')), { later: { kept: true }, latest: 'abcd' });

  const broken = await marbleDirWith('{ realms: nope');
  await assert.rejects(updateDriveSettings(broken, () => ({ latest: 'x' })));
  assert.equal(await fsp.readFile(path.join(broken, 'drive.json'), 'utf8'), '{ realms: nope');
});

test('settings follow a move, and say so only when something in them did', () => {
  const at = (p) => (p === 'Research' ? 'Drive/Research' : p?.startsWith('Research/') ? `Drive/${p}` : null);
  const raw = { realms: { Research: 'research', Fun: 'fun' }, latest: 'Days/today', workspace: 'Drive', apps: ['Research/Lab', { path: 'Agents', name: 'Agents' }], later: 1 };
  assert.deepEqual(followSettings(raw, at), {
    realms: { 'Drive/Research': 'research', Fun: 'fun' }, latest: 'Days/today', workspace: 'Drive', apps: ['Drive/Research/Lab', { path: 'Agents', name: 'Agents' }], later: 1,
  });
  assert.equal(followSettings({ latest: 'Days/today' }, at), null);
});

test('the default /today target names nobody\'s folder', () => {
  assert.equal(loadConfig({ MARBLE_DRIVE_ROOT: os.tmpdir() }).latestDoc, null);
});

// ------------------------------------------------------------------ the host

async function host(env = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-settings-host-'));
  const config = loadConfig({ MARBLE_DRIVE_ROOT: root, ...env });
  const drive = await createDrive(config, { log: { log() {}, error() {} } });
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const get = (route) => fetch(`http://127.0.0.1:${port}${route}`, { redirect: 'manual' });
  const settle = async (json) => {
    await fsp.mkdir(path.join(root, '.marble'), { recursive: true });
    await fsp.writeFile(path.join(root, '.marble', 'drive.json'), JSON.stringify(json));
  };
  return { root, drive, get, settle, close: () => drive.close() };
}

test('/drive/settings serves the drive\'s settings, and an empty answer when there are none', async (t) => {
  const h = await host();
  t.after(h.close);
  const answer = async () => (await h.get('/drive/settings')).json();
  assert.deepEqual(await answer(), { ...EMPTY, home: 'drive', seeded: {} });
  await h.settle({ realms: { Research: 'research' }, latest: 'Days/today' });
  assert.deepEqual(await answer(), { ...EMPTY, realms: { Research: 'research' }, latest: 'Days/today', home: 'drive', seeded: {} });
});

test('/today opens the environment\'s pick, then drive.json\'s, then the newest document', async (t) => {
  const h = await host();
  t.after(h.close);
  await h.drive.store.write('older', '<html><body>older</body></html>', { label: 'seeded' });
  await h.drive.store.write('Days/today', '<html><body>today</body></html>', { label: 'seeded' });
  await h.drive.store.write('newest', '<html><body>newest</body></html>', { label: 'seeded' });
  // Three writes can land in the same millisecond; say which is newest.
  const age = (doc, s) => fsp.utimes(path.join(h.root, `${doc}.mrbl`), new Date(Date.now() - s * 1000), new Date(Date.now() - s * 1000));
  await age('older', 300);
  await age('Days/today', 200);
  await age('newest', 100);
  assert.equal((await h.get('/today')).headers.get('location'), '/a/newest');

  await h.settle({ latest: 'Days/today' });
  assert.equal((await h.get('/today')).headers.get('location'), `/a/${encodeURIComponent('Days/today')}`);

  const pinned = await host({ MARBLE_DRIVE_LATEST_DOC: 'older' });
  t.after(pinned.close);
  await pinned.drive.store.write('older', '<html><body>older</body></html>', { label: 'seeded' });
  await pinned.drive.store.write('Days/today', '<html><body>today</body></html>', { label: 'seeded' });
  await pinned.settle({ latest: 'Days/today' });
  assert.equal((await pinned.get('/today')).headers.get('location'), '/a/older');
});

test('/drive/apps puts a page among the apps, moves it ahead of another, and takes it out', async (t) => {
  const h = await host();
  t.after(h.close);
  const post = async (body) => {
    const res = await fetch(new URL('/drive/apps', (await h.get('/drive/settings')).url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, apps: (await res.json()).apps?.map((a) => a.path) };
  };
  for (const doc of ['Agents', 'Days/today', 'Lab']) await h.drive.store.write(doc, '<html><body>x</body></html>', { label: 'seeded' });
  await h.settle({ apps: [{ path: 'Agents', name: 'Agents' }], later: 1 });
  assert.deepEqual(await post({ path: 'Lab' }), { status: 200, apps: ['Agents', 'Lab'] });
  assert.deepEqual(await post({ path: 'Lab' }), { status: 200, apps: ['Agents', 'Lab'] }, 'once');
  assert.deepEqual(await post({ path: 'Days/today', before: 'Lab' }), { status: 200, apps: ['Agents', 'Days/today', 'Lab'] });
  assert.deepEqual(await post({ path: 'Agents', on: false }), { status: 200, apps: ['Days/today', 'Lab'] });
  assert.equal((await post({ path: 'Nowhere' })).status, 404);
  assert.equal(JSON.parse(await fsp.readFile(path.join(h.root, '.marble', 'drive.json'), 'utf8')).later, 1);
});
