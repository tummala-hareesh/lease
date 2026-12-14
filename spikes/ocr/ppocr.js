// B6 spike A: minimal PP-OCR (det + rec) on onnxruntime-web, written to mirror RapidOCR 3.x step for step
// (same ONNX files, same pre/post-processing constants) so browser and Python outputs can be compared.
// No OpenCV: connected components + convex hull + rotating calipers replace findContours/minAreaRect,
// and a bilinear affine warp replaces warpPerspective (the det boxes are rectangles, so affine is exact).
// Spike code, not production. Input: an ImageData (RGBA). Model order fed to the network is BGR, like cv2.
// RapidOCR constants (rapidocr/config.yaml): det limit_side_len 736 limit_type min, mean/std 0.5,
// thresh 0.3, box_thresh 0.5, unclip 1.6, dilation 2x2, score fast; rec 3x48x320, batch 6; text_score 0.5;
// Global max_side_len 2000 / min_side_len 30. No angle classifier (use_cls off on both sides for the spike).

export const CFG = {
  maxSide: 2000, minSide: 30, limitSide: 736, thresh: 0.3, boxThresh: 0.5, unclip: 1.6,
  maxCandidates: 1000, recH: 48, recW: 320, recBatch: 6, textScore: 0.5,
};

export class PPOCR {
  constructor(ort, { det, rec, dict, sessionOptions = {} }) { this.ort = ort; this.urls = { det, rec, dict }; this.so = sessionOptions; }
  async init() {
    const { ort } = this; const so = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', ...this.so };
    const [d, r, dict] = await Promise.all([
      fetch(this.urls.det).then(x => x.arrayBuffer()), fetch(this.urls.rec).then(x => x.arrayBuffer()),
      fetch(this.urls.dict).then(x => x.text())]);
    this.det = await ort.InferenceSession.create(d, so);
    this.rec = await ort.InferenceSession.create(r, so);
    const chars = dict.split('\n'); if (chars[chars.length - 1] === '') chars.pop();
    this.chars = ['blank', ...chars, ' '];
  }

  async recognize(img) { // img: {width,height,data:RGBA}
    const t0 = performance.now();
    let src = img;
    // Global preprocess: reduce_max_side / increase_min_side (rounded to /32), like RapidOCR
    const mx = Math.max(img.width, img.height);
    if (mx > CFG.maxSide) { const r = CFG.maxSide / mx; src = resize(img, r32(img.width * r), r32(img.height * r)); }
    const ratioW = img.width / src.width, ratioH = img.height / src.height;
    const boxes = await this.detect(src);
    const t1 = performance.now();
    const crops = boxes.map(b => cropRotated(src, b));
    const recs = await this.recognizeCrops(crops);
    const lines = [];
    boxes.forEach((b, i) => {
      if (recs[i].score >= CFG.textScore && recs[i].text.length) lines.push({ text: recs[i].text, score: recs[i].score, box: b.map(([x, y]) => [x * ratioW, y * ratioH]) });
    });
    return { lines, detMs: t1 - t0, recMs: performance.now() - t1 };
  }

