// Signing in to a connection, as an OAuth client.
//
// Most remote MCP servers follow the MCP authorization spec (2025-06-18 to
// 2026-07-28): the server answers an unsigned request with 401 and a
// pointer to its protected-resource metadata (RFC 9728), that names an
// authorization server, whose metadata (RFC 8414, or OpenID discovery) has
// the endpoints, and a registration endpoint (RFC 7591) lets any client sign
// itself up. The drive does all of it for a server it has never heard of:
// discover, register once per connection, then the authorization-code flow
// with PKCE, the `resource` parameter (RFC 8707) naming the server, and the
// issuer checked both ways (RFC 8414 §3.3, RFC 9207).
//
// 2026-07-28 prefers Client ID Metadata Documents to registration, and keeps
// registration for at least a year. A metadata document has to be fetched by
// the authorization server from a public https address, and a drive behind
// its gate has none; every server in the catalog that signs clients up on its
// own still offers registration (checked 2026-12-04). docs/CONNECTORS.md.
//
// A service that wants a client its owner made by hand (a Slack app, a
// Google Cloud OAuth client, a GitHub OAuth app) has its endpoints in the
// catalog instead, and the owner pastes that client's id and secret once.
//
// Nothing here keeps state: the caller holds the pending flow and the tokens.

import crypto from 'node:crypto';

const TIMEOUT_MS = 15_000;
const CLIENT_NAME = 'Marble Drive';

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function pkcePair() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export { sameIssuer };

export const randomState = () => b64url(crypto.randomBytes(24));

