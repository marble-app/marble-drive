// server/hub/home-paths.js
// Where a drive lives on one of the owner's own machines, by name: the Mac
// (macOS, launchd) or the PC (Linux under WSL2, systemd). The real drive
// is "~/Marble Drive" on 4401; a trial drive (its name starts t-) sits beside it
// on 4402. macos/launchd/home.sh and linux/systemd/home.sh follow the same
// names.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const confDir = (home) => path.join(home, '.config', 'marble-drive');
export const isTrial = (name) => name.startsWith('t-');

/** The owner's drive on this machine: the one with hub settings here that is
 *  not a trial's. Null when there is none, or more than one (tools/owner.sh). */
export function ownDrive({ home = os.homedir() } = {}) {
  let files = [];
  try {
    files = fs.readdirSync(confDir(home));
  } catch {}
  const names = files.map((f) => /^hub-([a-z0-9-]+)\.env$/.exec(f)?.[1]).filter((n) => n && !isTrial(n));
  return names.length === 1 ? names[0] : null;
}

/** The owner's sprite: MARBLE_OWNER_SPRITE, or the line in owner-sprite beside
 *  the hub settings. Null when neither says. */
export function ownerSprite({ home = os.homedir(), env = process.env } = {}) {
  if (env.MARBLE_OWNER_SPRITE) return env.MARBLE_OWNER_SPRITE;
  try {
    return fs.readFileSync(path.join(confDir(home), 'owner-sprite'), 'utf8').split('\n')[0].trim() || null;
  } catch {
    return null;
  }
}

export function homePaths(name, { home = os.homedir(), platform = process.platform } = {}) {
  const mac = platform === 'darwin';
  return {
    root: path.join(home, isTrial(name) ? `Marble Drive (${name})` : 'Marble Drive'),
    hubEnv: path.join(confDir(home), `hub-${name}.env`),
    port: isTrial(name) ? 4402 : 4401,
    label: mac ? `com.marble.drive.home.${name}` : `marble-drive-home-${name}`,
    app: mac
      ? path.join(home, 'Library', 'Application Support', 'Marble Drive', 'app')
      : path.join(home, '.local', 'share', 'marble-drive', 'app'),
  };
}
