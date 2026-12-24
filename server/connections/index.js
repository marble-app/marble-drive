// Connections: the owner's accounts on other services (Slack workspaces,
// Google accounts, Notion, GitHub, any MCP server), each signed in once and
// then usable by every agent turn as an MCP server of its own.
//
// Three parts, one owner each:
//   - the list (settings.connections, in the agent store): what is connected,
//     its name, which account it is, whether agents may change things with it.
//     Nothing secret, so it can live in the drive.
//   - the secrets (secrets.js): clients and tokens, outside the drive.
//   - the proxy (`/connections/mcp/<id>`): what a turn's CLI talks to. It
//     answers only this machine and only a running turn's token, like
//     /agent/tools, signs the request with the connection's own token on the
//     way out, renews that token when it runs out, keeps to Read only when the
//     owner asked for that, and labels every tool with the account it acts as,
//     so "send it from my Acme Slack" has one obvious tool to use.
//
// Two connections of the same service are two servers with two names
// (slack_acme, slack_campus), which is what lets an agent tell them apart and the
// owner allow or refuse each in their Claude settings.
//
// docs/CONNECTORS.md has the routes and the design.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { json, readJson, send } from '../http.js';
import { askedHost, sameOrigin } from '../sessions.js';
import { KINDS, kindOf, logoFile, publicKind } from './catalog.js';
import { builtInServer } from './builtin/index.js';
import { authorizeUrl, discover, emailFromIdToken, pkcePair, randomState, register, sameIssuer, tokenRequest } from './oauth.js';
import { createSecretStore } from './secrets.js';
import { NeedsSignIn, createComposite, createUpstream } from './upstream.js';

const LOGO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'logos');
const LOGO_ROUTE = /^\/connections\/logos\/([a-z]+\.(?:svg|png))$/;
const PROTOCOL = '2025-06-18';
const FLOW_TTL_MS = 15 * 60_000;
const TOOLS_TTL_MS = 10 * 60_000;
const RENEW_EARLY_MS = 90_000;
const ID = /^c[0-9a-f]{8}$/;
const ROUTE = /^\/connections\/(c[0-9a-f]{8})(\/sign-in|\/check)?$/;
const CLIENT_ROUTE = /^\/connections\/clients\/([a-z0-9-]{1,32})$/;
const MCP_ROUTE = /^\/connections\/mcp\/(c[0-9a-f]{8})$/;
const POLICIES = new Set(['all', 'read']);
const LABEL_MAX = 60;
// A tool whose server says nothing about it is taken as reading when its name says so.
const READ_NAMES = /^(?:[a-z0-9]+[_-])*(get|list|search|read|fetch|query|find|view|describe|lookup|retrieve|show|count|whoami|me)(?:[_-]|$)/i;

const WHOAMI = /(?:^|[-_])(?:get[-_]?self|get[-_]?me|whoami|get[-_]?current[-_]?user|me)$/i;