/** `Bearer realm="x", resource_metadata="https://…", scope="a b"` → its parameters. */
export function parseAuthenticate(header) {
  const out = {};
  const text = String(header ?? '');
  const re = /([a-zA-Z_][a-zA-Z0-9_-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g;
  let match;
  while ((match = re.exec(text))) out[match[1].toLowerCase()] = match[2] !== undefined ? match[2].replace(/\\(.)/g, '$1') : match[3];
  return out;
}

async function getJson(fetchFn, url) {
  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

/** The well-known places metadata for `base` may be, path-inserted first (RFC 8414 §3, RFC 9728 §3). */
function wellKnown(base, name) {
  const url = new URL(base);
  const tail = url.pathname.replace(/\/+$/, '');
  const out = [];
  if (tail) out.push(`${url.origin}/.well-known/${name}${tail}`);
  out.push(`${url.origin}/.well-known/${name}`);
  return out;
}

const sameIssuer = (a, b) => String(a ?? '').replace(/\/+$/, '') === String(b ?? '').replace(/\/+$/, '');

/** RFC 8414 metadata for `issuer`. A document naming another issuer is not this one's (RFC 8414 §3.3). */
async function authServerMetadata(fetchFn, issuer, { strict = true } = {}) {
  const tries = [
    ...wellKnown(issuer, 'oauth-authorization-server'),
    ...wellKnown(issuer, 'openid-configuration'),
  ];
  const url = new URL(issuer);
  if (url.pathname.replace(/\/+$/, '')) tries.push(`${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`);
  for (const at of [...new Set(tries)]) {
    const meta = await getJson(fetchFn, at);
    if (!meta?.authorization_endpoint || !meta?.token_endpoint) continue;
    if (strict && meta.issuer && !sameIssuer(meta.issuer, issuer)) continue;
    return meta;
  }
  return null;
}

/**
 * Find how to sign in to the MCP server at `serverUrl`. Answers
 * `{ needsAuth: false }` for a server that answers without a token,
 * `{ needsAuth: true, resource, scopes, as }` with the authorization server's
 * metadata when it can be found, and throws when the server wants a token
 * but says nothing about where to get one.
 */
export async function discover(serverUrl, { fetch: fetchFn = fetch } = {}) {
  let challenge = {};
  let status = 0;
  try {
    const res = await fetchFn(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: CLIENT_NAME, version: '1' } } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    challenge = parseAuthenticate(res.headers.get('www-authenticate'));
    await res.body?.cancel?.().catch(() => {});
  } catch (err) {
    throw new Error(`Could not reach ${new URL(serverUrl).host}: ${err.cause?.code ?? err.message}`);
  }
  if (status >= 200 && status < 300) return { needsAuth: false };
  if (status !== 401 && status !== 403 && status !== 400 && status !== 405) {
    throw new Error(`${new URL(serverUrl).host} answered ${status}`);
  }

  // RFC 9728: where the server said, else the well-known places.
  let resourceMeta = challenge.resource_metadata ? await getJson(fetchFn, challenge.resource_metadata) : null;
  if (!resourceMeta) {
    for (const at of wellKnown(serverUrl, 'oauth-protected-resource')) {
      resourceMeta = await getJson(fetchFn, at);
      if (resourceMeta) break;
    }
  }
  const issuer = resourceMeta?.authorization_servers?.[0] ?? null;
  // 2025-03-26 servers: no resource metadata, the authorization server is the
  // MCP server's own origin.
  const as = await authServerMetadata(fetchFn, issuer ?? new URL(serverUrl).origin, { strict: Boolean(issuer) });
  if (!as) {
    if (status === 401) throw new Error(`${new URL(serverUrl).host} wants a sign-in but does not say where to get one. Paste a token instead.`);
    return { needsAuth: false };
  }
  const scopes = challenge.scope
    ? challenge.scope.split(/\s+/).filter(Boolean)
    : Array.isArray(resourceMeta?.scopes_supported) ? resourceMeta.scopes_supported : [];
  return {
    needsAuth: true,
    resource: resourceMeta?.resource ?? serverUrl,
    scopes,
    as: {
      issuer: as.issuer ?? issuer ?? null,
      authorize: as.authorization_endpoint,
      token: as.token_endpoint,
      register: as.registration_endpoint ?? null,
      revoke: as.revocation_endpoint ?? null,
      authMethods: Array.isArray(as.token_endpoint_auth_methods_supported) ? as.token_endpoint_auth_methods_supported : null,
      pkce: Array.isArray(as.code_challenge_methods_supported) ? as.code_challenge_methods_supported : null,
      // RFC 9207: a server that says it sends `iss` back has it checked on the way in.
      sendsIss: as.authorization_response_iss_parameter_supported === true,
      cimd: as.client_id_metadata_document_supported === true,
    },
  };
}

/** RFC 7591: sign the drive up as a client of `as`, for one redirect address. */
export async function register(as, { redirectUri, scopes = [], fetch: fetchFn = fetch }) {
  if (!as.register) throw new Error('This service does not let apps sign themselves up. Paste a client ID from an app you made there.');
  const res = await fetchFn(as.register, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(scopes.length ? { scope: scopes.join(' ') } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.client_id) {
    const why = body?.error_description || body?.error || `answered ${res.status}`;
    throw new Error(`Signing the drive up with ${new URL(as.register).host} failed: ${why}`);
  }
  return {
    clientId: body.client_id,
    clientSecret: body.client_secret ?? null,
    authMethod: body.token_endpoint_auth_method ?? (body.client_secret ? 'client_secret_basic' : 'none'),
  };
}

/** The address the owner's browser goes to, to say yes. */
export function authorizeUrl({ as, clientId, redirectUri, scopes = [], state, challenge, resource = null, extra = {} }) {
  const url = new URL(as.authorize);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (scopes.length) url.searchParams.set(as.scopeParam ?? 'scope', scopes.join(as.scopeSeparator ?? ' '));
  if (resource) url.searchParams.set('resource', resource);
  for (const [key, value] of Object.entries(extra)) if (value != null) url.searchParams.set(key, String(value));
  return url.toString();
}

/** A code or a refresh token traded for tokens at the token endpoint. */
export async function tokenRequest(as, { client, params, resource = null, fetch: fetchFn = fetch }) {
  const body = new URLSearchParams(params);
  if (resource) body.set('resource', resource);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  const method = client.authMethod ?? (client.clientSecret ? 'client_secret_post' : 'none');
  if (client.clientSecret && method === 'client_secret_basic') {
    headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`).toString('base64')}`;
  } else {
    body.set('client_id', client.clientId);
    if (client.clientSecret) body.set('client_secret', client.clientSecret);
  }
  const res = await fetchFn(as.token, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // GitHub's classic endpoint answers form-encoded unless asked otherwise.
    parsed = Object.fromEntries(new URLSearchParams(text));
  }
  // Slack's oauth.v2.access answers 200 with ok:false, and puts a user token under authed_user.
  if (parsed?.ok === false) parsed = { error: parsed.error ?? 'refused' };
  if (parsed?.authed_user?.access_token && !parsed.access_token) parsed = { ...parsed.authed_user, team: parsed.team };
  if (!res.ok || !parsed?.access_token) {
    const why = parsed?.error_description || parsed?.error || `answered ${res.status}`;
    const err = new Error(`The sign-in was refused: ${why}`);
    err.code = parsed?.error ?? null;
    throw err;
  }
  const expiresIn = Number(parsed.expires_in);
  return {
    accessToken: parsed.access_token,
    refreshToken: parsed.refresh_token ?? null,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : null,
    scope: parsed.scope ?? null,
    tokenType: parsed.token_type ?? 'Bearer',
    idToken: parsed.id_token ?? null,
    team: parsed.team ?? null,
  };
}

/** The email an OpenID id_token names, without checking it: it is only a label. */
export function emailFromIdToken(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.email === 'string' ? payload.email : null;
  } catch {
    return null;
  }
}