  async detect(img) {
    const { width: w, height: h } = img;
    let ratio = 1; const mn = Math.min(w, h);
    if (mn < CFG.limitSide) ratio = CFG.limitSide / mn;
    const rw = Math.max(32, Math.round(Math.trunc(w * ratio) / 32) * 32), rh = Math.max(32, Math.round(Math.trunc(h * ratio) / 32) * 32);
    const r = resize(img, rw, rh);
    const t = new Float32Array(3 * rw * rh), n = rw * rh;
    for (let i = 0; i < n; i++) { // BGR, (x/255 - 0.5)/0.5
      t[i] = r.data[i * 4 + 2] / 127.5 - 1; t[n + i] = r.data[i * 4 + 1] / 127.5 - 1; t[2 * n + i] = r.data[i * 4] / 127.5 - 1;
    }
    const feeds = { [this.det.inputNames[0]]: new this.ort.Tensor('float32', t, [1, 3, rh, rw]) };
    const out = (await this.det.run(feeds))[this.det.outputNames[0]];
    const pred = out.data; // [1,1,rh,rw]
    // binarize + 2x2 dilation (cv2.dilate anchor at kernel centre (1,1): dst(x,y)=max src(x-1..x, y-1..y))
    const bin = new Uint8Array(n);
    for (let i = 0; i < n; i++) bin[i] = pred[i] > CFG.thresh ? 1 : 0;
    const dil = new Uint8Array(n);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const i = y * rw + x;
      dil[i] = bin[i] | (x > 0 ? bin[i - 1] : 0) | (y > 0 ? bin[i - rw] : 0) | (x > 0 && y > 0 ? bin[i - rw - 1] : 0);
    }
    const comps = components(dil, rw, rh);
    const boxes = [];
    for (const pts of comps.slice(0, CFG.maxCandidates)) {
      const hull = convexHull(pts);
      let [box, sside] = miniBox(hull);
      if (sside < 3) continue;
      const score = boxScoreFast(pred, rw, rh, box);
      if (score < CFG.boxThresh) continue;
      const exp = unclipRect(box, CFG.unclip);
      [box, sside] = miniBox(exp);
      if (sside < 5) continue;
      box = box.map(([x, y]) => [clamp(Math.round(x / rw * w), 0, w), clamp(Math.round(y / rh * h), 0, h)]);
      box = orderClockwise(box).map(([x, y]) => [Math.trunc(clamp(x, 0, w - 1)), Math.trunc(clamp(y, 0, h - 1))]);
      const bw = Math.hypot(box[0][0] - box[1][0], box[0][1] - box[1][1]) | 0, bh = Math.hypot(box[0][0] - box[3][0], box[0][1] - box[3][1]) | 0;
      if (bw <= 3 || bh <= 3) continue;
      boxes.push(box);
    }
    // sorted_boxes: by top-left y, same "line" if dy < 10, then by x
    boxes.sort((a, b) => a[0][1] - b[0][1]);
    let line = 0; const ids = boxes.map((b, i) => (i && b[0][1] - boxes[i - 1][0][1] >= 10 ? ++line : line));
    return boxes.map((b, i) => [b, ids[i]]).sort((a, b) => a[1] - b[1] || a[0][0][0] - b[0][0][0]).map(x => x[0]);
  }

  async recognizeCrops(crops) {
    const res = new Array(crops.length);
    const order = crops.map((c, i) => [c.width / c.height, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    for (let b = 0; b < order.length; b += CFG.recBatch) {
      const idx = order.slice(b, b + CFG.recBatch);
      let maxWH = CFG.recW / CFG.recH;
      for (const i of idx) maxWH = Math.max(maxWH, crops[i].width / crops[i].height);
      const W = Math.trunc(CFG.recH * maxWH), H = CFG.recH, plane = W * H;
      const t = new Float32Array(idx.length * 3 * plane); // zero padding = 0 after normalisation, like RapidOCR
      idx.forEach((ci, k) => {
        const c = crops[ci]; const rw = Math.min(W, Math.ceil(H * c.width / c.height));
        const r = resize(c, rw, H); const off = k * 3 * plane;
        for (let y = 0; y < H; y++) for (let x = 0; x < rw; x++) {
          const p = (y * rw + x) * 4, q = y * W + x;
          t[off + q] = r.data[p + 2] / 127.5 - 1; t[off + plane + q] = r.data[p + 1] / 127.5 - 1; t[off + 2 * plane + q] = r.data[p] / 127.5 - 1;
        }
      });
      const out = (await this.rec.run({ [this.rec.inputNames[0]]: new this.ort.Tensor('float32', t, [idx.length, 3, H, W]) }))[this.rec.outputNames[0]];
      const [, T, C] = out.dims; const d = out.data;
      idx.forEach((ci, k) => {
        let prev = -1, text = '', sum = 0, cnt = 0;
        for (let s = 0; s < T; s++) {
          let best = 0, bv = -Infinity; const base = (k * T + s) * C;
          for (let c = 0; c < C; c++) if (d[base + c] > bv) { bv = d[base + c]; best = c; }
          if (best !== prev && best !== 0) { text += this.chars[best] ?? ''; sum += bv; cnt++; }
          prev = best;
        }
        res[ci] = { text, score: cnt ? sum / cnt : 0 };
      });
    }
    return res;
  }
}

const r32 = v => Math.max(32, Math.round(Math.trunc(v) / 32) * 32);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Bilinear resize of RGBA ImageData-like {width,height,data} (cv2.resize INTER_LINEAR, half-pixel centres)
export function resize(img, nw, nh) {
  const { width: w, height: h, data } = img; const out = new Uint8ClampedArray(nw * nh * 4);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    let fy = (y + 0.5) * sy - 0.5; if (fy < 0) fy = 0; const y0 = Math.min(h - 1, Math.floor(fy)), y1 = Math.min(h - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < nw; x++) {
      let fx = (x + 0.5) * sx - 0.5; if (fx < 0) fx = 0; const x0 = Math.min(w - 1, Math.floor(fx)), x1 = Math.min(w - 1, x0 + 1), wx = fx - x0;
      const o = (y * nw + x) * 4, a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = (data[a + k] * (1 - wx) + data[b + k] * wx) * (1 - wy) + (data[c + k] * (1 - wx) + data[e + k] * wx) * wy;
      out[o + 3] = 255;
    }
  }
  return { width: nw, height: nh, data: out };
}

