// A drive's own ledger: one line for every minute it is awake.
//
// Nothing can watch the fleet from outside for free: the Sprites API answers
// only "now", Fly has no API for the bill, and the Console runs on a sprite
// that sleeps. But a drive's host runs exactly while the drive is awake, which
// is exactly while Fly bills it. So the host writes down, once a minute, what
// the machine used and why it was up, and the Console gathers the lines later
// (docs/superpowers/specs/2026-09-25-console-dashboard-design.md).
//
// A line: { t, dt, cpu, mem, used, total, procs, disk, heap, why, turns, opens, relieved, wake }
//   t      end of the minute, unix seconds
//   dt     awake seconds it covers (a freeze ends a minute early and adds nothing)
//   cpu    CPU-seconds the whole machine used (cgroup cpu.stat)
//   mem    GB of memory the machine holds, file cache included (memory.current)
//   used   GB in use by programs (MemTotal − MemAvailable); which of the two Fly
//          bills is settled by comparing with a real bill
//   total  GB the machine has (MemTotal); a sprite's may grow under load
//
// A drive in a service of its own with a memory limit (one of other people's
// drives on the owner's PC, server/cgroup.js) counts that service instead of
// the machine: cpu and mem are its cgroup's, used is what its programs hold
// (less the cache the kernel can drop), and total is its limit.
//   procs  MB held at the minute's end by the host, the agents' turns, the
//          browsers among those, and everything else (server/memory-guard.js)
//   heap   the host process itself, in MB: the most of its JavaScript heap in
//          use at any look in the minute, the heap's limit, and the most it
//          held in all (rss). A host that reaches its limit dies ("JavaScript
//          heap out of memory") and takes every open turn with it, and its rss
//          says little about that: V8 lets a big heap fill before it collects.
//   disk   GB used on the drive's filesystem
//   why    the most seen in the minute of: tabs with live streams, tabs someone
//          used, work holding the sprite up, work waiting on a question
//   relieved  times the memory guard stopped something an agent ran
//   wake   on the first line after a sleep or a start: "warm" (the process was
//          frozen and carried on), "cold" (the machine booted), "restart" (a
//          new host on the same boot: a deploy or a settings change)
//
// One file per UTC day in <drive>/.marble/usage, kept 90 days. The ledger must
// never break a drive: a failed write is logged once and dropped.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import v8 from 'node:v8';

import { cgroupMemory, ownCgroup } from './cgroup.js';

const GiB = 2 ** 30;
const MiB = 2 ** 20;
const DAY = 24 * 60 * 60 * 1000;
const FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
// A machine up for less than this when the host starts has just booted.
const FRESH_BOOT_S = 300;

const round = (n, places = 3) => (n === null || n === undefined || !Number.isFinite(n) ? null : Number(n.toFixed(places)));
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** What the machine can say about itself, each null where it cannot. `own`
 *  is the drive's own cgroup when it has a limit (found unless `cgroup` is
 *  named), and then the numbers are that cgroup's. */
export function systemReaders({ cgroup = null, proc = '/proc', disk = '/', read = (f) => fs.readFileSync(f, 'utf8'), own = cgroup ? null : ownCgroup({ proc }) } = {}) {
  const dir = own ?? cgroup ?? '/sys/fs/cgroup';
  const attempt = (fn) => {
    try {
      const v = fn();
      return v === undefined || Number.isNaN(v) ? null : v;
    } catch {
      return null;
    }
  };
  const meminfo = () => {
    const text = read(path.join(proc, 'meminfo'));
    const kb = (name) => Number((new RegExp(`^${name}:\\s*(\\d+)`, 'm').exec(text) || [])[1]);
    return { total: kb('MemTotal'), available: kb('MemAvailable') };
  };
  return {
    cpuSeconds: () => attempt(() => {
      const m = /^usage_usec\s+(\d+)/m.exec(read(path.join(dir, 'cpu.stat')));
      return m ? Number(m[1]) / 1e6 : null;
    }),
    memGB: () => attempt(() => Number(read(path.join(dir, 'memory.current')).trim()) / GiB),
    usedGB: () => attempt(() => {
      if (own) {
        const m = cgroupMemory(own, (f) => attempt(() => read(f)));
        return m ? m.used / GiB : null;
      }
      const { total, available } = meminfo();
      return total && Number.isFinite(available) ? (total - available) / 2 ** 20 : null;
    }),
    diskGB: () => attempt(() => {
      const s = fs.statfsSync(disk);
      return ((s.blocks - s.bfree) * s.bsize) / GiB;
    }),
    bootId: () => attempt(() => read(path.join(proc, 'sys', 'kernel', 'random', 'boot_id')).trim() || null),
    uptimeSeconds: () => attempt(() => Number(read(path.join(proc, 'uptime')).split(/\s+/)[0])),
    heapMB: () => attempt(() => hostHeapMB()),
  };
}

