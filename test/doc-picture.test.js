// A document's picture for the Drive's map: drawn once, kept, and drawn again
// behind the old one when the document has moved on.

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const { createDocPictures } = await import('../server/doc-picture.js');
const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');

/** A Chromium that draws a page as the text it was given, and says what the
 *  page got back for each address it is told to try. */
const fake = (tries = []) => {
  const seen = { shots: 0, contexts: [], got: [], launched: 0, closed: 0 };
  return {
    seen,
    async launch() {
      seen.launched++;
      let up = true;
      return {
        isConnected: () => up,
        close: async () => { up = false; seen.closed++; },
        async newContext(options) {
          seen.contexts.push(options);
          let handler = null;
          const ask = (address) => new Promise((resolve) => handler({
            request: () => ({ url: () => address }),
            abort: async () => resolve(null),
            fulfill: async (answer) => resolve(answer),
          }));
          let html = '';
          return {
            route: async (_, fn) => { handler = fn; },
            newPage: async () => ({
              async goto(address) {
                html = (await ask(address)).body;
                for (const one of tries) seen.got.push(await ask(new URL(one, address).href));
              },
              screenshot: async () => { seen.shots++; return Buffer.from(`picture of ${html}`); },
            }),
            close: async () => {},
          };
        },
      };
    },
  };
};
const folder = () => fsp.mkdtemp(path.join(os.tmpdir(), 'marble-doc-picture-'));
const settle = async (until) => { for (let i = 0; i < 100 && !(await until()); i++) await new Promise((ok) => setTimeout(ok, 5)); };

test('drawn once, with scripts off, and kept across restarts', async () => {
  const dir = await folder();
  const chromium = fake();
  const make = () => createDocPictures({ dir, chromium, read: async () => 'garden', blob: async () => null });
  const info = { modified: 1000.25, bytes: 6 };
  const pictures = make();
  const file = await pictures.get('Garden', info);
  assert.equal(await fsp.readFile(file, 'utf8'), 'picture of garden');
  assert.equal(chromium.seen.contexts[0].javaScriptEnabled, false);
  assert.equal(await pictures.get('Garden', info), file);
  assert.equal(await make().get('Garden', info), file);
  assert.equal(chromium.seen.shots, 1);
  await pictures.close();
  assert.equal(chromium.seen.closed, 1);
});

test('the page gets its own blobs and nothing else', async () => {
  const chromium = fake(['/blob/abc', '/blob/none', '/drive/tree', 'https://example.com/a.png']);
  const pictures = createDocPictures({ dir: await folder(), chromium, read: async () => 'x', blob: async (hash) => (hash === 'abc' ? { type: 'image/png', data: Buffer.from('png') } : null) });
  await pictures.get('Garden', { modified: 1, bytes: 1 });
  assert.deepEqual(chromium.seen.got.map((one) => one?.contentType ?? null), ['image/png', null, null, null]);
  await pictures.close();
});

test('an old picture is served at once and drawn again behind it, not on every save', async () => {
  const dir = await folder();
  const chromium = fake();
  let words = 'one', at = Date.now();
  const pictures = createDocPictures({ dir, chromium, read: async () => words, blob: async () => null, freshMs: 1000, now: () => at });
  const first = await pictures.get('Garden', { modified: 1, bytes: 3 });
  words = 'two';
  assert.equal(await pictures.get('Garden', { modified: 2, bytes: 3 }), first);
  assert.equal(chromium.seen.shots, 1);
  at += 2000;
  assert.equal(await pictures.get('Garden', { modified: 2, bytes: 3 }), first);
  await settle(async () => (await pictures.get('Garden', { modified: 2, bytes: 3 })) !== first);
  assert.equal(await fsp.readFile(await pictures.get('Garden', { modified: 2, bytes: 3 }), 'utf8'), 'picture of two');
  assert.equal((await fsp.readdir(dir)).length, 1);
  await pictures.close();
});

test('no picture when the machine is short of memory or there is no browser', async () => {
  const info = { modified: 1, bytes: 1 };
  assert.equal(await createDocPictures({ dir: await folder(), chromium: fake(), read: async () => 'x', blob: async () => null, busy: () => true }).get('Garden', info), null);
  assert.equal(await createDocPictures({ dir: await folder(), chromium: { launch: async () => { throw new Error('none'); } }, read: async () => 'x', blob: async () => null }).get('Garden', info), null);
});

test('the route serves a kept picture, and 404s for a missing document or with pictures off', async (t) => {
  const root = await folder();
  await fsp.writeFile(path.join(root, 'Garden.mrbl'), '<!doctype html><html><body><p data-marble-id="p1">Tomatoes</p></body></html>');
  const quiet = { log: { log() {}, error() {} }, agents: false };
  const start = async (env) => {
    const drive = await createDrive(loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_QUICKLOOK: '0', ...env }), quiet);
    t.after(() => drive.close());
    const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
    return (p) => fetch(`http://127.0.0.1:${port}/drive/thumb?path=${encodeURIComponent(p)}&w=640`);
  };
  const off = await start({ MARBLE_DOC_PICTURES: '0' });
  assert.equal((await off('Garden.mrbl')).status, 404);
  const info = await fsp.stat(path.join(root, 'Garden.mrbl'));
  const pictures = createDocPictures({ dir: path.join(root, '.marble', 'thumbs', 'pages'), chromium: fake(), read: async () => 'tomatoes', blob: async () => null });
  await pictures.get('Garden', { modified: info.mtimeMs, bytes: info.size });
  await pictures.close();
  const on = await start({});
  const got = await on('Garden.mrbl');
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  assert.equal(await got.text(), 'picture of tomatoes');
  assert.equal((await on('Nothing.mrbl')).status, 404);
});
