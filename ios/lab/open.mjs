// Opens a page the way the iPhone app does: the document itself, Marble's own
// runtime, the DPML reader, then native.js. Nothing is served on a port; the
// requests are answered here, and edits are taken and kept in `posts`.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE = path.join(HERE, '../Marble/Engine');
const require = createRequire(import.meta.url);

const find = (tries) => tries.filter(Boolean).find((p) => fs.existsSync(p));
export const loadPlaywright = async () => {
  const at = find([process.env.PLAYWRIGHT, path.join(HERE, '../../node_modules/playwright/index.mjs'), path.join(HERE, '../../node_modules/@bdhmin/marble/node_modules/playwright/index.mjs'), path.join(HERE, '../../../marble/node_modules/playwright/index.mjs')]);
  return at ? import(at) : import('playwright');
};
const runtimeAt = () => find([process.env.MARBLE_JS, path.join(HERE, '../../node_modules/@bdhmin/marble/runtime/marble.js'), path.join(HERE, '../../../marble/runtime/marble.js')]) ?? require.resolve('@bdhmin/marble/runtime/marble.js');

/** What the iPhone's web view is: 402 points wide is an iPhone Pro. */
export const PHONE = { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MarbleiOS/1' };
export const DESK = { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 };

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.json': 'application/json', '.css': 'text/css', '.js': 'text/javascript' };

/** A page in a browser, as the app runs it. `native` is the translator's source, or null for the page alone. */
export async function openPage(browser, file, { device = PHONE, scheme = 'light', native = null, drive = null, settle = 900 } = {}) {
  const ctx = await browser.newContext({ ...device, colorScheme: scheme });
  const posts = [];
  const errors = [];
  const runtime = fs.readFileSync(runtimeAt(), 'utf8');
  const source = fs.readFileSync(file, 'utf8');
  const html = /<\/body>/i.test(source) ? source.replace(/<\/body>(?![\s\S]*<\/body>)/i, '<script src="/marble.js" data-marble-app="lab"></script></body>') : source;
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.hostname !== 'lab.test') return u.protocol.startsWith('http') ? route.abort() : route.continue();
    if (req.method() === 'POST') { posts.push({ path: u.pathname, body: req.postData() }); return route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); }
    if (u.pathname === '/marble.js') return route.fulfill({ contentType: 'text/javascript', body: runtime });
    if (u.pathname.startsWith('/a/')) return route.fulfill({ contentType: 'text/html', body: html });
    const asked = u.pathname === '/drive/file' ? u.searchParams.get('path') : null;
    if (asked && drive) {
      const p = path.resolve(drive, asked);
      if (p.startsWith(path.resolve(drive) + path.sep) && fs.existsSync(p) && fs.statSync(p).isFile()) return route.fulfill({ contentType: TYPES[path.extname(p).toLowerCase()] ?? 'application/octet-stream', body: fs.readFileSync(p) });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  await ctx.addInitScript(() => {
    window.__sent = [];
    window.webkit = { messageHandlers: { marbleNative: { postMessage: (m) => window.__sent.push(m) } } };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.goto(`http://lab.test/a/${encodeURIComponent(path.basename(file).replace(/\.(mrbl|html)$/, ''))}`, { waitUntil: 'load', timeout: 45000 });
  if (native) {
    await page.addStyleTag({ content: 'marble-shell{display:none!important} html:root:root{margin-top:0!important;margin-left:0!important;--marble-shell-top:0px!important;--marble-shell-left:0px!important}' });
    await page.addScriptTag({ content: fs.readFileSync(path.join(ENGINE, 'dpml-read.js'), 'utf8') });
    await page.addScriptTag({ content: native });
  }
  await page.waitForTimeout(settle);
  return { ctx, page, posts, errors, close: () => ctx.close() };
}

/** The tree the app would draw, and how long reading it took. */
export const readTree = (page) => page.evaluate(() => {
  // The best of three: what else the computer is doing is not the page's fault.
  let tree;
  let ms = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const t0 = performance.now();
    tree = window.__marbleNative.read();
    ms = Math.min(ms, Math.round(performance.now() - t0));
  }
  // What a deck's cards are judged against is asked for a group at a time.
  const asks = [];
  const against = document.querySelector('[data-marble-deck-context]')?.getAttribute('data-marble-deck-context');
  const says = (key) => { const el = against && document.querySelector(`[data-marble-id="${CSS.escape(key.replace(/^m:/, ''))}"]`)?.querySelector(against); return el ? [...el.querySelectorAll('li, h1, h2, h3, h4, h5, h6, p')].filter((e) => !e.querySelector('li, p')).map((e) => [...e.childNodes].map((c) => c.textContent).join(' ')) : []; };
  const look = (ns) => { for (const n of ns ?? []) { if (n.k === 'deck') n.has = [...document.querySelectorAll('[data-marble-deck-cards]')].flatMap((d) => [...document.querySelectorAll(d.getAttribute('data-marble-deck-cards'))].flatMap((c) => [...c.querySelectorAll(d.getAttribute('data-marble-deck-choices') || 'button')])).map((b) => `m:${b.getAttribute('data-marble-id')}`); if (n.k === 'deck') for (const g of (n.groups ?? []).slice(0, 80)) asks.push(Promise.resolve(window.__marbleNative.act(g.key, 'deck-context')).then((v) => { g.ctx = JSON.parse(v || '[]'); g.says = says(g.key); }).catch(() => {})); look(n.c); } };
  look(tree?.nodes);
  return Promise.all(asks).then(() => ({ tree, ms }));
});
