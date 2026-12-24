// Settings › Connectors (server/connections): an account signed in through
// OAuth discovery and registration, a token-pasted one, the agents' proxy
// with its labels and Read only, a token renewed when it runs out, two
// accounts of one service side by side, and a turn handed the servers.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-connections-'));
const WORK = await fsp.mkdtemp(path.join(os.tmpdir(), 'marble-connections-work-'));
const SECRETS = path.join(WORK, 'connections.json');
process.env.MARBLE_DRIVE_ROOT = ROOT;
process.env.MARBLE_APPS = ROOT;
process.env.MARBLE_DRIVE_BACKUP_DIR = '';
process.env.MARBLE_DRIVE_BACKUP_CMD = '';

const { createDrive } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { createFakeProvider } = await import('./fixtures/fake-provider.js');
const { readsOnly, serverName } = await import('../server/connections/index.js');
const { parseAuthenticate } = await import('../server/connections/oauth.js');

const quiet = { log() {}, info() {}, warn() {}, error() {} };

// ------------------------------------------------------------ a service: OAuth + MCP on one server

const service = {
  issued: new Map(), // access token → account
  refreshes: new Map(), // refresh token → account
  registered: [],
  calls: [],
  expire: false,
  sessions: new Set(),
};
let serviceBase = '';
const TOOLS = [
  { name: 'search_pages', description: 'Search pages', annotations: { readOnlyHint: true }, inputSchema: { type: 'object' } },
  { name: 'get_self', description: 'Who am I', inputSchema: { type: 'object' } },
  { name: 'create_page', description: 'Make a page', annotations: { readOnlyHint: false }, inputSchema: { type: 'object' } },
];
let tokenCount = 0;
const issue = (account) => {
  tokenCount += 1;
  const access = `at-${account}-${tokenCount}`;
  const refresh = `rt-${account}-${tokenCount}`;
  service.issued.set(access, account);
  service.refreshes.set(refresh, account);
  return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 3600 };
};

const readBody = (req) => new Promise((resolve) => {
  let data = '';
  req.on('data', (c) => { data += c; });
  req.on('end', () => resolve(data));
});

const serviceServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, serviceBase);
  const body = await readBody(req);
  const send = (status, value, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(typeof value === 'string' ? value : JSON.stringify(value));
  };
  if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
    return send(200, { resource: `${serviceBase}/mcp`, authorization_servers: [`${serviceBase}/auth`], scopes_supported: ['pages'] });
  }
  if (url.pathname === '/.well-known/oauth-authorization-server/auth') {
    return send(200, {
      issuer: `${serviceBase}/auth`,
      authorization_endpoint: `${serviceBase}/auth/authorize`,
      token_endpoint: `${serviceBase}/auth/token`,
      registration_endpoint: `${serviceBase}/auth/register`,
      code_challenge_methods_supported: ['S256'],
    });
  }
  if (url.pathname === '/auth/register' && req.method === 'POST') {
    const asked = JSON.parse(body);
    service.registered.push(asked);
    return send(201, { client_id: `client-${service.registered.length}`, redirect_uris: asked.redirect_uris, token_endpoint_auth_method: 'none' });
  }
  if (url.pathname === '/auth/token' && req.method === 'POST') {
    const form = new URLSearchParams(body);
    if (form.get('resource') !== `${serviceBase}/mcp`) return send(400, { error: 'invalid_target' });
    if (form.get('grant_type') === 'authorization_code') {
      // The code is the account's name, to keep the test short.
      if (!form.get('code_verifier')) return send(400, { error: 'invalid_request' });
      return send(200, issue(form.get('code')));
    }
    if (form.get('grant_type') === 'refresh_token') {
      const account = service.refreshes.get(form.get('refresh_token'));
      if (!account) return send(400, { error: 'invalid_grant' });
      return send(200, issue(account));
    }
    return send(400, { error: 'unsupported_grant_type' });
  }
  if (url.pathname === '/mcp' && req.method === 'POST') {
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    const account = service.issued.get(token);
    if (!account || service.expire) {
      return send(401, { error: 'unauthorized' }, { 'WWW-Authenticate': `Bearer resource_metadata="${serviceBase}/.well-known/oauth-protected-resource/mcp", scope="pages"` });
    }
    const message = JSON.parse(body);
    if (message.method === 'initialize') {
      const sid = `s-${service.sessions.size + 1}`;
      service.sessions.add(sid);
      return send(200, { jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'pages' } } }, { 'Mcp-Session-Id': sid });
    }
    if (!message.id) {
      res.writeHead(202);
      return res.end();
    }
    if (!service.sessions.has(req.headers['mcp-session-id'])) return send(404, { error: 'no session' });
    if (message.method === 'tools/list') {
      // As a stream, to read an answer the way a real server often sends it.
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: {} })}\n\n`);
      res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { tools: TOOLS } })}\n\n`);
      return res.end();
    }
    if (message.method === 'tools/call') {
      service.calls.push({ account, name: message.params.name, args: message.params.arguments });
      const text = message.params.name === 'get_self' ? JSON.stringify({ email: `${account}@example.com` }) : `${message.params.name} as ${account}`;
      return send(200, { jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text }] } });
    }
    return send(200, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'no' } });
  }
  return send(404, { error: 'not found' });
});
await new Promise((resolve) => serviceServer.listen(0, '127.0.0.1', resolve));
serviceBase = `http://127.0.0.1:${serviceServer.address().port}`;

