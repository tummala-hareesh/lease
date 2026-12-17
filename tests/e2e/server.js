// Serves the repo root as static files, as any static host would (the app has no server side). No dependencies.
//   node tests/e2e/server.js [port]   (default 4173, or $PORT)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = Number(process.argv[2] || process.env.PORT || 4173);
// The same headers Vercel sends (vercel.json), so every browser test runs under the real Content Security Policy (#22).
const HEADERS = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).headers
  .filter((h) => h.source === '/(.*)').flatMap((h) => h.headers.map((x) => [x.key.toLowerCase(), x.value])));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.woff2': 'font/woff2' };

http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400).end(); return; }
  if (rel.endsWith('/')) rel += 'index.html';
  else if (!path.extname(rel) && fs.existsSync(path.join(ROOT, rel + '.html'))) rel += '.html'; // clean URLs, as vercel.json sets
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || /[\\/]\.|node_modules/.test(path.relative(ROOT, file))) { res.writeHead(404).end(); return; }
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { ...HEADERS, 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`LEASE served from ${ROOT} at http://127.0.0.1:${PORT}/`));
