import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// The history module resolves its directory from this, and reads it when it is
// called — so it has to be set before the store is imported *and* pointed at
// the same temp root the store gets.
const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-drive-store-'));
process.env.MARBLE_APPS = ROOT;

const { createStore } = await import('../server/store/index.js');

const store = createStore({ root: ROOT });
await store.ready();

const doc = (title) =>
  `<!doctype html><html data-marble="1"><head><title>${title}</title></head>` +
  `<body><main data-marble-id="m"><p data-marble-id="p">hello</p></main></body></html>`;

test('a document written into a folder that does not exist yet', async () => {
  await store.write('work/q3/notes', doc('Notes'));
  assert.equal(await store.has('work/q3/notes'), true);
  assert.equal(await store.hasFolder('work/q3'), true);
  assert.match(await store.read('work/q3/notes'), /hello/);
});

test('stat reports the things a Drive shows', async () => {
  const info = await store.stat('work/q3/notes');
  assert.equal(info.kind, 'doc');
  assert.equal(info.folder, 'work/q3');
  assert.equal(info.name, 'notes');
  assert.equal(info.title, 'Notes');
  assert.equal(info.nodes, 2);
  assert.ok(info.bytes > 0);
});

test('the listing is flat and the tree is nested, from one traversal', async () => {
  await store.write('top', doc('Top'));
  const flat = await store.list({ recursive: true });
  assert.deepEqual(
    flat.map((entry) => entry.path).sort(),
    ['top', 'work', 'work/q3', 'work/q3/notes'],
  );

  const tree = await store.tree();
  assert.equal(tree.path, '');
  const work = tree.children.find((child) => child.path === 'work');
  assert.equal(work.kind, 'folder');
  assert.equal(work.children[0].path, 'work/q3');
  assert.equal(work.children[0].children[0].path, 'work/q3/notes');
  // Folders before documents at every level, which is the order a Drive shows.
  assert.equal(tree.children[0].kind, 'folder');
});

test('the bookkeeping folder is never listed as content', async () => {
  const flat = await store.list({ recursive: true });
  assert.ok(!flat.some((entry) => entry.path.startsWith('.marble')));
});

test('a write takes a restore point of what it is replacing, and only then writes', async () => {
  await store.write('work/q3/notes', doc('Notes, again'), { label: 'ops' });
  const history = await store.history('work/q3/notes');
  assert.equal(history.length, 1);
  assert.equal(history[0].label, 'ops');
  // The snapshot is the state *before* the write.
  assert.match(await store.snapshot('work/q3/notes', history[0].sha), /<title>Notes<\/title>/);
  assert.match(await store.read('work/q3/notes'), /<title>Notes, again<\/title>/);
});

test('history follows a document that moves', async () => {
  const before = await store.history('work/q3/notes');
  await store.move('work/q3/notes', 'archive/notes');
  assert.equal(await store.has('work/q3/notes'), false);
  assert.equal(await store.has('archive/notes'), true);
  const after = await store.history('archive/notes');
  assert.deepEqual(after.map((e) => e.sha), before.map((e) => e.sha));
});

test('moving a folder carries its documents and their history', async () => {
  await store.write('inbox/a', doc('A'));
  await store.write('inbox/a', doc('A2'));
  await store.move('inbox', 'work/inbox');
  assert.equal(await store.has('work/inbox/a'), true);
  assert.equal((await store.history('work/inbox/a')).length, 1);
});

test('a folder that moves carries the sealed parts of a log, and leaves the past of what is in the trash', async () => {
  await store.write('box/kept', doc('Kept'));
  await store.write('box/gone', doc('Gone'));
  const dir = store.marbleDir;
  const put = (name) => fsp.writeFile(path.join(dir, name), '{}\n');
  await put('box%2Fkept.ops.jsonl');
  await put('box%2Fkept@100-200.ops.jsonl');
  await put('box%2Fkept.intents.jsonl');
  await put('box%2Fgone.ops.jsonl');
  await put('boxes%2Fother.ops.jsonl');
  await fsp.rm(path.join(store.root, 'box/gone.mrbl'));
  await store.move('box', 'work/box');
  const names = await fsp.readdir(dir);
  for (const name of ['work%2Fbox%2Fkept.ops.jsonl', 'work%2Fbox%2Fkept@100-200.ops.jsonl', 'work%2Fbox%2Fkept.intents.jsonl', 'box%2Fgone.ops.jsonl', 'boxes%2Fother.ops.jsonl']) {
    assert.ok(names.includes(name), name);
  }
  assert.ok(!names.some((name) => name.startsWith('box%2Fkept')));
  for (const name of ['work%2Fbox%2Fkept.ops.jsonl', 'work%2Fbox%2Fkept@100-200.ops.jsonl', 'work%2Fbox%2Fkept.intents.jsonl', 'box%2Fgone.ops.jsonl', 'boxes%2Fother.ops.jsonl']) await fsp.rm(path.join(dir, name));
});

