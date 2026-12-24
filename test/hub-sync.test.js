import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { EXCLUDES, PATIENCE, compare, down, looksWrong, rclone, rcloneEnv, readState, scan, trashPrefix, up } from '../server/hub/sync.js';

let hasRclone = true;
try { execFileSync('rclone', ['version'], { stdio: 'ignore' }); } catch { hasRclone = false; }
const needsRclone = { skip: hasRclone ? false : 'rclone is not installed' };

const tmp = (name) => fsp.mkdtemp(path.join(os.tmpdir(), `hub-${name}-`));
async function put(root, rel, text) {
  await fsp.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fsp.writeFile(path.join(root, rel), text);
}
async function tree(root) {
  const out = {};
  const walk = async (dir, rel) => {
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(path.join(dir, e.name), r);
      else out[r] = await fsp.readFile(path.join(dir, e.name), 'utf8');
    }
  };
  await walk(root, '');
  return out;
}
async function fixture() {
  const root = await tmp('drive');
  await put(root, 'notes.mrbl', '<html>notes</html>');
  await put(root, "Bryan's Days/Café — today.mrbl", '<html>day</html>');
  await put(root, "Design Don'ts.mrbl", '<html>donts</html>');
  await put(root, '.marble/notes.history.jsonl', '{"v":1}\n');
  await put(root, '.marble/agents/host.lock', '12345\n');
  await put(root, '.marble/usage/2026-09-30.jsonl', '{}\n');
  await put(root, '.marble/console/backups/admin-p2.json', '{}');
  return root;
}
async function settings() {
  return {
    HUB_DRIVE: 'bryan', HUB_MACHINE: 'mac', HUB_PASSPHRASE: 'correct horse', HUB_SALT: 'battery staple',
    HUB_BACKEND: 'local', HUB_LOCAL_DIR: await tmp('hub'), LEASE_URL: 'https://l', LEASE_TOKEN: 't',
  };
}
const at = (iso) => () => new Date(iso);

test('scan counts files and documents, and skips what is left out', async () => {
  const root = await fixture();
  const counts = await scan(root);
  assert.equal(counts.files, 4); // 3 documents + the history line
  assert.equal(counts.documents, 3);
  assert.ok(counts.newest > 0);
  assert.deepEqual(EXCLUDES, [
    '/.marble/agents/host.lock', '/.marble/usage/**', '/.marble/console/backups/**', '/.marble/uploads/**',
    '/.marble/converted/**',
    'node_modules/**', '.venv/**', '__pycache__/**', '.pytest_cache/**',
  ]);
});

test('scan leaves out folders a tool rebuilds, at any depth, and keeps .git', async () => {
  const root = await fixture();
  await put(root, 'Acme/kb/.venv/lib/site.py', 'x');
  await put(root, 'Acme/kb/orchard/__pycache__/cli.cpython-312.pyc', 'x');
  await put(root, 'Acme/kb/.pytest_cache/v/cache/lastfailed', '{}');
  await put(root, 'node_modules/left-pad/index.js', 'x');
  await put(root, 'Acme/.git/HEAD', 'ref: refs/heads/main\n');
  await put(root, 'Acme/kb/venv-notes.md', 'kept: only the folder name is left out');
  await put(root, 'Acme/kb/__pycache__.md', 'kept: a file, not a folder');
  const { files, byPath } = await scan(root);
  assert.equal(files, 7);
  assert.deepEqual(Object.keys(byPath).filter((rel) => rel.startsWith('Acme/')).sort(),
    ['Acme/.git/HEAD', 'Acme/kb/__pycache__.md', 'Acme/kb/venv-notes.md']);
  // A file list from before this release named them: they are neither sent nor removed.
  const listed = { ...byPath, 'Acme/kb/.venv/lib/old.py': [1, 1], 'node_modules/x/y.js': [1, 1] };
  assert.deepEqual(compare(byPath, listed), { differ: [], extra: [] });
});

test('an upload still arriving is left out, and one in an older file list is neither sent nor removed', async () => {
  const root = await fixture();
  await put(root, '.marble/uploads/09cccb9216aed14ff276e8d5.part', 'half a video');
  await put(root, '.marble/uploads/09cccb9216aed14ff276e8d5.json', '{}');
  await put(root, 'Videos/talk.mp4', 'a finished upload');
  const { files, byPath } = await scan(root);
  assert.equal(files, 5);
  assert.deepEqual(Object.keys(byPath).filter((rel) => rel.includes('uploads') || rel.startsWith('Videos/')), ['Videos/talk.mp4']);
  const listed = { ...byPath, '.marble/uploads/c5faeffaa5b4b465bc2d723a.part': [1, 1] };
  assert.deepEqual(compare(byPath, listed), { differ: [], extra: [] });
});

