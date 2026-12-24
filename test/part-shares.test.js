// A shared part, as the drive keeps it and hands it out: the owner's to make
// and turn off, anyone's to open, and never a way into the drive.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { affordancesIn, partPage, readSpec, usesRecords } from '../runtime/part-player.js';
import { createDrive } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const PART = { kind: 'part', title: 'Weather in Lisbon', html: '<div data-marble-part="weather"><h2 data-marble-editable>Lisbon</h2><p>Rain</p></div>', scheme: 'light' };

async function boot(t, env = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'part-shares-'));
  await fsp.writeFile(path.join(root, 'Trip.mrbl'), '<!doctype html><html data-marble-id="h"><head data-marble-id="d"><title>Trip</title></head><body data-marble-id="b"><p data-marble-id="p">x</p></body></html>');
  const drive = await createDrive(loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_SECRET: 'hunter2', MARBLE_PART_PICTURES: '0', ...env }), { log: { log() {}, error() {}, info() {}, warn() {} }, agents: false });
  t.after(async () => { await drive.close(); await fsp.rm(root, { recursive: true, force: true }); });
  const port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
  const at = (p) => `http://127.0.0.1:${port}${p}`;
  const signIn = await fetch(at('/gate'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: 'hunter2' }) });
  const owner = signIn.headers.get('set-cookie').split(';')[0];
  const ask = (p, { cookie = '', body, headers = {} } = {}) => fetch(at(p), { method: body === undefined ? 'GET' : 'POST', redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const share = async (extra = {}) => (await (await ask('/drive/parts', { cookie: owner, body: { ...PART, ...extra } })).json());
  return { root, ask, owner, share };
}

test('only the owner makes, lists and turns off shared parts; anyone opens one', async (t) => {
  const { ask, owner, share, root } = await boot(t);
  for (const [route, body] of [['/drive/parts', PART], ['/drive/parts/build', PART], ['/drive/parts/off', { id: 'x' }], ['/drive/parts', undefined]]) {
    assert.equal((await ask(route, { body })).status, 401, route);
  }
  const { link } = await share({ from: 'Trip' });
  const page = await ask(link.href);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('set-cookie'), null);
  assert.match(page.headers.get('content-security-policy'), /^default-src 'none'/);
  const html = await page.text();
  assert.match(html, /<title>Weather in Lisbon<\/title>/);
  assert.match(html, /property="og:title" content="Weather in Lisbon"/);
  assert.doesNotMatch(html, /og:image/);

  const { links } = await (await ask('/drive/parts?from=Trip', { cookie: owner })).json();
  assert.deepEqual(links.map((l) => l.id), [link.id]);
  assert.ok(links[0].opened);
  assert.deepEqual(await (await ask('/drive/parts/off', { cookie: owner, body: { id: link.id } })).json(), { ok: true });
  assert.equal((await ask(link.href)).status, 404);
  // What was shared is gone from the disk too.
  assert.deepEqual((await fsp.readdir(path.join(root, '.marble', 'parts'))).filter((f) => f !== 'index.json'), []);
});

test('a part’s link opens nothing else, and no other link opens as one', async (t) => {
  const { ask, owner, share } = await boot(t);
  const { link } = await share();
  const token = link.href.slice(3);
  assert.equal((await ask(`/s/${token}`)).status, 404);
  const pageLink = (await (await ask('/drive/shares', { cookie: owner, body: { path: 'Trip', role: 'view' } })).json()).link;
  assert.equal((await ask(`/p/${pageLink.href.slice(3)}`)).status, 404);
  const forged = `${token.slice(0, 16)}${'A'.repeat(22)}`;
  assert.equal((await ask(`/p/${forged}`)).status, 404);
  assert.equal((await ask('/p/../drive/tree')).status, 401);
});

test('what is shared cannot leave its frame by what it is called or made of', () => {
  const nasty = '</script><script>window.taken = 1</script><!--';
  const html = partPage(readSpec({ title: nasty, html: `<p>${nasty}</p>`, scripts: [`const s = '${nasty}'`], paper: { light: 'red;}</style><script>1</script>' }, room: { name: 'a;}b{' } }), {}, { about: { words: 'x', url: 'https://x.test' } });
  // Our own page around it holds its two scripts and no third.
  assert.equal(html.match(/<script/g).length, 2);
  assert.doesNotMatch(html, /window\.taken = 1<\/script>/);
  assert.match(html, /--sheet: #ffffff/);
});

test('a part brings the affordances it is marked with, and records when it is made of them', () => {
  assert.deepEqual(affordancesIn('<p>hi</p>'), []);
  assert.deepEqual(affordancesIn('<li data-marble-removable><b data-marble-editable="write">x</b></li>'), ['editable', 'removable', 'reversal', 'history']);
  assert.equal(usesRecords('<p data-marble-part="run">'), false);
  assert.equal(usesRecords('<p data-marble-part="run { km: number }">'), true);
  assert.throws(() => readSpec({ html: ' ' }), { status: 400 });
  assert.throws(() => readSpec({ html: 'x'.repeat(4_000_001) }), { status: 413 });
});

test('links are written at the address the owner last came in by over https', async (t) => {
  const { ask, share } = await boot(t);
  assert.equal((await share()).base, null);
  // Someone else naming a host teaches it nothing.
  await ask('/drive/tree', { headers: { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'https', Host: 'evil.example' } });
  assert.equal((await share()).base, null);
  await ask('/drive/tree', { headers: { Authorization: 'Bearer hunter2', 'X-Forwarded-Host': 'ana.example.com', 'X-Forwarded-Proto': 'https' } });
  assert.equal((await share()).base, 'https://ana.example.com');
});

test('an oEmbed answer names the part and frames it with scripts alone', async (t) => {
  const { ask, share } = await boot(t, { MARBLE_DRIVE_PUBLIC_URL: 'https://drive.example.com' });
  const { link } = await share({ title: 'A "quoted" one' });
  const said = await (await ask(`/oembed?url=${encodeURIComponent(`https://drive.example.com${link.href}`)}`)).json();
  assert.equal(said.title, 'A "quoted" one');
  assert.match(said.html, /^<iframe src="https:\/\/drive\.example\.com\/p\/[\w-]{38}" title="A &#34;quoted&#34; one" sandbox="allow-scripts allow-popups"/);
  assert.equal((await ask('/oembed?url=https://drive.example.com/a/Trip')).status, 404);
  assert.match((await ask('/p/embed.js')).headers.get('content-type'), /javascript/);
});
