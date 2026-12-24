import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { folderModel, pinDirs } from '../server/agent/folder-model.js';

async function drive() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folder-model-'));
  const put = async (rel, json) => {
    await fs.mkdir(path.join(root, rel, '.claude'), { recursive: true });
    await fs.writeFile(path.join(root, rel, '.claude', 'settings.json'), JSON.stringify(json));
  };
  return { root, put };
}

test('a document inside a pinned folder runs on the folder model, deepest folder first', async () => {
  const { root, put } = await drive();
  await put('Lab', { model: 'claude-opus-5-5[1m]', env: { ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5', SECRET: 'x' } });
  await put('Lab/Study', { model: 'claude-sonnet-5-5' });
  const deep = await folderModel({ driveRoot: root, target: 'Lab/Study/Runs/Board' });
  assert.equal(deep.model, 'claude-sonnet-5-5');
  const near = await folderModel({ driveRoot: root, target: 'Lab/Notes' });
  assert.equal(near.model, 'claude-opus-5-5[1m]');
  assert.deepEqual(near.env, { ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5' }, 'only the keys that pick a model');
  assert.equal(await folderModel({ driveRoot: root, target: 'Elsewhere/Doc' }), null);
  assert.equal(await folderModel({ driveRoot: root, target: null }), null);
});

test('a working directory with its own settings pins too; the drive root and paths outside it do not', async () => {
  const { root, put } = await drive();
  await put('', { model: 'claude-haiku-5-5' });
  await put('Repo', { model: 'claude-opus-5-5' });
  assert.equal(await folderModel({ driveRoot: root, target: 'Top' }), null, 'the CLI reads the top of the drive itself');
  assert.equal((await folderModel({ driveRoot: root, target: 'Top', cwd: path.join(root, 'Repo') })).model, 'claude-opus-5-5');
  assert.deepEqual(pinDirs({ driveRoot: root, target: '../etc/x' }), []);
});
