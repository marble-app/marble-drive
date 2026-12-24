// How much room the drive takes, and how much the disk under it has left.
//
// `used` is everything under the drive's root, `.marble` included (history,
// agents, blobs, trash): the bytes the drive actually costs, the same count
// `du` gives. Symlinks are not followed, the same as the hub's scan, so a run
// directory kept outside the drive behind a link is not counted.
//
// `total` and `free` are the disk's. A drive whose disk is itself a file on a
// bigger one (WSL's virtual disk on C:, say) runs out when the outer one does,
// so `volume` names a path on that outer disk: its size is the total, and the
// free space is whichever of the two has less.
//
// Walking a drive of tens of thousands of files takes a second or two, so a
// measurement is kept for `maxAgeMs` and only one walk runs at a time.

import fsp from 'node:fs/promises';
import path from 'node:path';

export function createStorage({ root, volume = null, maxAgeMs = 60_000, now = Date.now } = {}) {
  let last = null;
  let running = null;

  async function disk(at) {
    try {
      const s = await fsp.statfs(at);
      return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
    } catch {
      return null;
    }
  }

  async function walk(dir) {
    let bytes = 0;
    let files = 0;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return { bytes, files };
    }
    for (const entry of entries) {
      const at = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const inner = await walk(at);
        bytes += inner.bytes;
        files += inner.files;
      } else if (entry.isFile()) {
        const st = await fsp.lstat(at).catch(() => null);
        if (!st) continue;
        // What it takes on disk, as `du` counts it; the length where the
        // filesystem does not say.
        bytes += st.blocks ? st.blocks * 512 : st.size;
        files += 1;
      }
    }
    return { bytes, files };
  }

  async function measure() {
    const [{ bytes, files }, own, outer] = await Promise.all([
      walk(root),
      disk(root),
      volume ? disk(volume) : null,
    ]);
    const base = outer ?? own;
    const free = own && outer ? Math.min(own.free, outer.free) : base?.free ?? null;
    return {
      used: bytes,
      files,
      total: base?.total ?? null,
      free,
      at: now(),
    };
  }

  /** The latest measurement, taken again when it is older than `maxAgeMs`
   *  or when `fresh` asks for it. */
  async function read({ fresh = false } = {}) {
    if (!fresh && last && now() - last.at < maxAgeMs) return last;
    running ??= measure()
      .then((m) => (last = m))
      .finally(() => {
        running = null;
      });
    return running;
  }

  return { read };
}
