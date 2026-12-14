// Drives spikes/ocr/index.html in headless Chrome, one fresh browser per engine (cache disabled, so network bytes =
// full first-visit download). usage:
//   node spikes/ocr/drive.mjs --engines ppv5,tesseract,paddlejs,ppu [--throttle 4] [--ids p01/passport-photo-tilt,...] [--threads 1]
// Writes spikes/ocr/data/raw/<engine>-x<throttle>.json. Expects spikes/serve.mjs on :8799.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, measureBytes, sleep } from '../cdp.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const engines = arg('engines', 'ppv5,tesseract,paddlejs,ppu').split(',');
const throttle = Number(arg('throttle', 1));
const threads = Number(arg('threads', 1));
const ids = arg('ids') ? arg('ids').split(',') : null;
const base = arg('base', 'http://127.0.0.1:8799');
const outDir = new URL('./data/raw/', import.meta.url).pathname; mkdirSync(outDir, { recursive: true });

for (const engine of engines) {
  const b = await launch();
  await b.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (throttle > 1) await b.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await b.send('Page.navigate', { url: base + '/spikes/ocr/index.html' });
  for (let i = 0; i < 100 && (await b.evaluate(`document.getElementById('status')?.textContent`).catch(() => '')) !== 'ready'; i++) await sleep(200);
  const t0 = Date.now();
  const { out, bytes, byUrl } = await measureBytes(b, () => b.evaluate(`runSpike(${JSON.stringify({ engine, ids, threads })})`));
  const wallS = (Date.now() - t0) / 1000;
  const peakMB = b.peakRendererMB();
  // engine download = everything except the page itself and the test images/manifest
  const engineBytes = Object.entries(byUrl).filter(([u]) => !/\/spikes\/ocr\/(data|index\.html|harness\.js)|\/fixtures\//.test(u)).reduce((s, [, n]) => s + n, 0);
  const rec = { ...out, throttle, wallS, peakRendererMB: peakMB, networkBytesTotal: bytes, engineDownloadBytes: engineBytes,
    downloads: Object.fromEntries(Object.entries(byUrl).filter(([u]) => !/\/fixtures\/|\/spikes\/ocr\/data\//.test(u))), consoleErrors: b.logs.slice(0, 20) };
  writeFileSync(`${outDir}${engine}-x${throttle}${arg("tag", "")}.json`, JSON.stringify(rec, null, 1));
  console.log(`${engine} x${throttle}: ${out.error ? 'ERROR ' + out.error.split('\n')[0] : (out.results?.length + ' docs')} init ${Math.round(out.initMs || 0)} ms, wall ${wallS}s, engine download ${(engineBytes / 1e6).toFixed(1)} MB, peak renderer ${peakMB} MB`);
  await b.close();
}
process.exit(0);
