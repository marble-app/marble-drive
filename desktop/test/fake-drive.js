// A small stand-in for the drive: pages with titles, an icon and links, a
// redirect from / to the home page, a folder tree, a runtime script and a
// picture each page names, edits posted to /ops, and a record of what was
// asked. `drive.down = true` answers as a tunnel does for a PC that is off
// (530), and `drive.refuse` names batches it turns down (422).
const http = require('node:http');

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#738698"/></svg>';
const BLOB = 'a'.repeat(64);

const TREE = {
  '': [{ kind: 'folder', path: 'Notes' }, { kind: 'doc', path: 'Home.mrbl', title: 'Home' }, { kind: 'doc', path: 'Garden.mrbl', title: 'Garden' }],
  Notes: [{ kind: 'doc', path: 'Notes/Plan.mrbl', title: 'Plan' }, { kind: 'folder', path: 'Notes/Deep' }],
  'Notes/Deep': [{ kind: 'doc', path: 'Notes/Deep/Idea.mrbl', title: 'Idea' }],
};

function page(name, version) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="marble-version" content="${version}"><title>${name}</title><link rel="icon" href="/icon.svg"></head>
<body data-marble-id="b"><h1 data-marble-id="h">${name}</h1>
<p id="text" data-marble-id="p1">Written on the PC</p>
<p><a id="same" href="/a/Garden">Garden here</a> · <a id="blank" href="/a/Notes%2FPlan" target="_blank">Plan in a new tab</a> · <a id="out" href="https://example.com/">outside</a></p>
<img src="/blob/${BLOB}" alt="">
<script src="/runtime/marble.js?v=1"></script>
</body></html>`;
}

async function fakeDrive() {
  const seen = [];
  const ops = [];
  const drive = { seen, ops, down: false, refuse: new Set(), version: 3 };
  const server = http.createServer(async (req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization ?? null, dest: req.headers['sec-fetch-dest'] ?? null });
    if (drive.down) return res.writeHead(530, { 'Content-Type': 'text/plain' }).end('The origin is not reachable');
    const url = new URL(req.url, 'http://drive');
    // As the drive does (server/sessions.js, fromOwnPage): a change has to
    // come from one of its own pages, or carry a key.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !/^Bearer /.test(req.headers.authorization ?? '')) {
      if (req.headers.origin ? req.headers.origin !== drive.origin : (req.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') {
        return res.writeHead(403, { 'Content-Type': 'application/json' }).end('{"error":"a change has to come from this drive’s own pages"}');
      }
    }
    if (req.url === '/') return res.writeHead(302, { Location: '/a/Home' }).end();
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
    if (url.pathname.startsWith('/a/')) {
      const name = decodeURIComponent(url.pathname.slice(3)).split('/').pop();
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Marble-Version': String(drive.version) }).end(page(name, drive.version));
    }
    res.writeHead(404).end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  drive.server = server;
  drive.origin = `http://127.0.0.1:${server.address().port}`;
  return drive;
}

module.exports = { fakeDrive };
