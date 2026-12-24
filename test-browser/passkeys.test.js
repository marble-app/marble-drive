// test-browser/passkeys.test.js
// The passkey ceremonies in a real browser: Chromium's virtual authenticator
// stands in for Face ID, at http://localhost (the one plain-http address a
// browser lets a passkey be made for). The owner signs in with the passphrase,
// adds a passkey on the Passkeys page, signs in again with it alone, and
// removes it.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createDrive } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const PLAYWRIGHT = new URL('node_modules/playwright/index.mjs', import.meta.resolve('@bdhmin/marble/package.json'));
const { chromium } = await import(PLAYWRIGHT.href);

const quiet = { log() {}, error() {}, info() {}, warn() {} };
const SECRET = 'hunter2-passphrase';
const SHOTS = process.env.PASSKEY_SHOTS ?? null;

test('add a passkey, sign in with it, remove it', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'passkeys-browser-'));
  await fsp.writeFile(path.join(root, 'Notes.mrbl'), '<!doctype html><html><head><title>Notes</title></head><body data-marble-id="b"><p data-marble-id="p">hi</p></body></html>');
  const drive = await createDrive(loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_SECRET: SECRET, MARBLE_DRIVE_APP_UPDATES: '0' }), { log: quiet, agents: false });
  const port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    await drive.close();
    await fsp.rm(root, { recursive: true, force: true });
  });
  const base = `http://localhost:${port}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const shot = async (name) => {
    if (!SHOTS) return;
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      for (const [w, h] of [[390, 760], [1100, 760]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.screenshot({ path: path.join(SHOTS, `${name}-${scheme}-${w}.png`) });
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 760 });
  };

  // Not signed in: the Passkeys page sends the browser through the gate.
  await page.goto(`${base}/gate/passkeys`);
  assert.match(page.url(), /\/gate\?to=%2Fgate%2Fpasskeys$/);
  assert.equal(await page.locator('.pk').count(), 0, 'no passkey yet, none offered');
  await shot('gate-passphrase');
  await page.fill('input[name=secret]', 'wrong');
  await page.click('form button');
  await page.waitForFunction(() => document.querySelector('.err').textContent.length > 0);
  assert.equal(await page.textContent('.err'), 'That passphrase doesn’t open this drive.');
  await page.fill('input[name=secret]', SECRET);
  await page.click('form button');
  await page.waitForURL(`${base}/gate/passkeys`);
  assert.match(await page.textContent('main'), /No passkeys yet/);
  assert.equal(await page.getAttribute('.req', 'aria-checked'), 'false');
  assert.equal(await page.isDisabled('.req'), true, 'nothing to require yet');
  await shot('passkeys-empty');

  // Add one: the virtual authenticator answers as Face ID would.
  await page.click('.add');
  await page.waitForSelector('.list li');
  assert.equal(await page.locator('.list li').count(), 1);
  assert.match(await page.textContent('.list li span'), /^localhost · added today$/);
  await shot('passkeys-one');

  // Settings › Sign-in, from any page, says how many and opens this page.
  // (At a desk's width: a phone has no shell.)
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto(`${base}/a/Notes`);
  await page.waitForFunction(() => document.querySelector('marble-shell')?.shadowRoot);
  const shell = page.locator('marble-shell');
  await page.keyboard.press('Control+\\');
  await shell.locator('[data-act="settings"]').click();
  const line = shell.locator('.settings .signin a');
  await line.waitFor({ state: 'visible' });
  assert.equal(await line.locator('small').textContent(), '1 added');
  if (SHOTS) await shell.locator('.settings').screenshot({ path: path.join(SHOTS, 'settings-line.png') });
  await line.click();
  await page.waitForURL(`${base}/gate/passkeys`);
  await page.setViewportSize({ width: 390, height: 760 });

  // The same device again is refused by the browser, before the drive is asked.
  await page.click('.add');
  await page.waitForFunction(() => document.querySelector('.err').textContent.length > 0);
  assert.equal(await page.textContent('.err'), 'This device already has a passkey for this drive.');

  // Signed out, the gate offers the passkey first, and it alone opens the drive.
  await context.clearCookies();
  await page.goto(`${base}/a/Notes`);
  assert.match(page.url(), /\/gate\?to=/);
  await page.goto(`${base}/gate?to=%2Fgate%2Fpasskeys`);
  await page.waitForSelector('.pk');
  await shot('gate-passkey');
  await page.click('.pk');
  await page.waitForURL(`${base}/gate/passkeys`);
  const cookie = (await context.cookies()).find((c) => c.name === 'marble_drive');
  assert.match(cookie.value, /^\d+~pk\./, 'a passkey’s cookie');
  assert.match(await page.textContent('.list li span'), /used today/);

  // Remove asks twice.
  await page.click('.rm');
  assert.equal(await page.textContent('.rm'), 'Remove it');
  await page.click('.rm');
  await page.waitForFunction(() => !document.querySelector('.list'));
  assert.match(await page.textContent('main'), /No passkeys yet/);
});
