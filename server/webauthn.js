// WebAuthn, the little of it a drive needs: read what a browser hands back
// from navigator.credentials.create() and .get(), and check it.
//
// No library. A passkey ceremony is two byte layouts (authenticator data and
// the CBOR it is wrapped in at registration), one JSON object the browser
// writes (client data), and a signature Node's crypto already checks. What is
// checked, and why each matters:
//
//   - client data `type` and `challenge`: the answer is to this ceremony, made
//     just now, and not replayed from another;
//   - client data `origin`: the page that asked is this drive's, not a look-
//     alike that relayed our challenge;
//   - the relying party hash in authenticator data: the passkey is the one
//     made for this address;
//   - the user-present and user-verified flags: someone touched the device,
//     and Face ID, Touch ID or the device's code said it was its owner;
//   - the signature, over authenticator data and the client data's hash.
//
// Attestation is asked as `none`: which company made the authenticator is not
// something a personal drive decides on, and Apple's passkeys never say.

import crypto from 'node:crypto';

export const ES256 = -7;
export const EDDSA = -8;
export const RS256 = -257;
export const ALGORITHMS = [ES256, EDDSA, RS256];

const fail = (message) => Object.assign(new Error(message), { status: 400 });

export const b64u = (buf) => Buffer.from(buf).toString('base64url');
export function unb64u(value, what = 'value') {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*$/.test(value)) throw fail(`${what} is not base64url`);
  return Buffer.from(value, 'base64url');
}

// ------------------------------------------------------------------- CBOR

/** Read one CBOR item at `at`. Enough of RFC 8949 for attestation objects and
 *  COSE keys: integers, byte and text strings, arrays, maps, and the simple
 *  values. Indefinite lengths, tags and floats are refused; no authenticator
 *  sends them in these two places. */
export function readCbor(buf, at = 0, depth = 0) {
  if (depth > 16) throw fail('CBOR nested too deep');
  if (at >= buf.length) throw fail('CBOR ends early');
  const head = buf[at];
  const major = head >> 5;
  const minor = head & 31;
  let next = at + 1;
  let n;
  if (minor < 24) n = minor;
  else if (minor === 24) { n = buf[next]; next += 1; }
  else if (minor === 25) { n = buf.readUInt16BE(next); next += 2; }
  else if (minor === 26) { n = buf.readUInt32BE(next); next += 4; }
  else if (minor === 27) {
    const big = buf.readBigUInt64BE(next);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw fail('CBOR integer too large');
    n = Number(big);
    next += 8;
  } else throw fail('CBOR indefinite length');
  if (next > buf.length) throw fail('CBOR ends early');
  switch (major) {
    case 0: return { value: n, end: next };
    case 1: return { value: -1 - n, end: next };
    case 2:
    case 3: {
      if (next + n > buf.length) throw fail('CBOR ends early');
      const bytes = buf.subarray(next, next + n);
      return { value: major === 2 ? Buffer.from(bytes) : bytes.toString('utf8'), end: next + n };
    }
    case 4: {
      const list = [];
      let end = next;
      for (let i = 0; i < n; i += 1) {
        const item = readCbor(buf, end, depth + 1);
        list.push(item.value);
        end = item.end;
      }
      return { value: list, end };
    }
    case 5: {
      const map = new Map();
      let end = next;
      for (let i = 0; i < n; i += 1) {
        const key = readCbor(buf, end, depth + 1);
        const value = readCbor(buf, key.end, depth + 1);
        map.set(key.value, value.value);
        end = value.end;
      }
      return { value: map, end };
    }
    case 7:
      if (minor === 20) return { value: false, end: next };
      if (minor === 21) return { value: true, end: next };
      if (minor === 22 || minor === 23) return { value: null, end: next };
      throw fail('CBOR float or simple value');
    default:
      throw fail('CBOR tag');
  }
}

// ------------------------------------------------------- authenticator data

/** The fixed layout: rpIdHash(32) flags(1) signCount(4), then, when the AT
 *  flag is set, aaguid(16) idLength(2) id(idLength) and the COSE key. */
export function readAuthData(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 37) throw fail('authenticator data is too short');
  const flags = buf[32];
  const data = {
    rpIdHash: buf.subarray(0, 32),
    userPresent: Boolean(flags & 0x01),
    userVerified: Boolean(flags & 0x04),
    attested: Boolean(flags & 0x40),
    counter: buf.readUInt32BE(33),
  };
  if (data.attested) {
    if (buf.length < 55) throw fail('authenticator data is too short for a credential');
    data.aaguid = buf.subarray(37, 53).toString('hex');
    const length = buf.readUInt16BE(53);
    if (55 + length > buf.length) throw fail('authenticator data is too short for its credential id');
    data.credentialId = buf.subarray(55, 55 + length);
    const key = readCbor(buf, 55 + length);
    data.coseKey = key.value;
  }
  return data;
}

