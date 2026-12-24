// A small stand-in for the drive: pages with titles, an icon and links, a
// redirect from / to the Drive, a day page while `drive.day` names one, a folder tree, a runtime script and a
// picture each page names, edits posted to /ops, and a record of what was
// asked. `drive.down = true` answers as a tunnel does for a PC that is off
// (530), and `drive.refuse` names batches it turns down (422). Its live
// stream, /events, ticks every 200 ms (`drive.streaming` counts those open); the tab's WebSocket, /sync/ws, opens
// and is recorded with the key it came with.
const crypto = require('node:crypto');
const http = require('node:http');

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#738698"/></svg>';
const BLOB = 'a'.repeat(64);

const TREE = {
  '': [{ kind: 'folder', path: 'Notes' }, { kind: 'doc', path: 'Home.mrbl', title: 'Home' }, { kind: 'doc', path: 'Garden.mrbl', title: 'Garden' }],
  Notes: [{ kind: 'doc', path: 'Notes/Plan.mrbl', title: 'Plan' }, { kind: 'folder', path: 'Notes/Deep' }],
  'Notes/Deep': [{ kind: 'doc', path: 'Notes/Deep/Idea.mrbl', title: 'Idea' }],
};

const GATE = `<!doctype html><html><head><meta charset="utf-8"><title>Marble Drive</title></head>
<body><button class="pk">Sign in with a passkey</button><p class="err"></p>
<script>
const say = document.querySelector('.err');
document.querySelector('.pk').addEventListener('click', async () => {
  try {
    await navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), userVerification: 'required', timeout: 60000 } });
    say.textContent = 'signed in';
  } catch (e) {
    say.textContent = e && e.name === 'NotAllowedError' ? 'No passkey was used.' : (e && e.message) || 'Passkey sign-in didn’t work here.';
  }
});
</script></body></html>`;

function page(name, version) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="marble-version" content="${version}"><title>${name}</title><link rel="icon" href="/icon.svg"></head>
<body data-marble-id="b"><h1 data-marble-id="h">${name}</h1>
<p id="text" data-marble-id="p1">Written on the PC</p>
<p><a id="same" href="/a/Garden">Garden here</a> · <a id="blank" href="/a/Notes%2FPlan" target="_blank">Plan in a new tab</a> · <a id="out" href="https://example.com/">outside</a></p>
<img src="/blob/${BLOB}" alt="">
<script src="/runtime/marble.js?v=1"></script>
<script data-home="Drive"></script>
</body></html>`;
}

async function fakeDrive() {
  const seen = [];
  const ops = [];
  const drive = { seen, ops, down: false, refuse: new Set(), version: 3, sockets: [], streaming: 0, chats: new Map(), agentStreams: new Set(), agentTab: null, alive: 0, day: null };
  /** A chat is new or changed: listed, and told to every stream. */
  drive.chat = (summary) => {
    const was = drive.chats.get(summary.id) ?? {};
    const next = { archived: false, running: false, queued: false, asking: false, needsReview: false, ...was, ...summary };
    drive.chats.set(next.id, next);
    for (const res of drive.agentStreams) res.write(`event: summary\ndata: ${JSON.stringify(next)}\n\n`);
    return next;
  };
  /** An ask opened or closed on a chat. */
  drive.ask = (conversation, open = true) => {
    for (const res of drive.agentStreams) res.write(`event: ${open ? 'ask' : 'ask.resolved'}\ndata: ${JSON.stringify({ conversation })}\n\n`);
  };
  const server = http.createServer(async (req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization ?? null, dest: req.headers['sec-fetch-dest'] ?? null });
    if (drive.down) return res.writeHead(530, { 'Content-Type': 'text/plain' }).end('The origin is not reachable');
    const url = new URL(req.url, 'http://drive');
    // The drive's sign-in page, its passkey button as the drive's
    // (server/gate-pages.js): a passkey asked for, and what went wrong said.
    if (url.pathname === '/gate') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(GATE);
    // As the drive does (server/sessions.js, fromOwnPage): a change has to
    // come from one of its own pages, or carry a key.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !/^Bearer /.test(req.headers.authorization ?? '')) {
      if (req.headers.origin ? req.headers.origin !== drive.origin : (req.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') {
        return res.writeHead(403, { 'Content-Type': 'application/json' }).end('{"error":"a change has to come from this drive’s own pages"}');
      }
    }
    // The app trades the one-time code the sign-in brought back for its key:
    // a change like any other, so it passes the check above, as on the drive.
    if (url.pathname === '/gate/app/key' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { code, verifier } = JSON.parse(body || '{}');
      if (!code || !verifier) return res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"no code"}');
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"key":"mdk_test"}');
    }
    // As the drive does (server/app.js): only a page load, one that asks for
    // HTML, is sent on; anything else asking for / is answered as a call.
    if (req.url === '/') {
      if ((req.headers.accept ?? '').includes('text/html')) return res.writeHead(302, { Location: '/a/Drive' }).end();
      return res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"sign in"}');
    }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      let n = 0;
      drive.streaming += 1;
      const tick = setInterval(() => res.write(`id: ${++n}\ndata: tick ${n}\n\n`), 200);
      res.on('close', () => {
        clearInterval(tick);
        drive.streaming -= 1;
      });
      return;
    }
    if (url.pathname === '/drive/day') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ day: drive.day ? { path: drive.day } : null, path: drive.day }));
    if (url.pathname === '/health') return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    if (req.url === '/icon.svg') return res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(ICON);
    if (url.pathname.startsWith('/runtime/')) return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('window.ranRuntime = true;');
    if (url.pathname.startsWith('/blob/')) return res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(ICON);
    if (url.pathname === '/docs' && url.searchParams.get('tree')) {
      const folder = url.searchParams.get('folder') ?? '';
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ kind: 'folder', path: folder, children: TREE[folder] ?? [] }));
    }
    if (url.pathname === '/ops' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const batch = url.searchParams.get('batch');
      ops.push({ batch, app: url.searchParams.get('app'), base: url.searchParams.get('base'), body });
      if (drive.refuse.has(batch)) return res.writeHead(422, { 'Content-Type': 'application/json' }).end('{"error":"no node with data-marble-id \\"gone\\""}');
      drive.version += 1;
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ v: drive.version }));
    }
    // The drive's chats, for the dots on the tabs (lib/agents.js): a list,
    // then every change on a stream. A test changes them with drive.chat().
    if (url.pathname === '/tab/alive' && req.method === 'POST') {
      drive.alive += 1;
      return res.writeHead(204).end();
    }
    if (url.pathname === '/agent/conversations') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([...drive.chats.values()]));
    }
    if (url.pathname === '/agent/events' && url.searchParams.get('all') === '1') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write(': connected\n\n');
      drive.agentStreams.add(res);
      drive.agentTab = url.searchParams.get('tab');
      req.on('close', () => drive.agentStreams.delete(res));
      return undefined;
    }
    if (url.pathname.startsWith('/a/')) {
      const name = decodeURIComponent(url.pathname.slice(3)).split('/').pop();
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Marble-Version': String(drive.version) }).end(page(name, drive.version));
    }
    res.writeHead(404).end('not found');
  });
  server.on('upgrade', (req, socket) => {
    drive.sockets.push({ url: req.url, auth: req.headers.authorization ?? null, origin: req.headers.origin ?? null });
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.on('error', () => socket.destroy());
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  drive.server = server;
  drive.origin = `http://127.0.0.1:${server.address().port}`;
  return drive;
}

module.exports = { fakeDrive };
