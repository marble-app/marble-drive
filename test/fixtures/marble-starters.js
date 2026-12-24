// Marble's own starters, written by its command line (`marble new <name>
// --starter <starter>`): pages whose parts declare themselves, with the 0.4
// runtime inside.
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { enginePath } from '../../server/engine.js';

export const STARTERS = ['app', 'bills', 'groceries', 'day', 'jobs', 'recipe', 'savings'];

export async function starter(name) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-starter-'));
  try {
    await promisify(execFile)(process.execPath, [enginePath('bin/marble.js'), 'new', name, '--starter', name], { cwd: dir, env: { ...process.env, MARBLE_APPS: dir } });
    return await fsp.readFile(path.join(dir, `${name}.mrbl`), 'utf8');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}
