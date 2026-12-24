// A folder can keep its own Claude model, the way Claude Code itself does: a
// `.claude/settings.json` (or `settings.local.json`) in the folder with a
// `model`, and an `env` that says what the CLI's aliases mean there
// (`ANTHROPIC_DEFAULT_OPUS_MODEL`, …).
//
// The CLI reads that file only from the directory it starts in, and Marble
// starts most turns at the top of the drive and passes the chat's own pick as
// `--model`, which beats any settings file. So a turn on a document inside such
// a folder would run on whatever the chat picked, and a subagent the turn asks
// for by alias (`opus`) on whatever that alias means today. This reads the
// file the way the CLI would have, had the turn started in that folder: from
// the document's folder up to the top of the drive, the deepest file that
// names a model winning, and then the turn's own working directory.
//
// The folder wins over the chat's pick on purpose. A pin is put there for
// work that has to stay on one model (a study's runs, a knowledge base's
// labels), and a chat opened on the newest model should not change that
// without anyone noticing.

import fs from 'node:fs/promises';
import path from 'node:path';

// Only the keys that say which model runs. Anything else in a folder's env is
// the CLI's business when it starts there, not Marble's to carry elsewhere.
const MODEL_ENV = /^(ANTHROPIC_MODEL|ANTHROPIC_DEFAULT_[A-Z0-9]+_MODEL|ANTHROPIC_SMALL_FAST_MODEL|CLAUDE_CODE_SUBAGENT_MODEL)$/;
const FILES = ['settings.local.json', 'settings.json'];

async function readPin(dir) {
  const found = { model: null, env: {} };
  for (const name of FILES) {
    let json;
    try {
      json = JSON.parse(await fs.readFile(path.join(dir, '.claude', name), 'utf8'));
    } catch {
      continue;
    }
    if (!found.model && typeof json?.model === 'string' && json.model.trim()) found.model = json.model.trim();
    for (const [key, value] of Object.entries(json?.env ?? {})) {
      if (MODEL_ENV.test(key) && typeof value === 'string' && value.trim() && !(key in found.env)) found.env[key] = value.trim();
    }
  }
  return found.model || Object.keys(found.env).length ? found : null;
}

/** The folders a turn on `target` (a document path inside the drive) would
 *  have read settings from, deepest first, and then `cwd`. */
export function pinDirs({ driveRoot, target = null, cwd = null }) {
  const dirs = [];
  const root = driveRoot ? path.resolve(driveRoot) : null;
  const doc = typeof target === 'string' ? target.replace(/^\/+/, '') : '';
  if (root && doc && !doc.split('/').includes('..')) {
    let dir = path.dirname(path.join(root, doc));
    while (dir.startsWith(root) && dir !== root) {
      dirs.push(dir);
      dir = path.dirname(dir);
    }
  }
  // The top of the drive is where the CLI starts anyway, and reads it itself.
  if (cwd && path.resolve(cwd) !== root && !dirs.includes(path.resolve(cwd))) dirs.push(path.resolve(cwd));
  return dirs;
}

/** `{ model, env, folder }` for the deepest folder that pins a model, or null. */
export async function folderModel({ driveRoot, target = null, cwd = null }) {
  let env = {};
  for (const dir of pinDirs({ driveRoot, target, cwd })) {
    const pin = await readPin(dir);
    if (!pin) continue;
    env = { ...pin.env, ...env };
    if (pin.model) return { model: pin.model, env, folder: dir };
  }
  return Object.keys(env).length ? { model: null, env, folder: null } : null;
}