test('on R2 a file set aside is copied in parts, so a big one answers within PATIENCE', async () => {
  const run = async () => ({ stdout: 'obscured\n' });
  const s = { HUB_DRIVE: 'bryan', HUB_BACKEND: 'r2', R2_BUCKET: 'b', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', HUB_PASSPHRASE: 'p', HUB_SALT: 'q' };
  const env = await rcloneEnv(s, run);
  assert.equal(env.RCLONE_CONFIG_HUBRAW_TYPE, 's3');
  assert.equal(env.RCLONE_CONFIG_HUBRAW_COPY_CUTOFF, '64Mi');
  assert.equal(PATIENCE.RCLONE_TIMEOUT, '10s', 'the patience it has to fit');
});

test('a round trip leaves rebuilt folders on both sides alone', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await put(root, 'proj/.venv/bin/python', 'x');
  await put(root, 'proj/main.py', 'print(1)');
  assert.equal((await up({ root, settings: s, epoch: 1 })).ok, true);
  const other = await tmp('other');
  await put(other, 'proj/node_modules/kept-here.js', 'mine');
  const back = await down({ root: other, settings: s, trashRoot: await tmp('trash') });
  assert.equal(back.matches, true);
  const got = await tree(other);
  assert.equal(got['proj/main.py'], 'print(1)');
  assert.equal(got['proj/.venv/bin/python'], undefined);
  assert.equal(got['proj/node_modules/kept-here.js'], 'mine');
  // A full sync (no file list) leaves them out too.
  const fresh = await tmp('fresh');
  await rclone(['delete', 'hub:manifest.json'], await rcloneEnv(s));
  const full = await down({ root: fresh, settings: s, trashRoot: await tmp('trash') });
  assert.ok(full.full);
  assert.equal((await tree(fresh))['proj/.venv/bin/python'], undefined);
});

test('looksWrong: no documents, or under half the files, is refused', () => {
  assert.match(looksWrong({ files: 10, documents: 0 }, null), /no documents/);
  assert.match(looksWrong({ files: 40, documents: 3 }, { files: 100 }), /under half/);
  assert.equal(looksWrong({ files: 60, documents: 3 }, { files: 100 }), null);
  assert.equal(looksWrong({ files: 1, documents: 1 }, null), null);
});

test('round trip keeps odd names, and leaves the excluded files out', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  const result = await up({ root, settings: s, epoch: 3, now: at('2026-09-30T10:00:00Z') });
  assert.equal(result.ok, true);
  assert.deepEqual(result.state, { home: 'mac', epoch: 3, seq: 1, at: '2026-09-30T10:00:00.000Z', files: 4, documents: 3 });

  const other = await tmp('other');
  const back = await down({ root: other, settings: s, trashRoot: await tmp('trash') });
  assert.equal(back.ok, true);
  assert.equal(back.matches, true);
  assert.deepEqual(await tree(other), {
    'notes.mrbl': '<html>notes</html>',
    "Bryan's Days/Café — today.mrbl": '<html>day</html>',
    "Design Don'ts.mrbl": '<html>donts</html>',
    '.marble/notes.history.jsonl': '{"v":1}\n',
  });
});

test('the hub holds no readable names or contents', needsRclone, async () => {
  const s = await settings();
  await up({ root: await fixture(), settings: s, epoch: 0 });
  const raw = await tree(path.join(s.HUB_LOCAL_DIR, 'bryan', 'data'));
  const text = JSON.stringify(raw);
  for (const secret of ['Bryan', 'notes', 'Café', '<html>']) assert.ok(!text.includes(secret), `hub shows "${secret}"`);
});

