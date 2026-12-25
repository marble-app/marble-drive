// The Mac's folders reach the PC as settings, never as a path in this
// repository: tools/home-secrets.sh and linux/systemd/home.sh, run for real
// against a throwaway home, with stand-ins for what only the PC has.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const SRC = path.dirname(REPO);
const MAC_SRC = '/Users/ana/code/marble-things';

function pc(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-pc-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bin = path.join(home, 'stand-ins');
  const conf = path.join(home, '.config/marble-drive');
  for (const dir of [bin, conf, path.join(home, 'Desktop'), path.join(home, '.local/share/marble-drive/app/current')]) fs.mkdirSync(dir, { recursive: true });
  for (const [name, body] of [['uname', 'echo Linux'], ['systemctl', 'exit 0'], ['loginctl', 'echo yes'], ['curl', 'echo ok']]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }
  // home.sh asks whether `current` is a link, as a release leaves it.
  const current = path.join(home, '.local/share/marble-drive/app/current');
  fs.rmdirSync(current);
  fs.symlinkSync(REPO, current);
  const run = (script, args, input = '') => {
    const out = spawnSync('bash', [path.join(REPO, script), ...args], {
      input, encoding: 'utf8', env: { HOME: home, USER: 'ana', PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(out.status, 0, out.stderr);
  };
  const unit = path.join(home, '.config/systemd/user/marble-drive-home-ana.service');
  return {
    home, conf, run, unit,
    prefixes: () => fs.readFileSync(unit, 'utf8').match(/MARBLE_PROJECT_PREFIXES=([^"]*)"/)[1],
  };
}

test('the PC maps the Mac folder its settings name, and only the sprite without one', (t) => {
  const { conf, run, prefixes } = pc(t);
  run('linux/systemd/home.sh', ['restart', 'ana']);
  assert.equal(prefixes(), `/home/sprite/src=${SRC}`);
  fs.writeFileSync(path.join(conf, 'pc-ana.env'), `A=1\nMARBLE_MAC_SRC=${MAC_SRC}\n`);
  run('linux/systemd/home.sh', ['restart', 'ana']);
  assert.equal(prefixes(), `/home/sprite/src=${SRC},${MAC_SRC}=${SRC}`);
});

test('a unit installed before the setting existed keeps the folder it names', (t) => {
  const { run, unit, prefixes } = pc(t);
  fs.mkdirSync(path.dirname(unit), { recursive: true });
  fs.writeFileSync(unit, `Environment="MARBLE_PROJECT_PREFIXES=/home/sprite/src=/old,${MAC_SRC}=/old"\n`);
  for (let i = 0; i < 2; i += 1) {
    run('linux/systemd/home.sh', ['restart', 'ana']);
    assert.equal(prefixes(), `/home/sprite/src=${SRC},${MAC_SRC}=${SRC}`);
  }
});

test('unpacking turns the Mac paths into the PC ones and keeps where they were', (t) => {
  const { home, conf, run } = pc(t);
  const pass = 'a long passphrase\n';
  const carry = (mac) => {
    fs.writeFileSync(path.join(conf, 'hub-ana.env'), 'HUB_MACHINE=mac\n');
    fs.writeFileSync(path.join(conf, 'mac-ana.env'), mac);
    run('tools/home-secrets.sh', ['pack', 'ana'], pass + pass);
    run('tools/home-secrets.sh', ['unpack', path.join(home, 'Desktop/marble-ana-settings.enc'), 'ana'], pass);
    return fs.readFileSync(path.join(conf, 'pc-ana.env'), 'utf8');
  };
  assert.equal(
    carry(`MARBLE_DRIVE_CONSOLE_SRC=${MAC_SRC}\nKEYS=/Users/ana/keys\n`),
    `MARBLE_DRIVE_CONSOLE_SRC=${SRC}\nKEYS=${home}/keys\nMARBLE_MAC_SRC=${MAC_SRC}\n`,
  );
  assert.equal(carry('KEYS=/Users/ana/keys\n'), `KEYS=${home}/keys\n`, 'no checkouts named');
  assert.equal(carry('PLAIN=1\n'), 'PLAIN=1\n', 'no Mac path at all');
});

test('the owner’s drive and sprite come from this machine’s settings, the same in shell and node', async (t) => {
  const { ownDrive, ownerSprite, homePaths } = await import('../server/hub/home-paths.js');
  const { home, conf } = pc(t);
  const ask = (what, env = {}) => spawnSync('bash', [path.join(REPO, 'tools/owner.sh'), what], { encoding: 'utf8', env: { HOME: home, PATH: process.env.PATH, ...env } });
  const both = (drive, sprite) => {
    assert.deepEqual([ask('drive').stdout.trim() || null, ownDrive({ home })], [drive, drive]);
    assert.deepEqual([ask('sprite').stdout.trim() || null, ownerSprite({ home, env: {} })], [sprite, sprite]);
  };
  both(null, null);
  assert.equal(ask('drive').status, 2);
  fs.writeFileSync(path.join(conf, 'hub-t-ana.env'), '');
  fs.writeFileSync(path.join(conf, 'hub-ana.env.fly'), '');
  both(null, null);
  fs.writeFileSync(path.join(conf, 'hub-ana.env'), '');
  fs.writeFileSync(path.join(conf, 'owner-sprite'), 'ana-1\n');
  both('ana', 'ana-1');
  assert.equal(ask('sprite', { MARBLE_OWNER_SPRITE: 'ana-2' }).stdout.trim(), 'ana-2');
  fs.writeFileSync(path.join(conf, 'hub-ben.env'), '');
  both(null, 'ana-1');
  assert.deepEqual(['ana', 't-ana'].map((n) => homePaths(n, { home }).port), [4401, 4402]);
});
