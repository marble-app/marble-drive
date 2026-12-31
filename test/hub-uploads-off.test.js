// test/hub-uploads-off.test.js
// HUB_UPLOADS=off: the host serves, never asks the lease for an upload, writes
// nothing to the hub, and the tools that go through the hub refuse.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('with uploads off the host serves and leaves the hub alone', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'huo-'));
  const root = path.join(dir, 'drive');
  await fsp.mkdir(root);
  const hub = path.join(dir, 'hub');
  const file = path.join(dir, 'hub-dora.env');
  await fsp.writeFile(file, [
    'HUB_DRIVE=dora', 'HUB_MACHINE=pc', 'HUB_PASSPHRASE=p', 'HUB_SALT=s', 'LEASE_URL=http://127.0.0.1:1', 'LEASE_TOKEN=t',
    'HUB_BACKEND=local', `HUB_LOCAL_DIR=${hub}`, 'HUB_UPLOADS=off', '',
  ].join('\n'));
  const free = http.createServer();
  await new Promise((r) => free.listen(0, '127.0.0.1', r));
  const port = String(free.address().port);
  await new Promise((r) => free.close(r));
  const env = {
    ...process.env, MARBLE_DRIVE_ROOT: root, PORT: port, HOST: '127.0.0.1', MARBLE_HUB_ENV: file,
    MARBLE_DRIVE_AGENTS: '0', MARBLE_DRIVE_APP_UPDATES: '0', MARBLE_DRIVE_SECRET: '',
  };
  const child = spawn(process.execPath, ['bin/marble-drive.js', 'serve'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
      up = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
    }
    assert.ok(up, `the host answered /health\n${out}`);
    await fetch(`http://127.0.0.1:${port}/no-such-route`, { method: 'POST', body: '{}' }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1_000));
    assert.match(out, /uploads are off/);
    // An uploader would have said the lease is unreachable by now.
    assert.doesNotMatch(out, /upload waits|uploading dora/);
    await assert.rejects(fsp.stat(hub), { code: 'ENOENT' });
  } finally {
    child.kill('SIGTERM');
  }
  for (const command of ['up', 'down', 'state']) {
    const ran = spawnSync(process.execPath, ['tools/drive-sync.mjs', command, '--root', root], { env, encoding: 'utf8' });
    assert.equal(ran.status, 1);
    assert.match(ran.stderr, /HUB_UPLOADS=off/);
  }
});
