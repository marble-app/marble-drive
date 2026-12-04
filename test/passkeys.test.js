// test/passkeys.test.js
// Passkeys beside the passphrase (server/passkeys.js, server/webauthn.js), and
// the owner's switch that makes them the only way in from outside. A software
// authenticator below makes real P-256 / Ed25519 keys and signs the way a
// phone's would, so every check in the drive is run against real bytes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createDrive } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createGate } from '../server/gate.js';
import { addressOf, driveAddresses, sameDrive } from '../server/passkeys.js';
import { readCbor, verifyAssertion, verifyRegistration } from '../server/webauthn.js';

const quiet = { log() {}, error() {}, info() {}, warn() {} };
const SECRET = 'hunter2-passphrase';
const DOC = '<!doctype html><html><head><title>Notes</title></head><body data-marble-id="b"><p data-marble-id="p">hi</p></body></html>';
const ICLOUD = 'fbfc3007154e4ecc8c0b6e020557d7bd';

// ------------------------------------------------------------- a tiny CBOR

function cbor(value) {
  const head = (major, n) => {
    if (n < 24) return Buffer.from([(major << 5) | n]);
    if (n < 256) return Buffer.from([(major << 5) | 24, n]);
    if (n < 65536) { const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(n, 1); return b; }
    const b = Buffer.alloc(5); b[0] = (major << 5) | 26; b.writeUInt32BE(n, 1); return b;
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') { const s = Buffer.from(value, 'utf8'); return Buffer.concat([head(3, s.length), s]); }
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(cbor)]);
  if (value instanceof Map) return Buffer.concat([head(5, value.size), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
  throw new Error(`cbor: ${typeof value}`);
}

// ------------------------------------------------------ a software authenticator

function authenticator({ kind = 'ec', aaguid = ICLOUD, counter = 0 } = {}) {
  const { privateKey, publicKey } = kind === 'ed' ? crypto.generateKeyPairSync('ed25519') : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const cose = kind === 'ed'
    ? new Map([[1, 1], [3, -8], [-1, 6], [-2, Buffer.from(jwk.x, 'base64url')]])
    : new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]);
  const id = crypto.randomBytes(16);
  let count = counter;
  const authData = (rpId, { flags = 0x05, attested = false } = {}) => {
    const head = Buffer.alloc(37);
    crypto.createHash('sha256').update(rpId).digest().copy(head, 0);
    head[32] = flags | (attested ? 0x40 : 0);
    head.writeUInt32BE(count, 33);
    if (!attested) return head;
    const len = Buffer.alloc(2);
    len.writeUInt16BE(id.length);
    return Buffer.concat([head, Buffer.from(aaguid, 'hex'), len, id, cbor(cose)]);
  };
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: id.toString('base64url'),
    create({ challenge, rpId, origin, flags }) {
      return {
        clientDataJSON: clientData('webauthn.create', challenge, origin).toString('base64url'),
        attestationObject: cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData(rpId, { flags, attested: true })]])).toString('base64url'),
      };
    },
    get({ challenge, rpId, origin, flags, bump = 0 }) {
      count += bump;
      const data = authData(rpId, { flags });
      const client = clientData('webauthn.get', challenge, origin);
      const signed = Buffer.concat([data, crypto.createHash('sha256').update(client).digest()]);
      const signature = kind === 'ed' ? crypto.sign(null, signed, privateKey) : crypto.sign('sha256', signed, { key: privateKey, dsaEncoding: 'der' });
      return {
        id: id.toString('base64url'),
        clientDataJSON: client.toString('base64url'),
        authenticatorData: data.toString('base64url'),
        signature: signature.toString('base64url'),
      };
    },
  };
}

// ------------------------------------------------------------------ the bytes

