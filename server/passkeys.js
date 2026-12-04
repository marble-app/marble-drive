// Passkeys: the drive opened with Face ID, Touch ID or a security key instead
// of the passphrase.
//
// The gate (server/gate.js) is one shared secret. It is typed on phones, kept
// in the iPhone app's keychain and pasted into scripts, and anyone who learns
// it can open the drive from anywhere. A passkey cannot be learned that way:
// its private half never leaves the owner's devices (iCloud Keychain syncs it
// between theirs), and it only answers this drive's own address, so a look-
// alike page gets nothing it can use.
//
// Three things live here, in `.marble/passkeys.json` (mode 600):
//
//   - `passkeys`: each one's credential id, public key (SPKI), algorithm,
//     counter, the address it was made for (its relying party id) and when it
//     was added and last used. Nothing in it opens the drive on its own.
//   - `required`: the owner's switch. On, a browser or app that is not on this
//     machine gets in with a passkey or an app key and nothing else: the
//     passphrase's form, its cookie and its bearer are all refused there. At
//     this machine (127.0.0.1, no proxy in between) the passphrase still opens
//     the drive, so a lost phone never locks its owner out of their own PC.
//   - `apps`: keys handed to the Marble iPhone app after a passkey sign-in in
//     the system's web sheet. Stored as hashes; each is listed with a Sign out.
//
// The passkey's sign-in is a cookie from the gate, marked as a passkey's
// (gate.issue(…, { passkey: true })), so it stays signed and stateless like
// the passphrase's and a restart signs nobody out.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { isLocal, overHttps } from './gate.js';
import { askedHost } from './sessions.js';
import { ALGORITHMS, PROVIDERS, b64u, verifyAssertion, verifyRegistration } from './webauthn.js';

const MINUTE = 60 * 1000;
/** How long a ceremony's challenge, or an app's one-time code, stays good. */
const CHALLENGE_MS = 5 * MINUTE;
const CODE_MS = 2 * MINUTE;
/** Outstanding challenges kept at once: the sign-in asks for one before anyone
 *  is known, so an open page cannot grow this without bound. */
const MAX_PENDING = 500;
/** A passkey or app used again inside this long is not worth a write. */
const USED_EVERY = 10 * MINUTE;
const APP_KEY = /^mdk_([A-Za-z0-9_-]{16})_([A-Za-z0-9_-]{43})$/;

const refuse = (status, message) => Object.assign(new Error(message), { status });

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Where a request asked from, as WebAuthn needs it: the page's origin and the
 *  relying party id (its host name). `usable` is false where a browser will not
 *  make or use a passkey: an IP address, or plain http anywhere but
 *  localhost. `secure` is the host's always-https setting. */
export function addressOf(req, { secure = false } = {}) {
  const host = askedHost(req);
  const https = overHttps(req) || (secure && !isLocal(req));
  const origin = `${https ? 'https' : 'http'}://${host}`;
  let rpId = null;
  try {
    rpId = host ? new URL(origin).hostname : null;
  } catch {
    rpId = null;
  }
  const ip = !rpId || IPV4.test(rpId) || rpId.startsWith('[');
  const usable = !ip && (https || rpId === 'localhost');
  return { origin, rpId, usable };
}

/** A passkey's name: where it lives, by the authenticator's AAGUID, or else
 *  the kind of device it was added on. */
export function nameFor(aaguid, userAgent = '') {
  if (aaguid && PROVIDERS[aaguid]) return PROVIDERS[aaguid];
  const ua = String(userAgent);
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Linux|CrOS/.test(ua)) return 'Linux';
  return 'Security key';
}

const cleanName = (value, fallback) => {
  const name = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
  return name || fallback;
};

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();

