// Signing this Mac in with a passkey, the way the iPhone app does.
//
// Your passkey lives in iCloud Keychain, which your browser can use and an
// app's embedded browser may not. So the app opens the drive's /gate/app page
// in your browser, you allow the app there, and the page comes back on
// marble-drive://signed-in?code=… with a one-time code. The app trades that
// code, and the verifier it kept (RFC 7636, S256), for a key at
// /gate/app/key. The key then goes on every request the app's pages make to
// the drive, and the drive lists the Mac on its Passkeys page with a Sign out.

const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const { net, shell } = require('electron');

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

/** Opens the drive's sign-in page in the browser; returns its URL. */
function begin(origin) {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  pending = { origin, verifier, at: Date.now() };
  const url = new URL('/gate/app', origin);
  url.searchParams.set('challenge', challenge);
  url.searchParams.set('name', deviceName());
  shell.openExternal(url.href);
  return url.href;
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
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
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

module.exports = { begin, finish, originFrom, deviceName };