test('a registration and a sign-in check, for P-256 and Ed25519', () => {
  for (const kind of ['ec', 'ed']) {
    const key = authenticator({ kind });
    const where = { origin: 'https://ana.example', rpId: 'ana.example' };
    const made = verifyRegistration({ ...key.create({ challenge: 'c1', ...where }), challenge: 'c1', ...where });
    assert.equal(made.id, key.id);
    assert.equal(made.aaguid, 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd');
    const answer = key.get({ challenge: 'c2', ...where });
    assert.deepEqual(verifyAssertion({ ...answer, challenge: 'c2', ...where, credential: made }), { counter: 0 });
  }
});

test('a sign-in is refused for another challenge, origin, address, flag or key', () => {
  const key = authenticator();
  const where = { origin: 'https://ana.example', rpId: 'ana.example' };
  const made = verifyRegistration({ ...key.create({ challenge: 'c1', ...where }), challenge: 'c1', ...where });
  const check = (answer, over = {}) => () => verifyAssertion({ ...answer, challenge: 'c2', ...where, credential: made, ...over });
  assert.throws(check(key.get({ challenge: 'other', ...where })), /another challenge/);
  assert.throws(check(key.get({ challenge: 'c2', ...where, origin: 'https://ana.example.evil' })), /another page/);
  assert.throws(check(key.get({ challenge: 'c2', ...where, rpId: 'evil.example' })), /another address/);
  assert.throws(check(key.get({ challenge: 'c2', ...where, flags: 0x01 })), /check it was you/);
  assert.throws(check(key.get({ challenge: 'c2', ...where, flags: 0x04 })), /not touched/);
  const other = authenticator();
  assert.throws(check({ ...other.get({ challenge: 'c2', ...where }), id: key.id }), /signature/);
  // A signature over one byte more is not the signature.
  const good = key.get({ challenge: 'c2', ...where });
  const flipped = Buffer.from(good.authenticatorData, 'base64url');
  flipped[36] ^= 1;
  assert.throws(check({ ...good, authenticatorData: flipped.toString('base64url') }), /signature|counter/);
});

test('a counter that goes backwards is a copied key; synced passkeys say 0 and pass', () => {
  const key = authenticator({ counter: 5 });
  const where = { origin: 'https://ana.example', rpId: 'ana.example' };
  const made = verifyRegistration({ ...key.create({ challenge: 'c', ...where }), challenge: 'c', ...where });
  assert.equal(made.counter, 5);
  assert.throws(() => verifyAssertion({ ...key.get({ challenge: 'd', ...where }), challenge: 'd', ...where, credential: made }), /counter/);
  assert.deepEqual(verifyAssertion({ ...key.get({ challenge: 'd', ...where, bump: 1 }), challenge: 'd', ...where, credential: made }), { counter: 6 });
});

test('the CBOR reader refuses what it was not built for, and does not run off the end', () => {
  assert.throws(() => readCbor(Buffer.from([0x9f])), /indefinite/);
  assert.throws(() => readCbor(Buffer.from([0x45, 1, 2])), /ends early/);
  assert.throws(() => readCbor(Buffer.from([0xc0, 0])), /tag/);
  assert.deepEqual(readCbor(cbor(new Map([[1, -7], ['a', Buffer.from('hi')]]))).value, new Map([[1, -7], ['a', Buffer.from('hi')]]));
});

// ------------------------------------------------------------------ the cookie

test("a passkey's cookie is marked inside the signature, and the switch reads only that mark", () => {
  const gate = createGate({ secret: SECRET });
  const plain = gate.issue();
  const passkey = gate.issue(60_000, { passkey: true });
  assert.equal(gate.proof(plain), 'passphrase');
  assert.equal(gate.proof(passkey), 'passkey');
  const [payload, sig] = plain.split('.');
  assert.equal(gate.proof(`${payload}~pk.${sig}`), null, 'the mark cannot be added to a passphrase cookie');
  const req = (headers) => ({ headers, socket: { remoteAddress: '127.0.0.1' } });
  assert.equal(gate.allows(req({ cookie: `marble_drive=${plain}` }), { passkey: true }), false);
  assert.equal(gate.allows(req({ cookie: `marble_drive=${passkey}` }), { passkey: true }), true);
  assert.equal(gate.allows(req({ authorization: `Bearer ${SECRET}` }), { passkey: true }), false, 'nor the bearer');
  assert.equal(gate.allows(req({ authorization: `Bearer ${SECRET}` })), true);
});

test('where a passkey can be made: https, or localhost; never an IP address', () => {
  const at = (remoteAddress, headers) => addressOf({ headers, socket: { remoteAddress } });
  assert.deepEqual(at('127.0.0.1', { host: 'pc-ana.marbledrive.app', 'x-forwarded-proto': 'https', 'cf-ray': 'x' }), { origin: 'https://pc-ana.marbledrive.app', rpId: 'pc-ana.marbledrive.app', usable: true });
  assert.deepEqual(at('127.0.0.1', { host: 'localhost:4401' }), { origin: 'http://localhost:4401', rpId: 'localhost', usable: true });
  assert.equal(at('127.0.0.1', { host: '127.0.0.1:4401' }).usable, false);
  assert.equal(at('192.168.1.9', { host: 'ana.lan', 'x-forwarded-proto': 'https' }).usable, false, 'a header from off this machine is not believed');
});

// ------------------------------------------------------------------ the host

async function host(env = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'passkeys-'));
  await fsp.writeFile(path.join(root, 'Notes.mrbl'), DOC);
  const config = loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_SECRET: SECRET, MARBLE_DRIVE_APP_UPDATES: '0', ...env });
  let drive = await createDrive(config, { log: quiet, agents: false });
  let port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
  const call = (route, { headers = {}, json, ...init } = {}) =>
    fetch(`http://127.0.0.1:${port}${route}`, {
      redirect: 'manual',
      ...init,
      ...(json !== undefined ? { method: 'POST', body: JSON.stringify(json) } : {}),
      headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    });
  return {
    root,
    call,
    get drive() { return drive; },
    async restart() {
      await drive.close();
      drive = await createDrive(config, { log: quiet, agents: false });
      port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
    },
    async close() {
      await drive.close();
      await fsp.rm(root, { recursive: true, force: true });
    },
  };
}

