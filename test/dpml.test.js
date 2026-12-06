// DPML in the host (server/dpml.js): the kit served by version, a document's
// kit loaded ahead of its own copy when it declares a version the host has,
// the kit put back into a file that leaves, the DPML starter, and
// check_document reading a DPML document with DPML's own validator.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-dpml-'));
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_APPS = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { enginePath, examine, parse5Url } = await import('../server/engine.js');
const { build } = await import('../server/gallery.js');
const { createTools } = await import('../server/agent/tools.js');
const { exportEntries } = await import('../server/export.js');
const dpml = await import('../server/dpml.js');

const drive = await createDrive(loadConfig(), { log: { log() {}, error() {}, info() {} } });
const port = await new Promise((resolve) => {
  drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port));
});
const base = `http://127.0.0.1:${port}`;
const get = (route, init) => fetch(base + route, { redirect: 'manual', ...init });
test.after(async () => {
  await drive.close();
  await fsp.rm(ROOT, { recursive: true, force: true });
});

const tools = createTools({
  store: drive.store,
  writeOps: drive.writeOps,
  createDocument: drive.createDocument,
  buildStarter: build,
  guidePath: enginePath('skills/build-in-marble/SKILL.md'),
  examine,
});
let turns = 0;
const turnOn = (target) => ({ id: `d${++turns}.1`, conversationId: `d${turns}`, target, writable: new Set([target]), undo: [], onEvent() {} });

// The version the host has. Asked of the host rather than written here, so a
// resync to a newer version does not break the suite.
const VERSION = dpml.versions().at(-1);

/** A small DPML document: a board, a stat, and what else the case needs. */
const doc = ({ version = VERSION, head = '', view = 'kanban-board', after = '' } = {}) =>
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
  (version ? `<meta name="dpml" content="${version}">\n` : '') +
  `<title>Tasks</title>\n${head}</head>\n<body data-marble-id="b1">\n` +
  `<dp-stat data-marble-id="st1" label="Open" of="#tasks" measure="count" where="status!=done"></dp-stat>\n` +
  `<dp-overview-detail data-marble-id="od1" open-in="side-by-side">\n` +
  `  <dp-collection data-marble-id="col1" id="tasks" view="${view}" group-by="status" add="New task">\n` +
  `    <dp-field data-marble-id="f1" name="title" type="text" label="Task"></dp-field>\n` +
  `    <dp-field data-marble-id="f2" name="status" type="choice" label="Status">\n` +
  `      <option data-marble-id="o1" value="todo">To do</option>\n` +
  `      <option data-marble-id="o2" value="done">Done</option>\n` +
  `    </dp-field>\n` +
  `    <dp-item data-marble-id="i1" status="todo"><h3 data-marble-id="t1" field="title">Write it</h3></dp-item>\n` +
  `  </dp-collection>\n` +
  `  <dp-detail data-marble-id="d1" fields="title status"></dp-detail>\n` +
  `</dp-overview-detail>\n${after}</body>\n</html>\n`;

// The document's own copy of the kit, cut down to what the host cares about:
// the guard every copy opens with, and a stylesheet in a style of its own.
const OWN_STYLE = `<style data-dpml-kit="${VERSION}">dp-stat { display: block; }</style>\n`;
const OWN_SCRIPT = '<script>(() => { if (window.__dpmlKit) return; window.__dpmlKit = true; window.__dpmlFrom = "document"; })();</script>\n';

const served = async (name, source) => {
  await drive.createDocument(name, source, { label: 'test' });
  const response = await get(`/a/${encodeURIComponent(name)}`);
  assert.equal(response.status, 200);
  return response.text();
};

// ---------------------------------------------------------------- versions