/** The account a "who am I" answer names: an email first, then a login, then a name. */
export function accountIn(text, data = null) {
  const found = (key) => {
    const fromData = (function walk(value, depth) {
      if (!value || typeof value !== 'object' || depth > 4) return null;
      if (typeof value[key] === 'string' && value[key]) return value[key];
      for (const inner of Object.values(value)) {
        const hit = walk(inner, depth + 1);
        if (hit) return hit;
      }
      return null;
    })(data, 0);
    if (fromData) return fromData;
    return new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`).exec(String(text ?? ''))?.[1] ?? null;
  };
  return found('email') ?? /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(String(text ?? ''))?.[0] ?? found('login') ?? found('name') ?? null;
}

const clean = (value, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** `Slack · Acme` → `slack_acme`: the server name a turn sees, so its tools read mcp__slack_acme__…. */
export function serverName(label, taken = new Set()) {
  const base = String(label ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'connection';
  // Never one of the drive's own.
  const reserved = new Set(['marble', 'browser', ...taken]);
  if (!reserved.has(base)) return base;
  for (let n = 2; ; n += 1) if (!reserved.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** Does `tool` only read? Its own annotation first, then its name. */
export function readsOnly(tool) {
  const hints = tool?.annotations ?? {};
  if (hints.readOnlyHint === true) return true;
  if (hints.readOnlyHint === false || hints.destructiveHint === true) return false;
  return READ_NAMES.test(String(tool?.name ?? ''));
}

const redirectFor = (req) => {
  const origin = req.headers.origin;
  if (origin && sameOrigin(req)) return `${origin.replace(/\/+$/, '')}/connections/callback`;
  const proto = String(req.headers['x-forwarded-proto'] ?? (req.socket?.encrypted ? 'https' : 'http')).split(',')[0].trim();
  return `${proto}://${askedHost(req)}/connections/callback`;
};

const page = (title, body, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:15px/1.5 system-ui,-apple-system,sans-serif;color:#2b2722;background:#f7f4ee;margin:0;display:grid;place-items:center;min-height:100vh}
main{max-width:30rem;padding:2rem}h1{font-size:1.2rem;margin:0 0 .5rem}p{margin:.25rem 0;color:#5d564c}
@media (prefers-color-scheme:dark){body{background:#1d1b18;color:#ece6dc}p{color:#b3aa9c}}</style></head>
<body><main>${body}</main>${script ? `<script>${script}</script>` : ''}</body></html>`;

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createConnections({ store, file, fetch: fetchFn = fetch, log = console, turnForToken = () => null, isLocalCall = () => false, now = () => Date.now() }) {
  const secrets = createSecretStore({ file });
  const flows = new Map(); // state → pending sign-in
  const upstreams = new Map(); // id → createUpstream(…)
  const toolCache = new Map(); // id → { at, tools }
  const renewing = new Map(); // id → promise

  async function list() {
    const settings = (await store.settings?.().catch(() => null)) ?? {};
    return Array.isArray(settings.connections) ? settings.connections.filter((c) => c && ID.test(c.id)) : [];
  }

  async function save(next) {
    await store.saveSettings({ connections: next });
  }

  async function patchOne(id, patch) {
    const all = await list();
    const at = all.findIndex((c) => c.id === id);
    if (at === -1) return null;
    all[at] = { ...all[at], ...patch };
    await save(all);
    return all[at];
  }

  const signedIn = (id) => {
    const secret = secrets.get(id);
    return Boolean(secret?.accessToken || secret?.token);
  };

  /** What the page is shown of a connection: never a token. */
  function view(connection) {
    const kind = kindOf(connection.kind);
    const secret = secrets.get(connection.id) ?? {};
    const cached = toolCache.get(connection.id);
    return {
      id: connection.id,
      kind: connection.kind,
      kindName: kind?.name ?? connection.kind,
      label: connection.label,
      name: connection.name,
      server: connection.server ?? null,
      account: connection.account ?? null,
      policy: connection.policy ?? 'all',
      on: connection.on !== false,
      added: connection.added ?? null,
      products: connection.products ?? null,
      signedIn: Boolean(secret.accessToken || secret.token),
      canSignIn: Boolean(connection.auth === 'oauth'),
      usesToken: connection.auth === 'token',
      needsSignIn: Boolean(connection.needsSignIn),
      error: connection.error ?? null,
      tools: cached ? cached.tools.length : (connection.toolCount ?? null),
    };
  }

  // ------------------------------------------------------------ tokens

  /** The token a request to `connection` goes with, renewed first if it is about to run out. */
  async function tokenFor(connection) {
    const secret = secrets.get(connection.id);
    if (!secret) return null;
    if (secret.token) return secret.token;
    if (secret.accessToken && secret.expiresAt && secret.expiresAt - now() < RENEW_EARLY_MS && secret.refreshToken) {
      return (await renew(connection).catch(() => null)) ?? secret.accessToken;
    }
    return secret.accessToken ?? null;
  }

  /** Trade the refresh token for a new access token; one at a time per connection. */
  function renew(connection) {
    if (renewing.has(connection.id)) return renewing.get(connection.id);
    const job = (async () => {
      const secret = secrets.get(connection.id);
      if (!secret?.refreshToken || !secret.as?.token) throw new NeedsSignIn();
      const client = clientFor(connection, secret);
      try {
        const got = await tokenRequest(secret.as, {
          client,
          params: { grant_type: 'refresh_token', refresh_token: secret.refreshToken },
          resource: secret.resource ?? null,
          fetch: fetchFn,
        });
        await secrets.patch(connection.id, {
          accessToken: got.accessToken,
          // Some servers rotate the refresh token, some keep the first.
          refreshToken: got.refreshToken ?? secret.refreshToken,
          expiresAt: got.expiresAt,
        });
        if (connection.needsSignIn) await patchOne(connection.id, { needsSignIn: false, error: null });
        return got.accessToken;
      } catch (err) {
        if (err.code === 'invalid_grant' || err.code === 'invalid_client' || err.code === 'unauthorized_client') {
          await patchOne(connection.id, { needsSignIn: true, error: 'Its sign-in ran out. Sign in again.' });
          throw new NeedsSignIn();
        }
        throw err;
      }
    })().finally(() => renewing.delete(connection.id));
    renewing.set(connection.id, job);
    return job;
  }

  /** The OAuth client a connection signs in with: its own (registered for it), else its service's, which the owner made. */
  function clientFor(connection, secret = secrets.get(connection.id) ?? {}) {
    if (secret.clientId) return { clientId: secret.clientId, clientSecret: secret.clientSecret ?? null, authMethod: secret.authMethod ?? null };
    const shared = secrets.get(`client:${connection.kind}`);
    if (shared?.clientId) return { clientId: shared.clientId, clientSecret: shared.clientSecret ?? null, authMethod: kindOf(connection.kind)?.oauth?.authMethod ?? null };
    return null;
  }

  // ------------------------------------------------------------ upstream

  function upstreamFor(connection) {
    const key = `${connection.server}|${(connection.products ?? []).join(',')}`;
    let up = upstreams.get(connection.id);
    if (up?.key === key) return up.client;
    const kind = kindOf(connection.kind);
    const token = () => tokenFor(connection);
    const refresh = () => renew(connection);
    const remote = (url) => createUpstream({ url, token, refresh, headers: kind?.headers ?? {}, fetch: fetchFn });
    let client;
    if (kind?.builtIn) client = builtInServer(kind.builtIn, { token, refresh, fetch: fetchFn, connection });
    else if (kind?.servers) {
      const products = connection.products?.length ? connection.products : Object.keys(kind.servers);
      client = createComposite(products.filter((p) => kind.servers[p]).map((p) => ({ id: p, client: remote(kind.servers[p]) })));
    } else client = remote(connection.server);
    up = { key, client };
    upstreams.set(connection.id, up);
    return client;
  }

  async function toolsOf(connection, { fresh = false } = {}) {
    const cached = toolCache.get(connection.id);
    if (!fresh && cached && now() - cached.at < TOOLS_TTL_MS) return cached.tools;
    const tools = await upstreamFor(connection).listTools();
    toolCache.set(connection.id, { at: now(), tools });
    if (connection.toolCount !== tools.length || connection.error) await patchOne(connection.id, { toolCount: tools.length, error: null, needsSignIn: false });
    return tools;
  }

  const allowed = (connection, tool) => (connection.policy === 'read' ? readsOnly(tool) : true);

  const said = (connection) => `${connection.label}${connection.account ? ` (${connection.account})` : ''}`;

  /** The tools as a turn sees them: only what the owner allows, each saying whose account it acts as. */
  async function toolsForTurn(connection) {
    const tools = await toolsOf(connection);
    return tools.filter((tool) => allowed(connection, tool)).map((tool) => ({
      ...tool,
      description: `[${said(connection)}] ${tool.description ?? ''}`.trim(),
    }));
  }

  // ------------------------------------------------------------ the agents' proxy

  const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  const toolError = (id, message) => ({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: message }], isError: true } });

  async function answer(connection, message) {
    const { id, method, params } = message ?? {};
    if (method === 'initialize') {
      const kind = kindOf(connection.kind);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: connection.name, title: said(connection), version: '1' },
          instructions: [
            `${said(connection)}: the owner's ${kind?.name ?? connection.kind} account, connected in Marble's Settings › Connectors.`,
            'Use these tools only for this account. Another account on the same service is a different server.',
            connection.policy === 'read' ? 'The owner allowed reading only: nothing here can send, post, change or delete.' : '',
          ].filter(Boolean).join(' '),
        },
      };
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (typeof method === 'string' && method.startsWith('notifications/')) return null;
    if (method === 'tools/list') {
      try {
        return { jsonrpc: '2.0', id, result: { tools: await toolsForTurn(connection) } };
      } catch (err) {
        return rpcError(id, -32000, failure(connection, err));
      }
    }
    if (method === 'tools/call') {
      const name = String(params?.name ?? '');
      try {
        const tools = await toolsOf(connection);
        const tool = tools.find((t) => t.name === name);
        if (!tool) return toolError(id, `${said(connection)} has no tool "${name}".`);
        if (!allowed(connection, tool)) return toolError(id, `${said(connection)} is Read only. The owner can allow changes in Settings › Connectors.`);
        const result = await upstreamFor(connection).callTool(name, params?.arguments ?? {});
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        return toolError(id, failure(connection, err));
      }
    }
    return rpcError(id, -32601, `method not found: ${method}`);
  }

  function failure(connection, err) {
    if (err instanceof NeedsSignIn || err?.code === 'needs_sign_in') {
      patchOne(connection.id, { needsSignIn: true, error: 'Its sign-in ran out. Sign in again.' }).catch(() => {});
      return `${said(connection)} needs the owner to sign in again in Settings › Connectors.`;
    }
    log.warn?.(`[connections] ${connection.label}: ${err.message}`);
    return `${said(connection)}: ${err.message}`;
  }

  /** POST /connections/mcp/<id> from a turn's CLI. In front of the gate, like /agent/tools. */
  async function handleMcp(req, res, id) {
    if (!isLocalCall(req)) return json(res, 403, { error: 'connections answer agents only on this machine' });
    const token = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (!token || !turnForToken(token)) return json(res, 403, { error: 'no running turn holds that token' });
    if (req.method === 'GET') return send(res, 405, '', { Allow: 'POST' });
    if (req.method === 'DELETE') return send(res, 200, '');
    if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' });
    const connection = (await list()).find((c) => c.id === id);
    if (!connection || connection.on === false) return json(res, 404, rpcError(null, -32001, 'that connection is off or gone'));
    let body;
    try {
      body = await readJson(req, 4 * 1024 * 1024);
    } catch {
      return json(res, 400, rpcError(null, -32700, 'not JSON'));
    }
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => answer(connection, m)))).filter(Boolean);
      return out.length ? json(res, 200, out) : send(res, 202, '');
    }
    const out = await answer(connection, body);
    return out ? json(res, 200, out) : send(res, 202, '');
  }

  /** The servers a turn gets: every connection that is on and signed in. */
  async function forTurn({ origin }) {
    if (!origin) return [];
    return (await list())
      .filter((c) => c.on !== false && signedIn(c.id))
      .map((c) => ({ name: c.name, url: `${origin.replace(/\/+$/, '')}/connections/mcp/${c.id}`, label: said(c) }));
  }

  // ------------------------------------------------------------ signing in

  function sweepFlows() {
    for (const [state, flow] of flows) if (now() - flow.at > FLOW_TTL_MS) flows.delete(state);
  }

  /** A new sign-in for `connection`: the address to send the owner's browser to. */
  const needClient = (kind, connection) => {
    const err = new Error(kind?.oauth?.needsClient
      ? `Add the client ID of the ${kind.name} app you made first.`
      : `${new URL(connection.server).host} does not let apps sign themselves up. Paste the client ID of an app you made there.`);
    err.status = 409;
    err.needsClient = kind?.oauth?.needsClient ? kind.id : connection.id;
    return err;
  };

  /** A new sign-in for `connection`: the address to send the owner's browser to. */
  async function beginSignIn(connection, req) {
    sweepFlows();
    const kind = kindOf(connection.kind);
    const redirectUri = redirectFor(req);
    let as;
    let resource = null;
    let scopes = [];
    let client = null;
    const kept = secrets.get(connection.id) ?? {};
    if (kind?.oauth?.authorize) {
      // A service whose endpoints are known, signed in with a client the owner made.
      as = { issuer: kind.oauth.issuer ?? null, authorize: kind.oauth.authorize, token: kind.oauth.token, revoke: kind.oauth.revoke ?? null };
      scopes = kind.oauth.scopesFor?.(connection) ?? kind.oauth.scopes ?? [];
      resource = kind.oauth.resource ?? null;
      client = clientFor(connection, kept);
      if (!client) throw needClient(kind, connection);
    } else {
      const found = await discover(connection.server, { fetch: fetchFn });
      if (!found.needsAuth) {
        const err = new Error('This server answers without a sign-in.');
        err.status = 409;
        throw err;
      }
      ({ as, resource, scopes } = found);
      if (kept.clientId && (kept.pasted || kept.redirectUri === redirectUri)) client = clientFor(connection, kept);
      else if (kind?.oauth?.needsClient) client = clientFor(connection, {});
      // Registered for another address (the drive reached by another name): registered again.
      else if (as.register) {
        client = await register(as, { redirectUri, scopes, fetch: fetchFn });
        await secrets.patch(connection.id, { clientId: client.clientId, clientSecret: client.clientSecret, authMethod: client.authMethod, redirectUri });
      }
      if (!client) throw needClient(kind, connection);
    }
    const state = randomState();
    const { verifier, challenge } = pkcePair();
    flows.set(state, { id: connection.id, verifier, redirectUri, as, client, resource, at: now() });
    return authorizeUrl({ as, clientId: client.clientId, redirectUri, scopes, state, challenge, resource, extra: kind?.oauth?.extra ?? {} });
  }

  async function finishSignIn(url) {
    const state = url.searchParams.get('state') ?? '';
    const flow = flows.get(state);
    if (!flow) return { ok: false, why: 'This sign-in link is old or was already used. Start it again from Settings › Connectors.' };
    flows.delete(state);
    const refused = url.searchParams.get('error');
    if (refused) return { ok: false, why: url.searchParams.get('error_description') || (refused === 'access_denied' ? 'You said no, so nothing was connected.' : refused) };
    const code = url.searchParams.get('code');
    if (!code) return { ok: false, why: 'The service sent no code back.' };
    // RFC 9207: an answer that names an issuer must name the one this sign-in went to.
    const iss = url.searchParams.get('iss');
    if ((iss || flow.as.sendsIss) && flow.as.issuer && !sameIssuer(iss, flow.as.issuer)) {
      return { ok: false, why: 'The answer came from a different sign-in server than the one asked, so it was not used.' };
    }
    const connection = (await list()).find((c) => c.id === flow.id);
    if (!connection) return { ok: false, why: 'That connection was removed while you were signing in.' };
    let got;
    try {
      got = await tokenRequest(flow.as, {
        client: flow.client,
        params: { grant_type: 'authorization_code', code, redirect_uri: flow.redirectUri, code_verifier: flow.verifier },
        resource: flow.resource,
        fetch: fetchFn,
      });
    } catch (err) {
      return { ok: false, why: err.message };
    }
    await secrets.patch(connection.id, {
      accessToken: got.accessToken,
      refreshToken: got.refreshToken,
      expiresAt: got.expiresAt,
      as: { issuer: flow.as.issuer ?? null, token: flow.as.token, revoke: flow.as.revoke ?? null },
      resource: flow.resource,
      ...(flow.client && !secrets.get(connection.id)?.clientId && !secrets.get(`client:${connection.kind}`)?.clientId
        ? { clientId: flow.client.clientId, clientSecret: flow.client.clientSecret, authMethod: flow.client.authMethod }
        : {}),
    });
    upstreams.delete(connection.id);
    toolCache.delete(connection.id);
    const account = emailFromIdToken(got.idToken) ?? got.team?.name ?? null;
    await patchOne(connection.id, { needsSignIn: false, error: null });
    if (account && !connection.account) await named(connection, account);
    // Ask who it is and what it offers now, so the list says so.
    const fresh = (await list()).find((c) => c.id === connection.id);
    await whoAndWhat(fresh).catch(() => {});
    return { ok: true, label: connection.label };
  }

  /** The account it signs in as is known: kept, and the name it was left without becomes `Slack · Acme`. */
  async function named(connection, account) {
    const patch = { account };
    if (connection.autoLabel) {
      const kind = kindOf(connection.kind);
      // `Acme · bryan` (a Slack workspace and who) names it by the workspace.
      const short = account.split(' · ')[0];
      patch.label = clean(`${kind?.id === 'custom' ? connection.label : kind?.name ?? connection.kind} · ${short}`, LABEL_MAX);
      patch.name = serverName(patch.label, new Set((await list()).filter((c) => c.id !== connection.id).map((c) => c.name)));
      patch.autoLabel = false;
    }
    return patchOne(connection.id, patch);
  }

  /** After a sign-in or a check: the account's name, when the service can say, and the tool count. */
  async function whoAndWhat(connection) {
    const tools = await toolsOf(connection, { fresh: true });
    if (connection.account) return tools;
    const kind = kindOf(connection.kind);
    let account = null;
    if (kind?.builtIn) account = await upstreamFor(connection).whoami?.().catch(() => null);
    else {
      // The service's own "who am I" tool, where it has one that only reads and needs nothing.
      const tool = tools.find((t) => t.name === kind?.whoami?.tool)
        ?? tools.find((t) => WHOAMI.test(t.name) && readsOnly(t) && !(t.inputSchema?.required ?? []).length);
      if (tool) {
        const result = await upstreamFor(connection).callTool(tool.name, {}).catch(() => null);
        account = accountIn((result?.content ?? []).map((part) => part.text ?? '').join('\n'), result?.structuredContent);
      }
    }
    if (account) await named(connection, clean(account, 80));
    return tools;
  }

  // ------------------------------------------------------------ the owner's routes

  async function add(body, req) {
    const kind = kindOf(body?.kind);
    if (!kind) return { status: 400, error: `no connector "${body?.kind}"` };
    const all = await list();
    // Left unnamed, it is named after its account once it knows which.
    const autoLabel = !clean(body.label, LABEL_MAX);
    let label = clean(body.label, LABEL_MAX) || kind.name;
    let server = kind.server ?? null;
    if (kind.id === 'custom') {
      try {
        const url = new URL(String(body.server ?? '').trim());
        if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
          return { status: 400, error: 'An MCP server address starts with https://' };
        }
        server = url.toString();
        if (autoLabel) label = url.hostname.replace(/^(?:mcp|api)\./, '');
      } catch {
        return { status: 400, error: 'That is not an address. Paste the server’s URL, such as https://mcp.example.com/mcp' };
      }
    }
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    let auth = kind.auth;
    if (auth === 'detect') {
      if (token) auth = 'token';
      else {
        try {
          auth = (await discover(server, { fetch: fetchFn })).needsAuth ? 'oauth' : 'none';
        } catch (err) {
          return { status: 400, error: err.message };
        }
      }
    }
    if (auth === 'token' && !token) return { status: 400, error: `Paste a ${kind.tokenName ?? 'token'} to connect ${kind.name}.` };
    const connection = {
      id: `c${crypto.randomBytes(4).toString('hex')}`,
      kind: kind.id,
      label,
      name: serverName(label, new Set(all.map((c) => c.name))),
      server,
      auth,
      account: clean(body.account, 80) || null,
      policy: POLICIES.has(body.policy) ? body.policy : (kind.policy ?? 'all'),
      on: true,
      added: now(),
      ...(autoLabel ? { autoLabel: true } : {}),
    };
    if (kind.products) {
      const asked = Array.isArray(body.products) ? body.products.filter((p) => kind.products.includes(p)) : [];
      connection.products = asked.length ? asked : [...kind.products];
    }
    await save([...all, connection]);
    // A client the owner made for this one server, where it signs no one up on its own.
    const clientId = clean(body.clientId, 300);
    if (clientId) await secrets.patch(connection.id, { clientId, clientSecret: clean(body.clientSecret, 300) || null, pasted: true });
    if (auth === 'token') {
      await secrets.patch(connection.id, { token });
      try {
        await whoAndWhat(connection);
      } catch (err) {
        await patchOne(connection.id, { error: err instanceof NeedsSignIn ? 'The token was refused.' : err.message });
      }
      return { connection: view((await list()).find((c) => c.id === connection.id)) };
    }
    if (auth === 'none') {
      await whoAndWhat(connection).catch((err) => patchOne(connection.id, { error: err.message }));
      return { connection: view((await list()).find((c) => c.id === connection.id)) };
    }
    try {
      const signIn = await beginSignIn(connection, req);
      return { connection: view(connection), signIn };
    } catch (err) {
      // Nothing signed in: the half-made connection goes.
      await save((await list()).filter((c) => c.id !== connection.id));
      await secrets.remove(connection.id);
      return { status: err.status ?? 502, error: err.message, ...(err.needsClient ? { needsClient: err.needsClient } : {}) };
    }
  }

  async function removeOne(id) {
    const all = await list();
    const connection = all.find((c) => c.id === id);
    if (!connection) return false;
    const secret = secrets.get(id);
    // Tell the service, where it has a way to be told; never wait long on it.
    if (secret?.as?.revoke && (secret.refreshToken || secret.accessToken)) {
      const client = clientFor(connection, secret);
      if (client) {
        const body = new URLSearchParams({ token: secret.refreshToken ?? secret.accessToken, client_id: client.clientId });
        fetchFn(secret.as.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(5_000) }).catch(() => {});
      }
    }
    await save(all.filter((c) => c.id !== id));
    await secrets.remove(id);
    upstreams.delete(id);
    toolCache.delete(id);
    return true;
  }

  const callbackPage = (outcome) => (outcome.ok
    ? page('Connected', `<h1>${escape(outcome.label)} is connected</h1><p>Agents can use it from their next turn. You can close this tab.</p>`,
      "try{new BroadcastChannel('marble-connections').postMessage({type:'connected'})}catch{}setTimeout(()=>{try{window.close()}catch{}},600)")
    : page('Not connected', `<h1>Nothing was connected</h1><p>${escape(outcome.why)}</p>`,
      "try{new BroadcastChannel('marble-connections').postMessage({type:'failed'})}catch{}"));

  /** The owner's routes, behind the gate. Answers false for a route that is not one of these. */
  async function handleOwner(req, res, url) {
    const route = url.pathname;
    if (!route.startsWith('/connections')) return false;
    const method = req.method;

    if (route === '/connections/callback' && method === 'GET') {
      const outcome = await finishSignIn(url);
      send(res, outcome.ok ? 200 : 400, callbackPage(outcome), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
      return true;
    }
    const logo = LOGO_ROUTE.exec(route);
    if (logo && method === 'GET') {
      const name = logoFile(logo[1]);
      if (!name) {
        json(res, 404, { error: 'no such logo' });
        return true;
      }
      const body = await fs.promises.readFile(path.join(LOGO_DIR, name));
      send(res, 200, body, {
        'Content-Type': name.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
        'Cache-Control': 'public, max-age=86400',
        // A mark is a picture: nothing in it runs.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        'X-Content-Type-Options': 'nosniff',
      });
      return true;
    }
    if (method !== 'GET' && !sameOrigin(req)) {
      json(res, 403, { error: 'changes to connections come from this drive’s own pages' });
      return true;
    }

    if (route === '/connections' && method === 'GET') {
      const clients = Object.fromEntries(KINDS.filter((k) => k.oauth?.needsClient).map((k) => [k.id, Boolean(secrets.get(`client:${k.id}`)?.clientId)]));
      json(res, 200, {
        kinds: KINDS.map((k) => ({ ...publicKind(k), hasClient: clients[k.id] ?? null })),
        connections: (await list()).map(view),
        redirect: redirectFor(req),
      });
      return true;
    }
    if (route === '/connections' && method === 'POST') {
      const body = (await readJson(req, 64 * 1024).catch(() => null)) ?? {};
      const out = await add(body, req);
      json(res, out.status ?? 200, out);
      return true;
    }
    const clientRoute = CLIENT_ROUTE.exec(route);
    if (clientRoute) {
      const kind = kindOf(clientRoute[1]);
      if (!kind?.oauth?.needsClient) {
        json(res, 404, { error: 'that service signs in without a client of your own' });
        return true;
      }
      if (method === 'PUT') {
        const body = (await readJson(req, 16 * 1024).catch(() => null)) ?? {};
        const clientId = clean(body.clientId, 300);
        if (!clientId) {
          json(res, 400, { error: 'Paste the client ID' });
          return true;
        }
        await secrets.patch(`client:${kind.id}`, { clientId, clientSecret: clean(body.clientSecret, 300) || null });
        json(res, 200, { ok: true });
        return true;
      }
      if (method === 'DELETE') {
        await secrets.remove(`client:${kind.id}`);
        json(res, 200, { ok: true });
        return true;
      }
    }
    const match = ROUTE.exec(route);
    if (match) {
      const [, id, action] = match;
      const connection = (await list()).find((c) => c.id === id);
      if (!connection) {
        json(res, 404, { error: 'no such connection' });
        return true;
      }
      if (!action && method === 'PATCH') {
        const body = (await readJson(req, 16 * 1024).catch(() => null)) ?? {};
        const patch = {};
        if (body.label !== undefined) {
          patch.label = clean(body.label, LABEL_MAX) || connection.label;
          // The tools follow the name the owner gives it, from the next turn on.
          if (patch.label !== connection.label) {
            patch.name = serverName(patch.label, new Set((await list()).filter((c) => c.id !== id).map((c) => c.name)));
            patch.autoLabel = false;
          }
        }
        if (body.account !== undefined) patch.account = clean(body.account, 80) || null;
        if (body.policy !== undefined) {
          if (!POLICIES.has(body.policy)) {
            json(res, 400, { error: 'policy is all or read' });
            return true;
          }
          patch.policy = body.policy;
        }
        if (body.on !== undefined) patch.on = Boolean(body.on);
        if (body.token !== undefined && connection.auth === 'token') {
          const token = String(body.token ?? '').trim();
          if (token) {
            await secrets.patch(id, { token });
            upstreams.delete(id);
            toolCache.delete(id);
            patch.error = null;
            patch.needsSignIn = false;
          }
        }
        const next = await patchOne(id, patch);
        json(res, 200, { connection: view(next) });
        return true;
      }
      if (!action && method === 'DELETE') {
        await removeOne(id);
        json(res, 200, { ok: true });
        return true;
      }
      if (action === '/sign-in' && method === 'POST') {
        try {
          json(res, 200, { signIn: await beginSignIn(connection, req) });
        } catch (err) {
          json(res, err.status ?? 502, { error: err.message, ...(err.needsClient ? { needsClient: err.needsClient } : {}) });
        }
        return true;
      }
      if (action === '/check' && method === 'POST') {
        try {
          const tools = await whoAndWhat(connection);
          const now2 = (await list()).find((c) => c.id === id);
          json(res, 200, {
            connection: view(now2),
            tools: tools.map((t) => ({ name: t.name, title: t.title ?? t.annotations?.title ?? null, description: String(t.description ?? '').slice(0, 300), reads: readsOnly(t), allowed: allowed(now2, t) })),
          });
        } catch (err) {
          const message = failure(connection, err);
          await patchOne(id, { error: err instanceof NeedsSignIn ? 'Its sign-in ran out. Sign in again.' : err.message });
          json(res, 502, { error: message, connection: view((await list()).find((c) => c.id === id)) });
        }
        return true;
      }
    }
    json(res, 404, { error: 'not found' });
    return true;
  }

  return {
    handleOwner,
    handleMcp,
    /** `/connections/mcp/<id>` or null. */
    mcpRoute: (pathname) => MCP_ROUTE.exec(pathname)?.[1] ?? null,
    forTurn,
    list,
    // For tests and for pages later on (docs/CONNECTORS.md, phase 2).
    toolsOf: async (id) => toolsOf((await list()).find((c) => c.id === id)),
    secrets,
  };
}