// ------------------------------------------------------------ the drive

const seen = { connections: null };
const fake = createFakeProvider({ scripts: { hold: [{ silent: 20_000 }] } });
const provider = {
  ...fake,
  capability: 'full',
  async prepare({ connections }) {
    seen.connections = connections;
  },
};

const config = loadConfig({
  ...process.env,
  MARBLE_DRIVE_AGENTS: '1',
  MARBLE_DRIVE_AGENT_NAMING: '0',
  MARBLE_DRIVE_AGENT_DRAWING: '0',
  MARBLE_DRIVE_AGENT_PROVIDER: 'fake',
  MARBLE_DRIVE_AGENT_WORKDIR: WORK,
  MARBLE_DRIVE_AGENT_KEYS: path.join(WORK, 'keys.local'),
  MARBLE_DRIVE_CONNECTIONS_FILE: SECRETS,
});
const drive = await createDrive(config, { log: quiet, agentProviders: new Map([['fake', provider]]) });
await drive.createDocument('garden', '<!doctype html><html><head><title>Garden</title></head><body data-marble-id="b"><h1 data-marble-id="h">Garden</h1></body></html>\n');
const port = await new Promise((resolve) => drive.server.listen(0, '127.0.0.1', () => resolve(drive.server.address().port)));
const base = `http://127.0.0.1:${port}`;

const api = async (method, route, body) => {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
};