test('a download keeps what the other machine left out, and sets aside what it replaces', needsRclone, async () => {
  const s = await settings();
  await up({ root: await fixture(), settings: s, epoch: 0 });
  const here = await tmp('here');
  await put(here, '.marble/agents/host.lock', 'mine\n');
  await put(here, '.marble/usage/2026-09-30.jsonl', 'mine\n');
  await put(here, 'notes.mrbl', '<html>old notes</html>');
  const trashRoot = await tmp('trash');
  await down({ root: here, settings: s, trashRoot, now: at('2026-09-30T11:00:00Z') });
  const after = await tree(here);
  assert.equal(after['.marble/agents/host.lock'], 'mine\n');
  assert.equal(after['.marble/usage/2026-09-30.jsonl'], 'mine\n');
  assert.equal(after['notes.mrbl'], '<html>notes</html>');
  assert.deepEqual(await tree(trashRoot), { '20260930T110000Z/notes.mrbl': '<html>old notes</html>' });
});

test('a second upload puts what it deleted in the hub trash, and counts on', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  await fsp.rm(path.join(root, "Design Don'ts.mrbl"));
  const second = await up({ root, settings: s, epoch: 0, now: at('2026-09-30T12:00:00Z') });
  assert.equal(second.state.seq, 2);
  const env = await rcloneEnv(s);
  const trash = (await rclone(['lsf', '-R', 'hub:trash'], env)).stdout;
  assert.match(trash, /20260930T120000Z\/Design Don'ts\.mrbl/);
});

test('refuses to upload an empty drive', needsRclone, async () => {
  const s = await settings();
  await up({ root: await fixture(), settings: s, epoch: 0 });
  const empty = await tmp('empty');
  const result = await up({ root: empty, settings: s, epoch: 0 });
  assert.equal(result.ok, false);
  assert.match(result.why, /no documents/);
  const other = await tmp('other');
  await down({ root: other, settings: s, trashRoot: await tmp('trash') });
  assert.equal((await tree(other))['notes.mrbl'], '<html>notes</html>');
});

test('refuses to download from an empty hub', needsRclone, async () => {
  const s = await settings();
  const here = await fixture();
  const result = await down({ root: here, settings: s, trashRoot: await tmp('trash') });
  assert.equal(result.ok, false);
  assert.match(result.why, /no upload yet/);
  assert.equal((await tree(here))['notes.mrbl'], '<html>notes</html>');
});

test('trashPrefix names the encrypted folder the trash lands in', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  await fsp.rm(path.join(root, "Design Don'ts.mrbl"));
  await up({ root, settings: s, epoch: 0 });
  const prefix = await trashPrefix({ settings: s });
  assert.match(prefix, /^bryan\/data\/[a-z0-9]+\/$/);
  const [, , folder] = prefix.split('/');
  const inside = await fsp.readdir(path.join(s.HUB_LOCAL_DIR, 'bryan', 'data', folder));
  assert.equal(inside.length, 1); // the one upload stamp
});

test('the passphrase and salt reach rclone obscure on stdin, never on argv', async () => {
  const calls = [];
  const run = async (args, env, opts = {}) => { calls.push({ args, input: opts.input }); return { stdout: 'obscured\n' }; };
  const s = { ...(await settings()), HUB_PASSPHRASE: '-starts-with-dash', HUB_SALT: '--salt' };
  const env = await rcloneEnv(s, run);
  assert.equal(env.RCLONE_CONFIG_HUB_PASSWORD, 'obscured');
  assert.deepEqual(calls.map((c) => c.args), [['obscure', '-'], ['obscure', '-']]);
  assert.deepEqual(calls.map((c) => c.input), ['-starts-with-dash', '--salt']);
});

test('a passphrase that starts with a dash round-trips through rclone', needsRclone, async () => {
  const s = { ...(await settings()), HUB_PASSPHRASE: '-p secret', HUB_SALT: '-s' };
  const env = await rcloneEnv(s);
  assert.equal((await rclone(['reveal', env.RCLONE_CONFIG_HUB_PASSWORD], {})).stdout.trim(), '-p secret');
  assert.equal((await rclone(['reveal', env.RCLONE_CONFIG_HUB_PASSWORD2], {})).stdout.trim(), '-s');
  const root = await fixture();
  assert.equal((await up({ root, settings: s, epoch: 0 })).ok, true);
});

// R2 (rclone's s3 backend) answers `cat` of a missing object with exit 0 and
// no output, where the local backend errors. Seen on the first real bucket.
test('an empty answer from the hub means no upload yet, as R2 gives it', async () => {
  const settings = { HUB_DRIVE: 'bryan', HUB_BACKEND: 'local', HUB_LOCAL_DIR: '/x' };
  assert.equal(await readState({ settings, env: {}, run: async () => ({ stdout: '', stderr: '' }) }), null);
  assert.equal(await readState({ settings, env: {}, run: async () => ({ stdout: ' \n', stderr: '' }) }), null);
  assert.deepEqual(await readState({ settings, env: {}, run: async () => ({ stdout: '{"seq":3}', stderr: '' }) }), { seq: 3 });
});

