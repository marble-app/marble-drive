// JSON, Markdown and HTML files open on a viewer of the drive's own
// (server/file-view.js, runtime/file-view.js) instead of as plain text or a
// download, and the viewer can save an edit back over the file.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createDrive } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const VISIT = { 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate' };

async function boot(t) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'file-view-'));
  await fsp.mkdir(path.join(root, 'Repo/.git'), { recursive: true });
  await fsp.mkdir(path.join(root, 'Repo/site/_next'), { recursive: true });
  await fsp.mkdir(path.join(root, 'Repo/assets'), { recursive: true });
  await fsp.mkdir(path.join(root, 'Notes'), { recursive: true });
  await fsp.writeFile(path.join(root, 'Repo/README.md'), '# Repo\n\n- [ ] one\n');
  await fsp.writeFile(path.join(root, 'Repo/data.json'), '{"a": 1}\n');
  await fsp.writeFile(path.join(root, 'Repo/site/index.html'), '<!doctype html><link rel="stylesheet" href="../assets/s.css"><script src="_next/a.js"></script>');
  await fsp.writeFile(path.join(root, 'Repo/site/_next/a.js'), 'console.log(1)');
  await fsp.writeFile(path.join(root, 'Repo/assets/s.css'), 'body{}');
  await fsp.writeFile(path.join(root, 'Repo/.git/config'), '[core]');
  await fsp.writeFile(path.join(root, 'Notes/plain.txt'), 'plain');
  await fsp.writeFile(path.join(root, 'outside.css'), 'body{}');

  const drive = await createDrive(
    loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_SECRET: 'hunter2' }),
    { log: { log() {}, error() {}, info() {}, warn() {} }, agents: false },
  );
  t.after(async () => {
    await drive.close();
    await fsp.rm(root, { recursive: true, force: true });
  });
  const port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
  const origin = `http://127.0.0.1:${port}`;
  const signIn = await fetch(`${origin}/gate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: 'hunter2' }),
  });
  const owner = signIn.headers.get('set-cookie').split(';')[0];
  const get = (p, { headers = {}, cookie = owner } = {}) =>
    fetch(`${origin}${p}`, { redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });
  // A browser's own visit: fetch() sets Sec-Fetch-* itself, so this asks
  // the way a tab does.
  const visit = (p, { raw = '' } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.get(`${origin}${p}${raw}`, { headers: { Cookie: owner, ...VISIT } }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }));
      });
      req.on('error', reject);
    });
  const post = (p, body) =>
    fetch(`${origin}${p}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { Cookie: owner, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { root, origin, get, visit, post };
}

test('a visit to a JSON, Markdown or HTML file goes to its viewer; a read still gets the bytes', async (t) => {
  const { get, visit } = await boot(t);
  for (const [file, view] of [['Repo/README.md', 'md'], ['Repo/data.json', 'json'], ['Repo/site/index.html', 'html']]) {
    const went = await visit(`/drive/file?path=${encodeURIComponent(file)}`);
    assert.equal(went.status, 302, file);
    assert.equal(went.location, `/view/${file.split('/').map(encodeURIComponent).join('/')}`);
    const page = await get(went.location);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, new RegExp(`data-view="${view}"`));
    // Only the page's own scripts run, by nonce.
    const nonce = /script-src 'nonce-([^']+)'/.exec(page.headers.get('content-security-policy'))?.[1];
    assert.ok(nonce);
    assert.equal(html.match(/<script /g).length, html.match(new RegExp(`nonce="${nonce.replace(/[+/=]/g, '\\$&')}"`, 'g')).length);
  }
  // A fetch, a raw ask and a download are the file itself.
  const read = await get('/drive/file?path=Repo%2Fdata.json');
  assert.equal(read.status, 200);
  assert.equal(await read.text(), '{"a": 1}\n');
  assert.match(read.headers.get('x-marble-file-version'), /^\d+-\d+$/);
  assert.equal((await visit('/drive/file?path=Repo%2Fdata.json', { raw: '&raw=1' })).status, 200);
  assert.equal((await visit('/drive/file?path=Repo%2Fdata.json', { raw: '&download=1' })).status, 200);
  // So does everything else, on the viewer its kind has.
  assert.equal((await visit('/drive/file?path=Notes%2Fplain.txt')).location, '/view/Notes/plain.txt');
  assert.match(await (await get('/view/Notes/plain.txt')).text(), /data-view="text"/);
  // Not for anyone without the drive.
  const stranger = await get('/view/Repo/README.md', { cookie: null, headers: { Accept: 'text/html' } });
  assert.notEqual(stranger.status, 200);
});

test("an HTML file's sandbox serves its folder by token, and nothing outside it", async (t) => {
  const { get } = await boot(t);
  const page = await (await get('/view/Repo/site/index.html')).text();
  const base = /data-site-base="([^"]+)"/.exec(page)[1];
  assert.match(/data-site-scope="([^"]*)"/.exec(page)[1], /^Repo$/);
  // No cookie needed: the frame's own requests carry none.
  const doc = await get(`${base}site/index.html`, { cookie: null });
  assert.equal(doc.status, 200);
  assert.match(doc.headers.get('content-type'), /text\/html/);
  assert.match(doc.headers.get('content-security-policy'), /^sandbox allow-scripts/);
  assert.doesNotMatch(doc.headers.get('content-security-policy'), /allow-same-origin/);
  assert.equal((await get(`${base}site/_next/a.js`, { cookie: null })).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await get(`${base}assets/s.css`, { cookie: null })).status, 200);
  assert.equal((await get(`${base}site/`, { cookie: null })).status, 200);
  // Out of scope, hidden, or forged: not there.
  assert.equal((await get(`${base}..%2Foutside.css`, { cookie: null })).status, 404);
  assert.equal((await get(`${base}.git/config`, { cookie: null })).status, 404);
  const forged = base.replace(/\.[A-Za-z0-9_-]{32}\//, `.${'A'.repeat(32)}/`);
  assert.equal((await get(`${forged}site/index.html`, { cookie: null })).status, 404);
  const wider = base.replace('/Repo/', '/~/');
  assert.equal((await get(`${wider}outside.css`, { cookie: null })).status, 404);
});

