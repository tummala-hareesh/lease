/* LEASE pipeline, B6d: the PDF417 barcode on the back of a licence, read in the browser (research 08 spike B). Mirror of
   selfhost/lease_pipeline/barcode.py: zxing-wasm 3.1.9 (zxing-cpp compiled to WebAssembly, MIT/Apache-2.0) from
   jsDelivr, loaded on the first licence photo (about 1 MB). Nothing leaves the device.

     LEASE_PIPELINE.barcode.read(bytes, docId, {status}) -> Promise<{engine, format, text, angle} | null>
                                                            (null: no barcode, or the decoder could not load)
   The image is tried as it is, then rotated by +-2..+-20 degrees in 2-degree steps (ANGLES, = Python): the PDF417
   detector tolerates only about 2 degrees of skew, and the sweep is what reads a tilted phone photo (spike: 10/10
   tilted photos with it, 0/10 without; no misreads). The payload is read as ISO 8859-1, as AAMVA writes it.
   Browser: classic script; exposes LEASE_PIPELINE.barcode. Node: module.exports (the pure parts). */
(function (root, factory) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const mod = factory(root);
  if (isNode) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).barcode = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const ZXING_VERSION = '3.1.9';
  const ENGINE = 'barcode/zxing-wasm@' + ZXING_VERSION;
  const BASE = `https://cdn.jsdelivr.net/npm/zxing-wasm@${ZXING_VERSION}/dist/`;
  const MODULE_URL = BASE + 'es/reader/index.js';
  const ANGLES = [];
  for (let a = 2; a <= 20; a += 2) ANGLES.push(a, -a);
  const OPTIONS = { formats: ['PDF417'], tryHarder: true, tryRotate: true, tryDownscale: true, maxNumberOfSymbols: 1,
    characterSet: 'ISO8859_1' };
  const latin1 = (bytes) => Array.from(bytes, (c) => String.fromCharCode(c)).join('');

  let zx = null; // the loaded module (one per session)
  let failed = false;
  let queue = Promise.resolve();

  async function load(status) {
    if (zx || failed) return zx;
    try {
      if (status) status('Loading the barcode reader...');
      const m = await import(MODULE_URL);
      await m.prepareZXingModule({ overrides: { locateFile: (p, pre) => (p.endsWith('.wasm') ? BASE + 'reader/' + p : pre + p) },
        fireImmediately: true });
      zx = m;
    } catch (e) {
      failed = true;
      console.warn('LEASE: the barcode reader could not load:', e && e.message);
    }
    return zx;
  }

  // The image rotated by deg degrees counter-clockwise (as PIL's Image.rotate), on white, canvas grown to fit.
  function rotated(bmp, deg) {
    const r = (deg * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
    const w = Math.ceil(bmp.width * c + bmp.height * s), h = Math.ceil(bmp.width * s + bmp.height * c);
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h)
      : Object.assign(root.document.createElement('canvas'), { width: w, height: h });
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2);
    g.rotate(-r);
    g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    return g.getImageData(0, 0, w, h);
  }

  async function decode(bytes, status) {
    const m = await load(status);
    if (!m) return null;
    let bmp;
    try {
      bmp = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
    } catch (e) {
      return null; // not an image the browser can open
    }
    if (status) status('Reading the barcode...');
    for (const a of [0, ...ANGLES]) {
      const hits = await m.readBarcodes(rotated(bmp, a), OPTIONS);
      const hit = hits.find((x) => x.isValid && x.bytes && x.bytes.length);
      if (hit) return { engine: ENGINE, format: 'PDF417', text: latin1(hit.bytes), angle: a };
    }
    return null;
  }

  // One photo at a time; null on any failure (stage 2 then reads the photo's OCR'd text only).
  function read(bytes, docId, opts) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const status = opts && opts.status;
    const job = queue.then(() => decode(u8, status)).catch((e) => {
      console.warn('LEASE: could not read the barcode of', docId, e && e.message);
      return null;
    });
    queue = job;
    return job;
  }

  return { ENGINE, ZXING_VERSION, MODULE_URL, ANGLES, OPTIONS, read, _internal: { latin1, rotated } };
});
