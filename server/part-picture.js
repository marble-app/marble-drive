// What a chat app shows of a shared part before anyone opens it: the part,
// drawn once by a headless Chromium at the size a link's card has.
//
// The page is the one the link opens, still sealed, and the browser it is
// drawn in has no way out of the machine at all. No Chromium, or a machine
// short of memory, and the link simply has no picture.

import { loadChromium } from './agent/browser.js';

const SIZE = { width: 600, height: 315 }; // 1.91 : 1, twice as many pixels

export function createPartPicture({ chromium = null, busy = () => false } = {}) {
  let last = Promise.resolve();
  async function take(html) {
    if (busy()) return null;
    const engine = chromium ?? await loadChromium();
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2, colorScheme: 'light', offline: true });
      await context.route('**/*', (route) => route.abort());
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load', timeout: 15_000 });
      await page.addStyleTag({ content: 'footer{display:none!important} main{display:grid;align-content:center;min-height:100vh}' });
      await page.waitForTimeout(900);
      // Taller than the card: smaller, down to where words still read, and
      // then its top.
      const tall = await page.evaluate(() => document.querySelector('iframe').getBoundingClientRect().height);
      if (tall > SIZE.height) {
        const by = Math.min(tall / SIZE.height, 1.6);
        await page.setViewportSize({ width: Math.round(SIZE.width * by), height: Math.round(SIZE.height * by) });
        await page.waitForTimeout(300);
      }
      return await page.screenshot({ type: 'png', timeout: 10_000 });
    } finally {
      await browser.close().catch(() => {});
    }
  }
  // One at a time: a browser is the most this host ever starts for a link.
  return (html) => {
    const run = last.then(() => take(html), () => take(html));
    last = run.catch(() => {});
    return run;
  };
}
