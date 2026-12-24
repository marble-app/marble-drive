// A catch-up from the op log is shared and rationed (server/versions.js): a
// tab that leaks its streams reopened one 6,500 times in two minutes on
// 2026-12-08, each reading up to 64 MB of the log, and ran the host out of
// heap within a minute of every start.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createVersions } from '../server/versions.js';

const AT = 400; // the version the document is at

function fakeLog() {
  const calls = [];
  let running = 0;
  let most = 0;
  const oplog = {
    lastVersion: async () => AT,
    async versionsSince(docPath, after, { upTo }) {
      calls.push([docPath, after, upTo]);
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      const out = [];
      for (let v = after + 1; v <= upTo; v += 1) out.push({ v, client: 'c', batch: `b${v}`, by: 'person', ops: [{ type: 'setText', id: 'p', text: String(v) }], record: { changes: [] } });
      return out;
    },
  };
  return { oplog, calls, most: () => most };
}

test('a thousand catch-ups from the same version read the op log once', async () => {
  const { oplog, calls } = fakeLog();
  const versions = createVersions({ oplog, log: { error() {} } });
  const answers = await Promise.all(Array.from({ length: 1000 }, () => versions.since('doc.mrbl', 380)));
  assert.equal(calls.length, 1);
  for (const answer of answers) {
    assert.equal(answer.v, AT);
    assert.deepEqual(answer.batches.map((b) => b.v), Array.from({ length: 20 }, (_, i) => 381 + i));
    // A page gets the ops; the records stay the host's.
    assert.equal('record' in answer.batches[0], false);
  }
  // Once it is done, the next catch-up reads again (the log may have moved on).
  await versions.since('doc.mrbl', 380);
  assert.equal(calls.length, 2);
});

test('catch-ups from different versions read the op log two at a time', async () => {
  const { oplog, calls, most } = fakeLog();
  const versions = createVersions({ oplog, log: { error() {} } });
  const answers = await Promise.all(Array.from({ length: 40 }, (_, i) => versions.since('doc.mrbl', 300 + i)));
  assert.equal(calls.length, 40);
  assert.equal(most(), 2);
  answers.forEach((answer, i) => assert.equal(answer.batches.length, AT - (300 + i)));
});

test('a read that fails frees its place for the next', async () => {
  let n = 0;
  const oplog = {
    lastVersion: async () => AT,
    async versionsSince(docPath, after, { upTo }) {
      n += 1;
      if (after % 2) throw new Error('no such segment');
      return Array.from({ length: upTo - after }, (_, i) => ({ v: after + 1 + i, client: 'c', ops: [] }));
    },
  };
  const versions = createVersions({ oplog, log: { error() {} } });
  const answers = await Promise.all(Array.from({ length: 10 }, (_, i) => versions.since('doc.mrbl', 390 + i)));
  assert.equal(n, 10);
  answers.forEach((answer, i) => assert.equal(Boolean(answer.reset), Boolean((390 + i) % 2)));
});
