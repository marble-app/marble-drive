// Shared by the app's tests: launching the real app on a stand-in drive, and
// reading what its windows and tabs hold.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const APP = path.resolve(__dirname, '..');

const launched = { last: null };

async function launch({ drive = null, data = fs.mkdtempSync(path.join(os.tmpdir(), 'marble-desktop-test-')), home = 'Home' } = {}) {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), APP],
    // The stand-in drive's launcher is its Home page.
    env: { ...process.env, MARBLE_DESKTOP_DATA: data, MARBLE_DESKTOP_HOME: home, ...(drive ? { MARBLE_DESKTOP_DRIVE: drive } : {}) },
  });
  // The app's own log, printed if the test fails (see close).
  const log = [];
  app.process().stdout?.on('data', (d) => log.push(String(d)));
  app.process().stderr?.on('data', (d) => log.push(String(d)));
  app.log = log;
  launched.last = app;
  // Playwright answers as soon as the app's process does; the app is up once
  // it has read what it saved and opened its first window.
  await until(() => app.evaluate(() => Boolean(globalThis.marbleDesktop?.windows.size)), 'the app’s first window', 30000);
  // Links out are counted, not opened.
  await app.evaluate(() => {
    globalThis.opened = [];
    globalThis.marbleDesktop.openExternal = (url) => globalThis.opened.push(url);
  });
  return { app, data };
}

/** The window in front: Home first (when there is a drive), then its tabs. */
const state = (app) =>
  app.evaluate(() => {
    const w = globalThis.marbleDesktop.current();
    if (!w) return null;
    // Home and the tabs; which place is open, if one is, is read on its own.
    const all = w.all().filter((t) => !t.pinned || t.home);
    return {
      tabs: all.map((t) => ({ url: t.url, title: t.name, local: t.local, home: Boolean(t.home) })),
      active: all.findIndex((t) => t.id === w.activeId),
      place: w.active()?.pin ?? null,
    };
  });

async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    // A page mid-load throws when asked; that is a "not yet".
    last = await Promise.resolve()
      .then(fn)
      .catch((error) => `(${error.message.split('\n')[0]})`);
    if (last && !(typeof last === 'string' && last.startsWith('('))) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`);
}

/** Home's page loaded, its script run: the moment the old tests meant by "the
 *  Home tab". The tab is named Home from the start, before its page is there. */
const homeReady = (app) =>
  until(async () => {
    const page = app.windows().find((p) => p.url().split('?')[0].endsWith('/a/Home'));
    if (!page) return false;
    const loaded = await app.evaluate(() => {
      const home = globalThis.marbleDesktop.current()?.homeTab;
      return Boolean(home && !home.pending && !home.loading);
    });
    return loaded && (await page.evaluate(() => window.ranRuntime === true));
  }, 'Home’s page, loaded');

const strip = (app) => until(() => app.windows().find((p) => p.url().endsWith('/ui/strip.html')), 'the tab strip');
// The frame with nothing on its way anywhere: what it draws is where it rests
// (runtime/frame.js, choreograph).
const atRest = (s) => until(() => s.evaluate(() => !document.documentElement.hasAttribute('data-still') && !document.querySelector('.tabs > .ghost') && !document.getAnimations().some((a) => a.id === 'frame-motion' && a.playState === 'running')), 'the frame at rest');
const tabPage = (app, suffix) => until(() => app.windows().find((p) => p.url().split('?')[0].endsWith(suffix)), `a tab at ${suffix}`);

/** Quits the app; one that does not quit in 10 s is stopped, and says why. */
async function close(app) {
  const quit = app.close().then(() => true, () => true);
  const done = await Promise.race([quit, new Promise((r) => setTimeout(() => r(false), 10000))]);
  if (!done) {
    console.log('--- the app did not quit in 10 s; stopping it');
    app.process().kill('SIGKILL');
  }
}

/** A test with its own limit, so one that hangs says which. */
const test = require('node:test');
const within = (name, fn) => test(name, { timeout: 60000 }, async (t) => {
  try {
    await fn(t);
  } catch (error) {
    const log = launched.last?.log?.join('') ?? '';
    if (log) console.log('--- the app said:\n' + log.slice(-4000));
    throw error;
  }
});

module.exports = { launch, state, until, strip, tabPage, homeReady, close, within, atRest };