/** Play the owner saying yes: the service sends the browser back with a code. */
async function approve(signIn, account) {
  const asked = new URL(signIn);
  assert.equal(asked.origin + asked.pathname, `${serviceBase}/auth/authorize`);
  assert.equal(asked.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(asked.searchParams.get('resource'), `${serviceBase}/mcp`);
  const back = new URL(asked.searchParams.get('redirect_uri'));
  back.searchParams.set('code', account);
  back.searchParams.set('state', asked.searchParams.get('state'));
  return api('GET', back.pathname + back.search);
}

const mcp = async (id, token, message) => {
  const res = await fetch(`${base}/connections/mcp/${id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(message),
  });
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
};

test.after(async () => {
  await drive.close?.();
  drive.server.close();
  serviceServer.close();
});

test('names and read-only rules', () => {
  assert.equal(serverName('Slack · Acme'), 'slack_acme');
  assert.equal(serverName('Slack · Acme', new Set(['slack_acme'])), 'slack_acme_2');
  assert.equal(serverName('Marble'), 'marble_2');
  assert.equal(readsOnly({ name: 'create_page', annotations: { readOnlyHint: true } }), true);
  assert.equal(readsOnly({ name: 'list_things', annotations: { readOnlyHint: false } }), false);
  assert.equal(readsOnly({ name: 'search_threads' }), true);
  assert.equal(readsOnly({ name: 'notion-get-self' }), true);
  assert.equal(readsOnly({ name: 'send_message' }), false);
  assert.deepEqual(parseAuthenticate('Bearer realm="x", resource_metadata="https://a/b", scope="p q"'), { realm: 'x', resource_metadata: 'https://a/b', scope: 'p q' });
});

let work;
let home;

test('an OAuth server is discovered, signed up with, and signed in to', async () => {
  const listed = await api('GET', '/connections');
  assert.equal(listed.status, 200);
  assert.ok(listed.body.kinds.some((k) => k.id === 'google' && k.needsClient));
  assert.deepEqual(listed.body.connections, []);

  const added = await api('POST', '/connections', { kind: 'custom', label: 'Pages · Work', server: `${serviceBase}/mcp` });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.ok(added.body.signIn);
  assert.equal(service.registered.length, 1);
  assert.deepEqual(service.registered[0].redirect_uris, [`${base}/connections/callback`]);
  assert.equal(added.body.connection.signedIn, false);

  const back = await approve(added.body.signIn, 'work');
  assert.equal(back.status, 200);
  assert.match(back.body, /Pages · Work is connected/);

  // The same state is good once.
  const again = await approve(added.body.signIn, 'work');
  assert.equal(again.status, 400);

  const now = await api('GET', '/connections');
  work = now.body.connections[0];
  assert.equal(work.signedIn, true);
  assert.equal(work.name, 'pages_work');
  assert.equal(work.tools, 3);

  // Tokens are in the secrets file, mode 600, never in the drive or the answer.
  const secret = JSON.parse(fs.readFileSync(SECRETS, 'utf8'));
  assert.match(secret[work.id].accessToken, /^at-work-/);
  assert.equal(fs.statSync(SECRETS).mode & 0o777, 0o600);
  assert.doesNotMatch(JSON.stringify(now.body), /at-work-|rt-work-/);
  const settings = fs.readFileSync(path.join(ROOT, '.marble', 'agents', 'settings.json'), 'utf8');
  assert.doesNotMatch(settings, /at-work-|rt-work-/);
});

test('a second account of the same service is its own server', async () => {
  const added = await api('POST', '/connections', { kind: 'custom', label: 'Pages · Home', server: `${serviceBase}/mcp` });
  await approve(added.body.signIn, 'home');
  home = (await api('GET', '/connections')).body.connections.find((c) => c.label === 'Pages · Home');
  assert.equal(home.name, 'pages_home');
  assert.equal(home.signedIn, true);
});

test('a running turn gets every signed-in account as a server, and the proxy acts as each', async () => {
  const made = await api('POST', '/agent/conversations', { provider: 'fake' });
  const id = made.body.summary?.id ?? made.body.id;
  const sent = await api('POST', `/agent/conversations/${id}/turns`, { prompt: 'script:hold', context: { target: 'garden' } });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  for (let i = 0; i < 50 && !seen.connections; i += 1) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(seen.connections.map((c) => c.name).sort(), ['pages_home', 'pages_work']);
  const token = seen.connections[0].headers.Authorization.replace('Bearer ', '');
  const urlOf = (name) => seen.connections.find((c) => c.name === name).url;
  assert.equal(urlOf('pages_work'), `${base}/connections/mcp/${work.id}`);

  // No turn, no answer.
  assert.equal((await mcp(work.id, 'nope', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 403);

  const init = await mcp(work.id, token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.body.result.serverInfo.name, 'pages_work');
  assert.match(init.body.result.instructions, /Pages · Work/);
  assert.equal((await mcp(work.id, token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

  const tools = await mcp(work.id, token, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(tools.body.result.tools.length, 3);
  assert.match(tools.body.result.tools[0].description, /^\[Pages · Work \(work@example\.com\)\] /);

  const called = await mcp(work.id, token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_page', arguments: { title: 'x' } } });
  assert.equal(called.body.result.content[0].text, 'create_page as work');
  const other = await mcp(home.id, token, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'create_page', arguments: {} } });
  assert.equal(other.body.result.content[0].text, 'create_page as home');

  // Read only: the writing tool goes from the list, and is refused if called anyway.
  await api('PATCH', `/connections/${work.id}`, { policy: 'read' });
  const fewer = await mcp(work.id, token, { jsonrpc: '2.0', id: 5, method: 'tools/list' });
  assert.deepEqual(fewer.body.result.tools.map((t) => t.name), ['search_pages', 'get_self']);
  const refused = await mcp(work.id, token, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'create_page', arguments: {} } });
  assert.equal(refused.body.result.isError, true);
  assert.match(refused.body.result.content[0].text, /Read only/);
  assert.equal(service.calls.filter((c) => c.account === 'work' && c.name === 'create_page').length, 1);

  // A token the service stops taking is renewed once, and the call goes through.
  const before = JSON.parse(fs.readFileSync(SECRETS, 'utf8'))[work.id].accessToken;
  service.issued.delete(before);
  const renewed = await mcp(work.id, token, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'search_pages', arguments: {} } });
  assert.equal(renewed.body.result.content[0].text, 'search_pages as work');
  assert.notEqual(JSON.parse(fs.readFileSync(SECRETS, 'utf8'))[work.id].accessToken, before);

  // A sign-in that cannot be renewed says so to the agent and on the list.
  const secret = JSON.parse(fs.readFileSync(SECRETS, 'utf8'))[work.id];
  service.issued.delete(secret.accessToken);
  service.refreshes.delete(secret.refreshToken);
  const lapsed = await mcp(work.id, token, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'search_pages', arguments: {} } });
  assert.equal(lapsed.body.result.isError, true);
  assert.match(lapsed.body.result.content[0].text, /sign in again/);
  await new Promise((r) => setTimeout(r, 50));
  const listed = (await api('GET', '/connections')).body.connections.find((c) => c.id === work.id);
  assert.equal(listed.needsSignIn, true);

  // Off: gone from the next turn, refused now.
  await api('PATCH', `/connections/${home.id}`, { on: false });
  assert.equal((await mcp(home.id, token, { jsonrpc: '2.0', id: 9, method: 'tools/list' })).status, 404);

  await api('POST', `/agent/conversations/${id}/cancel`).catch(() => {});
});

test('a server that takes a pasted token', async () => {
  const token = issue('pat').access_token;
  const added = await api('POST', '/connections', { kind: 'custom', label: 'Pages token', server: `${serviceBase}/mcp`, token });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(added.body.connection.signedIn, true);
  assert.equal(added.body.connection.tools, 3);
  assert.equal(added.body.signIn, undefined);
});

test('a service whose client the owner makes asks for it first', async () => {
  const added = await api('POST', '/connections', { kind: 'google', label: 'Google · Work' });
  assert.equal(added.status, 409);
  assert.equal(added.body.needsClient, 'google');
  assert.equal((await api('GET', '/connections')).body.connections.some((c) => c.kind === 'google'), false);

  assert.equal((await api('PUT', '/connections/clients/google', { clientId: 'g-client', clientSecret: 'g-secret' })).status, 200);
  const ok = await api('POST', '/connections', { kind: 'google', label: 'Google · Work', products: ['gmail', 'calendar'] });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const asked = new URL(ok.body.signIn);
  assert.equal(asked.host, 'accounts.google.com');
  assert.equal(asked.searchParams.get('client_id'), 'g-client');
  assert.equal(asked.searchParams.get('access_type'), 'offline');
  assert.match(asked.searchParams.get('scope'), /gmail\.modify/);
  assert.match(asked.searchParams.get('scope'), /calendar\.events/);
  assert.doesNotMatch(asked.searchParams.get('scope'), /drive/);
  // The client's secret is never sent to the page.
  assert.doesNotMatch(JSON.stringify((await api('GET', '/connections')).body), /g-secret/);
});

test('a rename renames its tools', async () => {
  const renamed = await api('PATCH', `/connections/${home.id}`, { label: 'Pages · Family' });
  assert.equal(renamed.body.connection.name, 'pages_family');
  assert.equal((await api('PATCH', `/connections/${home.id}`, { policy: 'everything' })).status, 400);
});

test('changes come only from the drive’s own pages, and removing forgets the tokens', async () => {
  const res = await fetch(`${base}/connections/${home.id}`, { method: 'DELETE', headers: { Origin: 'https://elsewhere.example' } });
  assert.equal(res.status, 403);
  assert.equal((await api('DELETE', `/connections/${home.id}`)).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(SECRETS, 'utf8'))[home.id], undefined);
  assert.equal((await api('GET', '/connections')).body.connections.some((c) => c.id === home.id), false);
});

test('left unnamed, a connection is named after its account', async () => {
  const added = await api('POST', '/connections', { kind: 'custom', label: '', server: `${serviceBase}/mcp` });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  await approve(added.body.signIn, 'ana');
  const found = (await api('GET', '/connections')).body.connections.find((c) => c.id === added.body.connection.id);
  assert.equal(found.label, '127.0.0.1 · ana@example.com');
  assert.equal(found.name, '127_0_0_1_ana_example_com');
  await api('DELETE', `/connections/${found.id}`);
});

test('Slack, as the owner, over its Web API', async () => {
  const { createSlackServer } = await import('../server/connections/builtin/slack.js');
  const asked = [];
  const slackFetch = async (url, init) => {
    const u = new URL(url);
    const method = u.pathname.replace('/api/', '');
    const params = init.method === 'POST' ? new URLSearchParams(init.body) : u.searchParams;
    asked.push({ method, params: Object.fromEntries(params), auth: init.headers.Authorization });
    const answers = {
      'auth.test': { ok: true, team: 'Acme', user: 'bryan' },
      'users.conversations': { ok: true, channels: [{ id: 'C111111', name: 'general' }] },
      'conversations.history': { ok: true, messages: [{ ts: '1764800000.000200', user: 'U222222', text: 'hi <@U222222>' }, { ts: '1764800000.000100', user: 'U222222', text: 'first' }] },
      'users.info': { ok: true, user: { real_name: 'Ana Lee', profile: { display_name: 'ana' } } },
      'chat.postMessage': { ok: true, ts: '1764800001.000100' },
      'chat.getPermalink': { ok: true, permalink: 'https://acme.slack.com/archives/C111111/p1764800001000100' },
      'search.messages': { ok: false, error: 'missing_scope', needed: 'search:read' },
    };
    return new Response(JSON.stringify(answers[method] ?? { ok: false, error: 'unknown_method' }), { headers: { 'Content-Type': 'application/json' } });
  };
  const slack = createSlackServer({ token: async () => 'xoxp-test', fetch: slackFetch });
  assert.equal(await slack.whoami(), 'Acme · bryan');
  const tools = await slack.listTools();
  assert.ok(tools.every((t) => typeof t.annotations.readOnlyHint === 'boolean'));
  assert.deepEqual(tools.filter((t) => readsOnly(t)).map((t) => t.name), ['slack_search', 'slack_list_channels', 'slack_read_channel', 'slack_read_thread', 'slack_find_person']);

  const read = await slack.callTool('slack_read_channel', { channel: '#general' });
  const messages = read.structuredContent.messages;
  assert.deepEqual(messages.map((m) => m.text), ['first', 'hi @ana']);
  assert.equal(messages[0].who, 'ana');

  const sent = await slack.callTool('slack_send_message', { channel: '#general', text: 'hello', thread_ts: '1764800000.000100' });
  assert.equal(sent.structuredContent.sent, true);
  const post = asked.find((a) => a.method === 'chat.postMessage');
  assert.deepEqual(post.params, { channel: 'C111111', text: 'hello', thread_ts: '1764800000.000100' });
  assert.equal(post.auth, 'Bearer xoxp-test');

  await assert.rejects(slack.callTool('slack_search', { query: 'x' }), /missing the scope search:read/);
});

test('each service carries its mark, served from the drive', async () => {
  const { kinds } = (await api('GET', '/connections')).body;
  const slack = kinds.find((k) => k.id === 'slack');
  assert.equal(slack.logo, '/connections/logos/slack.svg');
  assert.equal(kinds.find((k) => k.id === 'granola').logo, '/connections/logos/granola.png');
  // Spotify signs no one up on its own: the owner's app, with its mark.
  const spotify = kinds.find((k) => k.id === 'spotify');
  assert.equal(spotify.logo, '/connections/logos/spotify.svg');
  assert.equal(spotify.needsClient, true);
  assert.equal(spotify.server, 'https://mcp-gateway-external-pilot.spotify.net/mcp');
  assert.equal((await fetch(`${base}${spotify.logo}`)).status, 200);
  assert.equal(kinds.find((k) => k.id === 'custom').logo, null);
  const res = await fetch(`${base}${slack.logo}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await res.text(), /<svg/);
  assert.equal((await fetch(`${base}/connections/logos/slack.png`)).status, 404);
  assert.equal((await fetch(`${base}/connections/logos/..%2Findex.js`)).status, 404);
  // A pasted token's connection says so, so a stale one can take a new token.
  const token = issue('pasted').access_token;
  const added = await api('POST', '/connections', { kind: 'custom', label: 'Pasted', server: `${serviceBase}/mcp`, token });
  assert.equal(added.body.connection.usesToken, true);
  await api('DELETE', `/connections/${added.body.connection.id}`);
});
