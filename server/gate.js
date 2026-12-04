// One gate, not an account system.
//
// The requirement at G0 is "not the open internet". It is not identity, and
// building identity now would be building it before knowing what sharing needs
// of it — the vision is explicit that this gets thrown away at G2, and that
// throwing it away is cheaper than guessing.
//
// So: one shared secret, and a cookie signed with it. Two things are worth
// getting right even in something disposable, because both are the kind of
// mistake that survives a rewrite:
//
//   - the comparison is constant-time, so the secret cannot be guessed a
//     character at a time by timing the answer;
//   - the cookie is signed rather than stored, so a restart does not sign
//     everybody out and there is no session table to grow.

import crypto from 'node:crypto';

const DAY = 24 * 60 * 60 * 1000;
/** The end of a cookie's payload given for a passkey: `<expires>~pk`. */
const PASSKEY = '~pk';

const V4_LOOPBACK = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** An address on this machine's own loopback: anywhere in 127.0.0.0/8, ::1,
 *  or an IPv4 one as an IPv6 socket names it (::ffff:127.0.0.1). All of
 *  127/8 is loopback, and the PC uses more of it than 127.0.0.1: a drive it
 *  hosts for someone else listens on an address of its own, 127.0.0.10 and
 *  up, and marble-host asks it everything from 127.0.0.2
 *  (server/host/addresses.js). */
export function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false;
  if (address === '::1') return true;
  const m = V4_LOOPBACK.exec(address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address);
  return Boolean(m) && m.slice(1).every((part) => Number(part) <= 255);
}

/** Did this request reach the host over HTTPS? Only a proxy on this machine is
 *  believed when it says so — Tailscale Serve terminates TLS and forwards to
 *  loopback, and so does marble-host's router for a drive on the PC — because
 *  a header is a thing anybody can type. */
export const overHttps = (req) =>
  isLoopbackAddress(req?.socket?.remoteAddress) && req.headers?.['x-forwarded-proto'] === 'https';

/** A request made on this machine, not passed on by something in front of
 *  it: loopback, and none of the headers a tunnel (`Cf-Ray`), the edge
 *  (`X-Forwarded-Host`) or another proxy (`X-Forwarded-For`, `Forwarded`)
 *  adds. Where the passphrase still opens a drive in `tools` mode. */
export const isLocal = (req) =>
  isLoopbackAddress(req?.socket?.remoteAddress) &&
  !req.headers?.['x-forwarded-host'] &&
  !req.headers?.['cf-ray'] &&
  !req.headers?.['x-forwarded-for'] &&
  !req.headers?.forwarded;

const equal = (a, b) => {
  const left = Buffer.from(a ?? '', 'utf8');
  const right = Buffer.from(b ?? '', 'utf8');
  // timingSafeEqual throws on a length mismatch, which is itself a leak. Hash
  // both sides first so the comparison is always over 32 equal bytes.
  return crypto.timingSafeEqual(
    crypto.createHash('sha256').update(left).digest(),
    crypto.createHash('sha256').update(right).digest(),
  );
};

/** Where the gate page may send someone after they sign in: a path on this
 *  host, else `/`. `to` comes from the URL, so it is untrusted: no scheme
 *  (`javascript:`), no other host (`//evil`, `/\\evil`), and no control
 *  characters, which the URL parser would drop to make `//` out of `/\t/`.
 *  The parsed result is checked again: dot segments can make a `//` too. */