// ------------------------------------------------------------ the file list
// R2 answers each request in up to seconds, and a plain sync asks once per
// file, so the hub keeps an encrypted list of what it holds (hub:manifest.json)
// and each side moves only what differs from it.

/** rclone, counting which subcommands were run. */
function counting(after = async () => {}) {
  const calls = [];
  const run = async (args, env, opts) => {
    calls.push(args[0]);
    const out = await rclone(args, env, opts);
    await after(args);
    return out;
  };
  const moves = () => calls.filter((c) => c === 'copy' || c === 'move' || c === 'sync' || c === 'copyto' || c === 'moveto');
  return { run, calls, moves };
}
const shown = (t) => Object.fromEntries(Object.entries(t).filter(([rel]) => !rel.startsWith('.marble/agents/') && !rel.startsWith('.marble/usage/') && !rel.startsWith('.marble/console/')));
const hubCat = async (s, target) => (await rclone(['cat', target], await rcloneEnv(s))).stdout;

test('scan also lists each file with its size and mtime', async () => {
  const root = await fixture();
  await fsp.utimes(path.join(root, 'notes.mrbl'), 1_700_000_000.25, 1_700_000_000.25);
  const { byPath } = await scan(root);
  assert.deepEqual(Object.keys(byPath).sort(), [".marble/notes.history.jsonl", "Bryan's Days/Café — today.mrbl", "Design Don'ts.mrbl", 'notes.mrbl']);
  assert.deepEqual(byPath['notes.mrbl'], [18, 1_700_000_000_250]);
});

test('a sealed op-log segment is an ordinary file: it uploads once, then never differs', async () => {
  const { createOpLog } = await import('../server/oplog.js');
  const root = await fixture();
  const log = createOpLog({ dir: path.join(root, '.marble'), maxBytes: 300 });
  const edit = (i) => log.append('notes', [{ type: 'setText', id: 'a', text: `edit ${i} ${'x'.repeat(60)}` }], { client: 'tab' });
  for (let i = 0; i < 4; i += 1) await edit(i);
  const first = (await scan(root)).byPath;
  const sealed = Object.keys(first).filter((rel) => /^\.marble\/notes@\d+-\d+\.ops\.jsonl$/.test(rel));
  assert.ok(sealed.length >= 1, Object.keys(first).join(', '));

  // More edits: the active log changes, the sealed segments do not.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await edit(5);
  const second = (await scan(root)).byPath;
  const { differ } = compare(second, first);
  assert.ok(differ.includes('.marble/notes.ops.jsonl'));
  for (const rel of sealed) assert.ok(!differ.includes(rel), `${rel} would upload again`);
});

test('compare: what differs, what is extra, and a 1 ms tolerance on mtimes', () => {
  const want = { a: [1, 1000], b: [2, 2000], c: [3, 3000], d: [4, 4000] };
  const have = { a: [1, 1000], b: [2, 2001], c: [3, 3002], e: [5, 5000], '.marble/agents/host.lock': [1, 1] };
  assert.deepEqual(compare(want, have), { differ: ['c', 'd'], extra: ['e'] });
  assert.deepEqual(compare({ a: [1, 1000] }, { a: [2, 1000] }), { differ: ['a'], extra: [] });
  assert.deepEqual(compare({ a: [1, 1000] }, { a: [1, 1000] }), { differ: [], extra: [] });
});

test('an upload with nothing changed moves nothing, and still counts on', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const c = counting();
  const second = await up({ root, settings: s, epoch: 0, run: c.run });
  assert.equal(second.ok, true);
  assert.equal(second.state.seq, 2);
  assert.equal(second.changed, 0);
  assert.equal(second.deleted, 0);
  assert.deepEqual(c.moves(), []);
  assert.equal(JSON.parse(await hubCat(s, 'hub:manifest.json')).seq, 2);
});

