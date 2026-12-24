// A visual can send nothing off, whatever is written in it. Each way out is
// tried for real, against a server that counts what reaches it.

import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import http from 'node:http';
import { after, before, test } from 'node:test';

import { pageDocument, visualDocument } from '../runtime/chat-visual.js';
import { partPage, readSpec } from '../runtime/part-player.js';

// Playwright comes with the Marble package, as in harness.js.
const PLAYWRIGHT = new URL('node_modules/playwright/index.mjs', import.meta.resolve('@bdhmin/marble/package.json'));
const { chromium } = await import(PLAYWRIGHT.href);

let browser;
let outside;
let stun;
let host;
let hits = [];
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

before(async () => {
  outside = http.createServer((req, res) => { hits.push(req.url); res.setHeader('Access-Control-Allow-Origin', '*'); res.end('x'); });
  outside.on('upgrade', (req, socket) => { hits.push('websocket'); socket.destroy(); });
  outside.at = `http://127.0.0.1:${await listen(outside)}/`;
  stun = dgram.createSocket('udp4');
  stun.on('message', () => hits.push('stun'));
  await new Promise((resolve) => { stun.bind(0, '127.0.0.1', resolve); });
  host = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><iframe id="f" sandbox="allow-scripts"></iframe><script>window.got = []; addEventListener("message", (e) => got.push(e.data));</script>');
  });
  host.at = `http://127.0.0.1:${await listen(host)}/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  outside?.close();
  host?.close();
  stun?.close();
});

const ways = (url, port) => {
  const rtc = `const c = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${port}' }] }); c.createDataChannel('x'); c.createOffer().then((o) => c.setLocalDescription(o));`;
  const child = `const f = document.createElement('iframe'); f.srcdoc = ${JSON.stringify(`<script>${rtc}</script>`).replace(/<\/script/g, '<\\/script')};`;
  return {
    'a fetch': `fetch('${url}').catch(() => {})`,
    'a picture': `new Image().src = '${url}'`,
    'a beacon': `navigator.sendBeacon('${url}', 'x')`,
    'a socket': `new WebSocket('${url.replace('http', 'ws')}')`,
    'a stylesheet': `document.head.insertAdjacentHTML('beforeend', '<style>@import url(${url}); body { background: url(${url}) }</style>')`,
    'going there': `location.href = '${url}'`,
    'being replaced': `location.replace('${url}')`,
    'a refresh': `document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="refresh" content="0;url=${url}">')`,
    'a link pressed by script': `const a = document.createElement('a'); a.href = '${url}'; document.head.append(a); a.click()`,
    'a form': `const f = document.createElement('form'); f.action = '${url}'; document.body.append(f); f.submit()`,
    'the frame around it': `parent.location = '${url}'`,
    'the tab': `top.location = '${url}'`,
    'a new window': `window.open('${url}')`,
    'a frame inside it': `document.body.insertAdjacentHTML('beforeend', '<iframe src="${url}"></iframe>')`,
    'a page of its own making': `location = URL.createObjectURL(new Blob(['<script>location = "${url}"<\\/script>'], { type: 'text/html' }))`,
    'WebRTC': rtc,
    'WebRTC from a frame inside it': `${child} document.body.append(f)`,
    'WebRTC from a hidden frame': `${child} const d = document.createElement('div'); document.body.append(d); d.attachShadow({ mode: 'closed' }).append(f)`,
  };
};

for (const [name, build] of [['a card', visualDocument], ['a page', pageDocument]]) {
  test(`${name} has no way out to the web`, async () => {
    for (const [way, script] of Object.entries(ways(`${outside.at}secret`, stun.address().port))) {
      hits = [];
      const page = await browser.newPage();
      await page.goto(host.at);
      await page.evaluate((html) => { document.getElementById('f').srcdoc = html; }, build({
        source: `<p>Hi.</p><script>parent.postMessage({ ran: true }, '*'); setTimeout(() => { ${script} }, 60)</script>`,
      }));
      await page.waitForFunction(() => window.got.some((m) => m?.ran) && window.got.some((m) => m?.what === 'size'));
      await page.waitForTimeout(400);
      assert.deepEqual(hits, [], way);
      await page.close();
    }
  });
}

// A shared part is somebody's markup and script on this drive's own address, so
// it is sealed the same way inside its page (runtime/part-player.js). That page
// passes nothing on but the part's height, which is how the script here says
// it ran.
for (const kind of ['part', 'answer']) {
  test(`a shared ${kind} has no way out to the web`, async () => {
    for (const [way, script] of Object.entries(ways(`${outside.at}secret`, stun.address().port))) {
      hits = [];
      const page = await browser.newPage();
      await page.goto(host.at);
      await page.evaluate((html) => { document.getElementById('f').srcdoc = html; }, partPage(readSpec({
        kind, html: '<p id="p">Hi.</p>', scripts: [`document.getElementById('p').style.height = '333px'; setTimeout(() => { ${script} }, 60)`],
      })));
      await page.waitForFunction(() => window.got.some((m) => m?.marblePart && m.height > 333));
      await page.waitForTimeout(400);
      assert.deepEqual(hits, [], way);
      await page.close();
    }
  });
}

test('what the host says before a visual is up reaches it, and its answers come back', async () => {
  const page = await browser.newPage();
  await page.goto(host.at);
  await page.evaluate((html) => {
    const f = document.getElementById('f');
    f.addEventListener('load', () => f.contentWindow.postMessage({ marbleHost: true, what: 'source', html: '<button id="b" data-answer="Yes">Yes</button>' }, '*'), { once: true });
    f.srcdoc = html;
  }, visualDocument({ source: '<p>Hi.</p>' }));
  await page.frameLocator('#f').frameLocator('iframe').locator('#b').click();
  await page.waitForFunction(() => window.got.some((m) => m?.what === 'answer' && m.text === 'Yes'));
  await page.close();
});
