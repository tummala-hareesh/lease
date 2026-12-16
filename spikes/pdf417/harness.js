// B6 spike B browser harness: zxing-wasm (zxing-cpp compiled to WASM) reading the synthetic PDF417 images.
// window.runSpike() -> {initMs, results:[{id, plainMs, sweepMs, plainTexts, sweepTexts, sweepAngle, fields}]}
// Modes: plain = one readBarcodes call (tryHarder+tryRotate+tryDownscale defaults on); sweep = if plain fails,
// retry on canvas copies rotated by +-2..+-20 deg (zxing-cpp's PDF417 detector only tolerates ~2 deg of skew).
import { prepareZXingModule, readBarcodes, ZXING_WASM_VERSION, ZXING_CPP_COMMIT } from '/spikes/node_modules/zxing-wasm/dist/es/reader/index.js';

const ANGLES = []; for (let a = 2; a <= 20; a += 2) ANGLES.push(a, -a);
const OPTS = { formats: ['PDF417'], tryHarder: true, tryRotate: true, tryDownscale: true, maxNumberOfSymbols: 1, characterSet: 'ISO8859_1' };
const latin1 = b => Array.from(b, c => String.fromCharCode(c)).join('');

// Minimal AAMVA parse: header, then "DAQ..." element lines of the first subfile
export function parseAamva(s) {
  const i = s.indexOf('ANSI ');
  if (s[0] !== '@' || i < 0) return null;
  const iin = s.slice(i + 5, i + 11);
  // first subfile designator: type(2) offset(4) length(4), right after IIN(6) version(2) jurisdiction version(2) count(2)
  const type = s.slice(i + 17, i + 19), off = Number(s.slice(i + 19, i + 23)), len = Number(s.slice(i + 23, i + 27));
  const sub = s.slice(off, off + len).startsWith(type) ? s.slice(off + 2, off + len) : '';
  const el = {}; for (const line of sub.split(/[\n\r]/)) if (/^D[A-Z]{2}/.test(line)) el[line.slice(0, 3)] = line.slice(3);
  return { iin, elements: el };
}

function rotated(bmp, deg) {
  const r = deg * Math.PI / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  const w = Math.ceil(bmp.width * c + bmp.height * s), h = Math.ceil(bmp.width * s + bmp.height * c);
  const cv = new OffscreenCanvas(w, h); const g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.translate(w / 2, h / 2); g.rotate(-r); g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  return g.getImageData(0, 0, w, h);
}

window.runSpike = async () => {
  const t0 = performance.now();
  await prepareZXingModule({ overrides: { locateFile: (p, pre) => p.endsWith('.wasm') ? '/spikes/node_modules/zxing-wasm/dist/reader/' + p : pre + p }, fireImmediately: true });
  const initMs = performance.now() - t0;
  const man = await (await fetch('/spikes/pdf417/data/manifest.json')).json();
  const results = [];
  for (const it of man.items) {
    const bmp = await createImageBitmap(await (await fetch('/' + it.image)).blob());
    const base = rotated(bmp, 0);
    const s = performance.now();
    let texts = (await readBarcodes(base, OPTS)).map(r => latin1(r.bytes));
    const plainMs = performance.now() - s; const plainTexts = texts.slice(); let angle = texts.length ? 0 : null;
    if (!texts.length) for (const a of ANGLES) { texts = (await readBarcodes(rotated(bmp, a), OPTS)).map(r => latin1(r.bytes)); if (texts.length) { angle = a; break; } }
    const parsed = texts[0] ? parseAamva(texts[0]) : null;
    results.push({ id: it.id, plainMs, sweepMs: performance.now() - s, plainTexts, sweepTexts: texts, sweepAngle: angle,
      fields: parsed && { iin: parsed.iin, DAQ: parsed.elements.DAQ, DCS: parsed.elements.DCS, DAC: parsed.elements.DAC, DBB: parsed.elements.DBB, DBA: parsed.elements.DBA } });
  }
  return { engine: 'zxing-wasm', version: ZXING_WASM_VERSION, zxingCppCommit: ZXING_CPP_COMMIT, initMs, results };
};
document.getElementById('status').textContent = 'ready';
