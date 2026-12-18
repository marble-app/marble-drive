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
  // Other kinds are as they were.
  assert.equal((await visit('/drive/file?path=Notes%2Fplain.txt')).status, 200);
  assert.equal((await get('/view/Notes/plain.txt')).status, 302);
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
  // Only the kinds the viewer edits, and only from the drive's own pages.
  assert.equal((await post('/drive/file/save', { path: 'Notes/plain.txt', text: 'x' })).status, 422);
  const foreign = await fetch(`${new URL(read.url).origin}/drive/file/save`, {
    method: 'POST',
    headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: 'Repo/data.json', text: '{}' }),
  });
  assert.equal(foreign.status, 403);
});