// Through cloudflared to https://ana.example: a tunnel, so not "at the PC".
const AWAY = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'ana.example', 'Cf-Ray': '8c12-SJC' };
const WHERE = { origin: 'https://ana.example', rpId: 'ana.example' };
const cookieOf = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];

async function passphraseCookie(h, headers = AWAY) {
  const res = await h.call('/gate', { headers, json: { secret: SECRET } });
  assert.equal(res.status, 200);
  return cookieOf(res);
}

async function addPasskey(h, owner, key) {
  const options = await (await h.call('/gate/passkeys/options', { headers: { ...AWAY, cookie: owner }, json: {} })).json();
  assert.equal(options.rp.id, 'ana.example');
  assert.equal(options.authenticatorSelection.userVerification, 'required');
  const res = await h.call('/gate/passkeys', { headers: { ...AWAY, cookie: owner, 'User-Agent': 'Mozilla/5.0 (iPhone)' }, json: { challenge: options.challenge, ...key.create({ challenge: options.challenge, ...WHERE }) } });
  assert.equal(res.status, 200, await res.clone().text());
  return res.json();
}

async function signIn(h, key, over = {}) {
  const options = await (await h.call('/gate/passkey/options', { headers: AWAY, json: {} })).json();
  return h.call('/gate/passkey', { headers: AWAY, json: { challenge: options.challenge, ...key.get({ challenge: options.challenge, ...WHERE }), ...over } });
}