test('the host has the kit it was synced with, as the sync wrote it', async () => {
  assert.ok(VERSION, 'at least one DPML version is vendored in runtime/dpml');
  assert.match(VERSION, /^\d+(\.\d+){0,2}$/);
  const dir = path.join(dpml.KIT_DIR, VERSION);
  const kit = JSON.parse(await fsp.readFile(path.join(dir, 'kit.json'), 'utf8'));
  assert.equal(kit.version, VERSION, 'the folder is named for the version the sync read');
  // A hand edit to a vendored file is a fork of DPML that no resync keeps.
  for (const [file, hash] of Object.entries(kit.files)) {
    const body = await fsp.readFile(path.join(dir, file), 'utf8');
    assert.equal(crypto.createHash('sha256').update(body).digest('hex').slice(0, 16), hash, `${file} is what tools/dpml-sync.mjs wrote`);
  }
  const js = await fsp.readFile(path.join(dir, 'dpml.js'), 'utf8');
  assert.match(js.slice(0, 4000), /if \(window\.__dpmlKit\) return;/, 'the guard that makes a document\'s own copy step aside');
  assert.ok(js.includes(`"VERSION":"${VERSION}"`));
  const { VERSION: said } = await import(new URL(`../runtime/dpml/${VERSION}/vocab.mjs`, import.meta.url));
  assert.equal(said, VERSION);
});

test('a document declares its version in its head, however the meta is written', () => {
  assert.equal(dpml.declaredVersion('<html><head><meta name="dpml" content="2.3"></head><body></body></html>'), '2.3');
  assert.equal(dpml.declaredVersion("<head><meta content='2.3' name='DPML' /></head>"), '2.3');
  assert.equal(dpml.declaredVersion('<head><title>x</title></head><body><meta name="dpml" content="2.3"></body>'), null, 'only the head says');
  assert.equal(dpml.declaredVersion('<head><meta name="dpml"></head>'), null);
});

// ------------------------------------------------------------- the route

test('each kit file is served at its version, kept for good at the address a page names', async () => {
  const page = await served('route', doc({ head: OWN_STYLE, after: OWN_SCRIPT }));
  for (const [file, type] of [['dpml.js', /^text\/javascript/], ['dpml.built.css', /^text\/css/]]) {
    const named = page.match(new RegExp(`(?:src|href)="(/runtime/dpml/${VERSION.replace('.', '\\.')}/${file.replace('.', '\\.')}\\?v=([0-9a-f]{12}))"`));
    assert.ok(named, `the page names ${file} at its version`);
    const pinned = await get(named[1]);
    assert.equal(pinned.status, 200);
    assert.match(pinned.headers.get('content-type'), type);
    assert.match(pinned.headers.get('cache-control'), /max-age=31536000/);
    assert.match(pinned.headers.get('cache-control'), /immutable/);
    assert.equal(pinned.headers.get('etag'), `"${named[2]}"`, 'the address carries the hash of what is served');
    const body = await pinned.text();
    assert.equal(body, await fsp.readFile(path.join(dpml.KIT_DIR, VERSION, file), 'utf8'));

    // The version alone is a stable address too, asked about each time.
    const bare = await get(`/runtime/dpml/${VERSION}/${file}`);
    assert.equal(bare.status, 200);
    assert.equal(bare.headers.get('cache-control'), 'no-cache');
    assert.equal((await get(`/runtime/dpml/${VERSION}/${file}`, { headers: { 'If-None-Match': bare.headers.get('etag') } })).status, 304);
  }
});

test('nothing else under the kit is served: no other version, no validator, no way out', async () => {
  for (const route of [
    '/runtime/dpml/9.9/dpml.js',
    `/runtime/dpml/${VERSION}/tree.mjs`,
    `/runtime/dpml/${VERSION}/kit.json`,
    `/runtime/dpml/${VERSION}/dpml.js/x`,
    `/runtime/dpml/${VERSION}`,
    '/runtime/dpml/',
    '/runtime/dpml/..%2F..%2Fpackage.json/dpml.js',
    '/runtime/dpml/%2E%2E/dpml.js',
  ]) {
    assert.equal((await get(route)).status, 404, route);
  }
});