test('a folder cannot be moved inside itself, and nothing is overwritten', async () => {
  await assert.rejects(() => store.move('work', 'work/deeper'), /inside itself/);
  await store.write('one', doc('One'));
  await assert.rejects(() => store.move('one', 'top'), /already exists/);
});

test('deleting is recoverable, and restoring beside a name that was retaken', async () => {
  const entry = await store.trash('one');
  assert.equal(await store.has('one'), false);
  assert.equal((await store.listTrash()).length, 1);

  await store.write('one', doc('A different one'));
  const back = await store.untrash(entry.id);
  assert.notEqual(back.path, 'one');
  assert.match(back.path, /^one restored /);
  assert.equal((await store.listTrash()).length, 0);
});

test('a folder goes to the trash whole, and comes back whole', async () => {
  await store.write('box/one', doc('One'));
  await store.write('box/deep/two', doc('Two'));
  await fsp.writeFile(path.join(ROOT, 'box', 'refs.bib'), '@article{a,title={A}}');

  const entry = await store.trash('box');
  assert.equal(entry.kind, 'folder');
  assert.equal(await store.hasFolder('box'), false);
  assert.equal(await store.has('box/deep/two'), false);

  // What a row in the trash has to draw. A folder that reports nothing is a
  // folder that draws as empty, which reads as "restoring this gives back
  // nothing" — and the bytes are right there under .marble/trash.
  const [listed] = (await store.listTrash()).filter((item) => item.id === entry.id);
  assert.equal(listed.items, 3);
  // Folders first, then documents, then everything else: the order a tile
  // draws its cells in.
  assert.deepEqual(listed.kinds, ['folder', 'doc', 'file']);

  const back = await store.untrash(entry.id);
  assert.equal(back.path, 'box');
  assert.match(await store.read('box/one'), /hello/);
  assert.match(await store.read('box/deep/two'), /hello/);
  assert.equal(await store.hasFile('box/refs.bib'), true);
});

test('a trashed document still says how big it is and what it is called', async () => {
  await store.write('measured', doc('Measured'));
  const entry = await store.trash('measured');
  const [listed] = (await store.listTrash()).filter((item) => item.id === entry.id);
  assert.equal(listed.title, 'Measured');
  assert.equal(listed.nodes, 2);
  assert.ok(listed.bytes > 0);
  await store.untrash(entry.id);
});

test('create refuses to overwrite', async () => {
  await store.create('fresh', doc('Fresh'));
  await assert.rejects(() => store.create('fresh', doc('Fresh')), /already exists/);
});

// ------------------------------------------------------- the third kind
//
// A folder holds the work and it holds what the work needed. The second is off
// by default in `list` — every caller that says "documents" means documents —
// and on in `tree`, which is what a Drive draws a folder from.

test('a file that is not a document is listed only when asked for', async () => {
  await fsp.mkdir(path.join(ROOT, 'paper'), { recursive: true });
  await fsp.writeFile(path.join(ROOT, 'paper', 'refs.bib'), '@article{a}');
  await fsp.writeFile(path.join(ROOT, 'paper', 'cover.png'), 'not really a png');
  await store.write('paper/draft', doc('Draft'));

  const documents = await store.list({ folder: 'paper' });
  assert.deepEqual(documents.map((e) => e.path), ['paper/draft']);

  const everything = await store.list({ folder: 'paper', files: true });
  const file = everything.find((e) => e.path === 'paper/refs.bib');
  assert.equal(file.kind, 'file');
  // The extension stays in the path, because for a file that *is* the address.
  assert.equal(file.name, 'refs.bib');
  assert.equal(file.ext, 'bib');
  assert.ok(file.bytes > 0);
});

test('the tree carries files, ordered behind the documents', async () => {
  const paper = (await store.tree({ folder: 'paper' })).children;
  assert.deepEqual(paper.map((e) => e.kind), ['doc', 'file', 'file']);
});

test('a tree can leave the files out, for a caller that draws only documents', async () => {
  const paper = (await store.tree({ folder: 'paper', files: false })).children;
  assert.deepEqual(paper.map((e) => e.kind), ['doc']);
});

test('what a document says of itself is remembered only until the file changes', async () => {
  await store.write('facts', doc('First'));
  assert.equal((await store.stat('facts')).title, 'First');
  // Through the host, and behind its back — an agent's editor, a copy from
  // Finder — the next stat reads the file again.
  await store.write('facts', doc('Second'));
  assert.equal((await store.stat('facts')).title, 'Second');
  await fsp.writeFile(path.join(ROOT, 'facts.mrbl'), doc('Third').replace('<p data-marble-id="p">hello</p>', ''));
  const info = await store.stat('facts');
  assert.equal(info.title, 'Third');
  assert.equal(info.nodes, 1);
  await fsp.rm(path.join(ROOT, 'facts.mrbl'));
  assert.equal(await store.stat('facts'), null);
});

