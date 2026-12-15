/* LEASE pipeline, B6b: OCR text lines -> the shared text layer (pages[].words[] with bbox [x0, top, x1, bottom], top-left
   origin, image pixels), so stage 2 reads a photo with the same per-type extractors as a PDF text layer.
   Mirror of selfhost/lease_pipeline/ocr.py layer_from_lines (tests/pipeline-ocr-layer.test.js: shared cases and every
   fixture OCR file, to 0.1 px).

     layerFromLines(docId, sha256, width, height, lines, engine, {unclip}) -> text layer
       lines: [{text, score, box: [[x, y] x4: top-left, top-right, bottom-right, bottom-left]}] in reading order

   1. The detector's padding: PP-OCR grows each box by d = unclip * w * h / (2 (w + h)) on every side; it is taken off
      again (unclip 0: boxes as given, e.g. tesseract). 2. Watermarks: a line taller than TALL x the median line height
      is dropped. 3. Deskew: the median angle of the long lines' top edges; from MIN_DESKEW degrees every box is turned
      back about the image centre (pages[0].deskew). 4. Words: split at spaces by character share (a space counts
      SPACE_UNITS) along the top and bottom edges; each word keeps `line`, its OCR line (one column segment).
   Browser: classic script; exposes LEASE_PIPELINE.ocrLayer. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).ocrLayer = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SPACE_UNITS = 0.5;
  const UNCLIP = 1.6;
  const LONG = 3.0;
  const MIN_DESKEW = 0.5;
  const TALL = 2.5;

  const r1 = (v) => Math.round(v * 10) / 10 + 0; // + 0: no -0
  const hyp = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const height = (p) => hyp(p[0], p[3]);
  const median = (xs) => {
    const a = xs.slice().sort((x, y) => x - y), n = a.length;
    return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  };

  function inset(box, unclip) {
    const p = box.map((q) => [Number(q[0]), Number(q[1])]);
    if (unclip <= 0) return p;
    const W = hyp(p[0], p[1]), H = hyp(p[0], p[3]);
    const k = unclip / 2;
    const a = 4 * (1 + k), b = -(1 + 2 * k) * (W + H), c = k * W * H;
    const disc = b * b - 4 * a * c;
    if (W <= 0 || H <= 0 || disc < 0) return p;
    const d = (-b - Math.sqrt(disc)) / (2 * a);
    if (d <= 0 || 2 * d >= Math.min(W, H)) return p;
    const ux = (p[1][0] - p[0][0]) / W, uy = (p[1][1] - p[0][1]) / W;
    const vx = (p[3][0] - p[0][0]) / H, vy = (p[3][1] - p[0][1]) / H;
    const su = [1, -1, -1, 1], sv = [1, 1, -1, -1];
    return p.map(([x, y], i) => [x + d * (su[i] * ux + sv[i] * vx), y + d * (su[i] * uy + sv[i] * vy)]);
  }

  function pageAngle(boxes) {
    const angles = [];
    for (const p of boxes) {
      const w = hyp(p[0], p[1]), h = hyp(p[0], p[3]);
      if (w > 0 && w >= LONG * h) angles.push(Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]) * 180 / Math.PI);
    }
    return angles.length ? median(angles) : 0;
  }

  function turn(box, deg, cx, cy) {
    const a = -deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return box.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
  }

  function words(text, box, k) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = box;
    const units = [...text].map((ch) => (ch === ' ' ? SPACE_UNITS : 1));
    const chars = [...text];
    const total = units.reduce((s, u) => s + u, 0);
    const out = [];
    let pos = 0, i = 0;
    while (i < chars.length) {
      if (chars[i] === ' ') { pos += units[i]; i++; continue; }
      let j = i;
      while (j < chars.length && chars[j] !== ' ') j++;
      const a = pos / total, b = (pos + (j - i)) / total;
      const pts = [a, b].map((f) => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f])
        .concat([a, b].map((f) => [x3 + (x2 - x3) * f, y3 + (y2 - y3) * f]));
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      out.push({ text: chars.slice(i, j).join(''), bbox: [r1(Math.min(...xs)), r1(Math.min(...ys)), r1(Math.max(...xs)), r1(Math.max(...ys))], line: k });
      pos += j - i;
      i = j;
    }
    return out;
  }

  function layerFromLines(docId, sha256, width, height_, lines, engine, opts) {
    const unclip = opts && opts.unclip != null ? opts.unclip : UNCLIP;
    let kept = [];
    for (const ln of lines || []) {
      const t = String((ln && ln.text) || '').split(/\s+/).filter(Boolean).join(' ');
      if (t) kept.push([t, inset(ln.box, unclip)]);
    }
    if (kept.length) {
      const med = median(kept.map(([, b]) => height(b)));
      kept = kept.filter(([, b]) => height(b) <= TALL * med);
    }
    let deg = pageAngle(kept.map(([, b]) => b));
    if (Math.abs(deg) < MIN_DESKEW) deg = 0;
    const ws = [];
    kept.forEach(([t, b], k) => ws.push(...words(t, deg ? turn(b, deg, width / 2, height_ / 2) : b, k)));
    return { docId, sha256, extractor: engine, numPages: 1, info: null,
      pages: [{ page: 1, width, height: height_, deskew: r1(deg), text: kept.map(([t]) => t).join('\n'), words: ws }] };
  }

  return { SPACE_UNITS, UNCLIP, LONG, MIN_DESKEW, TALL, layerFromLines, pageAngle };
});