test('a changed, a new and a deleted file each reach the hub; the old versions go to its trash', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0, now: at('2026-09-30T10:00:00Z') });
  await put(root, 'notes.mrbl', '<html>notes, edited</html>');
  await put(root, 'Ideas/new one.mrbl', '<html>new</html>');
  await put(root, '#tag.mrbl', '<html>hash</html>'); // a line --files-from would read as a comment
  await put(root, ' lead.mrbl', '<html>lead</html>'); // and one it would trim
  await fsp.rm(path.join(root, "Design Don'ts.mrbl"));
  const c = counting();
  const second = await up({ root, settings: s, epoch: 0, run: c.run, now: at('2026-09-30T12:00:00Z') });
  assert.equal(second.ok, true);
  assert.equal(second.changed, 4);
  assert.equal(second.deleted, 1);
  assert.deepEqual(c.moves().sort(), ['copy', 'move']);

  const other = await tmp('other');
  const back = await down({ root: other, settings: s, trashRoot: await tmp('trash') });
  assert.equal(back.matches, true);
  assert.deepEqual(await tree(other), shown(await tree(root)));
  assert.equal(await hubCat(s, 'hub:trash/20260930T120000Z/notes.mrbl'), '<html>notes</html>');
  assert.equal(await hubCat(s, "hub:trash/20260930T120000Z/Design Don'ts.mrbl"), '<html>donts</html>');
});

test('a file replaced by an older copy of different content still uploads', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  await put(root, 'notes.mrbl', '<html>NOTES</html>'); // the same size
  await fsp.utimes(path.join(root, 'notes.mrbl'), new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'));
  const second = await up({ root, settings: s, epoch: 0 });
  assert.equal(second.changed, 1);
  const other = await tmp('other');
  await down({ root: other, settings: s, trashRoot: await tmp('trash') });
  assert.equal((await tree(other))['notes.mrbl'], '<html>NOTES</html>');
});

test('a download into a drive that holds most of it fetches only what differs, and sets extras aside', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const here = await tmp('here');
  const trashRoot = await tmp('trash');
  await down({ root: here, settings: s, trashRoot, now: at('2026-09-30T10:00:00Z') });
  await put(here, 'notes.mrbl', '<html>changed here</html>');
  await fsp.rm(path.join(here, "Design Don'ts.mrbl"));
  await put(here, 'Stray/stray.mrbl', '<html>stray</html>');
  await put(here, '.marble/agents/host.lock', 'mine\n');

  const c = counting();
  const back = await down({ root: here, settings: s, trashRoot, run: c.run, now: at('2026-09-30T11:00:00Z') });
  assert.equal(back.ok, true);
  assert.equal(back.fetched, 2);
  assert.equal(back.removed, 1);
  assert.equal(back.matches, true);
  assert.deepEqual(c.moves(), ['copy']);
  const after = await tree(here);
  assert.deepEqual(shown(after), shown(await tree(root)));
  assert.equal(after['.marble/agents/host.lock'], 'mine\n');
  assert.deepEqual(await tree(path.join(trashRoot, '20260930T110000Z')), {
    'notes.mrbl': '<html>changed here</html>',
    'Stray/stray.mrbl': '<html>stray</html>',
  });
});

test('a hub uploaded before the file list still downloads, by a full sync', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  await rclone(['deletefile', 'hub:manifest.json'], await rcloneEnv(s));
  const c = counting();
  const other = await tmp('other');
  const back = await down({ root: other, settings: s, trashRoot: await tmp('trash'), run: c.run });
  assert.equal(back.ok, true);
  assert.equal(back.matches, true);
  assert.deepEqual(c.moves(), ['sync']);
  assert.deepEqual(await tree(other), shown(await tree(root)));
  // and the next upload writes the list again
  const again = await up({ root, settings: s, epoch: 0 });
  assert.equal(again.ok, true);
  assert.equal(JSON.parse(await hubCat(s, 'hub:manifest.json')).seq, 2);
});

test('a download says it does not match when a file differs afterwards', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const other = await tmp('other');
  const c = counting(async (args) => {
    if (args[0] === 'copy') await put(other, 'notes.mrbl', '<html>tampered with</html>');
  });
  const back = await down({ root: other, settings: s, trashRoot: await tmp('trash'), run: c.run });
  assert.equal(back.ok, true);
  assert.equal(back.matches, false);
});

// ------------------------------------------------------------ fix round 1

/** An upload the way it was before the file list: sync, then state.json. A
 *  release from before this change, or a rollback, still writes the hub so. */
