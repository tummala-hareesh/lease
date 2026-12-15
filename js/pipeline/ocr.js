/* LEASE pipeline, B6b: OCR in the browser (research 08; ADR-003 a). A photo -> the shared text layer (ocr-layer.js), so
   stage 2 reads it like a PDF. Nothing leaves the device: the models are served by this site, the runtime by jsDelivr.

     LEASE_PIPELINE.ocr.read(bytes, docId, {status}) -> Promise<text layer | null>   (null: no engine worked; stage 2
                                                                                     then abstains, as before B6b)
   Engines, in order (the first that works is kept for the session):
     1. PP-OCRv5 mobile (det + latin rec, angle classifier off) on onnxruntime-web 1.31.1, our own runner below, written
        to mirror RapidOCR 3.10.1 step for step (spike 08: CER 0.19 on photos, Python parity 0.96). The same model files
        as the self-host (selfhost/lease_pipeline/ocr.py MODELS), sha256-checked here. Loaded on the first photo:
        about 28 MB, then in the HTTP cache. 4 wasm threads when the page is cross-origin isolated, else 1.
     2. tesseract.js 5.1.1 (eng + fra) when WebAssembly or memory fails: lines with tight boxes (unclip 0).
   The engine's name goes in the layer's `extractor` and so first in every Field read from it
   ("ocr/ppocr-web@0.1.0+pdf_text/passport@0.1.0"), so the evidence file says how a value was read.
   Browser: classic script after ocr-layer.js; exposes LEASE_PIPELINE.ocr. Node: module.exports (the pure parts). */
