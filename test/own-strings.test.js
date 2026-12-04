// What a ring keeps past its batch is a copy of its own (server/own-strings.js):
// a slice of a document kept on the version ring held the whole document, and
// on the PC that came to 4 GB of old versions (2026-12-04).

import assert from 'node:assert/strict';
import test from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';

import { ownStrings } from '../server/own-strings.js';
import { createVersions } from '../server/versions.js';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const largeObjectsMB = () => {
  gc();
  gc();
  return v8.getHeapSpaceStatistics().find((s) => s.space_name === 'large_object_space').space_used_size / 2 ** 20;
};

test('ownStrings gives back the same value', () => {
  const nul = Object.create(null);
  nul.html = '<p data-marble-id="a">a paragraph long enough to be a slice</p>';
  const value = {
    ops: [{ type: 'insert', html: '<section>…</section>'.repeat(3), parentId: 'p', beforeId: null }],
    record: { client: 'outside', changes: [{ op: 0, kind: 'text', before: 'lone \ud800 surrogate and more than thirteen' }] },
    n: 3,
    flag: true,
    none: null,
    nul,
  };
  const copy = ownStrings(value);
  assert.deepEqual(copy, value);
  assert.notEqual(copy, value);
  assert.notEqual(copy.ops, value.ops);
  assert.equal(copy.record.changes[0].before, 'lone \ud800 surrogate and more than thirteen');
  assert.equal(Object.getPrototypeOf(copy.nul), null);
});

test('ownStrings leaves a Map as it is and survives a cycle', () => {
  const map = new Map([['a', 1]]);
  const cyclic = { map, name: 'a name past thirteen characters' };
  cyclic.self = cyclic;
  const copy = ownStrings(cyclic);
  assert.equal(copy.map, map);
  assert.equal(copy.self, copy);
  assert.equal(copy.name, cyclic.name);
});

test('a version ring does not keep the documents its ops were cut from', async () => {
  const versions = createVersions({ oplog: { lastVersion: async () => 0 }, log: { error() {} } });
  const state = await versions.stateOf('doc.mrbl');
  const before = largeObjectsMB();
  for (let i = 0; i < 24; i += 1) {
    // A document of 2 MB as readFile hands it over, a new one every edit.
    const source = Buffer.from(`<p data-marble-id="p${i}">${String(i).padEnd(2 * 2 ** 20, '.')}</p>`, 'utf8').toString('utf8');
    const html = source.slice(0, 200);
    const said = source.slice(200, 400);
    versions.landed(state, {
      client: 'outside',
      ops: [{ type: 'insert', html, parentId: 'root', beforeId: null }],
      record: { client: 'outside', by: 'outside', changes: [{ op: 0, kind: 'text', before: said }] },
    });
  }
  const grown = largeObjectsMB() - before;
  assert.equal(state.ring.length, 24);
  // Kept as slices, the ring would hold 24 documents: 48 MB.
  assert.ok(grown < 8, `the ring holds ${grown.toFixed(1)} MB of documents`);
});
