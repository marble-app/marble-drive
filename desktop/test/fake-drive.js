// A small stand-in for the drive: pages with titles, an icon and links, a
// redirect from / to the home page, and a record of what was asked.
const http = require('node:http');

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#738698"/></svg>';

function page(name) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${name}</title><link rel="icon" href="/icon.svg"></head>
<body><h1>${name}</h1>
<p><a id="same" href="/a/Garden">Garden here</a> · <a id="blank" href="/a/Notes%2FPlan" target="_blank">Plan in a new tab</a> · <a id="out" href="https://example.com/">outside</a></p>
</body></html>`;
}

async function fakeDrive() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization ?? null });
    if (req.url === '/') return res.writeHead(302, { Location: '/a/Home' }).end();
    if (req.url === '/icon.svg') return res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(ICON);
    if (req.url.startsWith('/a/')) {
      const name = decodeURIComponent(req.url.slice(3)).split('/').pop();
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page(name));
    }
    res.writeHead(404).end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, seen, origin: `http://127.0.0.1:${server.address().port}` };
}

module.exports = { fakeDrive };
