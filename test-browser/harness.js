// A scratch drive with the scripted fake agent, and a Chromium to open it in.
//
// Playwright is not a dependency of this repo. The Marble package has it, and
// is reached the way server/engine.js reaches Marble: through its package.json
// as a file URL, which an exports map cannot filter.

import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createDrive } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createFakeProvider } from '../test/fixtures/fake-provider.js';

const PLAYWRIGHT = new URL('node_modules/playwright/index.mjs', import.meta.resolve('@bdhmin/marble/package.json'));
const { chromium } = await import(PLAYWRIGHT.href);

export const GARDEN = `<!doctype html>
<html><head><meta charset="utf-8"><title>Garden</title>
<style>body { font: 16px/1.5 Georgia, serif; margin: 40px; } h1 { font-size: 32px; }</style>
</head>
<body data-marble-id="b">
  <h1 data-marble-id="h">Research Garden</h1>
  <p data-marble-id="p">Open questions we keep coming back to.</p>
  <ul data-marble-id="q">
    <li data-marble-id="q1">Why do people stop using a tool?</li>
    <li data-marble-id="q2">What makes an interface feel alive?</li>
  </ul>
</body></html>
`;

const quiet = { log() {}, error() {} };

// A deterministic history: `weeks` of days ending on a fixed Friday, active on
// weekdays after week 3, with Fable only in the last 9 days. Days are what the
// host sends (dense, oldest first), so the browser tests read exact values.
export const usageHistoryStub = (weeks = 26) => {
  const end = Date.UTC(2026, 8, 18);
  const days = [];
  for (let i = weeks * 7 - 1; i >= 0; i -= 1) {
    const at = new Date(end - i * 86_400_000);
    const date = at.toISOString().slice(0, 10);
    const dow = at.getUTCDay();
    const active = i < 60 && dow !== 0 && dow !== 6;
    const messages = active ? 20 + ((i * 7) % 40) : 0;
    const byModel = {};
    if (messages) {
      const fable = i < 9 ? Math.round(messages / 4) : 0;
      const rest = messages - fable;
      byModel.opus = { messages: Math.ceil(rest / 2), tokens: Math.ceil(rest / 2) * 1000 };
      byModel.sonnet = { messages: Math.floor(rest / 2), tokens: Math.floor(rest / 2) * 800 };
      if (fable) byModel.fable = { messages: fable, tokens: fable * 1200 };
    }
    const tokens = Object.values(byModel).reduce((sum, m) => sum + m.tokens, 0);
    days.push({ date, messages, tokens, cacheRead: tokens * 30, byModel });
  }
  return { source: 'claude-code-local', tz: 'America/Los_Angeles', generatedAt: '2026-09-18T20:00:00.000Z', from: days[0].date, to: days.at(-1).date, days };
};

