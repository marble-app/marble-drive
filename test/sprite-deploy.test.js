// tools/sprite-deploy.sh decides what to deploy before it touches a sprite, and
// --print-plan says what that is and stops. Stubs stand in for the machine: a
// `claude` that is old (as the Sprites image's is), an `npm` that has every
// version, a `sprite` that fails loudly if anything reaches for a real sprite,
// and a `hostname` that says which machine this is.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(REPO, 'tools', 'sprite-deploy.sh');
const PIN = (await fsp.readFile(path.join(REPO, 'tools', 'sprite', 'claude-version'), 'utf8')).trim();

async function plan(args, { host = 'my-laptop' } = {}) {
  const bin = await fsp.mkdtemp(path.join(os.tmpdir(), 'deploy-plan-'));
  const stub = (name, body) => fsp.writeFile(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  await stub('claude', 'echo "2.1.1 (Claude Code)"');
  await stub('npm', 'exit 0');
  await stub('sprite', 'echo "sprite was called: $*" >&2; exit 9');
  await stub('hostname', `echo ${host}`);
  return spawnSync('bash', [SCRIPT, ...args, '--print-plan'], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    encoding: 'utf8',
  });
}

test('the Claude version comes from the repo pin, not from whatever claude this machine has', async () => {
  assert.match(PIN, /^\d+\.\d+\.\d+$/);
  const run = await plan(['t-someone', '--local']);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, new RegExp(`claude: ${PIN.replace(/\./g, '\\.')}\\b`));
  assert.doesNotMatch(run.stdout, /claude: 2\.1\.1\b/);
  assert.doesNotMatch(run.stderr, /sprite was called/);
});

test('--claude still overrides the pin', async () => {
  const run = await plan(['t-someone', '--local', '--claude', '9.9.9']);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /claude: 9\.9\.9\b/);
});

// Deploying to the machine this runs on (admin-p1, from one of its own
// conversations) must not switch at once: it hands the switch to marble-switch,
// which waits until no agent is working. From anywhere else it switches now.
test('a deploy to this very machine switches when idle; from anywhere else, now', async () => {
  const here = await plan(['admin-p1', '--local'], { host: 'admin-p1' });
  assert.equal(here.status, 0, here.stderr);
  assert.match(here.stdout, /switch: when no agent is working/);
  const there = await plan(['admin-p1', '--local'], { host: 'my-laptop' });
  assert.match(there.stdout, /switch: now/);
});

// From a laptop, --when-idle asks for the same wait, for a drive someone is
// using: a switch now would cut off the turns running on it.
test('--when-idle waits for idle from anywhere', async () => {
  const run = await plan(['admin-p1', '--local', '--when-idle'], { host: 'my-laptop' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /switch: when no agent is working/);
});

// A sprite holds no login to the repository, so a deploy of a
// pushed commit sends the code itself: the sprite is never told to fetch it.
test('a deploy of a commit packs that commit here and sends it to the sprite', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'deploy-commit-'));
  const git = (cwd, ...args) => {
    const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const repo = path.join(root, 'marble-drive');
  await fsp.cp(path.join(REPO, 'tools'), path.join(repo, 'tools'), { recursive: true });
  await fsp.writeFile(path.join(repo, 'package.json'), '{"name":"pushed"}');
  git(root, 'init', '-q', '--bare', 'origin.git');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'pushed');
  git(repo, 'remote', 'add', 'origin', path.join(root, 'origin.git'));
  git(repo, 'push', '-q', 'origin', 'main');
  await fsp.writeFile(path.join(repo, 'package.json'), '{"name":"not committed"}');

  const bin = path.join(root, 'bin');
  await fsp.mkdir(bin);
  const stub = (name, body) => fsp.writeFile(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  await stub('npm', 'exit 0');
  await stub('hostname', 'echo my-laptop');
  // Keeps every file it is sent under its own name, and every command.
  await stub('sprite', `echo "$*" >> "${root}/calls"
while [[ $# -gt 0 ]]; do
  [[ "$1" == --file ]] && cp "\${2%%:*}" "${root}/$(basename "\${2#*:}" | sed -E 's/^[0-9TZ]+-[0-9a-f]{7}\\.tgz$/sent.tgz/')"
  shift
done
exit 0`);
  const run = spawnSync('bash', [path.join(repo, 'tools', 'sprite-deploy.sh'), 't-someone', '--marble', '1.2.3', '--no-checkpoint'], {
    env: { ...process.env, MARBLE_DIR: root, PATH: `${bin}:${process.env.PATH}` },
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const calls = await fsp.readFile(path.join(root, 'calls'), 'utf8');
  assert.match(calls, /release\.sh stage \S+ tar:\/home\/sprite\/app\/incoming\/\S+\.tgz @bdhmin\/marble@1\.2\.3 /);
  assert.doesNotMatch(calls, /git:/);
  const sent = spawnSync('tar', ['xzOf', path.join(root, 'sent.tgz'), 'package.json'], { encoding: 'utf8' });
  assert.equal(sent.stdout, '{"name":"pushed"}', 'the commit, not the working copy');
});