// --------------------------------------------------------------- injection

test('a document that declares a version the host has gets the host\'s kit before its own', async () => {
  const page = await served('declares', doc({ head: `<style>body { margin: 0; }</style>\n${OWN_STYLE}`, after: OWN_SCRIPT }));
  const head = page.slice(0, page.indexOf('</head>'));
  const host = page.indexOf(`<script src="/runtime/dpml/${VERSION}/dpml.js?v=`);
  assert.ok(host > 0 && host < head.length, 'the host\'s kit is in the head');
  assert.ok(host < page.indexOf('window.__dpmlKit'), 'and runs before the document\'s own copy, which then steps aside');
  assert.ok(host < page.indexOf('/runtime/marble.js'), 'and before the carrier, as phone.js does');
  assert.ok(page.indexOf('/runtime/phone.js') < host, 'phone.js stays first');
  assert.match(page.slice(host, page.indexOf('>', host)), /data-marble-transient/, 'never saved into the file');

  // The host's stylesheet stands right after the document's copy, which it
  // switches off once loaded; the document's own rules above stay where they were.
  const own = page.indexOf(`<style data-dpml-kit="${VERSION}">`);
  const link = page.indexOf(`<link rel="stylesheet" href="/runtime/dpml/${VERSION}/dpml.built.css?v=`);
  assert.ok(own > 0 && link > own, 'after the copy');
  assert.equal(page.slice(own, link).match(/<\/style>/g).length, 1, 'right after it');
  const tag = page.slice(link, page.indexOf('>', link) + 1);
  assert.match(tag, /onload="for\(const s of document\.querySelectorAll\('style\[data-dpml-kit\]'\)\)s\.disabled=true"/);
  assert.match(tag, /data-marble-transient/);
  assert.equal(page.match(/\/runtime\/dpml\//g).length, 2, 'one script and one stylesheet');

  // Nothing of it reached the file.
  assert.ok(!(await drive.store.read('declares')).includes('/runtime/dpml/'));
});

test('a document that declares a version the host does not have keeps its own copy, alone', async () => {
  const page = await served('declares-other', doc({ version: '9.9', head: OWN_STYLE.replace(VERSION, '9.9'), after: OWN_SCRIPT }));
  assert.ok(!page.includes('/runtime/dpml/'), 'no host kit');
  assert.ok(!page.includes('data-dpml-host'));
  assert.ok(page.includes('window.__dpmlKit'), 'its own copy is all it has, and all it needs');
});

test('a document that declares nothing is served as it always was', async () => {
  const page = await served('declares-nothing', doc({ version: null }));
  assert.ok(!page.includes('/runtime/dpml/'));
});

test('with no copy in the document, the host\'s stylesheet comes before the document\'s own', async () => {
  const page = await served('leans', doc({ head: '<style>dp-stat { color: red; }</style>\n' }));
  const link = page.indexOf(`/runtime/dpml/${VERSION}/dpml.built.css`);
  assert.ok(link > 0 && link < page.indexOf('<style>dp-stat'), 'so a rule the document wrote still wins a tie');
  assert.ok(!page.slice(link, page.indexOf('>', link)).includes('onload'), 'nothing to switch off');
});

test('a copy that shares its style with the document\'s tokens is outranked, not switched off', async () => {
  // How DPML's make.mjs writes one: tokens, base rules and the kit in one <style>.
  const made = `<style>\n  :root { --ink: #111; }\n  /* ---- the DPML 2 kit, web half */\n/* DPML 2 kit, web half. It draws pattern elements */\ndp-stat { display: block; }\n</style>\n`;
  const page = await served('made', doc({ head: made, after: OWN_SCRIPT }));
  const close = page.indexOf('</style>', page.indexOf('the DPML 2 kit, web half'));
  const link = page.indexOf(`<link rel="stylesheet" href="/runtime/dpml/${VERSION}/dpml.built.css`);
  assert.ok(link > close, 'after the style that holds the copy');
  assert.ok(!page.slice(link, page.indexOf('>', link)).includes('onload'), 'which also holds the tokens, so it stays on');
});

test('the comment that mentions a style is not where the stylesheet goes', () => {
  const source = doc({ head: `<!-- <style data-dpml-kit="${VERSION}"></style> -->\n<style>p { margin: 0; }</style>\n` });
  const out = dpml.withKit(source);
  const link = out.indexOf('/runtime/dpml/');
  assert.ok(link < out.indexOf('<!--'), 'no copy outside a comment, so the stylesheet goes first');
});

// ----------------------------------------------------------------- leaving

test('a downloaded document that leans on the host\'s kit leaves with a copy of it', async () => {
  await drive.createDocument('leaves', doc({ head: '<style>p { margin: 0; }</style>\n', after: '<script>window.mine = 1;</script>\n' }), { label: 'test' });
  const response = await get(`/drive/download?path=leaves`);
  assert.equal(response.status, 200);
  const file = await response.text();
  const css = file.indexOf(`<style data-dpml-kit="${VERSION}">`);
  const js = file.indexOf(`<script data-dpml-kit="${VERSION}">`);
  assert.ok(css > 0 && css < file.indexOf('<style>p {'), 'the kit\'s stylesheet before the document\'s own');
  assert.ok(css > file.indexOf('<meta charset'), 'and after the charset, which a file read from a disk needs early');
  assert.ok(js > 0 && js < file.indexOf('<script>window.mine'), 'the kit\'s script before the document\'s own');
  assert.ok(file.includes(await fsp.readFile(path.join(dpml.KIT_DIR, VERSION, 'dpml.js'), 'utf8')), 'the whole kit');
  assert.ok(!file.includes('/runtime/'), 'naming nothing on the host');

  // The bytes on disk, exactly, when asked for them.
  assert.equal(await (await get('/drive/download?path=leaves&flatten=0')).text(), await drive.store.read('leaves'));
});

test('a downloaded document that carries its own kit, or a version the host lacks, leaves as it is', async () => {
  for (const [name, source] of [
    ['carries', doc({ head: OWN_STYLE, after: OWN_SCRIPT })],
    ['other', doc({ version: '9.9' })],
  ]) {
    await drive.createDocument(name, source, { label: 'test' });
    const file = await (await get(`/drive/download?path=${name}`)).text();
    assert.ok(!file.includes('put in by Marble'), name);
    assert.equal(file.match(/if \(window\.__dpmlKit\) return/g)?.length ?? 0, name === 'carries' ? 1 : 0, `${name}: one guard, its own`);
  }
});

test('the whole drive\'s export puts the kit into each document that leans on the host', async () => {
  await drive.createDocument('zipped', doc(), { label: 'test' });
  let entry = null;
  for await (const e of exportEntries({ root: ROOT, blobs: drive.store.blobs, top: 'drive' })) {
    if (e.name === 'drive/zipped.mrbl') entry = e;
  }
  assert.ok(entry, 'the document is in the export');
  const text = String(entry.data ?? '');
  assert.ok(text.includes(`<script data-dpml-kit="${VERSION}">`));
  assert.ok(text.includes(`<style data-dpml-kit="${VERSION}">`));
});

// ----------------------------------------------------------------- starter

test('the DPML starter is a small task board that declares its version and validates clean', async () => {
  const source = await build('dpml', { name: 'review invitations' });
  assert.equal(dpml.declaredVersion(source), VERSION, 'born declared, at the version the host serves');
  assert.ok(!dpml.carriesKit(source), 'it leans on the host for its kit');
  assert.ok(source.length < 24_000, `small enough for an agent to read whole: ${source.length} bytes`);
  for (const part of ['<dp-overview-detail', '<dp-collection', 'add="New task"', '<dp-stat', '<dp-detail', '<dp-item']) {
    assert.ok(source.includes(part), `it has ${part}`);
  }

  const { parseHTML, readTree, validate } = await import(new URL(`../runtime/dpml/${VERSION}/tree.mjs`, import.meta.url));
  const result = validate(readTree(await parseHTML(source, parse5Url)));
  assert.deepEqual(result.errors, [], 'no errors');
  assert.deepEqual(result.warnings, [], 'no warnings either');
  assert.equal(examine('starter.mrbl', source).filter((f) => f.level === 'error').length, 0, 'and Marble can address it');
});

test('create_document makes a DPML app that check_document finds nothing wrong with', async () => {
  const turn = turnOn('made-dpml');
  assert.deepEqual(await tools.call('create_document', { path: 'made-dpml', from: 'dpml' }, turn), { path: 'made-dpml' });
  assert.deepEqual(await tools.call('check_document', { path: 'made-dpml' }, turn), { path: 'made-dpml', findings: [] });
  const page = await (await get('/a/made-dpml')).text();
  assert.ok(page.includes(`/runtime/dpml/${VERSION}/dpml.js?v=`), 'and it opens with the host\'s kit');
});

// ----------------------------------------------------------- check_document

test('check_document reports what DPML\'s validator finds, at the element, in the doctor\'s shape', async () => {
  const source = doc({ view: 'kanban' });
  await drive.createDocument('bad-view', source, { label: 'test' });
  const { findings } = await tools.call('check_document', { path: 'bad-view' }, turnOn('bad-view'));
  const bad = findings.find((f) => /view="kanban"/.test(f.message));
  assert.ok(bad, JSON.stringify(findings));
  assert.equal(bad.level, 'error');
  assert.equal(bad.id, 'col1', 'the collection, by its data-marble-id');
  assert.match(bad.message, new RegExp(`^DPML ${VERSION.replace('.', '\\.')}: `));
  assert.match(bad.message, /kanban-board/, 'naming the values it takes');
  assert.match(bad.message, /data-marble-id="col1"/);
  assert.equal(bad.line, source.split('\n').findIndex((line) => line.includes('data-marble-id="col1"')) + 1);
  assert.deepEqual(Object.keys(bad).sort(), ['id', 'level', 'line', 'message']);
});

test('check_document says when nothing will draw a DPML document', async () => {
  const cases = [
    ['no-version', doc({ version: null }), 'error', /declares no version and carries no kit/],
    ['no-version-copy', doc({ version: null, after: OWN_SCRIPT }), 'warning', /declares no version, so Marble does not serve its kit/],
    ['other-version', doc({ version: '9.9' }), 'error', /declares DPML 9\.9, which this host does not serve/],
    ['other-version-copy', doc({ version: '9.9', after: OWN_SCRIPT }), 'warning', /runs on the copy of the kit it carries/],
  ];
  for (const [name, source, level, said] of cases) {
    await drive.createDocument(name, source, { label: 'test' });
    const { findings } = await tools.call('check_document', { path: name }, turnOn(name));
    const found = findings.find((f) => said.test(f.message));
    assert.ok(found, `${name}: ${JSON.stringify(findings)}`);
    assert.equal(found.level, level, name);
    assert.ok(found.message.includes(`<meta name="dpml" content="${VERSION}">`) || /9\.9/.test(found.message), name);
  }
});

test('check_document leaves a document with no DPML in it to the doctor', async () => {
  const plain = '<!doctype html>\n<html><head><title>x</title></head><body data-marble-id="pb"><p data-marble-id="pp">dp-collection is a word here</p>\n' +
    '<script>document.createElement("dp-item")</script></body></html>\n';
  assert.equal(dpml.usesDpml(plain), false);
  await drive.createDocument('plain', plain, { label: 'test' });
  assert.deepEqual(await tools.call('check_document', { path: 'plain' }, turnOn('plain')), { path: 'plain', findings: [] });
  assert.deepEqual(await dpml.dpmlFindings(doc()), [], 'and a sound DPML document has nothing to say');
});
