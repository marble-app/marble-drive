#!/usr/bin/env node
// Bring a DPML kit into the host: `node tools/dpml-sync.mjs <path to dpml2>`.
//
// DPML (Research/Design Pattern Markup Language in the owner's drive) is
// written somewhere else and changes there. This copies one version of it in:
// it builds the kit from that folder's sources and puts what the host needs
// in `runtime/dpml/<version>/`, the version read from the folder's vocab.mjs.
//
//   dpml.js          the kit's web half, served to every document that
//   dpml.built.css   declares this version (server/dpml.js)
//   vocab.mjs        the validator check_document runs, and what it reads
//   expr.mjs
//   tree.mjs
//   kit.json         the version, the day it was synced, and each file's hash
//
// The build runs in a copy of the folder, so nothing is written there: other
// people are working in it, and their next build is theirs to run.
//
// A version is never taken out once it is here, because documents that
// declare it lean on the host for their kit. Syncing a version that is
// already here replaces its files: right while that version is still being
// finished, and afterwards only for a fix every document that declares it
// can take. A version whose meaning changed is a new version.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(REPO, 'runtime', 'dpml');
const VERSION = /^\d+(?:\.\d+){0,2}$/;

const fail = (message) => {
  console.error(`dpml-sync: ${message}`);
  process.exit(1);
};

const from = process.argv[2];
if (!from) fail('usage: node tools/dpml-sync.mjs <path to the dpml2 folder>');
const src = path.resolve(from);
for (const need of ['vocab.mjs', 'expr.mjs', 'tree.mjs', 'kit/build.mjs', 'kit/kit.src.js', 'kit/dpml.css']) {
  if (!fs.existsSync(path.join(src, need))) fail(`${src} has no ${need}; is it the dpml2 folder?`);
}

// The sources the build reads, copied as they are right now.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dpml-sync-'));
try {
  for (const file of ['vocab.mjs', 'expr.mjs', 'tree.mjs']) fs.copyFileSync(path.join(src, file), path.join(work, file));
  fs.cpSync(path.join(src, 'kit'), path.join(work, 'kit'), {
    recursive: true,
    // Last build's outputs are made again; nothing else in kit/ is skipped.
    filter: (file) => !/[\\/]kit[\\/](dpml\.js|dpml\.built\.css)$/.test(file),
  });
  execFileSync(process.execPath, [path.join(work, 'kit', 'build.mjs')], { cwd: path.join(work, 'kit'), stdio: ['ignore', 'pipe', 'inherit'] });

  const { VERSION: version } = await import(pathToFileURL(path.join(work, 'vocab.mjs')).href);
  if (!VERSION.test(String(version))) fail(`vocab.mjs says VERSION = ${JSON.stringify(version)}, which is not a version like 2.3`);

  const js = fs.readFileSync(path.join(work, 'kit', 'dpml.js'), 'utf8');
  const css = fs.readFileSync(path.join(work, 'kit', 'dpml.built.css'), 'utf8');
  // What the host leans on, checked before anything is copied: the guard that
  // makes a document's own copy step aside, and a vocabulary of this version.
  if (!/if \(window\.__dpmlKit\) return;\s*window\.__dpmlKit = true;/.test(js.slice(0, 4000))) {
    fail('the built dpml.js does not open with the guard `if (window.__dpmlKit) return;` that lets a document\'s own copy step aside');
  }
  if (!js.includes(`"VERSION":"${version}"`)) fail(`the built dpml.js does not carry VERSION ${version}`);
  try {
    new Function(js);
  } catch (err) {
    fail(`the built dpml.js does not parse: ${err.message}`);
  }
  if (!css.trim()) fail('the built dpml.built.css is empty');

  // tree.mjs reaches for parse5 at a path on the machine it was written on
  // when it is not told where parse5 is. The host always tells it; the copy
  // here names the package instead of somebody's home folder.
  let tree = fs.readFileSync(path.join(work, 'tree.mjs'), 'utf8');
  tree = tree.replace(/import\(parse5Path \|\| '[^']*'\)/, "import(parse5Path || 'parse5')");

  const files = {
    'dpml.js': js,
    'dpml.built.css': css,
    'vocab.mjs': fs.readFileSync(path.join(work, 'vocab.mjs'), 'utf8'),
    'expr.mjs': fs.readFileSync(path.join(work, 'expr.mjs'), 'utf8'),
    'tree.mjs': tree,
  };

  // The validator reads with what was just built, or the sync stops here.
  const dir = path.join(OUT, String(version));
  const trial = path.join(work, 'trial');
  fs.mkdirSync(trial);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(trial, name), body);
  const check = await import(pathToFileURL(path.join(trial, 'tree.mjs')).href);
  for (const fn of ['readTree', 'validate', 'parseHTML']) {
    if (typeof check[fn] !== 'function') fail(`tree.mjs exports no ${fn}, which check_document calls`);
  }

  const was = fs.existsSync(dir);
  const before = was ? JSON.parse(fs.readFileSync(path.join(dir, 'kit.json'), 'utf8')) : null;
  const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  const hashes = Object.fromEntries(Object.entries(files).map(([name, body]) => [name, hash(body)]));
  const changed = Object.keys(files).filter((name) => before?.files?.[name] !== hashes[name]);
  if (was && !changed.length) {
    console.log(`DPML ${version} is already here as it is now (runtime/dpml/${version}); nothing changed.`);
  } else {
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
    const kit = { version: String(version), synced: new Date().toISOString().slice(0, 10), files: hashes };
    fs.writeFileSync(path.join(dir, 'kit.json'), `${JSON.stringify(kit, null, 2)}\n`);
    console.log(
      `${was ? 'Updated' : 'Added'} DPML ${version} in runtime/dpml/${version}: ` +
        `dpml.js ${(js.length / 1024).toFixed(0)} KB, dpml.built.css ${(css.length / 1024).toFixed(0)} KB` +
        (was ? `; changed ${changed.join(', ')}` : ''),
    );
  }
  const all = fs.readdirSync(OUT).filter((name) => VERSION.test(name)).sort();
  console.log(`The host serves DPML ${all.join(', ')}.`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