export function createPasskeys({ dir, log = console }) {
  const file = path.join(dir, 'passkeys.json');
  let state = { user: null, required: false, passkeys: [], apps: [] };

  async function ready() {
    try {
      const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
      state = {
        user: typeof raw.user === 'string' ? raw.user : null,
        required: raw.required === true,
        passkeys: Array.isArray(raw.passkeys)
          ? raw.passkeys.filter((p) => p && typeof p.id === 'string' && typeof p.publicKey === 'string' && ALGORITHMS.includes(p.alg) && typeof p.rpId === 'string')
          : [],
        apps: Array.isArray(raw.apps) ? raw.apps.filter((a) => a && typeof a.id === 'string' && typeof a.hash === 'string') : [],
      };
    } catch (err) {
      if (err.code !== 'ENOENT') log.error?.(`[drive] ${file} could not be read; passkeys start empty: ${err.message}`);
    }
    // Never on with nothing to open it: a file edited by hand, or one whose
    // passkeys were all for an address this drive no longer has, falls back to
    // the passphrase rather than shutting the owner out of every browser.
    if (state.required && !publicPasskeys().length) state.required = false;
  }

  // One write at a time; the file is short and rewritten whole.
  let saving = Promise.resolve();
  async function write() {
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await fsp.rename(tmp, file);
  }
  function save() {
    const run = saving.then(write, write);
    saving = run.catch(() => {});
    return run;
  }

  /** Passkeys that open the drive from outside: any but localhost's. */
  const publicPasskeys = () => state.passkeys.filter((p) => p.rpId !== 'localhost');

  // ---------------------------------------------------------- challenges

  const pending = new Map();
  function challenge(kind, where) {
    const now = Date.now();
    for (const [key, entry] of pending) if (entry.expires <= now) pending.delete(key);
    while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
    const value = b64u(crypto.randomBytes(32));
    pending.set(value, { kind, origin: where.origin, rpId: where.rpId, expires: now + CHALLENGE_MS });
    return value;
  }
  /** A challenge is used once, for the kind and address it was issued for. */
  function take(value, kind, where) {
    const entry = typeof value === 'string' ? pending.get(value) : null;
    if (!entry) throw refuse(400, 'that sign-in took too long; try again');
    pending.delete(value);
    if (entry.expires <= Date.now() || entry.kind !== kind || entry.origin !== where.origin || entry.rpId !== where.rpId) {
      throw refuse(400, 'that sign-in took too long; try again');
    }
  }

  // ---------------------------------------------------------- the owner's view

  const shape = (where) => ({
    required: state.required,
    here: { rpId: where.rpId, usable: where.usable },
    canRequire: publicPasskeys().length > 0,
    passkeys: state.passkeys.map((p) => ({
      id: p.id,
      name: p.name,
      rpId: p.rpId,
      made: p.made,
      used: p.used ?? null,
      here: p.rpId === where.rpId,
    })),
    apps: state.apps.map((a) => ({ id: a.id, name: a.name, made: a.made, used: a.used ?? null })),
  });

  // ---------------------------------------------------------- adding one

  /** What navigator.credentials.create() is handed. Only the owner asks. */
  async function creationOptions(where) {
    if (!where.usable) throw refuse(400, 'passkeys need this drive’s https address, or localhost');
    if (!state.user) {
      state.user = b64u(crypto.randomBytes(16));
      await save();
    }
    return {
      challenge: challenge('create', where),
      rp: { id: where.rpId, name: 'Marble Drive' },
      // One owner, so one user handle: a second passkey in the same keychain
      // would replace the first, which `excludeCredentials` stops before it
      // happens.
      user: { id: state.user, name: 'Marble Drive', displayName: 'Marble Drive' },
      pubKeyCredParams: ALGORITHMS.map((alg) => ({ type: 'public-key', alg })),
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      attestation: 'none',
      timeout: 60000,
      excludeCredentials: state.passkeys.filter((p) => p.rpId === where.rpId).map((p) => ({ type: 'public-key', id: p.id })),
    };
  }

  async function register(where, body, userAgent) {
    if (!where.usable) throw refuse(400, 'passkeys need this drive’s https address, or localhost');
    take(body?.challenge, 'create', where);
    const made = verifyRegistration({
      clientDataJSON: body.clientDataJSON,
      attestationObject: body.attestationObject,
      challenge: body.challenge,
      origin: where.origin,
      rpId: where.rpId,
    });
    if (state.passkeys.some((p) => p.id === made.id)) throw refuse(409, 'that passkey is already on this drive');
    const passkey = {
      id: made.id,
      publicKey: made.publicKey,
      alg: made.alg,
      counter: made.counter,
      rpId: where.rpId,
      name: nameFor(made.aaguid, userAgent),
      aaguid: made.aaguid,
      made: new Date().toISOString(),
    };
    state.passkeys.push(passkey);
    await save();
    log.info?.(`[drive] a passkey was added for ${where.rpId} (${passkey.name})`);
    return shape(where);
  }

  // ---------------------------------------------------------- signing in

  /** What navigator.credentials.get() is handed. Asked before anyone is known,
   *  so it names no passkeys: they are discoverable, and the device offers
   *  the ones it has for this address. */
  function requestOptions(where) {
    if (!where.usable) throw refuse(400, 'passkeys need this drive’s https address, or localhost');
    return { challenge: challenge('get', where), rpId: where.rpId, userVerification: 'required', timeout: 60000 };
  }

  async function signIn(where, body) {
    if (!where.usable) throw refuse(400, 'passkeys need this drive’s https address, or localhost');
    take(body?.challenge, 'get', where);
    const passkey = state.passkeys.find((p) => p.id === body?.id && p.rpId === where.rpId);
    if (!passkey) throw Object.assign(refuse(401, 'that passkey is not one this drive knows'), { unknown: true });
    const { counter } = verifyAssertion({
      clientDataJSON: body.clientDataJSON,
      authenticatorData: body.authenticatorData,
      signature: body.signature,
      challenge: body.challenge,
      origin: where.origin,
      rpId: where.rpId,
      credential: passkey,
    });
    const now = Date.now();
    const stale = !passkey.used || now - Date.parse(passkey.used) > USED_EVERY;
    if (counter !== passkey.counter || stale) {
      passkey.counter = counter;
      passkey.used = new Date(now).toISOString();
      save().catch((err) => log.error?.(`[drive] could not note a passkey's use: ${err.message}`));
    }
    return passkey;
  }

  // ---------------------------------------------------------- the switch, removal

  async function setRequired(on) {
    if (on && !publicPasskeys().length) {
      throw refuse(409, 'add a passkey at this drive’s https address first');
    }
    state.required = Boolean(on);
    await save();
    log.info?.(`[drive] away from this machine, ${state.required ? 'only a passkey' : 'a passkey or the passphrase'} opens the drive`);
  }

  async function remove(id) {
    const at = state.passkeys.findIndex((p) => p.id === id);
    if (at < 0) throw refuse(404, 'that passkey is not on this drive');
    const left = state.passkeys.filter((_, i) => i !== at && state.passkeys[i].rpId !== 'localhost');
    if (state.required && state.passkeys[at].rpId !== 'localhost' && !left.length) {
      throw refuse(409, 'that is the last passkey that opens the drive away from this PC; turn off “Only a passkey” first');
    }
    state.passkeys.splice(at, 1);
    await save();
  }

  // ---------------------------------------------------------- the iPhone app
  //
  // The app opens /gate/app in the system's web sheet with a PKCE challenge
  // (RFC 7636, S256). The owner signs in there, with a passkey where the
  // switch is on, and allows the app; the page hands the sheet a one-time code
  // on marble-drive://signed-in. The app trades that code and its verifier
  // for a key at POST /gate/app/key, and uses the key where it used the
  // passphrase. A code seen on its way to the app is no use without the
  // verifier, which never left it.

  const codes = new Map();
  function grantCode({ challenge: pkce, name }) {
    if (typeof pkce !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(pkce)) throw refuse(400, 'the app sent no challenge');
    const now = Date.now();
    for (const [key, entry] of codes) if (entry.expires <= now) codes.delete(key);
    while (codes.size >= MAX_PENDING) codes.delete(codes.keys().next().value);
    const code = b64u(crypto.randomBytes(24));
    codes.set(code, { pkce, name: cleanName(name, 'iPhone'), expires: now + CODE_MS });
    return code;
  }

  async function redeem({ code, verifier }) {
    const entry = typeof code === 'string' ? codes.get(code) : null;
    if (!entry) throw refuse(400, 'that code was used or has run out; sign in again');
    codes.delete(code);
    if (entry.expires <= Date.now()) throw refuse(400, 'that code was used or has run out; sign in again');
    if (typeof verifier !== 'string' || verifier.length < 43 || verifier.length > 128) throw refuse(400, 'that code is not this app’s');
    const wanted = Buffer.from(entry.pkce);
    const given = Buffer.from(b64u(sha256(verifier)));
    if (wanted.length !== given.length || !crypto.timingSafeEqual(wanted, given)) throw refuse(400, 'that code is not this app’s');
    const id = b64u(crypto.randomBytes(12));
    const key = `mdk_${id}_${b64u(crypto.randomBytes(32))}`;
    state.apps.push({ id, name: entry.name, hash: b64u(sha256(key)), made: new Date().toISOString() });
    await save();
    log.info?.(`[drive] the Marble app on ${entry.name} was signed in`);
    return key;
  }

  /** The app this key belongs to, if it is still signed in. */
  function appFor(key) {
    const m = typeof key === 'string' ? APP_KEY.exec(key) : null;
    if (!m) return null;
    const app = state.apps.find((a) => a.id === m[1]);
    if (!app) return null;
    const wanted = Buffer.from(app.hash);
    const given = Buffer.from(b64u(sha256(key)));
    return wanted.length === given.length && crypto.timingSafeEqual(wanted, given) ? app : null;
  }

  function appUsed(app) {
    const now = Date.now();
    if (app.used && now - Date.parse(app.used) < USED_EVERY) return;
    app.used = new Date(now).toISOString();
    save().catch((err) => log.error?.(`[drive] could not note an app's use: ${err.message}`));
  }

  /** A request carrying an app's key as its bearer. */
  function allowsBearer(req) {
    const bearer = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '');
    const app = bearer.startsWith('mdk_') ? appFor(bearer) : null;
    if (app) appUsed(app);
    return Boolean(app);
  }

  async function signOutApp(id) {
    const at = state.apps.findIndex((a) => a.id === id);
    if (at < 0) throw refuse(404, 'that app is not signed in');
    state.apps.splice(at, 1);
    await save();
  }

  return {
    ready,
    get required() {
      return state.required;
    },
    /** How many passkeys open the drive at this address. */
    countFor: (rpId) => state.passkeys.filter((p) => p.rpId === rpId).length,
    view: shape,
    creationOptions,
    register,
    requestOptions,
    signIn,
    setRequired,
    remove,
    grantCode,
    redeem,
    appFor,
    appUsed,
    allowsBearer,
    signOutApp,
  };
}
