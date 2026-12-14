// B6 spike A browser harness. Served from the repo root by spikes/serve.mjs; driven by spikes/ocr/drive.mjs.
// window.runSpike({engine, ids}) -> {engine, initMs, results:[{id, ms, lines:[{text,score}]}]}
// Engines: ppv5 (own PP-OCRv5 port on onnxruntime-web, ./ppocr.js), ppu (ppu-paddle-ocr/web, same model files),
//          tesseract (tesseract.js 5, eng+fra, CDN defaults like js/doc-reader.js), paddlejs (@paddlejs-models/ocr@1.2.4, CDN).
import { PPOCR } from './ppocr.js';

const MODELS = '/spikes/ocr/models/';
const V5 = { det: MODELS + 'ch_PP-OCRv5_det_mobile.onnx', rec: MODELS + 'latin_PP-OCRv5_rec_mobile.onnx', dict: MODELS + 'latin_PP-OCRv5_rec_mobile.dict.txt' };
const loadScript = src => new Promise((res, rej) => { const e = document.createElement('script'); e.src = src; e.onload = res; e.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(e); });

async function imageData(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  return { canvas: c, img: g.getImageData(0, 0, c.width, c.height) };
}

const ENGINES = {
  async ppv5(opts) {
    const ort = await import('/spikes/node_modules/onnxruntime-web/dist/ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = '/spikes/node_modules/onnxruntime-web/dist/';
    ort.env.wasm.numThreads = opts.threads ?? 1;
    const o = new PPOCR(ort, V5); await o.init();
    return async ({ img }) => { const r = await o.recognize(img); return { lines: r.lines.map(l => ({ text: l.text, score: l.score })), detMs: r.detMs, recMs: r.recMs }; };
  },
  async ppu(opts) {
    const m = await import('/spikes/.build/ppu.js');
    m.ort.env.wasm.wasmPaths = '/spikes/node_modules/onnxruntime-web/dist/';
    m.ort.env.wasm.numThreads = opts.threads ?? 1;
    const s = new m.PaddleOcrService({
      model: { detection: V5.det, recognition: V5.rec, charactersDictionary: V5.dict },
      session: { executionProviders: ['wasm'] },
    });
    await s.initialize();
    return async ({ canvas }) => { const r = await s.recognize(canvas); return { lines: (r.lines || []).map(l => ({ text: Array.isArray(l) ? l.map(w => w.text).join(' ') : (l.text ?? ''), score: null })), text: r.text }; };
  },
  async tesseract() {
    await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
    const w = await window.Tesseract.createWorker(['eng', 'fra']);
    return async ({ canvas }) => { const { data } = await w.recognize(canvas); return { lines: data.lines.map(l => ({ text: l.text.trim(), score: l.confidence / 100 })), text: data.text }; };
  },
  async paddlejs() {
    await loadScript('https://cdn.jsdelivr.net/npm/@paddlejs-models/ocr@1.2.4/lib/index.js');
    // NB: the UMD bundle registers window.paddlejs.ocr, not window.ocr (which js/doc-reader.js checks for).
    const ocr = window.ocr || window.paddlejs?.ocr;
    if (!ocr || typeof ocr.init !== 'function') throw new Error('paddlejs: no ocr global after load');
    await ocr.init();
    return async ({ canvas }) => {
      const img = new Image(); img.src = canvas.toDataURL(); await img.decode();
      const r = await ocr.recognize(img);
      const t = Array.isArray(r?.text) ? r.text : (typeof r?.text === 'string' ? r.text.split('\n') : []);
      return { lines: t.map(x => ({ text: x, score: null })) };
    };
  },
};

window.runSpike = async ({ engine, ids, threads }) => {
  const man = await (await fetch('/spikes/ocr/data/manifest.json')).json();
  const docs = man.docs.filter(d => !ids || ids.includes(d.id));
  const t0 = performance.now();
  let run;
  try { run = await ENGINES[engine]({ threads }); } catch (e) { return { engine, error: String(e && e.stack || e) }; }
  const initMs = performance.now() - t0;
  const results = [];
  for (const d of docs) {
    const src = await imageData('/' + d.image);
    const s = performance.now();
    try { const r = await run(src); results.push({ id: d.id, ms: performance.now() - s, ...r }); }
    catch (e) { results.push({ id: d.id, ms: performance.now() - s, error: String(e), lines: [] }); }
  }
  return { engine, threads: threads ?? 1, crossOriginIsolated: self.crossOriginIsolated, initMs, results };
};
document.getElementById('status').textContent = 'ready';