test('a file with no extension, and a name the grammar refuses', async () => {
  await fsp.writeFile(path.join(ROOT, 'paper', 'Makefile'), 'all:');
  // A leading dot is how the store hides its own bookkeeping, so a file named
  // that way is not addressable and is left alone rather than listed.
  await fsp.writeFile(path.join(ROOT, 'paper', '.hidden'), 'x');
  const files = await store.list({ folder: 'paper', files: true });
  assert.equal(files.find((e) => e.name === 'Makefile').ext, '');
  assert.equal(files.some((e) => e.name === '.hidden'), false);
});

test('readRaw hands over a file, and refuses a document', async () => {
  const file = await store.readRaw('paper/refs.bib');
  assert.equal(file.ext, 'bib');
  const bytes = [];
  for await (const chunk of file.open()) bytes.push(chunk);
  assert.equal(Buffer.concat(bytes).toString(), '@article{a}');

  assert.equal(await store.readRaw('paper/draft'), null);
  await assert.rejects(() => store.readRaw('paper/draft.mrbl'), /a document, not a file/);
});

test('a file can be renamed and trashed like anything else in the drive', async () => {
  await store.move('paper/cover.png', 'paper/figure-one.png');
  assert.equal(await store.hasFile('paper/figure-one.png'), true);
  assert.equal(await store.hasFile('paper/cover.png'), false);
  // Moving onto a name a file already has is refused, the same as for a
  // document — a rename that overwrites is a delete nobody asked for.
  await assert.rejects(() => store.move('paper/refs.bib', 'paper/figure-one.png'), /already exists/);

  const entry = await store.trash('paper/figure-one.png');
  assert.equal(entry.kind, 'file');
  assert.equal(await store.hasFile('paper/figure-one.png'), false);
  const back = await store.untrash(entry.id);
  assert.equal(back.path, 'paper/figure-one.png');
  assert.equal(await store.hasFile('paper/figure-one.png'), true);
});

test('every method refuses a path that leaves the drive', async () => {
  await assert.rejects(() => store.write('../escape', doc('No')), /not a folder|outside/);
  await assert.rejects(() => store.mkdir('../escape'), /not a folder|outside/);
  assert.equal(await store.read('../escape').catch(() => 'threw'), 'threw');
});

test.after(() => fsp.rm(ROOT, { recursive: true, force: true }));

test('a document\'s own favicon rides along; the marble every document starts with does not', async () => {
  const { link } = await import('../server/favicon.js');
  const own = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
  const withIcon = (href) => doc('Icon').replace('</title>', `</title><link rel="icon" href="${href}">`);
  await store.write('icons/own', withIcon(own));
  await store.write('icons/marble', doc('Marble').replace('</title>', `</title>${link('doc')}`));
  await store.write('icons/remote', withIcon('https://example.com/icon.png'));
  assert.equal((await store.stat('icons/own')).icon, own);
  assert.equal('icon' in (await store.stat('icons/marble')), false);
  assert.equal('icon' in (await store.stat('icons/remote')), false, 'only a picture carried in the file');
});

test('the glass marble is still the host\'s; a mark drawn from a space is the document\'s own', async () => {
  const { HOST_MARKS, linkFor } = await import('../server/favicon.js');
  const glass = [...HOST_MARKS].find((uri) => uri.includes('radialGradient') && !uri.includes('%3Crect'));
  await store.write('icons/glass', doc('Glass').replace('</title>', `</title><link rel="icon" href="${glass}">`));
  assert.equal('icon' in (await store.stat('icons/glass')), false, 'made before the flat marble, and not its own');

  const drawn = linkFor({ hue: { lo: 20, hi: 60 } }, 'icons/drawn');
  await store.write('icons/drawn', doc('Drawn').replace('</title>', `</title>${drawn}`));
  assert.equal((await store.stat('icons/drawn')).icon, /href="([^"]+)"/.exec(drawn)[1]);
});

test('the page a drive tunes its marks in says so, in its head', async () => {
  await store.write('icons/studio', doc('Studio').replace('</title>', '</title><meta name="marble-favicons" content="spaces">'));
  await store.write('icons/quoting', doc('Quoting').replace('</body>', '<pre>&lt;meta name="marble-favicons"&gt;</pre><code><meta name="marble-favicons"></code></body>'));
  assert.equal((await store.stat('icons/studio')).favicons, true);
  assert.equal('favicons' in (await store.stat('icons/quoting')), false, 'a tag in the body is not the head saying so');
  const listed = await store.list({ folder: 'icons' });
  assert.deepEqual(listed.filter((e) => e.favicons).map((e) => e.path), ['icons/studio']);
});
