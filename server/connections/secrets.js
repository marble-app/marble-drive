// What a connection signs in with: OAuth clients, access and refresh tokens,
// pasted personal tokens. Never in the drive. A backup copies `.marble/`, and
// a token in settings.json would ride along with it. This file lives under the
// owner's config folder (MARBLE_DRIVE_CONNECTIONS_FILE, server/config.js), one
// per drive, mode 600, and nothing the host serves ever returns a value from
// it: the routes say only whether a connection is signed in.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const readFile = (file) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
};

export function createSecretStore({ file }) {
  let cache = null;
  let chain = Promise.resolve();

  const all = () => {
    if (!cache) cache = readFile(file);
    return cache;
  };

  async function flush() {
    await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, `${JSON.stringify(all(), null, 2)}\n`, { mode: 0o600 });
    await fsp.rename(tmp, file);
    await fsp.chmod(file, 0o600).catch(() => {});
  }

  /** Serialised, so a token refresh and a removal never write over each other. */
  const serial = (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };

  return {
    file,
    get: (id) => (all()[id] ? { ...all()[id] } : null),
    /** Merge `patch` into the connection's secrets; a null value drops that field. */
    patch: (id, patch) => serial(async () => {
      const next = { ...(all()[id] ?? {}) };
      for (const [key, value] of Object.entries(patch ?? {})) {
        if (value === null || value === undefined || value === '') delete next[key];
        else next[key] = value;
      }
      cache = { ...all(), [id]: next };
      await flush();
      return { ...next };
    }),
    remove: (id) => serial(async () => {
      if (!all()[id]) return;
      const { [id]: _gone, ...rest } = all();
      cache = rest;
      await flush();
    }),
  };
}
