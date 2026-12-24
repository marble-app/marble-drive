// The Drive's storage meter: what the drive takes on its disk (everything
// under the root, links not followed), and the disk's size and room left.

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createStorage } from '../server/storage.js';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

async function tree() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-storage-'));
  await fsp.mkdir(path.join(root, 'a', 'b'), { recursive: true });
  await fsp.mkdir(path.join(root, '.marble', 'history'), { recursive: true });
  await fsp.writeFile(path.join(root, 'one.mrbl'), 'x'.repeat(10_000));
  await fsp.writeFile(path.join(root, 'a', 'b', 'two.bin'), Buffer.alloc(50_000, 1));
  await fsp.writeFile(path.join(root, '.marble', 'history', 'h.jsonl'), 'y'.repeat(20_000));
  return root;
}

test('counts every file under the root, .marble included, and not what a link points at', async () => {
  const root = await tree();
  const outside = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-storage-out-'));
  await fsp.writeFile(path.join(outside, 'big.bin'), Buffer.alloc(500_000, 1));
  await fsp.symlink(outside, path.join(root, 'runs'));

  const s = await createStorage({ root }).read();
  assert.equal(s.files, 3);
  assert.ok(s.used >= 80_000, `used ${s.used}`);
  assert.ok(s.used < 400_000, `the linked folder was counted: ${s.used}`);
  assert.ok(s.total > 0);
  assert.ok(s.free > 0 && s.free <= s.total);
});

test('a measurement is kept for a while, and fresh asks again', async () => {
  const root = await tree();
  let t = 1_000;
  const storage = createStorage({ root, maxAgeMs: 60_000, now: () => t });
  const first = await storage.read();
  await fsp.writeFile(path.join(root, 'three.mrbl'), 'z');
  t += 1_000;
  assert.equal((await storage.read()).files, first.files);
  assert.equal((await storage.read({ fresh: true })).files, first.files + 1);
  t += 120_000;
  await fsp.writeFile(path.join(root, 'four.mrbl'), 'z');
  assert.equal((await storage.read()).files, first.files + 2);
});

test('an outer volume gives the total, and the smaller room of the two', async () => {
  const root = await tree();
  const s = await createStorage({ root, volume: os.tmpdir() }).read();
  const outer = await fsp.statfs(os.tmpdir());
  assert.equal(s.total, outer.blocks * outer.bsize);
  assert.ok(s.free <= outer.bavail * outer.bsize);
});

test('GET /drive/storage answers the owner', async () => {
  const root = await tree();
  const drive = await createDrive(loadConfig({ MARBLE_DRIVE_ROOT: root }), { log: { log() {}, error() {} }, agents: false });
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  try {
    const res = await fetch(`http://127.0.0.1:${port}/drive/storage?fresh=1`);
    assert.equal(res.status, 200);
    const body = await res.json();
    for (const key of ['used', 'files', 'total', 'free', 'at']) assert.equal(typeof body[key], 'number', key);
    assert.ok(body.files >= 3);
  } finally {
    await drive.close();
  }
});