test('the owner adds a passkey, and it opens the drive from outside with no passphrase', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const page = await (await h.call('/gate', { headers: { ...AWAY, Accept: 'text/html' } })).text();
  assert.doesNotMatch(page, /Sign in with a passkey/, 'no passkey yet, none offered');

  assert.equal((await h.call('/gate/passkeys/options', { headers: AWAY, json: {} })).status, 401, 'only the owner adds one');
  const owner = await passphraseCookie(h);
  const key = authenticator();
  const view = await addPasskey(h, owner, key);
  assert.equal(view.passkeys.length, 1);
  assert.equal(view.passkeys[0].name, 'iCloud Keychain');
  assert.equal(view.passkeys[0].rpId, 'ana.example');

  const withKey = await (await h.call('/gate', { headers: { ...AWAY, Accept: 'text/html' } })).text();
  assert.match(withKey, /Sign in with a passkey/);
  assert.match(withKey, /name="secret"/, 'the passphrase is still offered until the switch is on');

  const res = await signIn(h, key);
  assert.equal(res.status, 200);
  const cookie = cookieOf(res);
  assert.match(cookie, /^__Host-marble_drive=\d+~pk\./);
  assert.equal((await h.call('/docs', { headers: { ...AWAY, cookie } })).status, 200);

  // A challenge is good once.
  const options = await (await h.call('/gate/passkey/options', { headers: AWAY, json: {} })).json();
  const answer = key.get({ challenge: options.challenge, ...WHERE });
  assert.equal((await h.call('/gate/passkey', { headers: AWAY, json: { challenge: options.challenge, ...answer } })).status, 200);
  assert.equal((await h.call('/gate/passkey', { headers: AWAY, json: { challenge: options.challenge, ...answer } })).status, 400, 'replayed');
});

test('a passkey nobody added, one for another address, and a stranger are all refused', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const owner = await passphraseCookie(h);
  const key = authenticator();
  await addPasskey(h, owner, key);
  const stranger = authenticator();
  const res = await signIn(h, stranger);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).unknown, true, 'the page can tell the keychain this one is gone');
  // The same passkey, answering a challenge asked at another address.
  const options = await (await h.call('/gate/passkey/options', { headers: { ...AWAY, 'X-Forwarded-Host': 'other.example' }, json: {} })).json();
  const elsewhere = await h.call('/gate/passkey', { headers: AWAY, json: { challenge: options.challenge, ...key.get({ challenge: options.challenge, ...WHERE }) } });
  assert.equal(elsewhere.status, 400);
  // Passkeys cannot be asked for at an IP address.
  assert.equal((await h.call('/gate/passkey/options', { json: {} })).status, 400);
});