const aaguidText = (hex) =>
  hex ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : null;

/** A COSE public key (RFC 9053) as SPKI DER, with its algorithm. */
export function coseToSpki(cose) {
  if (!(cose instanceof Map)) throw fail('the public key is not a COSE map');
  const kty = cose.get(1);
  const alg = cose.get(3);
  let jwk;
  if (kty === 2 && alg === ES256 && cose.get(-1) === 1) {
    jwk = { kty: 'EC', crv: 'P-256', x: b64u(cose.get(-2)), y: b64u(cose.get(-3)) };
  } else if (kty === 1 && alg === EDDSA && cose.get(-1) === 6) {
    jwk = { kty: 'OKP', crv: 'Ed25519', x: b64u(cose.get(-2)) };
  } else if (kty === 3 && alg === RS256) {
    jwk = { kty: 'RSA', n: b64u(cose.get(-1)), e: b64u(cose.get(-2)) };
  } else {
    throw fail('that kind of passkey is not one this drive can check');
  }
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  return { alg, spki: key.export({ type: 'spki', format: 'der' }) };
}

// --------------------------------------------------------------- the checks

const sha256 = (data) => crypto.createHash('sha256').update(data).digest();

function readClientData(raw, type, challenge, origin) {
  let data;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch {
    throw fail('client data is not JSON');
  }
  if (data?.type !== type) throw fail(`client data is not a ${type}`);
  if (typeof data.challenge !== 'string' || data.challenge !== challenge) throw fail('that answer is to another challenge');
  if (data.origin !== origin) throw fail('that passkey was asked for by another page');
  if (data.crossOrigin === true) throw fail('that passkey was asked for inside another site');
  return data;
}

function checkFlags(auth, rpId) {
  if (!crypto.timingSafeEqual(auth.rpIdHash, sha256(Buffer.from(rpId, 'utf8')))) throw fail('that passkey is for another address');
  if (!auth.userPresent) throw fail('the passkey was not touched');
  if (!auth.userVerified) throw fail('the passkey did not check it was you');
}

/** A new passkey, from navigator.credentials.create(). `challenge` is the one
 *  this drive issued (base64url), `origin` and `rpId` where it was asked. */
export function verifyRegistration({ clientDataJSON, attestationObject, challenge, origin, rpId }) {
  readClientData(unb64u(clientDataJSON, 'clientDataJSON'), 'webauthn.create', challenge, origin);
  const attestation = readCbor(unb64u(attestationObject, 'attestationObject')).value;
  if (!(attestation instanceof Map) || !Buffer.isBuffer(attestation.get('authData'))) throw fail('attestation has no authenticator data');
  const auth = readAuthData(attestation.get('authData'));
  checkFlags(auth, rpId);
  if (!auth.attested || !auth.credentialId?.length) throw fail('the passkey did not say what it is');
  const { alg, spki } = coseToSpki(auth.coseKey);
  return {
    id: b64u(auth.credentialId),
    publicKey: b64u(spki),
    alg,
    counter: auth.counter,
    aaguid: aaguidText(auth.aaguid),
  };
}

/** A sign-in, from navigator.credentials.get(), against the stored passkey. */
export function verifyAssertion({ clientDataJSON, authenticatorData, signature, challenge, origin, rpId, credential }) {
  const clientData = unb64u(clientDataJSON, 'clientDataJSON');
  readClientData(clientData, 'webauthn.get', challenge, origin);
  const authBytes = unb64u(authenticatorData, 'authenticatorData');
  const auth = readAuthData(authBytes);
  checkFlags(auth, rpId);
  const signed = Buffer.concat([authBytes, sha256(clientData)]);
  const key = crypto.createPublicKey({ key: unb64u(credential.publicKey), format: 'der', type: 'spki' });
  const sig = unb64u(signature, 'signature');
  let ok = false;
  try {
    if (credential.alg === ES256) ok = crypto.verify('sha256', signed, { key, dsaEncoding: 'der' }, sig);
    else if (credential.alg === RS256) ok = crypto.verify('sha256', signed, key, sig);
    else if (credential.alg === EDDSA) ok = crypto.verify(null, signed, key, sig);
  } catch {
    ok = false;
  }
  if (!ok) throw fail('that passkey’s signature does not check');
  // A counter that went backwards is a copied authenticator. Synced passkeys
  // (Apple's, Google's) always say 0, which says nothing either way.
  if (auth.counter !== 0 && credential.counter !== 0 && auth.counter <= credential.counter) {
    throw fail('that passkey’s counter went backwards');
  }
  return { counter: auth.counter };
}

/** The authenticators people have, by AAGUID, so a passkey is listed by where
 *  it lives. Anything else is named for the device it was added on. */
export const PROVIDERS = {
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'iCloud Keychain',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'iCloud Keychain',
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'Chrome on Mac',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane',
};