/** This process's own memory in MB: its JavaScript heap in use, the most
 *  that heap may grow to (--max-old-space-size), and all it holds (rss). */
export function hostHeapMB() {
  const h = v8.getHeapStatistics();
  return { used: h.used_heap_size / MiB, limit: h.heap_size_limit / MiB, rss: process.memoryUsage.rss() / MiB };
}

/** Lines thinned to one per `every` minutes, for a chart over days: amounts
 *  the machine spent add up (dt, cpu, turns, opens, relieved), what it held
 *  keeps its most (used, procs, heap, why), and the rest is the bucket's last.
 *  A wake inside the bucket is kept, so a restart is never thinned away. */
export function thinLines(lines, every = 1) {
  const span = Math.max(1, Math.floor(every)) * 60;
  if (span === 60) return lines;
  const out = [];
  let bucket = null;
  let key = null;
  const add = (a, b) => (a === null || a === undefined ? b ?? null : b === null || b === undefined ? a : a + b);
  const most = (a, b) => (a === null || a === undefined ? b ?? null : b === null || b === undefined ? a : Math.max(a, b));
  const mostOf = (a, b) => {
    if (!a) return b ? { ...b } : b ?? null;
    if (!b) return a;
    const m = { ...a };
    for (const [k, v] of Object.entries(b)) m[k] = k === 'limit' ? v : most(a[k], v);
    return m;
  };
  for (const line of lines) {
    const k = Math.floor((line.t - 1) / span);
    if (!bucket || k !== key) {
      if (bucket) out.push(bucket);
      bucket = { ...line, procs: line.procs ? { ...line.procs } : line.procs ?? null, heap: line.heap ? { ...line.heap } : line.heap ?? null, why: line.why ? { ...line.why } : line.why ?? null };
      key = k;
      continue;
    }
    bucket.t = line.t;
    for (const f of ['dt', 'cpu', 'turns', 'opens', 'relieved']) bucket[f] = add(bucket[f], line[f]);
    bucket.used = most(bucket.used, line.used);
    bucket.mem = most(bucket.mem, line.mem);
    for (const f of ['total', 'disk']) bucket[f] = line[f] ?? bucket[f];
    bucket.procs = mostOf(bucket.procs, line.procs);
    bucket.heap = mostOf(bucket.heap, line.heap);
    bucket.why = mostOf(bucket.why, line.why);
    bucket.wake = bucket.wake ?? line.wake ?? null;
  }
  if (bucket) out.push(bucket);
  return out;
}