test('the switch: away from the PC only a passkey opens the drive; at the PC the passphrase still does', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const owner = await passphraseCookie(h);
  const refused = await h.call('/gate/passkeys/require', { headers: { ...AWAY, cookie: owner }, json: { on: true } });
  assert.equal(refused.status, 409, 'not without a passkey to open it');

  const key = authenticator();
  await addPasskey(h, owner, key);
  const on = await h.call('/gate/passkeys/require', { headers: { ...AWAY, cookie: owner }, json: { on: true } });
  assert.equal(on.status, 200);
  assert.equal((await on.json()).required, true);

  // Away: the passphrase's cookie, its bearer and its form are all refused.
  assert.equal((await h.call('/docs', { headers: { ...AWAY, cookie: owner } })).status, 401, 'the old cookie');
  assert.equal((await h.call('/docs', { headers: { ...AWAY, authorization: `Bearer ${SECRET}` } })).status, 401, 'the bearer');
  const form = await h.call('/gate', { headers: AWAY, json: { secret: SECRET } });
  assert.equal(form.status, 403);
  assert.equal(form.headers.get('set-cookie'), null);
  const page = await (await h.call('/gate', { headers: { ...AWAY, Accept: 'text/html' } })).text();
  assert.match(page, /Sign in with a passkey/);
  assert.doesNotMatch(page, /name="secret"/);
  const browser = await h.call('/a/Notes', { headers: { ...AWAY, Accept: 'text/html', cookie: owner } });
  assert.equal(browser.status, 302);
  assert.match(browser.headers.get('location'), /^\/gate\?to=/);

  // A passkey's cookie still opens it.
  const cookie = cookieOf(await signIn(h, key));
  assert.equal((await h.call('/a/Notes', { headers: { ...AWAY, Accept: 'text/html', cookie } })).status, 200);

  // At the PC: the passphrase, its cookie and its bearer, as before.
  const desk = await passphraseCookie(h, {});
  assert.equal((await h.call('/docs', { headers: { cookie: desk } })).status, 200);
  assert.equal((await h.call('/docs', { headers: { authorization: `Bearer ${SECRET}` } })).status, 200);
  const deskPage = await (await h.call('/gate', { headers: { Accept: 'text/html' } })).text();
  assert.match(deskPage, /name="secret"/);

  // The last passkey that opens it from outside cannot go while the switch is on.
  const id = (await (await h.call('/gate/passkeys/list', { headers: { ...AWAY, cookie } })).json()).passkeys[0].id;
  assert.equal((await h.call('/gate/passkeys/remove', { headers: { ...AWAY, cookie }, json: { id } })).status, 409);

  // It survives a restart, and turns off from the desk.
  await h.restart();
  assert.equal((await h.call('/docs', { headers: { ...AWAY, cookie: owner } })).status, 401, 'still on after a restart');
  assert.equal((await h.call('/docs', { headers: { ...AWAY, cookie } })).status, 200, 'and the passkey cookie still good');
  const off = await h.call('/gate/passkeys/require', { headers: { cookie: desk }, json: { on: false } });
  assert.equal(off.status, 200);
  assert.equal((await h.call('/docs', { headers: { ...AWAY, cookie: owner } })).status, 200, 'the passphrase again');
  assert.equal((await h.call('/gate/passkeys/remove', { headers: { cookie: desk }, json: { id } })).status, 200);
  assert.equal((await signIn(h, key)).status, 401, 'removed, it opens nothing');

  const stat = await fsp.stat(path.join(h.root, '.marble', 'passkeys.json'));
  assert.equal(stat.mode & 0o777, 0o600);
});

test('the iPhone app: a one-time code for its verifier becomes a key that works where the passphrase did', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const owner = await passphraseCookie(h);
  const key = authenticator();
  await addPasskey(h, owner, key);
  await h.call('/gate/passkeys/require', { headers: { ...AWAY, cookie: owner }, json: { on: true } });

  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const at = `/gate/app?challenge=${challenge}&name=${encodeURIComponent('Ana’s iPhone')}`;

  // Not signed in: the sheet goes to the gate first, and comes back.
  const first = await h.call(at, { headers: { ...AWAY, Accept: 'text/html' } });
  assert.equal(first.status, 302);
  assert.equal(new URL(first.headers.get('location'), 'http://x').searchParams.get('to'), at);
  const cookie = cookieOf(await signIn(h, key));
  const page = await (await h.call(at, { headers: { ...AWAY, Accept: 'text/html', cookie } })).text();
  assert.match(page, /Sign in the Marble app\?/);
  assert.match(page, /Ana’s iPhone/);

  const { code } = await (await h.call('/gate/app', { headers: { ...AWAY, cookie }, json: { challenge, name: 'Ana’s iPhone' } })).json();
  assert.ok(code);
  assert.equal((await h.call('/gate/app/key', { headers: AWAY, json: { code, verifier: crypto.randomBytes(32).toString('base64url') } })).status, 400, 'another verifier');
  const again = await (await h.call('/gate/app', { headers: { ...AWAY, cookie }, json: { challenge, name: 'Ana’s iPhone' } })).json();
  const res = await h.call('/gate/app/key', { headers: AWAY, json: { code: again.code, verifier } });
  assert.equal(res.status, 200);
  const { key: appKey } = await res.json();
  assert.match(appKey, /^mdk_/);
  assert.equal((await h.call('/gate/app/key', { headers: AWAY, json: { code: again.code, verifier } })).status, 400, 'a code is good once');

  // The key is the app's bearer, and buys its web view a passkey's cookie.
  assert.equal((await h.call('/docs', { headers: { ...AWAY, authorization: `Bearer ${appKey}` } })).status, 200);
  const web = await h.call('/gate', { headers: AWAY, json: { secret: appKey } });
  assert.equal(web.status, 200);
  assert.equal((await h.call('/docs', { headers: { ...AWAY, cookie: cookieOf(web) } })).status, 200);

  // Listed, and signed out from the Passkeys page.
  const view = await (await h.call('/gate/passkeys/list', { headers: { ...AWAY, cookie } })).json();
  assert.equal(view.apps.length, 1);
  assert.equal(view.apps[0].name, 'Ana’s iPhone');
  assert.equal((await h.call('/gate/apps/remove', { headers: { ...AWAY, cookie }, json: { id: view.apps[0].id } })).status, 200);
  assert.equal((await h.call('/docs', { headers: { ...AWAY, authorization: `Bearer ${appKey}` } })).status, 401);

  const saved = await fsp.readFile(path.join(h.root, '.marble', 'passkeys.json'), 'utf8');
  assert.ok(!saved.includes(appKey), 'only its hash is kept');
});

