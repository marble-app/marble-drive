#!/usr/bin/env node
// Runs parity.js in Node, one JSON line per seed.
//
//   node tools/mac-engine/parity-node.mjs modules <seeds> [--marble <dir>]
//   node tools/mac-engine/parity-node.mjs bundle <seeds>
//
// modules  the engine as the PC's host runs it: the package's own ES modules.
// bundle   ios/MarbleMac/Engine/marble-sync.js, evaluated in a bare context
//          that has no Node and no browser globals, the way JavaScriptCore
//          has none. A reach for anything outside ECMAScript fails here.
//
// tools/mac-engine/parity.swift runs the same seeds in JavaScriptCore on a
// Mac; CI compares the three outputs line for line.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const [mode = 'bundle', seedsArg = '24'] = process.argv.slice(2);
const seeds = Number(seedsArg);
const marbleArg = process.argv.indexOf('--marble');
const parity = fs.readFileSync(path.join(here, 'parity.js'), 'utf8');

function packageDir(name, from) {
  let dir = from;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    const up = path.dirname(dir);
    if (up === dir) throw new Error(`cannot find ${name} from ${from}`);
    dir = up;
  }
}

let run;
if (mode === 'modules') {
  const marble = marbleArg > 0 ? fs.realpathSync(process.argv[marbleArg + 1]) : packageDir('@bdhmin/marble', root);
  const sync = await import(pathToFileURL(path.join(marble, 'server/sync.js')).href);
  const patcher = await import(pathToFileURL(path.join(marble, 'server/patcher.js')).href);
  globalThis.MarbleSync = { ...sync, openDocument: patcher.openDocument };
  const warn = console.warn;
  console.warn = () => {};
  vm.runInThisContext(parity, { filename: 'parity.js' });
  run = (seed) => globalThis.marbleParity(seed);
  process.on('exit', () => (console.warn = warn));
} else if (mode === 'bundle') {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, 'ios/MarbleMac/Engine/marble-sync.js'), 'utf8'), context, { filename: 'marble-sync.js' });
  vm.runInContext(parity, context, { filename: 'parity.js' });
  run = (seed) => vm.runInContext(`marbleParity(${Number(seed)})`, context);
} else {
  console.error('mode is modules or bundle');
  process.exit(2);
}

for (let seed = 1; seed <= seeds; seed++) process.stdout.write(run(seed) + '\n');
