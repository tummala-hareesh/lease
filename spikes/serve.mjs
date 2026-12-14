// Static server for the B6 spike harnesses: serves the repo root. Sends COOP/COEP (cross-origin isolation, needed
// for multi-threaded WASM) only when SPIKE_COI=1, because COEP would block the CDN scripts tesseract.js/paddle.js use.
// usage: node spikes/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.argv[2] || 8799);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.map': 'application/json' };

createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const f = join(ROOT, p.endsWith('/') ? p + 'index.html' : p);
  if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    if (!(await stat(f)).isFile()) throw new Error('not a file');
    const h = { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' };
    if (process.env.SPIKE_COI === '1') Object.assign(h, { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' });
    res.writeHead(200, h).end(await readFile(f));
  } catch { res.writeHead(404).end('not found'); }
}).listen(PORT, '127.0.0.1', () => console.log(`serving ${ROOT} on http://127.0.0.1:${PORT}`));