test('the Passkeys page is the owner’s, and puts nothing from the file into script', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const anon = await h.call('/gate/passkeys', { headers: { ...AWAY, Accept: 'text/html' } });
  assert.equal(anon.status, 302);
  assert.match(anon.headers.get('location'), /^\/gate\?to=%2Fgate%2Fpasskeys/);
  const owner = await passphraseCookie(h);
  await addPasskey(h, owner, authenticator());
  // A hand-edited name must stay markup.
  const file = path.join(h.root, '.marble', 'passkeys.json');
  const state = JSON.parse(await fsp.readFile(file, 'utf8'));
  state.passkeys[0].name = '</script><script>alert(1)</script>';
  await fsp.writeFile(file, JSON.stringify(state));
  await h.restart();
  const page = await (await h.call('/gate/passkeys', { headers: { ...AWAY, Accept: 'text/html', cookie: owner } })).text();
  assert.equal((page.match(/<script/g) ?? []).length, 1);
  assert.doesNotMatch(page, /\son[a-z]+=/i);
  assert.match(page, /Add a passkey/);
  assert.match(page, /role="switch" aria-checked="false"/);
});

test('an open host has no passkeys to offer', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'passkeys-open-'));
  const drive = await createDrive(loadConfig({ MARBLE_DRIVE_ROOT: root, MARBLE_DRIVE_APP_UPDATES: '0' }), { log: quiet, agents: false });
  t.after(async () => {
    await drive.close();
    await fsp.rm(root, { recursive: true, force: true });
  });
  const port = await new Promise((r) => drive.server.listen(0, '127.0.0.1', () => r(drive.server.address().port)));
  assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/gate/passkeys/list`)).json(), { open: true });
  assert.equal((await fetch(`http://127.0.0.1:${port}/gate/passkeys`)).status, 404);
});

// ------------------------------------------------------- one drive, many addresses

test("the edge's addresses for one drive: through the edge, and each machine's own tunnel", () => {
  assert.deepEqual(driveAddresses('bryan.marbledrive.app'), ['bryan.marbledrive.app', 'pc-bryan.marbledrive.app', 'mac-bryan.marbledrive.app']);
  assert.deepEqual(driveAddresses('pc-bryan.marbledrive.app'), driveAddresses('bryan.marbledrive.app'));
  assert.deepEqual(driveAddresses('mac-ana-b.marbledrive.app'), ['ana-b.marbledrive.app', 'pc-ana-b.marbledrive.app', 'mac-ana-b.marbledrive.app']);
  assert.ok(sameDrive('pc-bryan.marbledrive.app', 'bryan.marbledrive.app'));
  assert.ok(!sameDrive('pc-bryan.marbledrive.app', 'ana.marbledrive.app'), 'another drive');
  assert.ok(!sameDrive('bryan.evil.example', 'bryan.marbledrive.app'), 'another domain');
  assert.deepEqual(driveAddresses('ana.example'), [], 'off the edge, an address is only itself');
  assert.deepEqual(driveAddresses('a.b.marbledrive.app'), [], 'one label under the edge, no more');
  assert.deepEqual(driveAddresses('marbledrive.app'), []);
});