(function (root, factory) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const OL = isNode ? require('./ocr-layer.js') : root.LEASE_PIPELINE.ocrLayer;
  const mod = factory(OL, root);
  if (isNode) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).ocr = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (OL, root) {
  'use strict';
  const RUNNER = '0.1.0';
  const ENGINE = 'ocr/ppocr-web@' + RUNNER;
  const TESSERACT_ENGINE = 'ocr/tesseract.js@5.1.1';
  const ORT_VERSION = '1.31.1';
  const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
  const ORT_URL = ORT_BASE + 'ort.wasm.min.mjs';
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const MODEL_BASE = 'models/ocr/';
  // = selfhost/lease_pipeline/ocr.py MODELS (+ the rec model's character list, from its ONNX metadata)
  const MODELS = {
    det: { file: 'ch_PP-OCRv5_det_mobile.onnx', sha256: '4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae' },
    rec: { file: 'latin_PP-OCRv5_rec_mobile.onnx', sha256: 'b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a' },
    dict: { file: 'latin_PP-OCRv5_rec_mobile.dict.txt', sha256: '3c0a8a79b612653c25f765271714f71281e4e955962c153e272b7b8c1d2b13ff' },
  };
  // RapidOCR 3.10.1 config.yaml: det limit_side_len 736 (min), mean/std 0.5, thresh 0.3, box_thresh 0.5, unclip 1.6,
  // 2x2 dilation, score "fast"; rec 3x48x320, batch 6; text_score 0.5; Global max_side_len 2000.
  const CFG = { maxSide: 2000, limitSide: 736, thresh: 0.3, boxThresh: 0.5, unclip: OL.UNCLIP, maxCandidates: 1000,
    recH: 48, recW: 320, recBatch: 6, textScore: 0.5 };

  /* ---------------- image helpers (cv2 stand-ins; no OpenCV) ---------------- */
  const r32 = (v) => Math.max(32, Math.round(Math.trunc(v) / 32) * 32);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // Bilinear resize of RGBA {width, height, data} (cv2.resize INTER_LINEAR, half-pixel centres)
  function resize(img, nw, nh) {
    const { width: w, height: h, data } = img; const out = new Uint8ClampedArray(nw * nh * 4);
    const sx = w / nw, sy = h / nh;
    for (let y = 0; y < nh; y++) {
      let fy = (y + 0.5) * sy - 0.5; if (fy < 0) fy = 0;
      const y0 = Math.min(h - 1, Math.floor(fy)), y1 = Math.min(h - 1, y0 + 1), wy = fy - y0;
      for (let x = 0; x < nw; x++) {
        let fx = (x + 0.5) * sx - 0.5; if (fx < 0) fx = 0;
        const x0 = Math.min(w - 1, Math.floor(fx)), x1 = Math.min(w - 1, x0 + 1), wx = fx - x0;
        const o = (y * nw + x) * 4, a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
        for (let k = 0; k < 3; k++) out[o + k] = (data[a + k] * (1 - wx) + data[b + k] * wx) * (1 - wy) + (data[c + k] * (1 - wx) + data[e + k] * wx) * wy;
        out[o + 3] = 255;
      }
    }
    return { width: nw, height: nh, data: out };
  }

  // 8-connected components of a binary map: the boundary pixels of each (enough for the convex hull)
  function components(bin, w, h) {
    const lab = new Int32Array(w * h), comps = [], stack = [];
    for (let s = 0; s < w * h; s++) {
      if (!bin[s] || lab[s]) continue;
      const id = comps.length + 1, pts = []; lab[s] = id; stack.push(s);
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i / w) | 0;
        let edge = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) { edge = true; continue; }
          const j = ny * w + nx;
          if (!bin[j]) { edge = true; continue; }
          if (!lab[j]) { lab[j] = id; stack.push(j); }
        }
        if (edge) pts.push([x, y]);
      }
      comps.push(pts);
    }
    return comps;
  }

  function convexHull(pts) {
    if (pts.length < 3) return pts.slice();
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }

  // minAreaRect by rotating calipers -> [box ordered as RapidOCR get_mini_boxes, short side]
  function miniBox(hull) {
    let best = null;
    const n = hull.length;
    if (n === 1) best = { ux: 1, uy: 0, minU: hull[0][0], maxU: hull[0][0], minV: hull[0][1], maxV: hull[0][1] };
    for (let i = 0; i < n; i++) {
      const p = hull[i], q = hull[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (!len) continue;
      const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const [x, y] of hull) {
        const u = x * ux + y * uy, v = -x * uy + y * ux;
        minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
      }
      const area = (maxU - minU) * (maxV - minV);
      if (!best || best.area == null || area < best.area) best = { area, ux, uy, minU, maxU, minV, maxV };
    }
    if (!best) return [[[0, 0], [0, 0], [0, 0], [0, 0]], 0];
    const { ux, uy, minU, maxU, minV, maxV } = best;
    const pt = (u, v) => [u * ux - v * uy, u * uy + v * ux];
    const pts = [pt(minU, minV), pt(maxU, minV), pt(maxU, maxV), pt(minU, maxV)].sort((a, b) => a[0] - b[0]);
    const [i1, i4] = pts[1][1] > pts[0][1] ? [0, 1] : [1, 0];
    const [i2, i3] = pts[3][1] > pts[2][1] ? [2, 3] : [3, 2];
    return [[pts[i1], pts[i2], pts[i3], pts[i4]], Math.min(maxU - minU, maxV - minV)];
  }

  function inQuad(x, y, q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
      if (Math.abs(c) < 1e-9) continue;
      const s = c > 0 ? 1 : -1;
      if (!sign) sign = s; else if (s !== sign) return false;
    }
    return true;
  }
  function boxScoreFast(pred, w, h, box) {
    const xs = box.map((p) => p[0]), ys = box.map((p) => p[1]);
    const x0 = clamp(Math.floor(Math.min(...xs)), 0, w - 1), x1 = clamp(Math.ceil(Math.max(...xs)), 0, w - 1);
    const y0 = clamp(Math.floor(Math.min(...ys)), 0, h - 1), y1 = clamp(Math.ceil(Math.max(...ys)), 0, h - 1);
    let s = 0, c = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inQuad(x, y, box)) { s += pred[y * w + x]; c++; }
    return c ? s / c : 0;
  }
  // pyclipper offset of a rectangle by d = area * ratio / perimeter: the min-area rect grows by d on every side
  function unclipRect(box, ratio) {
    const w = Math.hypot(box[1][0] - box[0][0], box[1][1] - box[0][1]), h = Math.hypot(box[3][0] - box[0][0], box[3][1] - box[0][1]);
    const d = (w * h * ratio) / (2 * (w + h));
    const cx = box.reduce((s, p) => s + p[0], 0) / 4, cy = box.reduce((s, p) => s + p[1], 0) / 4;
    const ux = w ? (box[1][0] - box[0][0]) / w : 1, uy = w ? (box[1][1] - box[0][1]) / w : 0;
    const hw = w / 2 + d, hh = h / 2 + d;
    return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [cx + u * ux - v * uy, cy + u * uy + v * ux]);
  }
  function orderClockwise(pts) {
    const s = pts.slice().sort((a, b) => a[0] - b[0]);
    const left = s.slice(0, 2).sort((a, b) => a[1] - b[1]), right = s.slice(2).sort((a, b) => a[1] - b[1]);
    return [left[0], right[0], right[1], left[1]];
  }
  // get_rotate_crop_image: the box warped to an axis-aligned crop; turned 90 degrees when tall
  function cropRotated(img, b) {
    const W = Math.trunc(Math.max(Math.hypot(b[0][0] - b[1][0], b[0][1] - b[1][1]), Math.hypot(b[2][0] - b[3][0], b[2][1] - b[3][1])));
    const H = Math.trunc(Math.max(Math.hypot(b[0][0] - b[3][0], b[0][1] - b[3][1]), Math.hypot(b[1][0] - b[2][0], b[1][1] - b[2][1])));
    const ww = Math.max(1, W), hh = Math.max(1, H);
    const out = new Uint8ClampedArray(ww * hh * 4); const { width: iw, height: ih, data } = img;
    const ex = [(b[1][0] - b[0][0]) / ww, (b[1][1] - b[0][1]) / ww], ey = [(b[3][0] - b[0][0]) / hh, (b[3][1] - b[0][1]) / hh];
    for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
      const sx = clamp(b[0][0] + ex[0] * x + ey[0] * y, 0, iw - 1), sy = clamp(b[0][1] + ex[1] * x + ey[1] * y, 0, ih - 1);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(iw - 1, x0 + 1), y1 = Math.min(ih - 1, y0 + 1), wx = sx - x0, wy = sy - y0;
      const o = (y * ww + x) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = (data[(y0 * iw + x0) * 4 + k] * (1 - wx) + data[(y0 * iw + x1) * 4 + k] * wx) * (1 - wy) + (data[(y1 * iw + x0) * 4 + k] * (1 - wx) + data[(y1 * iw + x1) * 4 + k] * wx) * wy;
      out[o + 3] = 255;
    }
    let crop = { width: ww, height: hh, data: out };
    if (hh / ww >= 1.5) crop = rot90(crop);
    return crop;
  }
  function rot90(img) { // np.rot90: counter-clockwise
    const { width: w, height: h, data } = img; const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), ((w - 1 - x) * h + y) * 4);
    return { width: h, height: w, data: out };
  }

  /* ---------------- the PP-OCR runner ---------------- */
  class PPOCR {
    constructor(ort, sessions, chars) { this.ort = ort; this.det = sessions.det; this.rec = sessions.rec; this.chars = chars; }

    // img: {width, height, data: RGBA} -> {width, height, lines: [{text, score, box}]} in the image's pixels
    async recognize(img) {
      let src = img;
      const mx = Math.max(img.width, img.height);
      if (mx > CFG.maxSide) { const r = CFG.maxSide / mx; src = resize(img, r32(img.width * r), r32(img.height * r)); }
      const ratioW = img.width / src.width, ratioH = img.height / src.height;
      const boxes = await this.detect(src);
      const recs = await this.recognizeCrops(boxes.map((b) => cropRotated(src, b)));
      const lines = [];
      boxes.forEach((b, i) => {
        if (recs[i].score >= CFG.textScore && recs[i].text.length) {
          lines.push({ text: recs[i].text, score: recs[i].score, box: b.map(([x, y]) => [x * ratioW, y * ratioH]) });
        }
      });
      return { width: img.width, height: img.height, lines };
    }

    async detect(img) {
      const { width: w, height: h } = img;
      const mn = Math.min(w, h), ratio = mn < CFG.limitSide ? CFG.limitSide / mn : 1;
      const rw = r32(w * ratio), rh = r32(h * ratio), n = rw * rh;
      const r = resize(img, rw, rh), t = new Float32Array(3 * n);
      for (let i = 0; i < n; i++) { // BGR, (x / 255 - 0.5) / 0.5
        t[i] = r.data[i * 4 + 2] / 127.5 - 1; t[n + i] = r.data[i * 4 + 1] / 127.5 - 1; t[2 * n + i] = r.data[i * 4] / 127.5 - 1;
      }
      const out = (await this.det.run({ [this.det.inputNames[0]]: new this.ort.Tensor('float32', t, [1, 3, rh, rw]) }))[this.det.outputNames[0]];
      const pred = out.data, bin = new Uint8Array(n), dil = new Uint8Array(n);
      for (let i = 0; i < n; i++) bin[i] = pred[i] > CFG.thresh ? 1 : 0;
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { // 2x2 dilation, anchor (1, 1)
        const i = y * rw + x;
        dil[i] = bin[i] | (x > 0 ? bin[i - 1] : 0) | (y > 0 ? bin[i - rw] : 0) | (x > 0 && y > 0 ? bin[i - rw - 1] : 0);
      }
      const boxes = [];
      for (const pts of components(dil, rw, rh).slice(0, CFG.maxCandidates)) {
        let [box, sside] = miniBox(convexHull(pts));
        if (sside < 3 || boxScoreFast(pred, rw, rh, box) < CFG.boxThresh) continue;
        [box, sside] = miniBox(unclipRect(box, CFG.unclip));
        if (sside < 5) continue;
        box = box.map(([x, y]) => [clamp(Math.round(x / rw * w), 0, w), clamp(Math.round(y / rh * h), 0, h)]);
        box = orderClockwise(box).map(([x, y]) => [Math.trunc(clamp(x, 0, w - 1)), Math.trunc(clamp(y, 0, h - 1))]);
        const bw = Math.hypot(box[0][0] - box[1][0], box[0][1] - box[1][1]) | 0, bh = Math.hypot(box[0][0] - box[3][0], box[0][1] - box[3][1]) | 0;
        if (bw <= 3 || bh <= 3) continue;
        boxes.push(box);
      }
      // sorted_boxes: by top-left y; the same row when dy < 10; then by x
      boxes.sort((a, b) => a[0][1] - b[0][1]);
      let row = 0;
      const ids = boxes.map((b, i) => (i && b[0][1] - boxes[i - 1][0][1] >= 10 ? ++row : row));
      return boxes.map((b, i) => [b, ids[i]]).sort((a, b) => a[1] - b[1] || a[0][0][0] - b[0][0][0]).map((x) => x[0]);
    }

    async recognizeCrops(crops) {
      const res = new Array(crops.length);
      const order = crops.map((c, i) => [c.width / c.height, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      for (let b = 0; b < order.length; b += CFG.recBatch) {
        const idx = order.slice(b, b + CFG.recBatch);
        let maxWH = CFG.recW / CFG.recH;
        for (const i of idx) maxWH = Math.max(maxWH, crops[i].width / crops[i].height);
        const W = Math.trunc(CFG.recH * maxWH), H = CFG.recH, plane = W * H;
        const t = new Float32Array(idx.length * 3 * plane); // zero padding = 0 after normalisation, like RapidOCR
        idx.forEach((ci, k) => {
          const c = crops[ci], rw = Math.min(W, Math.ceil(H * c.width / c.height)), r = resize(c, rw, H), off = k * 3 * plane;
          for (let y = 0; y < H; y++) for (let x = 0; x < rw; x++) {
            const p = (y * rw + x) * 4, q = y * W + x;
            t[off + q] = r.data[p + 2] / 127.5 - 1; t[off + plane + q] = r.data[p + 1] / 127.5 - 1; t[off + 2 * plane + q] = r.data[p] / 127.5 - 1;
          }
        });
        const out = (await this.rec.run({ [this.rec.inputNames[0]]: new this.ort.Tensor('float32', t, [idx.length, 3, H, W]) }))[this.rec.outputNames[0]];
        const [, T, C] = out.dims, d = out.data;
        idx.forEach((ci, k) => { // CTC greedy decode
          let prev = -1, text = '', sum = 0, cnt = 0;
          for (let s = 0; s < T; s++) {
            let best = 0, bv = -Infinity; const base = (k * T + s) * C;
            for (let c = 0; c < C; c++) if (d[base + c] > bv) { bv = d[base + c]; best = c; }
            if (best !== prev && best !== 0) { text += this.chars[best] || ''; sum += bv; cnt++; }
            prev = best;
          }
          res[ci] = { text, score: cnt ? sum / cnt : 0 };
        });
      }
      return res;
    }
  }

  /* ---------------- loading (browser only) ---------------- */
  async function sha256hex(buf) {
    const h = await root.crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function fetchChecked(m) {
    const r = await fetch(MODEL_BASE + m.file);
    if (!r.ok) throw new Error('OCR model ' + m.file + ': HTTP ' + r.status);
    const buf = await r.arrayBuffer();
    if (await sha256hex(buf) !== m.sha256) throw new Error('OCR model ' + m.file + ': sha256 mismatch');
    return buf;
  }
  async function loadPpocr(status) {
    status('Loading the photo reader (first time: about 28 MB)...');
    const ort = await import(ORT_URL);
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.numThreads = root.crossOriginIsolated ? Math.min(4, (root.navigator && root.navigator.hardwareConcurrency) || 1) : 1;
    const [det, rec, dict] = await Promise.all([fetchChecked(MODELS.det), fetchChecked(MODELS.rec), fetchChecked(MODELS.dict)]);
    const so = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    const sessions = { det: await ort.InferenceSession.create(det, so), rec: await ort.InferenceSession.create(rec, so) };
    const chars = new TextDecoder().decode(dict).split('\n');
    if (chars[chars.length - 1] === '') chars.pop();
    const runner = new PPOCR(ort, sessions, ['blank', ...chars, ' ']);
    return { name: ENGINE, unclip: CFG.unclip, lines: (img) => runner.recognize(img.imageData) };
  }
  function loadScript(src) {
    return new Promise((res, rej) => {
      const e = root.document.createElement('script'); e.src = src; e.onload = res; e.onerror = () => rej(new Error('load ' + src));
      root.document.head.appendChild(e);
    });
  }
  async function loadTesseract(status) {
    status('Loading the fallback photo reader...');
    if (!root.Tesseract) await loadScript(TESSERACT_URL);
    const worker = await root.Tesseract.createWorker(['eng', 'fra']);
    return { name: TESSERACT_ENGINE, unclip: 0, lines: async (img) => {
      const { data } = await worker.recognize(img.canvas);
      const lines = (data.lines || []).map((l) => {
        const b = l.bbox; return { text: String(l.text || '').trim(), score: (l.confidence || 0) / 100,
          box: [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]] };
      }).filter((l) => l.text && l.score >= 0.5);
      return { width: img.canvas.width, height: img.canvas.height, lines };
    } };
  }

  async function decode(bytes) {
    const bmp = await root.createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
    const canvas = root.document.createElement('canvas'); canvas.width = bmp.width; canvas.height = bmp.height;
    const g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return { canvas, imageData: g.getImageData(0, 0, canvas.width, canvas.height) };
  }

  let engineP = null, queue = Promise.resolve();
  const LOADERS = [loadPpocr, loadTesseract];
  async function engine(status) {
    if (!engineP) {
      engineP = (async () => {
        for (const load of LOADERS) {
          try { return await load(status); } catch (e) { console.warn('LEASE OCR: engine not available:', e && e.message); }
        }
        return null;
      })();
    }
    return engineP;
  }

  // One photo at a time (memory: about 620 MB peak per photo on PP-OCR, research 08).
  function read(bytes, docId, opts) {
    const status = (opts && opts.status) || (() => {});
    const job = queue.then(async () => {
      const eng = await engine(status);
      if (!eng) return null;
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      status('Reading the photo...');
      const out = await eng.lines(await decode(u8));
      const layer = OL.layerFromLines(docId, await sha256hex(u8), out.width, out.height, out.lines, eng.name, { unclip: eng.unclip });
      // the engine's mean line confidence (0-100), for the legacy reader's "engine %" badge; not part of the text layer
      layer.ocrScore = out.lines.length ? Math.round(100 * out.lines.reduce((t, l) => t + l.score, 0) / out.lines.length) : null;
      return layer;
    });
    queue = job.catch(() => null);
    return job.catch((e) => { console.warn('LEASE OCR: the photo could not be read:', e && e.message); return null; });
  }

  return { RUNNER, ENGINE, TESSERACT_ENGINE, ORT_VERSION, MODELS, CFG, PPOCR, read,
    _internal: { resize, components, convexHull, miniBox, unclipRect, orderClockwise, cropRotated, rot90 } };
});
