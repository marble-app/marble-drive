// A film or a sound no browser plays — an AVI, a WMV, an AMR voice memo —
// made into an MP4 or an M4A beside the drive's other bookkeeping, so it can
// be watched where it is. The file itself is never touched.
//
// The work is ffmpeg's, when this machine has one: MARBLE_DRIVE_FFMPEG, the
// PATH, or ~/.local/bin. A host without it answers `can` with false, and the
// viewer offers the download instead.
//
//   await can(file)    → whether this file is one it converts, here
//   await ask(file)    → { state: 'working' | 'ready' | 'failed' | 'none', done, error }
//   await ready(file)  → what sendFile takes, or null
//
// Copies are kept in `.marble/converted/`, named by the file's path and
// version, and the oldest go once they pass `keepBytes`.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { KINDS } from '../runtime/file-kinds.js';

const VIDEO = new Set(KINDS.video.exts.split(/\s+/).concat('ts'));
const AUDIO = new Set(KINDS.audio.exts.split(/\s+/));

export async function findFfmpeg(env = process.env) {
  const places = [env.MARBLE_DRIVE_FFMPEG, ...String(env.PATH ?? '').split(path.delimiter).map((dir) => dir && path.join(dir, 'ffmpeg')), path.join(os.homedir(), '.local/bin/ffmpeg')];
  for (const at of places) {
    if (at && (await fsp.access(at, fs.constants.X_OK).then(() => true, () => false))) return at;
  }
  return null;
}

export function createConverter({ dir, ffmpeg = findFfmpeg, keepBytes = 5 * 1024 ** 3 }) {
  let found = null;
  const tool = () => (found ??= ffmpeg());
  const jobs = new Map();
  // One film at a time: a second would only make both slower.
  let queue = Promise.resolve();

  const kind = (file) => (VIDEO.has(file.ext) ? 'video' : AUDIO.has(file.ext) ? 'audio' : null);
  const outOf = (file) => {
    const name = crypto.createHash('sha1').update(`${file.path}\n${file.bytes}\n${Math.round(file.modified ?? 0)}`).digest('hex').slice(0, 24);
    return path.join(dir, `${name}.${kind(file) === 'video' ? 'mp4' : 'm4a'}`);
  };
  const exists = (at) => fsp.stat(at).then((s) => s.isFile() && s, () => null);

  const can = async (file) => Boolean(kind(file) && (await tool()));

  async function sweep(keep) {
    const names = await fsp.readdir(dir).catch(() => []);
    const all = [];
    for (const name of names) {
      const at = path.join(dir, name);
      const s = await exists(at);
      if (s && at !== keep && !name.endsWith('.part')) all.push({ at, bytes: s.size, used: Math.max(s.atimeMs, s.mtimeMs) });
    }
    all.sort((a, b) => b.used - a.used);
    let sum = (await exists(keep))?.size ?? 0;
    for (const one of all) {
      sum += one.bytes;
      if (sum > keepBytes) await fsp.rm(one.at, { force: true });
    }
  }

  async function run(file, out, job) {
    await fsp.mkdir(dir, { recursive: true });
    const part = `${out}.part`;
    const film = [
      '-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
      // H.264 in this layout takes even sides only.
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '160k', '-f', 'mp4',
    ];
    const sound = ['-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', '192k', '-f', 'ipod'];
    const args = [
      '-hide_banner', '-nostdin', '-y',
      // Read this one file and nothing it names: a playlist dressed as a film
      // must not fetch an address or open another file on the machine.
      '-protocol_whitelist', 'file,pipe', '-i', `file:${file.at}`,
      ...(kind(file) === 'video' ? film : sound),
      '-movflags', '+faststart', '-progress', 'pipe:1', `file:${part}`,
    ];
    const bin = await tool();
    await new Promise((resolve, reject) => {
      const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;
      let said = '';
      let length = 0;
      child.stderr.on('data', (chunk) => {
        said = (said + chunk).slice(-8000);
        const m = !length && /Duration: (\d+):(\d+):(\d+)/.exec(said);
        if (m) length = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      });
      child.stdout.on('data', (chunk) => {
        const at = [...String(chunk).matchAll(/out_time_us=(\d+)/g)].pop();
        if (at && length) job.done = Math.min(0.99, Number(at[1]) / 1e6 / length);
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) return resolve();
        const last = said.trim().split('\n').pop()?.replaceAll(file.at, file.name);
        reject(new Error(last || `ffmpeg stopped with ${code}`));
      });
    }).then(() => fsp.rename(part, out), async (err) => {
      await fsp.rm(part, { force: true });
      throw err;
    });
    await sweep(out);
  }

  async function ask(file) {
    if (!(await can(file))) return { state: 'none' };
    const out = outOf(file);
    if (await exists(out)) return { state: 'ready', done: 1 };
    let job = jobs.get(out);
    if (!job) {
      job = { state: 'working', done: 0 };
      jobs.set(out, job);
      queue = queue.then(() => run(file, out, job)).then(
        () => jobs.delete(out),
        (err) => {
          Object.assign(job, { state: 'failed', error: err.message });
          // A minute later it may be asked for again.
          setTimeout(() => jobs.delete(out), 60_000).unref();
        },
      );
    }
    return { state: job.state, done: job.done, error: job.error };
  }

  async function ready(file) {
    const at = outOf(file);
    const s = kind(file) && (await exists(at));
    if (!s) return null;
    const ext = path.extname(at).slice(1);
    return { path: file.path, name: `${file.name}.${ext}`, ext, bytes: s.size, modified: s.mtimeMs, at, open: (range) => fs.createReadStream(at, range) };
  }

  return { can, ask, ready, close: () => { for (const job of jobs.values()) job.child?.kill(); } };
}