test('a passkey made at the edge opens the same drive at its PC tunnel, and nowhere else', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const EDGE = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'bryan.marbledrive.app', 'Cf-Ray': '8c12-SJC' };
  const TUNNEL = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'pc-bryan.marbledrive.app', 'Cf-Ray': '8c13-SJC' };
  const owner = await passphraseCookie(h, EDGE);
  const key = authenticator();
  const made = await (await h.call('/gate/passkeys/options', { headers: { ...EDGE, cookie: owner }, json: {} })).json();
  assert.equal(made.rp.id, 'bryan.marbledrive.app');
  const added = await h.call('/gate/passkeys', { headers: { ...EDGE, cookie: owner }, json: { challenge: made.challenge, ...key.create({ challenge: made.challenge, rpId: 'bryan.marbledrive.app', origin: 'https://bryan.marbledrive.app' }) } });
  assert.equal(added.status, 200, await added.clone().text());
  assert.deepEqual((await added.json()).passkeys[0].also, ['pc-bryan.marbledrive.app', 'mac-bryan.marbledrive.app']);
  assert.equal((await h.call('/gate/passkeys/require', { headers: { ...EDGE, cookie: owner }, json: { on: true } })).status, 200);

  // The browser at pc-bryan asks bryan which origins may use its passkeys.
  const listed = await h.call('/.well-known/webauthn', { headers: EDGE });
  assert.equal(listed.status, 200);
  assert.match(listed.headers.get('content-type'), /application\/json/);
  assert.deepEqual((await listed.json()).origins, ['https://bryan.marbledrive.app', 'https://pc-bryan.marbledrive.app', 'https://mac-bryan.marbledrive.app']);
  assert.equal((await h.call('/.well-known/webauthn', { headers: AWAY })).status, 404, 'an address off the edge lists nothing');
  assert.equal((await h.call('/.well-known/webauthn')).status, 404, 'nor does an IP address');

  // At pc-bryan, the sign-in is offered and asks for bryan's passkey.
  const page = await (await h.call('/gate', { headers: { ...TUNNEL, Accept: 'text/html' } })).text();
  assert.match(page, /Sign in with a passkey/);
  assert.doesNotMatch(page, /none was made for this address/);
  const options = await (await h.call('/gate/passkey/options', { headers: TUNNEL, json: {} })).json();
  assert.equal(options.rpId, 'bryan.marbledrive.app');
  assert.equal(options.home, 'https://bryan.marbledrive.app');
  const res = await h.call('/gate/passkey', { headers: TUNNEL, json: { challenge: options.challenge, ...key.get({ challenge: options.challenge, rpId: 'bryan.marbledrive.app', origin: 'https://pc-bryan.marbledrive.app' }) } });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await h.call('/docs', { headers: { ...TUNNEL, cookie: cookieOf(res) } })).status, 200);

  // The answer still has to come from the page that asked: pc-bryan's
  // challenge answered as if from bryan, or from another drive, is refused.
  for (const origin of ['https://bryan.marbledrive.app', 'https://pc-ana.marbledrive.app']) {
    const o = await (await h.call('/gate/passkey/options', { headers: TUNNEL, json: {} })).json();
    const r = await h.call('/gate/passkey', { headers: TUNNEL, json: { challenge: o.challenge, ...key.get({ challenge: o.challenge, rpId: 'bryan.marbledrive.app', origin }) } });
    assert.equal(r.status, 400, origin);
  }

  // Another drive under the edge is not this one's address: it gets its own
  // relying party, which no passkey here is for.
  const ANA = { ...EDGE, 'X-Forwarded-Host': 'ana.marbledrive.app' };
  const theirs = await (await h.call('/gate/passkey/options', { headers: ANA, json: {} })).json();
  assert.equal(theirs.rpId, 'ana.marbledrive.app');
  const page2 = await (await h.call('/gate', { headers: { ...ANA, Accept: 'text/html' } })).text();
  assert.doesNotMatch(page2, /Sign in with a passkey/);

  // A passkey added later at pc-bryan is made for the same relying party.
  const pcOwner = cookieOf(res);
  const second = await (await h.call('/gate/passkeys/options', { headers: { ...TUNNEL, cookie: pcOwner }, json: {} })).json();
  assert.equal(second.rp.id, 'bryan.marbledrive.app');
  assert.deepEqual(second.excludeCredentials.map((c) => c.id), [key.id], 'and the keychain is told it already has one');
});