async function oldUp(root, s) {
  const env = await rcloneEnv(s);
  const last = await readState({ settings: s, env });
  await rclone(['sync', root, 'hub:drive', ...EXCLUDES.flatMap((p) => ['--exclude', p])], env);
  const counts = await scan(root);
  const state = { ...last, seq: last.seq + 1, files: counts.files, documents: counts.documents };
  await rclone(['rcat', `hubraw:${path.join(s.HUB_LOCAL_DIR, s.HUB_DRIVE)}/state.json`], env, { input: JSON.stringify(state) });
}

test('a file list behind state.json is not trusted: down and up sync in full', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const here = await tmp('here');
  const trashRoot = await tmp('trash');
  await down({ root: here, settings: s, trashRoot, now: at('2026-09-30T10:00:00Z') });
  await put(root, 'notes.mrbl', '<html>the day\'s edits</html>');
  await put(root, 'Later.mrbl', '<html>later</html>');
  await oldUp(root, s); // state seq 2; the list still says seq 1

  const c = counting();
  const back = await down({ root: here, settings: s, trashRoot, run: c.run, now: at('2026-09-30T11:00:00Z') });
  assert.deepEqual(c.moves(), ['sync']);
  assert.match(back.full, /does not match/);
  assert.equal(back.matches, true);
  assert.deepEqual(shown(await tree(here)), shown(await tree(root)));

  await put(root, 'notes.mrbl', '<html>more edits</html>');
  const c2 = counting();
  const next = await up({ root, settings: s, epoch: 0, run: c2.run });
  assert.deepEqual(c2.moves(), ['sync']);
  assert.match(next.full, /does not match/);
  assert.equal(next.state.seq, 3);
  assert.equal(JSON.parse(await hubCat(s, 'hub:manifest.json')).seq, 3);
  const c3 = counting();
  await up({ root, settings: s, epoch: 0, run: c3.run });
  assert.deepEqual(c3.moves(), [], 'the fresh list is trusted again');
});

// A list ahead of state.json is left by an upload cut off between its two
// writes; trusting it would let an older release, which then writes state
// N+1 without a list, leave a list that looks current. It costs one full pass.
test('a file list ahead of state.json is not trusted either', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const env = await rcloneEnv(s);
  const list = JSON.parse(await hubCat(s, 'hub:manifest.json'));
  await rclone(['rcat', 'hub:manifest.json'], env, { input: JSON.stringify({ ...list, seq: 2 }) });
  const c = counting();
  const back = await down({ root: await tmp('other'), settings: s, trashRoot: await tmp('trash'), run: c.run });
  assert.deepEqual(c.moves(), ['sync']);
  assert.match(back.full, /does not match/);
  assert.equal(back.matches, true);
  const c2 = counting();
  const next = await up({ root, settings: s, epoch: 0, run: c2.run });
  assert.deepEqual(c2.moves(), ['sync']);
  assert.equal(next.state.seq, 2);
  assert.equal(JSON.parse(await hubCat(s, 'hub:manifest.json')).seq, 2);
});

test('an upload moves deletions to the trash before it copies changes', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  await put(root, 'notes.mrbl', '<html>notes, edited</html>');
  await fsp.rm(path.join(root, "Design Don'ts.mrbl"));
  const c = counting();
  await up({ root, settings: s, epoch: 0, run: c.run });
  assert.deepEqual(c.moves(), ['move', 'copy']);
});

test('a download sets extras aside before it fetches', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const here = await tmp('here');
  await put(here, 'stray.mrbl', '<html>stray</html>');
  let strayAtCopy = null;
  const c = counting();
  const run = async (args, env, opts) => {
    if (args[0] === 'copy') strayAtCopy = await fsp.stat(path.join(here, 'stray.mrbl')).then(() => true, () => false);
    return c.run(args, env, opts);
  };
  const back = await down({ root: here, settings: s, trashRoot: await tmp('trash'), run });
  assert.equal(strayAtCopy, false);
  assert.equal(back.matches, true);
});

const caseInsensitive = await (async () => {
  const dir = await tmp('case');
  await fsp.writeFile(path.join(dir, 'a'), '');
  return fsp.stat(path.join(dir, 'A')).then(() => true, () => false);
})();

