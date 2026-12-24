// Signing this Mac in with a passkey, the way the iPhone app does.
//
// Your passkey lives in iCloud Keychain, which the app's Chromium can't reach.
// So the app opens the drive's /gate/app page where it can be used, you allow
// the app there, and the page answers on marble-drive://signed-in?code=… with
// a one-time code:
//
// - In your default browser, named, so the page opens in it even when a web
//   app added to the Dock claims the drive's address (macOS hands a link to
//   such a site to its web app, past the default browser). A browser you use
//   the drive in is signed in already, so it only asks you to allow Marble.
//   The answer comes back on the marble-drive: link, which only this app claims.
// - When that browser is Safari, or can't be opened, in the system's sign-in
//   sheet (native/signin.m, Safari's, the iPhone app's) over the window you
//   clicked in, which catches the answer itself.
// - Where neither is at hand (off a Mac), wherever the system opens it.
//
// The app trades the code, and the verifier it kept (RFC 7636, S256), for a
// key at /gate/app/key. The key then goes on every request the app's pages
// make to the drive, and the drive lists the Mac on its Passkeys page with a
// Sign out.

const crypto = require('node:crypto');
const { execFile, execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { app, net, shell } = require('electron');

const SCHEME = 'marble-drive';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let pending = null;

/** The name the drive lists this Mac by: its Computer Name, as in Sharing settings. */
function deviceName() {
  try {
    if (process.platform === 'darwin') return execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8' }).trim().slice(0, 40) || 'Mac';
  } catch {
    // Fall back to the host name.
  }
  return os.hostname().replace(/\.local$/, '').replace(/-/g, ' ').slice(0, 40) || 'Mac';
}

/** The sheet, where it was built (native/build.sh). */
let sheet;
function nativeSheet() {
  if (sheet === undefined) {
    try {
      sheet = process.platform === 'darwin' ? require(path.join(__dirname, '../native/signin.node')) : null;
    } catch {
      sheet = null;
    }
  }
  return sheet;
}

/** The drive's sign-in page for this Mac, with a fresh challenge; its verifier
 *  is kept for finish(). */
function begin(origin) {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  pending = { origin, verifier, at: Date.now() };
  const url = new URL('/gate/app', origin);
  url.searchParams.set('challenge', challenge);
  url.searchParams.set('name', deviceName());
  return url.href;
}

/** Your default browser: the app that opens a web page (asked of a page that
 *  isn't the drive's, which a web app in the Dock may claim), or null. */
async function defaultBrowser() {
  if (process.platform !== 'darwin') return null;
  try {
    const info = await app.getApplicationInfoForProtocol('https://example.com/');
    return info?.path ? { name: info.name || path.basename(info.path, '.app'), path: info.path } : null;
  } catch {
    return null;
  }
}

const isSafari = (browser) => /\/Safari\.app\/?$/.test(browser.path);

/** Opens `url` in that app, by name, past whatever claims the address. */
function openIn(browser, url) {
  return new Promise((resolve, reject) => execFile('/usr/bin/open', ['-a', browser.path, url], (error) => (error ? reject(error) : resolve())));
}

/**
 * Shows the sign-in page. In your browser: resolves with `{ browser }`, its
 * name, and the answer comes on the marble-drive: link. In the sheet over
 * `win`: resolves with `{ callback }`, the URL it came back on, or rejects
 * with `cancelled` when it was closed.
 */
async function present(url, win) {
  const browser = await defaultBrowser();
  if (browser && !isSafari(browser)) {
    try {
      await openIn(browser, url);
      return { browser: browser.name };
    } catch {
      // The sheet, then.
    }
  }
  const native = nativeSheet();
  if (native && win && !win.isDestroyed()) {
    try {
      return { callback: await native.start(url, SCHEME, win.getNativeWindowHandle()) };
    } catch (error) {
      if (error.code === 'cancelled') throw Object.assign(new Error('Signing in was cancelled.'), { cancelled: true });
      throw error;
    }
  }
  await shell.openExternal(url);
  return { browser: null };
}

/** Trades the code the browser came back with for this Mac's key. */
async function finish(callback) {
  const answer = new URL(callback);
  if (answer.searchParams.get('error') === 'cancelled') throw Object.assign(new Error('Signing in was cancelled.'), { cancelled: true });
  const code = answer.searchParams.get('code');
  if (!pending || !code) throw new Error('This sign-in was not started here. Start it again from Marble.');
  const { origin, verifier } = pending;
  pending = null;
  const res = await net.fetch(new URL('/gate/app/key', origin).href, {
    method: 'POST',
    // The drive takes a change only from its own pages (server/sessions.js,
    // fromOwnPage), and Chromium marks this one as from no page at all
    // (Sec-Fetch-Site: none); naming the drive as its origin says it is the
    // drive's own sign-in, as every change the app sends does (lib/offline.js).
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: origin },
    body: JSON.stringify({ code, verifier }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && typeof body.key === 'string' && body.key.startsWith('mdk_')) return { origin, key: body.key };
  throw new Error(body.error ? sentence(body.error) : 'The drive didn’t sign the app in. Try again.');
}

const sentence = (text) => {
  const t = String(text).trim();
  if (!t) return t;
  const s = t[0].toUpperCase() + t.slice(1);
  return /[.?!]$/.test(s) ? s : s + '.';
};

/**
 * What someone typed as their drive's address, as an origin:
 * "name.marbledrive.app", "https://…" or "192.168.1.20:4401" all work.
 */
function originFrom(typed) {
  let text = String(typed ?? '').trim();
  if (!text) return null;
  if (!text.includes('://')) {
    const local = /^(localhost|127\.|192\.168\.|10\.)/.test(text) || /\.local(:\d+)?$/.test(text) || /:\d+$/.test(text);
    text = (local ? 'http://' : 'https://') + text;
  }
  try {
    const url = new URL(text);
    if (!/^https?:$/.test(url.protocol) || !url.hostname) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Closes a sign-in sheet that is open, as when the app quits. */
function cancel() {
  nativeSheet()?.cancel();
}

module.exports = { begin, present, cancel, finish, originFrom, deviceName };
