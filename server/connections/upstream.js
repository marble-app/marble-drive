// The drive as an MCP client of one remote server (Streamable HTTP,
// MCP 2025-03-26 and later). One of these per connection, kept while the host
// runs: it opens the server's session once, carries its session id, reads an
// answer whether it comes back as one JSON body or as a stream of events, and
// signs every request with the connection's current token. A 401 asks the
// connection for a fresh token once; a 404 on a session that was open starts
// a new session once. Anything else is the caller's to report.

const PROTOCOL = '2025-06-18';
const CALL_TIMEOUT_MS = 120_000;

export class NeedsSignIn extends Error {
  constructor(message = 'This connection needs to be signed in again') {
    super(message);
    this.code = 'needs_sign_in';
  }
}

/** The JSON-RPC answer with `id` out of an event stream, ignoring everything else on it. */
async function answerFromStream(res, id) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let at;
      while ((at = buffer.search(/\r?\n/)) !== -1) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + (buffer[at] === '\r' ? 2 : 1));
        if (line === '') {
          if (data.length) {
            let message = null;
            try {
              message = JSON.parse(data.join('\n'));
            } catch { /* not ours */ }
            data = [];
            const found = Array.isArray(message) ? message.find((m) => m?.id === id) : message;
            if (found && found.id === id && (found.result !== undefined || found.error !== undefined)) return found;
          }
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        }
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  throw new Error('the server closed the stream without answering');
}

export function createUpstream({ url, token, refresh, headers: extraHeaders = {}, fetch: fetchFn = fetch, clientName = 'Marble Drive' }) {
  let session = null; // { id, version, info, instructions }
  let opening = null;
  let nextId = 1;

  async function post(message, { sessionId = session?.id ?? null, version = session?.version ?? PROTOCOL, timeout = CALL_TIMEOUT_MS } = {}) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': version,
      ...extraHeaders,
    };
    const bearer = await token?.();
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
    return fetchFn(url, { method: 'POST', headers, body: JSON.stringify(message), signal: AbortSignal.timeout(timeout) });
  }

  async function read(res, id) {
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/event-stream')) return answerFromStream(res, id);
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`the server answered ${res.status} with something that is not JSON`);
    }
    return Array.isArray(body) ? body.find((m) => m?.id === id) : body;
  }

  /** One request, signed; a 401 gets one fresh token and one more try. */
  async function signed(message, options) {
    let res = await post(message, options);
    if (res.status === 401 && refresh) {
      await res.body?.cancel?.().catch(() => {});
      const renewed = await refresh().catch((err) => {
        if (err instanceof NeedsSignIn) throw err;
        throw new NeedsSignIn(`Signing in again failed: ${err.message}`);
      });
      if (!renewed) throw new NeedsSignIn();
      res = await post(message, options);
    }
    if (res.status === 401) {
      await res.body?.cancel?.().catch(() => {});
      throw new NeedsSignIn();
    }
    return res;
  }

  async function open() {
    const id = nextId++;
    const res = await signed({
      jsonrpc: '2.0',
      id,
      method: 'initialize',
      params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: clientName, version: '1' } },
    }, { sessionId: null, version: PROTOCOL, timeout: 30_000 });
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      throw new Error(`the server answered ${res.status} when asked to start`);
    }
    const sessionId = res.headers.get('mcp-session-id');
    const answer = await read(res, id);
    if (answer?.error) throw new Error(answer.error.message ?? 'the server refused to start');
    const result = answer?.result ?? {};
    const next = {
      id: sessionId,
      version: typeof result.protocolVersion === 'string' ? result.protocolVersion : PROTOCOL,
      info: result.serverInfo ?? null,
      instructions: typeof result.instructions === 'string' ? result.instructions : null,
      capabilities: result.capabilities ?? {},
    };
    const done = await signed({ jsonrpc: '2.0', method: 'notifications/initialized' }, { sessionId, version: next.version, timeout: 15_000 });
    await done.body?.cancel?.().catch(() => {});
    session = next;
    return next;
  }

  const ready = () => {
    if (session) return Promise.resolve(session);
    opening ??= open().finally(() => { opening = null; });
    return opening;
  };

  /** `method(params)` on the server; answers its `result`, throws its error. */
  async function request(method, params = {}, { timeout = CALL_TIMEOUT_MS } = {}) {
    for (let attempt = 0; ; attempt += 1) {
      const current = await ready();
      const id = nextId++;
      const res = await signed({ jsonrpc: '2.0', id, method, params }, { timeout });
      // The server forgot the session (it restarted, or it expired): once more on a new one.
      if (res.status === 404 && current.id && attempt === 0) {
        await res.body?.cancel?.().catch(() => {});
        session = null;
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let why = '';
        try {
          why = JSON.parse(text)?.error?.message ?? '';
        } catch { /* plain text */ }
        throw new Error(`the server answered ${res.status}${why ? `: ${why}` : ''}`);
      }
      const answer = await read(res, id);
      if (answer?.error) {
        const err = new Error(answer.error.message ?? 'the server refused');
        err.rpc = answer.error;
        throw err;
      }
      return answer?.result ?? {};
    }
  }

  async function listTools() {
    const tools = [];
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const result = await request('tools/list', cursor ? { cursor } : {}, { timeout: 30_000 });
      tools.push(...(Array.isArray(result.tools) ? result.tools : []));
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return tools;
  }

  return {
    request,
    listTools,
    callTool: (name, args, options) => request('tools/call', { name, arguments: args ?? {} }, options),
    info: async () => (await ready()).info,
    instructions: async () => (await ready()).instructions,
    /** Forget the session, so the next request opens a new one. */
    reset: () => { session = null; },
  };
}

/**
 * Several servers that sign in with one token (Google's Gmail, Calendar and
 * Drive), seen as one: their tools listed together, each call sent to the
 * server that listed that tool. A name two of them share keeps the first
 * server's and gets the second's under `<part>_<name>`.
 */
export function createComposite(parts) {
  const route = new Map(); // name a turn sees → { client, name }
  return {
    async listTools() {
      route.clear();
      const out = [];
      const lists = await Promise.all(parts.map(async (part) => ({ part, tools: await part.client.listTools() })));
      for (const { part, tools } of lists) {
        for (const tool of tools) {
          const name = route.has(tool.name) ? `${part.id}_${tool.name}` : tool.name;
          route.set(name, { client: part.client, name: tool.name });
          out.push(name === tool.name ? tool : { ...tool, name });
        }
      }
      return out;
    },
    async callTool(name, args, options) {
      if (!route.size) await this.listTools();
      const found = route.get(name);
      if (!found) throw new Error(`no tool "${name}"`);
      return found.client.callTool(found.name, args, options);
    },
    reset: () => parts.forEach((part) => part.client.reset?.()),
  };
}
