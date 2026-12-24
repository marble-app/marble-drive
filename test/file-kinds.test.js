// Which viewer a file opens in (runtime/file-kinds.js): its name, and its
// first bytes where two formats share a name or the name says nothing.
import assert from 'node:assert/strict';
import test from 'node:test';

import { KINDS, extOf, kindFrom, kindOf, langOf } from '../runtime/file-kinds.js';

const Z = '\u0000';
const bytes = (s) => Buffer.from(s, 'latin1');
const cases = [
  ['a.ts', 'const a = 1', 'text'],
  ['b.ts', `G${' '.repeat(187)}G${' '.repeat(187)}G  `, 'video'],
  ['x.key', '-----BEGIN PRIVATE KEY-----', 'text'],
  ['x.key', `PK\u0003\u0004aa${Z}`, 'iwork'],
  ['v.vcf', '##fileformat=VCFv4.2', 'text'],
  ['v.vcf', 'BEGIN:VCARD', 'contacts'],
  ['Makefile', 'all:', 'text'],
  ['.gitignore', 'node_modules', 'text'],
  ['noext', `${Z}${Z}\u0001`, 'bytes'],
  ['noext', 'hello', 'text'],
  ['noext', '%PDF-1.7', 'pdf'],
  ['notes.xyzzy', 'words', 'text'],
  ['a.obj', 'v 1 2 3', 'model'],
  ['a.obj', `L\u0001${Z}${Z}${Z}`, 'bytes'],
  ['a.pdb', 'ATOM      1', 'molecule'],
  ['a.pdb', `Microsoft C/C++ MSF${Z}`, 'bytes'],
  ['a.dot', 'digraph { a -> b }', 'diagram'],
  ['a.db', `SQLite format 3${Z}`, 'sqlite'],
  ['a.docx', 'PK\u0003\u0004', 'docx'],
  ['a.doc', '\u00d0\u00cf\u0011\u00e0', 'doc'],
  ['a.doc', '{\\rtf1', 'rtf'],
  ['a.xls', '\u00d0\u00cf\u0011\u00e0', 'sheet'],
  ['a.xls', '<table>', 'sheet'],
  ['a.nii.gz', '\u001f\u008b', 'nifti'],
  ['a.tar.gz', '\u001f\u008b', 'archive'],
  ['a.cube', 'TITLE "film"\nLUT_3D_SIZE 2', 'text'],
  ['a.ai', '%PDF-1.4', 'pdf'],
  ['a.jpg', '', 'image'],
  ['a.yaml', `${Z}${Z}${Z}`, 'bytes'],
  ['a.json', '{}', 'json'],
  ['page.htm', '<p>', 'html'],
];

test('a file opens as what it is', () => {
  for (const [name, head, want] of cases) assert.equal(kindFrom(name, bytes(head)), want, `${name}: ${JSON.stringify(head.slice(0, 20))}`);
});

test('every extension belongs to one kind, and every answer is a kind', () => {
  const seen = new Map();
  for (const [kind, k] of Object.entries(KINDS)) {
    for (const ext of k.exts.split(/\s+/).filter(Boolean)) {
      assert.ok(!seen.has(ext), `${ext} is both ${seen.get(ext)} and ${kind}`);
      seen.set(ext, kind);
      const got = kindFrom(`a.${ext}`, bytes(''));
      assert.ok(KINDS[got], `${ext} → ${got}`);
    }
  }
  assert.ok(seen.size > 400, `${seen.size} extensions`);
});

test('names without an extension, and languages', () => {
  assert.equal(extOf('a/b.tar.GZ'), 'gz');
  assert.equal(kindOf('Dockerfile'), 'text');
  assert.equal(langOf('src/main.rs'), 'rust');
  assert.equal(langOf('Makefile'), 'makefile');
  assert.equal(langOf('notes.txt'), '');
});
