// The machine as it is this moment, for a page that watches it live (the
// owner's Agents page draws it beside the ledger's minutes, server/ledger.js).
//
// GET /usage/now answers with: the host's own memory (its JavaScript heap in
// use and that heap's limit, which is what a host dies of, and its rss), how
// long it has been up, the machine's memory (in use, available, swap and the
// pressure stall share), how busy its processors have been since the last
// look, what the drive's disk holds, who holds the memory (the host, the
// agents' turns, the browsers among those, everything else), and why the
// drive is up (tabs, work, asks).
//
// Cheap on purpose, since a tab may ask every few seconds: everything but the
// process list is a handful of small /proc reads (tens of microseconds), and
// the process list (a few milliseconds) is kept for `procsMs`.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hostHeapMB } from './ledger.js';

const MiB = 2 ** 20;
const GiB = 2 ** 30;

const round = (n, places = 0) => (n === null || n === undefined || !Number.isFinite(n) ? null : Number(n.toFixed(places)));

/** MemTotal, MemAvailable, SwapTotal and SwapFree from /proc/meminfo, in bytes. */
export function readMeminfo(text) {
  if (!text) return null;
  const kb = (name) => {
    const m = new RegExp(`^${name}:\\s*(\\d+)`, 'm').exec(text);
    return m ? Number(m[1]) * 1024 : null;
  };
  return { total: kb('MemTotal'), available: kb('MemAvailable'), swapTotal: kb('SwapTotal'), swapFree: kb('SwapFree') };
}

/** The first line of /proc/stat as busy and total ticks. */
export function readCpuTicks(text) {
  const m = /^cpu\s+(.+)$/m.exec(text ?? '');
  if (!m) return null;
  const n = m[1].trim().split(/\s+/).map(Number);
  const idle = (n[3] ?? 0) + (n[4] ?? 0);
  const total = n.slice(0, 8).reduce((a, b) => a + (b || 0), 0);
  return { busy: total - idle, total };
}

export function createMachineNow({
  proc = '/proc',
  disk = '/',
  read = (f) => fs.readFileSync(f, 'utf8'),
  heap = hostHeapMB,
  uptime = () => process.uptime(),
  pressure = () => null,
  processes = () => null,
  why = () => null,
  statfs = (p) => fs.statfsSync(p),
  cores = () => (os.availableParallelism?.() ?? os.cpus().length),
  load = () => os.loadavg(),
  now = Date.now,
  procsMs = 10_000,
} = {}) {
  const attempt = (fn) => {
    try {
      return fn() ?? null;
    } catch {
      return null;
    }
  };
  let lastTicks = attempt(() => readCpuTicks(read(path.join(proc, 'stat'))));
  let procsAt = -Infinity;
  let procsKept = null;

  return function machineNow() {
    const t = now();
    const mem = attempt(() => readMeminfo(read(path.join(proc, 'meminfo'))));
    const ticks = attempt(() => readCpuTicks(read(path.join(proc, 'stat'))));
    let busy = null;
    if (ticks && lastTicks && ticks.total > lastTicks.total) {
      busy = (100 * (ticks.busy - lastTicks.busy)) / (ticks.total - lastTicks.total);
    }
    if (ticks) lastTicks = ticks;
    if (t - procsAt >= procsMs) {
      procsKept = attempt(processes);
      procsAt = t;
    }
    const h = attempt(heap);
    const s = attempt(() => statfs(disk));
    const l = attempt(load);
    return {
      t: Math.round(t / 1000),
      host: {
        up: round(attempt(uptime)),
        heap: h ? { used: round(h.used), limit: round(h.limit) } : null,
        rss: h ? round(h.rss) : null,
      },
      memory: mem && mem.total
        ? {
            total: round(mem.total / MiB),
            used: round((mem.total - mem.available) / MiB),
            available: round(mem.available / MiB),
            swap: mem.swapTotal ? { total: round(mem.swapTotal / MiB), used: round((mem.swapTotal - (mem.swapFree ?? 0)) / MiB) } : null,
            pressure: attempt(pressure),
          }
        : null,
      cpu: { busy: round(busy, 1), cores: attempt(cores), load: l ? l.map((x) => round(x, 2)) : null },
      disk: s ? { total: round((s.blocks * s.bsize) / GiB, 1), used: round(((s.blocks - s.bfree) * s.bsize) / GiB, 1), free: round((s.bavail * s.bsize) / GiB, 1) } : null,
      procs: procsKept ? { host: procsKept.host, agents: procsKept.agents, browsers: procsKept.browsers, other: procsKept.other } : null,
      why: attempt(why),
    };
  };
}