// 8-connected components; returns arrays of [x,y] boundary pixels per component (enough for the hull)
function components(bin, w, h) {
  const lab = new Int32Array(w * h), comps = []; const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!bin[s] || lab[s]) continue;
    const id = comps.length + 1; const pts = []; lab[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(); const x = i % w, y = (i / w) | 0;
      let edge = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) { edge = true; continue; }
        const j = ny * w + nx; if (!bin[j]) { edge = true; continue; }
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

// minAreaRect via rotating calipers over hull edges; returns [orderedBox(tl,tr,br,bl as RapidOCR get_mini_boxes), shortSide]
function miniBox(hull) {
  let best = null;
  const n = hull.length;
  if (n === 1) best = { a: 0, minU: hull[0][0], maxU: hull[0][0], minV: hull[0][1], maxV: hull[0][1] };
  for (let i = 0; i < n; i++) {
    const p = hull[i], q = hull[(i + 1) % n]; const len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!len) continue;
    const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of hull) { const u = x * ux + y * uy, v = -x * uy + y * ux; minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v); }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ux, uy, minU, maxU, minV, maxV };
  }
  if (!best.ux && best.ux !== 0) { best.ux = 1; best.uy = 0; }
  const { ux, uy, minU, maxU, minV, maxV } = best;
  const pt = (u, v) => [u * ux - v * uy, u * uy + v * ux];
  const pts = [pt(minU, minV), pt(maxU, minV), pt(maxU, maxV), pt(minU, maxV)].sort((a, b) => a[0] - b[0]);
  const [i1, i4] = pts[1][1] > pts[0][1] ? [0, 1] : [1, 0];
  const [i2, i3] = pts[3][1] > pts[2][1] ? [2, 3] : [3, 2];
  return [[pts[i1], pts[i2], pts[i3], pts[i4]], Math.min(maxU - minU, maxV - minV)];
}

function boxScoreFast(pred, w, h, box) {
  const xs = box.map(p => p[0]), ys = box.map(p => p[1]);
  const x0 = clamp(Math.floor(Math.min(...xs)), 0, w - 1), x1 = clamp(Math.ceil(Math.max(...xs)), 0, w - 1);
  const y0 = clamp(Math.floor(Math.min(...ys)), 0, h - 1), y1 = clamp(Math.ceil(Math.max(...ys)), 0, h - 1);
  let s = 0, c = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inQuad(x, y, box)) { s += pred[y * w + x]; c++; }
  return c ? s / c : 0;
}
function inQuad(x, y, q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4]; const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (Math.abs(c) < 1e-9) continue; const s = c > 0 ? 1 : -1; if (!sign) sign = s; else if (s !== sign) return false;
  }
  return true;
}
// pyclipper offset of a rectangle by d = area*ratio/perimeter (round joins): min-area rect grows by d on every side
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
// get_rotate_crop_image: warp box (tl,tr,br,bl) to an axis-aligned crop; replicate border; rot90 if tall
function cropRotated(img, b) {
  const W = Math.trunc(Math.max(Math.hypot(b[0][0] - b[1][0], b[0][1] - b[1][1]), Math.hypot(b[2][0] - b[3][0], b[2][1] - b[3][1])));
  const H = Math.trunc(Math.max(Math.hypot(b[0][0] - b[3][0], b[0][1] - b[3][1]), Math.hypot(b[1][0] - b[2][0], b[1][1] - b[2][1])));
  const out = new Uint8ClampedArray(Math.max(1, W * H) * 4); const { width: iw, height: ih, data } = img;
  const ex = [(b[1][0] - b[0][0]) / W, (b[1][1] - b[0][1]) / W], ey = [(b[3][0] - b[0][0]) / H, (b[3][1] - b[0][1]) / H];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sx = b[0][0] + ex[0] * x + ey[0] * y, sy = b[0][1] + ex[1] * x + ey[1] * y;
    sx = clamp(sx, 0, iw - 1); sy = clamp(sy, 0, ih - 1);
    const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(iw - 1, x0 + 1), y1 = Math.min(ih - 1, y0 + 1), wx = sx - x0, wy = sy - y0;
    const o = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = (data[(y0 * iw + x0) * 4 + k] * (1 - wx) + data[(y0 * iw + x1) * 4 + k] * wx) * (1 - wy) + (data[(y1 * iw + x0) * 4 + k] * (1 - wx) + data[(y1 * iw + x1) * 4 + k] * wx) * wy;
    out[o + 3] = 255;
  }
  let crop = { width: Math.max(1, W), height: Math.max(1, H), data: out };
  if (H / W >= 1.5) crop = rot90(crop);
  return crop;
}
function rot90(img) { // np.rot90: counter-clockwise
  const { width: w, height: h, data } = img; const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const nx = y, ny = w - 1 - x; out.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (ny * h + nx) * 4); }
  return { width: h, height: w, data: out };
}
