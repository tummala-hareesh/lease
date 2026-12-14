// Drives spikes/pdf417/index.html in headless Chrome. usage: node spikes/pdf417/drive.mjs [--throttle 4] [--base URL]
// Writes spikes/pdf417/data/raw/zxing-wasm-x<throttle>.json. Expects spikes/serve.mjs on :8799.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, measureBytes, sleep } from '../cdp.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const throttle = Number(arg('throttle', 1));
const base = arg('base', 'http://127.0.0.1:8799');
const outDir = new URL('./data/raw/', import.meta.url).pathname; mkdirSync(outDir, { recursive: true });

const b = await launch({ port: 9556 });
await b.send('Network.setCacheDisabled', { cacheDisabled: true });
if (throttle > 1) await b.send('Emulation.setCPUThrottlingRate', { rate: throttle });
await b.send('Page.navigate', { url: base + '/spikes/pdf417/index.html' });
for (let i = 0; i < 100 && (await b.evaluate(`document.getElementById('status')?.textContent`).catch(() => '')) !== 'ready'; i++) await sleep(200);
const { out, byUrl } = await measureBytes(b, () => b.evaluate('runSpike()'));
const engineBytes = Object.entries(byUrl).filter(([u]) => /zxing-wasm/.test(u)).reduce((s, [, n]) => s + n, 0);
writeFileSync(`${outDir}zxing-wasm-x${throttle}.json`, JSON.stringify({ ...out, throttle, engineDownloadBytes: engineBytes, peakRendererMB: b.peakRendererMB(), consoleErrors: b.logs.slice(0, 10) }, null, 1));
console.log(`zxing-wasm x${throttle}: ${out.results.length} images, init ${Math.round(out.initMs)} ms, download ${(engineBytes / 1e6).toFixed(2)} MB`);
await b.close();
process.exit(0);