test('the iPhone app signs in at the PC tunnel with the passkey made at the edge', async (t) => {
  const h = await host();
  t.after(() => h.close());
  const EDGE = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'bryan.marbledrive.app', 'Cf-Ray': '8c12-SJC' };
  const TUNNEL = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'pc-bryan.marbledrive.app', 'Cf-Ray': '8c13-SJC' };
  const owner = await passphraseCookie(h, EDGE);
  const key = authenticator();
  const made = await (await h.call('/gate/passkeys/options', { headers: { ...EDGE, cookie: owner }, json: {} })).json();
  await h.call('/gate/passkeys', { headers: { ...EDGE, cookie: owner }, json: { challenge: made.challenge, ...key.create({ challenge: made.challenge, rpId: 'bryan.marbledrive.app', origin: 'https://bryan.marbledrive.app' }) } });
  await h.call('/gate/passkeys/require', { headers: { ...EDGE, cookie: owner }, json: { on: true } });

  // The app's saved passphrase is refused, and the refusal says why.
  const refused = await h.call('/docs?tree=1&folder=&files=0', { headers: { ...TUNNEL, Authorization: `Bearer ${SECRET}` } });
  assert.equal(refused.status, 401);
  assert.equal((await refused.json()).passkey, true);

  // The sheet: /gate/app sends a stranger to sign in, at the same address.
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const start = await h.call(`/gate/app?challenge=${challenge}&name=iPhone`, { headers: { ...TUNNEL, Accept: 'text/html' } });
  assert.equal(start.status, 302);
  assert.match(start.headers.get('location'), /^\/gate\?to=%2Fgate%2Fapp/);
  const options = await (await h.call('/gate/passkey/options', { headers: TUNNEL, json: {} })).json();
  const signedIn = await h.call('/gate/passkey', { headers: TUNNEL, json: { challenge: options.challenge, ...key.get({ challenge: options.challenge, rpId: 'bryan.marbledrive.app', origin: 'https://pc-bryan.marbledrive.app' }) } });
  assert.equal(signedIn.status, 200);
  const cookie = cookieOf(signedIn);
  assert.equal((await h.call(`/gate/app?challenge=${challenge}&name=iPhone`, { headers: { ...TUNNEL, cookie, Accept: 'text/html' } })).status, 200);
  const { code } = await (await h.call('/gate/app', { headers: { ...TUNNEL, cookie, Origin: 'https://pc-bryan.marbledrive.app' }, json: { challenge, name: 'iPhone' } })).json();
  const { key: appKey } = await (await h.call('/gate/app/key', { headers: TUNNEL, json: { code, verifier } })).json();
  assert.match(appKey, /^mdk_/);
  // The key opens the drive at both addresses, and buys the web view a cookie.
  for (const at of [TUNNEL, EDGE]) {
    assert.equal((await h.call('/docs?tree=1&folder=&files=0', { headers: { ...at, Authorization: `Bearer ${appKey}` } })).status, 200);
  }
  const web = await h.call('/gate', { headers: TUNNEL, json: { secret: appKey } });
  assert.equal(web.status, 200);
  assert.match(cookieOf(web), /^__Host-marble_drive=\d+~pk\./);
});
