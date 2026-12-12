// The machine this moment, for a tab that watches it live: memory, swap, how
// busy the processors were since the last look, disk, the host's own heap and
// who holds the memory, each null where the machine cannot say.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createMachineNow, readCpuTicks, readMeminfo } from '../server/machine-now.js';

const MEMINFO = 'MemTotal:       24612000 kB\nMemFree:  100 kB\nMemAvailable:   20000000 kB\nSwapTotal:       6291456 kB\nSwapFree:        6291456 kB\n';

test('meminfo and /proc/stat read as bytes and ticks', () => {
  assert.deepEqual(readMeminfo(MEMINFO), { total: 24612000 * 1024, available: 20000000 * 1024, swapTotal: 6291456 * 1024, swapFree: 6291456 * 1024 });
  assert.equal(readMeminfo(''), null);
  assert.deepEqual(readCpuTicks('cpu  10 0 10 70 10 0 0 0 0 0\ncpu0 1 1 1 1'), { busy: 20, total: 100 });
  assert.equal(readCpuTicks('nothing'), null);
});

test('a look says memory, swap, busy share since the last look, disk, heap and who holds it', () => {
  let stat = 'cpu  10 0 10 70 10 0 0 0';
  let t = 1_000_000;
  let procsAsked = 0;
  const files = { '/p/meminfo': MEMINFO, get '/p/stat'() { return stat; } };
  const look = createMachineNow({
    proc: '/p',
    read: (f) => {
      if (!(f in files)) throw new Error('no such file');
      return files[f];
    },
    heap: () => ({ used: 1234.4, limit: 8192, rss: 2000.2 }),
    uptime: () => 3600.4,
    pressure: () => 0.5,
    processes: () => {
      procsAsked += 1;
      return { totalGB: 24, host: 1200, agents: 900, browsers: 300, other: 400 };
    },
    why: () => ({ tabs: 2, looking: 1, work: 3, asks: 0 }),
    statfs: () => ({ blocks: 1000, bfree: 400, bavail: 300, bsize: 2 ** 30 }),
    cores: () => 12,
    load: () => [1.234, 0.5, 0.25],
    now: () => t,
  });
  stat = 'cpu  40 0 10 100 10 0 0 0'; // 30 busy of 60 since the last look
  const now = look();
  assert.equal(now.t, 1000);
  assert.deepEqual(now.host, { up: 3600, heap: { used: 1234, limit: 8192 }, rss: 2000 });
  assert.deepEqual(now.memory, { total: 24035, used: 4504, available: 19531, swap: { total: 6144, used: 0 }, pressure: 0.5 });
  assert.deepEqual(now.cpu, { busy: 50, cores: 12, load: [1.23, 0.5, 0.25] });
  assert.deepEqual(now.disk, { total: 1000, used: 600, free: 300 });
  assert.deepEqual(now.procs, { host: 1200, agents: 900, browsers: 300, other: 400 });
  assert.deepEqual(now.why, { tabs: 2, looking: 1, work: 3, asks: 0 });

  t += 5000;
  look();
  assert.equal(procsAsked, 1, 'the process list is kept for ten seconds');
  t += 10_000;
  look();
  assert.equal(procsAsked, 2);
});

test('a machine with no /proc answers with nulls, not an error', () => {
  const look = createMachineNow({
    read: () => {
      throw new Error('no /proc');
    },
    heap: () => {
      throw new Error('no heap');
    },
    statfs: () => {
      throw new Error('no disk');
    },
  });
  const now = look();
  assert.equal(now.memory, null);
  assert.equal(now.cpu.busy, null);
  assert.deepEqual(now.host, { up: now.host.up, heap: null, rss: null });
  assert.equal(now.disk, null);
  assert.equal(now.procs, null);
});
