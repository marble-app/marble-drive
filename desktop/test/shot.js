// CI's photograph of the packaged app: launched on a stand-in drive with two
// tabs, then the screen captured with the Mac's own screencapture.
//   node test/shot.js <path to Marble.app> <out.png>
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');
const { fakeDrive } = require('./fake-drive');

(async () => {
  const [appPath, out] = process.argv.slice(2);
  const drive = await fakeDrive();
  const app = await _electron.launch({
    executablePath: path.join(appPath, 'Contents/MacOS/Marble'),
    env: { ...process.env, MARBLE_DESKTOP_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'marble-shot-')), MARBLE_DESKTOP_DRIVE: drive.origin },
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(3000);
  // Two pages of one project and one of another, so the picture shows a
  // group's name over its tabs; ⌘3, the first tab (⌘1 is Home, ⌘2 Agents).
  await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Research%2FGarden%2FBeds%20and%20what%20grows%20in%20them`);
  await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Notes%2FA%20longer%20page%20title%20to%20see%20it%20fit`);
  await app.evaluate((_, url) => globalThis.marbleDesktop.newTab(url), `${drive.origin}/a/Research%2FGarden%2FPlan`);
  await app.evaluate(() => globalThis.marbleDesktop.current().selectIndex(2));
  await app.evaluate(() => globalThis.marbleDesktop.current().win.focus());
  await wait(2500);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('screencapture', ['-x', out]);
  await app.close();
  drive.server.close();
})();