test('a case-only rename downloads onto a case-insensitive disk', { skip: !hasRclone ? 'rclone is not installed' : !caseInsensitive && 'this disk is case-sensitive' }, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  const here = await tmp('here');
  const trashRoot = await tmp('trash');
  await down({ root: here, settings: s, trashRoot, now: at('2026-09-30T10:00:00Z') });
  await fsp.rename(path.join(root, 'notes.mrbl'), path.join(root, 'x.tmp'));
  await fsp.rename(path.join(root, 'x.tmp'), path.join(root, 'Notes.mrbl'));
  await up({ root, settings: s, epoch: 0 });
  const back = await down({ root: here, settings: s, trashRoot, now: at('2026-09-30T11:00:00Z') });
  assert.equal(back.matches, true);
  assert.ok((await fsp.readdir(here)).includes('Notes.mrbl'));
  assert.equal((await tree(here))['Notes.mrbl'], '<html>notes</html>');
});

test('a name with a line break cannot go in a list, so that pass syncs in full', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  await up({ root, settings: s, epoch: 0 });
  await put(root, 'two\nlines.mrbl', '<html>odd</html>');
  const c = counting();
  const second = await up({ root, settings: s, epoch: 0, run: c.run });
  assert.deepEqual(c.moves(), ['sync']);
  assert.match(second.full, /line break/);
  const c2 = counting();
  const other = await tmp('other');
  const back = await down({ root: other, settings: s, trashRoot: await tmp('trash'), run: c2.run });
  assert.deepEqual(c2.moves(), ['sync']);
  assert.match(back.full, /line break/);
  assert.equal(back.matches, true);
  assert.equal((await tree(other))['two\nlines.mrbl'], '<html>odd</html>');
});

// A request R2 leaves hanging is given up and retried within seconds, not
// waited out for rclone's default five minutes.
test('every rclone call gives up on a stalled request quickly and retries', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hub-fake-rclone-'));
  const fake = path.join(dir, 'rclone');
  await fsp.writeFile(fake, '#!/bin/sh\nenv | grep "^RCLONE_\\(TIMEOUT\\|CONTIMEOUT\\|LOW_LEVEL_RETRIES\\)=" | sort\n', { mode: 0o755 });
  const before = process.env.MARBLE_RCLONE;
  process.env.MARBLE_RCLONE = fake;
  try {
    const { stdout } = await rclone(['version'], {});
    assert.deepEqual(stdout.trim().split('\n'), ['RCLONE_CONTIMEOUT=5s', 'RCLONE_LOW_LEVEL_RETRIES=20', 'RCLONE_TIMEOUT=10s']);
    assert.deepEqual(PATIENCE, { RCLONE_TIMEOUT: '10s', RCLONE_CONTIMEOUT: '5s', RCLONE_LOW_LEVEL_RETRIES: '20' });
  } finally {
    if (before === undefined) delete process.env.MARBLE_RCLONE;
    else process.env.MARBLE_RCLONE = before;
  }
});

test('scan counts every file in a directory larger than one stretch between yields', async () => {
  const root = await tmp('wide');
  await Promise.all(Array.from({ length: 1234 }, (_, i) => put(root, `wide/${i}.txt`, 'x')));
  await put(root, 'a.mrbl', '<html></html>');
  const { files, documents, byPath } = await scan(root);
  assert.equal(files, 1235);
  assert.equal(documents, 1);
  assert.deepEqual(byPath['wide/7.txt'].slice(0, 1), [1]);
});

test('scan hands the event loop back while it walks', async () => {
  const root = await tmp('yields');
  await Promise.all(Array.from({ length: 1200 }, (_, i) => put(root, `d${i % 6}/${i}.txt`, 'x')));
  let ran = 0;
  const ticker = setInterval(() => (ran += 1), 0);
  const scanning = scan(root);
  await new Promise((resolve) => setImmediate(resolve));
  const during = ran;
  await scanning;
  clearInterval(ticker);
  assert.ok(ran > during, 'a timer ran before the scan finished');
});

test('an upload lists the drive from the scan it is handed', needsRclone, async () => {
  const s = await settings();
  const root = await fixture();
  const seen = await scan(root);
  await put(root, 'later.mrbl', '<html>later</html>');
  const result = await up({ root, settings: s, epoch: 0, seen });
  assert.equal(result.ok, true);
  assert.equal(result.counts.files, seen.files);
  const manifest = JSON.parse(await hubCat(s, 'hub:manifest.json'));
  assert.equal('later.mrbl' in manifest.files, false);
  // The next upload, from a fresh scan, carries what the handed one missed.
  const next = await up({ root, settings: s, epoch: 0 });
  assert.equal(next.changed, 1);
});