export function createLedger({
  dir,
  readers = systemReaders(),
  why = () => ({ tabs: 0, looking: 0, work: 0, asks: 0 }),
  processes = () => null,
  now = Date.now,
  tickMs = 15_000,
  lineMs = 60_000,
  keepDays = 90,
  schedule = setInterval,
  log = console,
} = {}) {
  let lastWall = now();
  let lastCpu = readers.cpuSeconds();
  let wake = null;
  let failed = false;
  let writes = Promise.resolve();
  const counts = { turns: 0, opens: 0, relieved: 0 };
  const fresh = () => ({ dt: 0, mem: [], used: [], heap: null, why: { tabs: 0, looking: 0, work: 0, asks: 0 } });
  // The heap at each look, kept at its most: what decides a crash is the peak.
  const lookAtHeap = () => {
    const h = readers.heapMB?.() ?? null;
    if (!h) return;
    const m = minute.heap;
    minute.heap = m ? { used: Math.max(m.used, h.used), limit: h.limit, rss: Math.max(m.rss, h.rss) } : { ...h };
  };
  let minute = fresh();

  const fail = (err) => {
    if (failed) return;
    failed = true;
    log.error?.(`[ledger] ${err.message}`);
  };

  // How this process came to be running: a boot, or a new host on an old boot.
  async function start() {
    const boot = readers.bootId();
    const stored = await fsp.readFile(path.join(dir, '.boot'), 'utf8').then((s) => s.trim(), () => null);
    if (boot) wake = stored === boot ? 'restart' : 'cold';
    else {
      const up = readers.uptimeSeconds();
      wake = up !== null && up < FRESH_BOOT_S ? 'cold' : 'restart';
    }
    try {
      await fsp.mkdir(dir, { recursive: true });
      if (boot) await fsp.writeFile(path.join(dir, '.boot'), boot);
      const oldest = dayOf(now() - keepDays * DAY);
      for (const name of await fsp.readdir(dir)) {
        const m = FILE.exec(name);
        if (m && m[1] < oldest) await fsp.rm(path.join(dir, name), { force: true });
      }
    } catch (err) {
      fail(err);
    }
  }
  const ready = start();

  function flush(endMs) {
    if (minute.dt <= 0) return;
    const cpu = readers.cpuSeconds();
    let used = null;
    if (cpu !== null) {
      // A counter that went backwards belongs to a new machine: it started at zero.
      used = lastCpu === null || cpu < lastCpu ? cpu : cpu - lastCpu;
    }
    lastCpu = cpu;
    let procs = null;
    try {
      procs = processes();
    } catch {}
    const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const line = {
      t: Math.round(endMs / 1000),
      dt: Math.round(minute.dt / 1000),
      cpu: round(used),
      mem: round(avg(minute.mem)),
      used: round(avg(minute.used)),
      total: round(procs?.totalGB ?? null),
      procs: procs ? { host: procs.host, agents: procs.agents, browsers: procs.browsers, other: procs.other } : null,
      disk: round(readers.diskGB(), 2),
      heap: minute.heap ? { used: Math.round(minute.heap.used), limit: Math.round(minute.heap.limit), rss: Math.round(minute.heap.rss) } : null,
      why: minute.why,
      turns: counts.turns,
      opens: counts.opens,
      relieved: counts.relieved,
      wake,
    };
    wake = null;
    counts.turns = 0;
    counts.opens = 0;
    counts.relieved = 0;
    minute = fresh();
    const file = path.join(dir, `${dayOf(endMs)}.jsonl`);
    writes = writes
      .then(() => ready)
      .then(() => fsp.appendFile(file, `${JSON.stringify(line)}\n`))
      .catch(fail);
  }

  function tick() {
    const t = now();
    const gap = t - lastWall;
    const prior = lastWall;
    lastWall = t;
    if (gap > 2 * tickMs) {
      // The machine was frozen: the minute ended where it froze, and the time
      // asleep is not awake time.
      flush(prior);
      wake = 'warm';
      return;
    }
    minute.dt += gap;
    const mem = readers.memGB();
    if (mem !== null) minute.mem.push(mem);
    const used = readers.usedGB();
    if (used !== null) minute.used.push(used);
    lookAtHeap();
    try {
      const w = why() ?? {};
      for (const key of Object.keys(minute.why)) minute.why[key] = Math.max(minute.why[key], Number(w[key]) || 0);
    } catch {}
    if (minute.dt >= lineMs) flush(t);
  }

  const timer = schedule ? schedule(tick, tickMs) : null;
  timer?.unref?.();

  /** Every line after `since` (unix seconds), oldest first; with `every`,
   *  one line per that many minutes (thinLines). */
  async function read(since = 0, every = 1) {
    return thinLines(await readAll(since), every);
  }

  async function readAll(since) {
    let names;
    try {
      names = (await fsp.readdir(dir)).filter((n) => FILE.test(n)).sort();
    } catch {
      return [];
    }
    const from = dayOf(since * 1000);
    const out = [];
    for (const name of names) {
      if (FILE.exec(name)[1] < from) continue;
      const text = await fsp.readFile(path.join(dir, name), 'utf8').catch(() => '');
      for (const raw of text.split('\n')) {
        if (!raw) continue;
        try {
          const line = JSON.parse(raw);
          if (line.t > since) out.push(line);
        } catch {}
      }
    }
    return out;
  }

  return {
    ready,
    tick,
    read,
    /** Something worth counting happened this minute: 'turns' or 'opens'. */
    count: (kind) => {
      if (kind in counts) counts[kind] += 1;
    },
    /** Resolves once every line so far is on disk. */
    settled: () => writes,
    /** Write the part-minute so far, then stop. */
    async stop() {
      if (timer) clearInterval(timer);
      flush(now());
      await writes;
    },
  };
}
