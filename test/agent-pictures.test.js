import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { findImages, picturesInPage, withoutTracking } from '../server/agent/images.js';
import { createPictures } from '../server/agent/pictures.js';

const PAGE = `<!doctype html><html><head><title>CalDigit TS5 Plus</title>
<meta property="og:image" content="https://cdn.example.com/ts5-hero.jpg">
<meta name="twitter:image" content="/img/ts5-side.png">
<link rel="icon" href="/favicon.ico"></head><body>
<img src="/img/logo.svg" width="900"><img src="https://cdn.example.com/ts5-ports.webp" width="1200" alt="ports">
<img src="/tiny.png" width="40"><img data-src="/lazy/ts5-desk.jpg"></body></html>`;

test('a page gives the picture it declares first, then its large ones, never logos or icons', () => {
  const found = picturesInPage(PAGE, 'https://www.example.com/ts5', 6).map((p) => p.image);
  assert.deepEqual(found, [
    'https://cdn.example.com/ts5-hero.jpg',
    'https://www.example.com/img/ts5-side.png',
    'https://cdn.example.com/ts5-ports.webp',
    'https://www.example.com/lazy/ts5-desk.jpg',
  ]);
  assert.equal(picturesInPage(PAGE, 'https://www.example.com/ts5')[0].title, 'CalDigit TS5 Plus');
});

test('find_images by words asks both libraries and takes turns between them', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(new URL(url).hostname);
    if (url.includes('openverse')) {
      return new Response(JSON.stringify({ results: [
        { url: 'https://live.staticflickr.com/1.jpg', title: 'Pizzaiola one', foreign_landing_url: 'https://flickr.com/1', source: 'flickr' },
        { url: 'https://live.staticflickr.com/2.gif', title: 'a gif' },
        { url: 'http://insecure.example/3.jpg', title: 'plain http' },
      ] }), { headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ query: { pages: {
      1: { index: 1, title: 'File:Carne pizzaiola.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/c.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:C', mime: 'image/jpeg', width: 2000, thumbwidth: 640, thumbheight: 480 }] },
      2: { index: 2, title: 'File:Tiny.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/t.jpg', mime: 'image/jpeg', width: 120 }] },
    } } }), { headers: { 'content-type': 'application/json' } });
  };
  const found = await findImages({ query: 'steak pizzaiola', count: 4 }, { fetchImpl });
  assert.deepEqual(asked.sort(), ['api.openverse.org', 'commons.wikimedia.org']);
  assert.deepEqual(found.map((f) => f.image), ['https://upload.wikimedia.org/c.jpg', 'https://live.staticflickr.com/1.jpg']);
  assert.equal(found[0].page, 'https://commons.wikimedia.org/wiki/File:C');
});

test('a picture\'s address comes without tracking parameters, so the chat knows it when an agent copies it', async () => {
  assert.equal(withoutTracking('https://upload.wikimedia.org/x/960px-y.jpg?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=thumbnail'), 'https://upload.wikimedia.org/x/960px-y.jpg');
  assert.equal(withoutTracking('https://cdn.example/p.jpg?w=600&utm_medium=x'), 'https://cdn.example/p.jpg?w=600');
  assert.equal(withoutTracking('https://cdn.example/p.jpg?w=600&h=400'), 'https://cdn.example/p.jpg?w=600&h=400', 'an address with none is left exactly as it was');
  assert.equal(withoutTracking('not a url'), 'not a url');
  const fetchImpl = async (url) => (url.includes('openverse')
    ? new Response(JSON.stringify({ results: [] }), { headers: { 'content-type': 'application/json' } })
    : new Response(JSON.stringify({ query: { pages: { 1: { index: 1, title: 'File:B. Patisserie.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/b.jpg?utm_source=commons.wikimedia.org&utm_content=thumbnail', descriptionurl: 'https://commons.wikimedia.org/wiki/File:B', mime: 'image/jpeg', width: 2000 }] } } } }), { headers: { 'content-type': 'application/json' } }));
  const found = await findImages({ query: 'kouign amann' }, { fetchImpl });
  assert.deepEqual(found.map((f) => f.image), ['https://upload.wikimedia.org/b.jpg']);
});

async function serveOnce(pictures, u, go) {
  const server = http.createServer((req, res) => pictures.serve(res, u, { go }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/`, { redirect: 'manual' });
    return { status: res.status, type: res.headers.get('content-type'), location: res.headers.get('location'), body: Buffer.from(await res.arrayBuffer()) };
  } finally {
    server.close();
  }
}

test('the chat loads only pictures find_images found, through the drive', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-pictures-'));
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(url);
    if (url.endsWith('.svg')) return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } });
    return new Response(Buffer.from([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } });
  };
  const pictures = createPictures({ file: path.join(dir, 'pictures.json'), fetchImpl });
  // Never found: a 404, and nothing is fetched (no request leaves the drive).
  const leak = await serveOnce(pictures, 'https://someone.example/?q=secret');
  assert.equal(leak.status, 404);
  assert.deepEqual(fetched, []);

  await pictures.remember([{ image: 'https://upload.wikimedia.org/c.jpg', page: 'https://commons.wikimedia.org/wiki/File:C', title: 'Carne' }, { image: 'https://x.example/a.svg' }]);
  const ok = await serveOnce(pictures, 'https://upload.wikimedia.org/c.jpg');
  assert.equal(ok.status, 200);
  assert.equal(ok.type, 'image/jpeg');
  assert.equal(ok.body.length, 3);
  const page = await serveOnce(pictures, 'https://upload.wikimedia.org/c.jpg', 'page');
  assert.equal(page.status, 302);
  assert.equal(page.location, 'https://commons.wikimedia.org/wiki/File:C');
  // An SVG can carry script; it is not served as a picture.
  assert.equal((await serveOnce(pictures, 'https://x.example/a.svg')).status, 502);

  // Kept on disk: a restarted drive still shows yesterday's answers.
  await new Promise((r) => setTimeout(r, 2_300));
  const again = createPictures({ file: path.join(dir, 'pictures.json'), fetchImpl });
  assert.ok(await again.known('https://upload.wikimedia.org/c.jpg'));
});