// `launchOptions` reach Chromium as they are: a voice test launches it with a
// fake microphone. `keys` are written to the drive's key file before it
// starts, as Settings would have kept them.
export async function startDrive({ scripts = {}, agents = true, documents = { garden: GARDEN }, genui = null, providers = [], signedOut = [], detect = {}, env = {}, launchOptions = {}, keys = null, pageRelease = null } = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-browser-drive-'));
  const workdir = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-browser-work-'));
  const keysFile = path.join(workdir, 'agent-keys.local');
  if (keys) await fsp.writeFile(keysFile, JSON.stringify(keys), { mode: 0o600 });
  const config = loadConfig({
    ...process.env,
    MARBLE_DRIVE_ROOT: root,
    MARBLE_DRIVE_DATA: '',
    MARBLE_DRIVE_SECRET: '',
    HOST: '127.0.0.1',
    MARBLE_DRIVE_AGENTS: agents ? '1' : '',
    MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
    // Every conversation's first turn asks a small model for a title. A host
    // running a fabricated provider should not be spawning a real CLI to
    // write labels — the node suites turn it off the same way.
    MARBLE_DRIVE_AGENT_NAMING: '0',
    MARBLE_DRIVE_AGENT_WORKDIR: workdir,
    MARBLE_DRIVE_AGENT_KEYS: keysFile,
    MARBLE_DRIVE_BACKUP_DIR: '',
    MARBLE_DRIVE_BACKUP_CMD: '',
    ...env,
  });
  const drive = await createDrive(config, {
    log: quiet,
    // `providers` adds scripted stand-ins under real ids (claude-subscription,
    // claude-api, cursor) for tests of what the page does with those ids.
    // `signedOut` names the ones among them that report no sign-in, `fake`
    // too, for a drive with nothing set up to run; `detect` gives one an
    // answer of its own (a sign-in the test makes as it goes).
    agentProviders: new Map(['fake', ...providers].map((id) => {
      const provider = createFakeProvider({ scripts, id });
      if (signedOut.includes(id)) provider.detect = async () => ({ installed: true, signedIn: false, detail: 'signed out' });
      if (detect[id]) provider.detect = detect[id];
      return [id, provider];
    })),
    genui,
    // The page code the host says it serves (server/app.js pageRelease), for
    // a test of a tab left open across a release.
    ...(pageRelease ? { pageRelease } : {}),
    usageHistory: async ({ weeks = 26 } = {}) => usageHistoryStub(weeks),
    usage: async () => ({
      meters: [
        {
          id: 'claude-subscription',
          label: 'Claude',
          used: 23,
          left: 77,
          window: '5h',
          resetsAt: '2026-09-17T22:30:00Z',
          detail: '5h 23% used · week 41% used',
          windows: [
            { id: '5h', label: 'Short-term', used: 23, left: 77, resetsAt: '2026-09-17T22:30:00Z', kind: 'quota' },
            { id: 'week', label: 'Weekly', used: 41, left: 59, resetsAt: '2026-09-20T10:59:59Z', kind: 'quota' },
            { id: 'fable', label: 'Fable', used: 58, left: 42, resetsAt: '2026-09-21T10:59:59Z', kind: 'quota' },
          ],
        },
        {
          id: 'cursor',
          label: 'Cursor',
          used: 19,
          left: 81,
          window: 'plan',
          resetsAt: '1789861494000',
          detail: 'Cursor models 12% used · Other 100% used',
          windows: [
            { id: 'auto', label: 'Cursor models', used: 12, left: 88, resetsAt: '1789861494000', kind: 'quota' },
            { id: 'api', label: 'Other models', used: 100, left: 0, resetsAt: '1789861494000', kind: 'quota' },
          ],
        },
      ],
    }),
  });
  for (const [docPath, source] of Object.entries(documents)) await drive.createDocument(docPath, source, { label: 'test' });
  const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch(launchOptions);

  return {
    drive,
    base,
    root,
    async reset() {
      for (const [docPath, source] of Object.entries(documents)) await drive.createDocument(docPath, source, { label: 'reset' });
      // The composer remembers the model a person picks, so one test's pick is
      // the next test's default. A reset drive has not picked anything yet.
      await drive.agents?.store.saveSettings({ models: {}, efforts: {} });
    },
    // `attending` names the chats this tab starts out following, as a tab
    // that asked for the work would: only those draw a zone on the page
    // (collab.js); any other agent is a glint.
    async newPage({ viewport = { width: 1280, height: 800 }, reducedMotion = 'no-preference', colorScheme = 'light', hasTouch = false, isMobile = false, deviceScaleFactor = 1, attending = [], detail = 'technical', shell = true, build = false } = {}) {
      const context = await browser.newContext({ viewport, reducedMotion, colorScheme, hasTouch, isMobile, deviceScaleFactor });
      // Build mode (runtime/build-mode.js). The suites written before it test
      // Describe as a mode you turn on, so a page has Build mode off unless a
      // test asks for it. `build: true` opens each app in build mode, as if it
      // was left in it here, which the suites written for it expect; `build:
      // 'closed'` has it on the page but opens the app in normal use, as an
      // app nobody has built in this browser opens.
      await context.addInitScript((on) => {
        try {
          if (!on) { localStorage.setItem('marble-build', 'off'); return; }
          localStorage.removeItem('marble-build');
          const app = decodeURIComponent(location.pathname.replace(/^\/a\//, ''));
          const key = `marble-build:describe:${app}`;
          if (on === true && location.pathname.startsWith('/a/') && localStorage.getItem(key) === null) localStorage.setItem(key, 'on');
        } catch { /* opaque origin */ }
      }, build);
      // A page with the shell turned off, as a document turns it off for
      // itself (<meta name="marble-shell" content="off">): the Drive then
      // draws its own bars, as it does on a phone. The meta is in the head
      // long before the shell's script, which is the last thing in the body.
      if (!shell) {
        await context.addInitScript(() => {
          new MutationObserver((_, watch) => {
            if (!document.head) return;
            watch.disconnect();
            const meta = document.createElement('meta');
            meta.name = 'marble-shell';
            meta.content = 'off';
            meta.setAttribute('data-marble-transient', '');
            document.head.append(meta);
          }).observe(document, { childList: true, subtree: true });
        });
      }
      if (attending.length) {
        await context.addInitScript((ids) => { try { sessionStorage.setItem('marble-attending', JSON.stringify(ids)); } catch { /* opaque origin */ } }, attending);
      }
      // Chats open in Simple for people; these tests are about the steps
      // underneath, so they read the Technical view unless they ask otherwise.
      if (detail) await context.addInitScript((mode) => { try { localStorage.setItem('marble:chat-detail', mode); } catch { /* opaque origin */ } }, detail);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      return { page, errors };
    },
    async close() {
      await browser.close();
      await drive.close();
      await fsp.rm(root, { recursive: true, force: true });
      await fsp.rm(workdir, { recursive: true, force: true });
    },
  };
}
