/* LEASE pipeline (ADR-002 stage 2 helpers): lines, column segments and regex-to-bbox mapping over a text layer
   {"pages":[{"page","width","height","words":[{"text","bbox":[x0,top,x1,bottom]}]}]} (top-left origin, PDF points;
   the fixtures_gen/textlayer.py shape; {x0,y0,x1,y1} word keys are accepted too).
   Mirror of selfhost/lease_pipeline/extractors/layout.py, line for line: the parity test runs both on every fixture
   and requires identical Fields. Keep arithmetic, ordering and regexes the same on both sides.
   Browser: loaded as a classic script, exposes LEASE_PIPELINE.layout. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).layout = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const LINE_WINDOW = 3;
  const SEG_GAP_MIN = 6.0;
  const SEG_GAP_RATIO = 0.45;

  function union(words) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const w of words) {
      if (w.x0 < x0) x0 = w.x0;
      if (w.y0 < y0) y0 = w.y0;
      if (w.x1 > x1) x1 = w.x1;
      if (w.y1 > y1) y1 = w.y1;
    }
    return [x0, y0, x1, y1];
  }
  const joinText = (words) => words.map((w) => w.text).join(' ');

  function segment(words) {
    return { words, get text() { return joinText(words); }, get x0() { return words[0].x0; },
      get x1() { return words[words.length - 1].x1; }, get bbox() { return union(words); } };
  }

  function buildLines(layer) {
    const out = [];
    for (const pg of (layer && layer.pages) || []) {
      const n = pg.page;
      const words = (pg.words || []).filter((w) => w.text.trim())
        .map((w) => {
          const o = w.bbox ? { text: w.text, x0: w.bbox[0], y0: w.bbox[1], x1: w.bbox[2], y1: w.bbox[3], page: n }
            : { text: w.text, x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, page: n };
          if (w.line != null) o.ocrLine = w.line; // OCR layers (ocr-layer.js): never split one OCR line into segments
          return o;
        });
      words.sort((a, b) => (a.y0 - b.y0) || (a.x0 - b.x0));
      const lines = [];
      for (const w of words) {
        const cy = (w.y0 + w.y1) / 2;
        let target = null;
        for (const ln of lines.slice(-LINE_WINDOW)) {
          const f = ln.words[0];
          if (Math.abs(cy - (f.y0 + f.y1) / 2) <= Math.max(2.0, 0.35 * (f.y1 - f.y0))) { target = ln; break; }
        }
        if (target === null) {
          target = { page: n, words: [], segments: [] };
          lines.push(target);
        }
        target.words.push(w);
      }
      for (const ln of lines) {
        ln.words.sort((a, b) => a.x0 - b.x0);
        let seg = [ln.words[0]];
        for (let i = 1; i < ln.words.length; i++) {
          const prev = ln.words[i - 1], w = ln.words[i];
          const sameOcrLine = prev.ocrLine != null && prev.ocrLine === w.ocrLine;
          if (!sameOcrLine && w.x0 - prev.x1 > Math.max(SEG_GAP_MIN, SEG_GAP_RATIO * (w.y1 - w.y0))) {
            ln.segments.push(segment(seg));
            seg = [];
          }
          seg.push(w);
        }
        ln.segments.push(segment(seg));
        Object.defineProperties(ln, {
          text: { get() { return joinText(this.words); } },
          y0: { get() { return this.words[0].y0; } },
          y1: { get() { return this.words[0].y1; } },
          bbox: { get() { return union(this.words); } },
        });
      }
      out.push(...lines);
    }
    return out;
  }

  // Words joined into one string (" " inside a line or segment, `sep` between them) with offsets to the words.
  function makeText(parts, sep = ' ') {
    let text = '';
    const spans = [];
    parts.forEach((p, i) => {
      if (i) text += sep;
      p.words.forEach((w, j) => {
        if (j) text += ' ';
        spans.push([text.length, text.length + w.text.length, w]);
        text += w.text;
      });
    });
    const wordsIn = (s, e) => spans.filter(([a, b]) => a < e && b > s).map((x) => x[2]);
    return {
      text, words: wordsIn,
      search(rx, group = 1) {
        const r = new RegExp(rx.source, rx.flags.replace(/[gyd]/g, '') + 'd');
        const m = r.exec(text);
        if (!m || m[group] === undefined) return null;
        const [s, e] = m.indices[group];
        const ws = wordsIn(s, e);
        return ws.length ? hit(m[group], ws) : null;
      },
    };
  }
  function hit(value, words) {
    return { value, words, get page() { return words[0].page; }, get bbox() { return union(words); } };
  }
  const segHit = (seg, rx, group = 1) => makeText([seg]).search(rx, group);

  const MONEY = String.raw`-?\$?\d{1,3}(?:,\d{3})*\.\d{2}`;
  const MONTHS = String.raw`(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?`;
  const DATE = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{4}/\d{2}/\d{2}|\d{1,2} ` + MONTHS + String.raw` \d{4}|` + MONTHS +
    String.raw` \d{1,2}, \d{4})`;
  const MONEY_RX = new RegExp('^' + MONEY + '$');
  const DATE_RX = new RegExp('^' + DATE + '$', 'i');

  // The segment directly under `seg` (same left edge +-4 pt) in the next line(s) of the same page.
  function below(lines, label, seg, maxGap = 20.0) {
    for (const ln of lines) {
      if (ln.page !== label.page || ln.y0 <= label.y1 - 1 || ln.y0 > label.y1 + maxGap) continue;
      for (const s of ln.segments) if (Math.abs(s.x0 - seg.x0) <= 4) return s;
    }
    return null;
  }
  const lineOf = (lines, seg) => lines.find((ln) => ln.segments.includes(seg));

  return { buildLines, makeText, segHit, hit, union, below, lineOf, MONEY, MONTHS, DATE, MONEY_RX, DATE_RX };
});