export function returnPath(to) {
  if (typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//') || to.startsWith('/\\')) return '/';
  if (/[\u0000-\u001f\u007f]/.test(to)) return '/';
  try {
    const url = new URL(to, 'http://x');
    if (url.origin !== 'http://x') return '/';
    // Removing dot segments can leave a leading // (`/.//evil`, `/%2e//evil`),
    // so the result is checked again, as the browser will read it.
    const result = url.pathname + url.search + url.hash;
    if (result.startsWith('//') || result.startsWith('/\\')) return '/';
    return new URL(result, 'http://x').origin === 'http://x' ? result : '/';
  } catch {
    return '/';
  }
}

export function createGate({ secret, cookieName = 'marble_drive', days = 30, secure = false }) {
  const open = !secret;

  const sign = (payload) =>
    crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  /** A signed cookie value, good for `ms` (a person's, by default, is `days`).
   *  `passkey` marks one given for a passkey or a passkey's app key
   *  (server/passkeys.js) rather than the passphrase: where the owner has said
   *  only a passkey opens the drive, only a cookie marked so is read. The mark
   *  is inside the signed payload, so it cannot be added to a passphrase's. */
  function issue(ms = days * DAY, { passkey = false } = {}) {
    const expires = Date.now() + ms;
    const payload = passkey ? `${expires}${PASSKEY}` : String(expires);
    return `${payload}.${sign(payload)}`;
  }

  /** What a cookie value proves: `'passkey'`, `'passphrase'`, or null for
   *  nothing (unsigned, tampered or expired). */
  function proof(token) {
    if (typeof token !== 'string') return null;
    const at = token.lastIndexOf('.');
    if (at < 1) return null;
    const payload = token.slice(0, at);
    const signature = token.slice(at + 1);
    if (!equal(signature, sign(payload))) return null;
    const passkey = payload.endsWith(PASSKEY);
    const expires = Number(passkey ? payload.slice(0, -PASSKEY.length) : payload);
    if (!(Number.isFinite(expires) && expires > Date.now())) return null;
    return passkey ? 'passkey' : 'passphrase';
  }

  const valid = (token) => proof(token) !== null;

  const cookies = (header) =>
    Object.fromEntries(
      (header ?? '')
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const at = part.indexOf('=');
          return at < 0 ? [part, ''] : [part.slice(0, at), decodeURIComponent(part.slice(at + 1))];
        }),
    );

  // Over https the cookie is `__Host-marble_drive`: Secure, Path=/ and no
  // Domain, which a browser lets only this host set. Until marbledrive.app is
  // on the Public Suffix List, another drive under it could plant a plain
  // `marble_drive` for this one with Domain=marbledrive.app; a __Host- cookie
  // it cannot. Over https only that name counts, so a planted one is never
  // read. Plain http keeps the plain name (127.0.0.1 at the desk, the agent's
  // browser, the Mac at home), where not every browser keeps a __Host-
  // cookie. A host told it is always https (`secure`, a sprite) is still
  // plain http to a request made on this machine.
  const httpsName = cookieName.startsWith('__Host-') ? cookieName : `__Host-${cookieName}`;
  const nameFor = (req) => (overHttps(req) || (secure && !isLocal(req)) ? httpsName : cookieName);

  /** Is this request allowed through? An open host says yes to everything, and
   *  says so at boot rather than quietly. */
  function allows(req, { cookie = true, passkey = false } = {}) {
    if (open) return true;
    const jar = cookies(req.headers.cookie);
    // `cookie: false` is a drive in `tools` mode, asked from outside: the
    // passphrase has left the browser there, and only a script's bearer counts.
    // `passkey: true` is a drive whose owner said only a passkey opens it from
    // outside: a passkey's cookie counts, and nothing of the passphrase does,
    // neither its cookie nor its bearer.
    const has = cookie ? proof(jar[nameFor(req)]) : null;
    if (has === 'passkey' || (has && !passkey)) return true;
    if (passkey) return false;
    // A bearer token is the same secret by another name, for a script, a
    // backup job, or curl. Not a second mechanism — the same one, unwrapped.
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    return Boolean(bearer) && equal(bearer, secret);
  }

  /** The secret, offered once, exchanged for a cookie. */
  const accepts = (offered) => open || (Boolean(offered) && equal(offered, secret));

  // Secure when it was asked for, and otherwise when this request arrived over
  // HTTPS. One host is reached both ways: http://localhost at the desk and the
  // tailnet's https address from the laptop. A Secure cookie over plain http is
  // one Safari drops, even on localhost, so the flag follows the request.
  const secureFor = (req) => secure || overHttps(req);

  // A __Host- name always has Secure beside it: both follow overHttps, or a
  // host told it is always https.
  const cookieHeader = (req, { passkey = false } = {}) =>
    [
      `${nameFor(req)}=${issue(days * DAY, { passkey })}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor((days * DAY) / 1000)}`,
      secureFor(req) ? 'Secure' : null,
    ]
      .filter(Boolean)
      .join('; ');

  const clearHeader = (req) =>
    `${nameFor(req)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFor(req) ? '; Secure' : ''}`;

  // `cookieName` is the plain name, the one a request on this machine over
  // plain http is read by: the agent's browser is planted with it.
  return { open, allows, accepts, issue, valid, proof, cookieHeader, clearHeader, cookieName, cookieNameFor: nameFor };
}
