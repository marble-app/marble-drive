// Moving a document changes its address, and what pointed at the old address
// has to still land: a kept link forwards, however many moves ago it was
// kept; a folder's move carries what is under it; a name taken again belongs
// to the new document; and the Drive's pins follow in its own file.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createMoves } from '../server/moves.js';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-moves-'));
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

const quiet = { log() {}, error() {} };
const drive = await createDrive(loadConfig(), { log: quiet, agents: false });
const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
const base = `http://127.0.0.1:${port}`;
test.after(() => drive.close());

const DOC = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body data-marble-id="b"><p data-marble-id="p">${title}</p></body></html>`;
const DRIVE = `<!doctype html><html><head><meta charset="utf-8"><title>My Drive</title></head><body data-marble-id="b">
<ul class="pins" id="pins" data-marble-id="pins">
  <li class="pin" data-marble-id="p1" data-path="Research/atlas" data-kind="doc"><span data-marble-id="p1l">atlas</span></li>
  <li class="pin" data-marble-id="p2" data-path="Travel" data-kind="folder"><span data-marble-id="p2l">Travel</span></li>
  <li class="pin" data-marble-id="p3" data-path="Travel/plans" data-kind="doc"><span data-marble-id="p3l">plans</span></li>
</ul></body></html>`;

const move = async (from, to) => {
  const res = await fetch(`${base}/drive/move`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to }) });
  assert.ok(res.ok, `${res.status} ${await res.text()}`);
};
const where = async (p) => {
  const res = await fetch(`${base}/a/${encodeURIComponent(p)}`, { redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location') };
};

test('the record: a chain resolves to its end, a folder carries its contents, and moving back undoes nothing twice', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moves-'));
  const moves = createMoves({ dir });
  await moves.note('a', 'b');
  await moves.note('b', 'Folder/c');
  assert.equal(await moves.resolve('a'), 'Folder/c');
  assert.equal(await moves.resolve('b'), 'Folder/c');
  await moves.note('Folder', 'Other', 'folder');
  assert.equal(await moves.resolve('a'), 'Other/c', 'through a folder move too');
  assert.equal(await moves.resolve('Folder/x/y'), 'Other/x/y');
  // Back where it started: its first address is live again, and nothing loops.
  await moves.note('Other/c', 'a');
  assert.equal(await moves.resolve('a'), null);
  assert.equal(await moves.resolve('nowhere'), null);
  // It is a file, read again by the next host.
  assert.equal(await createMoves({ dir }).resolve('b'), 'a');
});

test('a page that left a folder before the folder moved is found where it went, not where the folder did', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moves-'));
  const moves = createMoves({ dir });
  await moves.note('Lab/Rating', 'Lab/Step 1/Rating');
  await moves.note('Lab', 'Drive/Lab', 'folder');
  const there = new Set(['Drive/Lab/Step 1/Rating', 'Drive/Lab/Notes']);
  const find = (at) => moves.resolve(at, (p) => there.has(p));
  assert.equal(await find('Lab/Rating'), 'Drive/Lab/Step 1/Rating');
  assert.equal(await find('Lab/Notes'), 'Drive/Lab/Notes');
  assert.equal(await find('Lab/Gone'), null, 'and what is nowhere is nowhere');
  // A new page of the old name, there when the folder moved, is the nearer answer.
  there.add('Drive/Lab/Rating');
  assert.equal(await find('Lab/Rating'), 'Drive/Lab/Rating');
});

test('an old address forwards to where the document went, and the Drive\'s pins follow it', async () => {
  await drive.createDocument('drive', DRIVE, { label: 'test' });
  await drive.createDocument('Research/atlas', DOC('Atlas'), { label: 'test' });
  await drive.createDocument('Travel/plans', DOC('Plans'), { label: 'test' });

  await move('Research/atlas', 'Archive/atlas');
  assert.deepEqual(await where('Research/atlas'), { status: 302, location: `/a/${encodeURIComponent('Archive/atlas')}` });
  assert.equal((await where('Archive/atlas')).status, 200);

  await move('Travel', 'Trips');
  assert.deepEqual(await where('Travel/plans'), { status: 302, location: `/a/${encodeURIComponent('Trips/plans')}` });

  const pins = await drive.store.read('drive');
  assert.match(pins, /data-marble-id="p1"[^>]*data-path="Archive\/atlas"/);
  assert.match(pins, /data-marble-id="p2"[^>]*data-path="Trips"/);
  assert.match(pins, /data-marble-id="p3"[^>]*data-path="Trips\/plans"/);

  // A new document at an old address is that document, not a forward.
  await drive.createDocument('Research/atlas', DOC('A new atlas'), { label: 'test' });
  assert.equal((await where('Research/atlas')).status, 200);
  // And an address nothing ever lived at is still nothing.
  assert.equal((await where('never/was')).status, 404);
});

test('an old address keeps its question, so a link into a page still lands on the place it named', async () => {
  await drive.createDocument('Agents', DOC('Agents'), { label: 'test' });
  await move('Agents', 'Apps/Agents');
  const res = await fetch(`${base}/a/Agents?open=abc&x=1`, { redirect: 'manual' });
  assert.equal(res.headers.get('location'), `/a/${encodeURIComponent('Apps/Agents')}?open=abc&x=1`);
});

test('a file is found at the address it had before its folder moved, unless something new is there', async () => {
  const at = (...p) => path.join(ROOT, ...p);
  await fsp.mkdir(at('Garden', 'photos'), { recursive: true });
  await fsp.writeFile(at('Garden', 'photos', 'bed.txt'), 'the north bed');
  const read = async (p) => {
    const res = await fetch(`${base}/drive/file?path=${encodeURIComponent(p)}`);
    return res.ok ? res.text() : res.status;
  };
  assert.equal(await read('Garden/photos/bed.txt'), 'the north bed');
  await move('Garden', 'Work/Garden');
  assert.equal(await read('Work/Garden/photos/bed.txt'), 'the north bed');
  assert.equal(await read('Garden/photos/bed.txt'), 'the north bed');
  assert.equal((await fetch(`${base}/view/${encodeURIComponent('Garden/photos/bed.txt')}`)).status, 200);
  assert.equal(await read('Garden/photos/other.txt'), 404);
  await fsp.mkdir(at('Garden', 'photos'), { recursive: true });
  await fsp.writeFile(at('Garden', 'photos', 'bed.txt'), 'a new one');
  assert.equal(await read('Garden/photos/bed.txt'), 'a new one');
});

test('the settings, the record of app pages, and everything the Drive page keeps by path follow a move', async () => {
  const marble = path.join(ROOT, '.marble');
  await fsp.writeFile(path.join(marble, 'drive.json'), JSON.stringify({ realms: { Lab: 'research' }, latest: 'Lab/today', apps: [{ path: 'Lab/Bench', name: 'Bench' }] }));
  await fsp.writeFile(path.join(marble, 'apps.json'), JSON.stringify({ seeded: { drive: 'drive', console: 'Lab/Bench' }, docs: { 'Lab/Bench': { app: 'console', version: 'v1' } } }));
  for (const doc of ['Lab/Bench', 'Lab/today']) await drive.createDocument(doc, DOC(doc), { label: 'test' });
  await drive.putDocument('drive', DRIVE.replace('</body>', '<ul data-marble-id="tints"><li data-marble-id="t1" class="folder-tint" data-path="Lab" data-hex="#123456"></li></ul></body>'), { label: 'test', event: 'changed' });

  await move('Lab', 'Drive/Lab');
  const settings = await (await fetch(`${base}/drive/settings`)).json();
  assert.deepEqual(settings.realms, { 'Drive/Lab': 'research' });
  assert.equal(settings.latest, 'Drive/Lab/today');
  assert.deepEqual(settings.apps.map((a) => [a.path, a.name]), [['Drive/Lab/Bench', 'Bench']]);
  assert.equal(settings.seeded.console, 'Drive/Lab/Bench');
  assert.deepEqual(Object.keys(JSON.parse(await fsp.readFile(path.join(marble, 'apps.json'), 'utf8')).docs), ['Drive/Lab/Bench']);
  assert.match(await drive.store.read('drive'), /data-marble-id="t1"[^>]*data-path="Drive\/Lab"/);
});

test('the Drive page can move too: the front door still opens it, and its pins still follow', async () => {
  await move('drive', 'Apps/Drive');
  const door = await fetch(`${base}/`, { redirect: 'manual', headers: { cookie: '' } });
  assert.equal(door.headers.get('location'), `/a/${encodeURIComponent('Apps/Drive')}`);
  assert.equal((await (await fetch(`${base}/drive/settings`)).json()).home, 'Apps/Drive');
  await move('Research/atlas', 'Drive/atlas');
  assert.match(await drive.store.read('Apps/Drive'), /data-marble-id="p1"[^>]*data-path="Drive\/atlas"/);
});

test('an app and the folder of its files share a name, and move one after the other', async () => {
  await drive.createDocument('Watch', DOC('Watch'), { label: 'test' });
  await drive.createDocument('Watch/log', DOC('Log'), { label: 'test' });
  await move('Watch', 'Apps/Watch');
  assert.equal((await where('Watch/log')).status, 200, 'the folder is still where it was');
  await move('Watch', 'Apps/Watch');
  assert.equal((await where('Apps/Watch')).status, 200);
  assert.equal((await where('Watch')).location, `/a/${encodeURIComponent('Apps/Watch')}`);
  assert.equal((await where('Watch/log')).location, `/a/${encodeURIComponent('Apps/Watch/log')}`);
  await drive.createDocument('Tide', DOC('Tide'), { label: 'test' });
  const res = await fetch(`${base}/drive/move`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'Tide', to: 'Apps/Watch' }) });
  assert.equal(res.ok, false, 'but never over a document of that name');
});