test('an edit is saved over the file only if the file is still the version read', async (t) => {
  const { root, get, post } = await boot(t);
  const read = await get('/drive/file?path=Repo%2FREADME.md');
  const was = read.headers.get('x-marble-file-version');
  const saved = await post('/drive/file/save', { path: 'Repo/README.md', text: '# Repo\n\n- [x] one\n', was });
  assert.equal(saved.status, 200);
  const body = await saved.json();
  assert.equal(await fsp.readFile(path.join(root, 'Repo/README.md'), 'utf8'), '# Repo\n\n- [x] one\n');
  assert.notEqual(body.version, was);
  // The copy it replaced is kept.
  const kept = await fsp.readdir(path.join(root, '.marble/file-versions/Repo/README.md'));
  assert.equal(kept.length, 1);
  assert.equal(await fsp.readFile(path.join(root, '.marble/file-versions/Repo/README.md', kept[0]), 'utf8'), '# Repo\n\n- [ ] one\n');
  // The old version again: refused, and told what it is now.
  const stale = await post('/drive/file/save', { path: 'Repo/README.md', text: 'mine', was });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).version, body.version);
  assert.equal(await fsp.readFile(path.join(root, 'Repo/README.md'), 'utf8'), '# Repo\n\n- [x] one\n');
  // Any file of words; never one that is bytes, and only from the drive's own pages.
  assert.equal((await post('/drive/file/save', { path: 'Notes/plain.txt', text: 'x' })).status, 200);
  await fsp.writeFile(path.join(root, 'Notes/pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
  assert.equal((await post('/drive/file/save', { path: 'Notes/pic.png', text: 'x' })).status, 422);
  const foreign = await fetch(`${new URL(read.url).origin}/drive/file/save`, {
    method: 'POST',
    headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: 'Repo/data.json', text: '{}' }),
  });
  assert.equal(foreign.status, 403);
});

test('any file has a page, named by what it is rather than what it is called', async (t) => {
  const { root, get } = await boot(t);
  const files = {
    'photo.txt': [Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), 'image'],
    'things.zip': [Buffer.from('504b0506000000000000000000000000000000000000', 'hex'), 'archive'],
    'mystery.qqq': [Buffer.from([0, 1, 2, 3, 0, 255]), 'bytes'],
    'talk.srt': [Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHi\n'), 'cues'],
    LICENSE: [Buffer.from('Words\n'), 'text'],
  };
  for (const [name, [bytes, kind]] of Object.entries(files)) {
    await fsp.writeFile(path.join(root, 'Notes', name), bytes);
    const page = await get(`/view/Notes/${name}`);
    assert.equal(page.status, 200, name);
    assert.match(await page.text(), new RegExp(`data-view="${kind}"`), name);
  }
});

test('the viewers and their libraries are served, and nothing beside them', async (t) => {
  const { get } = await boot(t);
  const lib = await get('/runtime/lib/geo.js');
  assert.equal(lib.status, 200);
  assert.match(lib.headers.get('content-type'), /javascript/);
  assert.equal((await get('/runtime/lib/geo.js', { headers: { 'If-None-Match': lib.headers.get('etag') } })).status, 304);
  for (const out of ['../marked.umd.js', '..%2F..%2Ffile-view.js', '.hidden', 'pdf/', 'nothing.js']) {
    assert.equal((await get(`/runtime/lib/${out}`)).status, 404, out);
  }
  assert.equal((await get('/runtime/viewers/index.js')).status, 200);
  // Text may become code in the worker, and only there.
  const worker = await get('/runtime/viewers/compiled-worker.js');
  assert.match(worker.headers.get('content-security-policy'), /default-src 'none'.*'unsafe-eval'/);
  const page = (await get('/view/Repo/README.md')).headers.get('content-security-policy');
  assert.doesNotMatch(page, /'unsafe-eval'/);
});

test('a web page that is not a document arrives as the file it is', async (t) => {
  const { root, origin, get } = await boot(t);
  const cookie = (await fetch(`${origin}/gate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: 'hunter2' }) })).headers.get('set-cookie').split(';')[0];
  const send = (name, body) => fetch(`${origin}/drive/upload-file?folder=Notes&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { Cookie: cookie, Origin: origin }, body });
  const page = await (await send('saved.html', '<h1>x</h1>')).json();
  assert.equal(page.path, 'Notes/saved.html');
  assert.match(await (await get('/view/Notes/saved.html')).text(), /data-view="html"/);
  // A name longer than the drive keeps is cut, and keeps its extension.
  const long = await (await send(`${'a long name '.repeat(9)}.parquet`, 'x')).json();
  assert.match(long.path, /\.parquet$/);
  assert.ok(long.path.split('/').pop().length <= 64, long.path);
  assert.ok(await fsp.stat(path.join(root, long.path)));
  assert.notEqual((await send('page.mrbl', 'x')).status, 200);
});
