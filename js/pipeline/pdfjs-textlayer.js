/* pdf.js getTextContent() -> the words of the shared text-layer JSON both extractors read
   (selfhost/lease_pipeline/fixtures_gen/textlayer.py):
     {"pages":[{"page":1,"width":612,"height":792,"text":"...","words":[{"text","bbox":[x0,top,x1,bottom]}]}]}
   Top-left origin, PDF points, 1 decimal. pdf.js items are runs of text, not words: a run is split at spaces and
   its advance width (exact, from pdf.js) is shared out by character width, from the standard-14 metrics the
   fixtures' dump measures with (Helvetica for a sans-serif run, Times for a serif one, evenly for monospace; pdf.js
   gives the run's generic font family, not its glyph widths). Fragments that touch on the same baseline are joined
   (pdf.js may cut a word into several runs at kerning or font changes). Vertical extent as in the fixtures' dump:
   top = baseline - 0.8 x size, bottom = top + size.
   Upright text only (rotated runs are skipped; scanned/rotated pages go to OCR).
   Browser use (B11): for each page, adaptPage(n, page.getViewport({scale: 1}), await page.getTextContent()).
   Browser: LEASE_PIPELINE.pdfjsTextlayer. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).pdfjsTextlayer = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ASCENT = 0.8, DESCENT = 0.2, JOIN_GAP = 1.0;
  const r1 = (x) => Math.round(x * 10) / 10;

  // Relative widths (1/1000 em) of U+0020-U+007E, U+00A0-U+00FF and the punctuation below, from reportlab's
  // standard-14 metrics (selfhost/lease_pipeline/textlayer.py measures the fixture words with the same ones).
  // Other characters count as the font's average width.
  const STD_CHARS = String.fromCharCode(...Array.from({ length: 95 }, (_, i) => 32 + i), ...Array.from({ length: 96 }, (_, i) => 160 + i))
    + '\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac';
  const SANS = [ // Helvetica
    278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
    1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
    333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,278,
    333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,
    667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,
    556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500,556,
    1000,222,222,333,333,350,1000,556,
  ];
  const SERIF = [ // Times-Roman
    250,333,408,500,500,833,778,180,333,333,500,564,250,333,250,278,500,500,500,500,500,500,500,500,500,500,278,278,564,564,564,444,
    921,722,667,667,722,611,556,722,722,333,389,722,611,889,722,722,556,722,667,556,611,722,722,944,722,722,611,333,278,333,469,500,
    333,444,500,444,500,444,333,500,500,278,278,500,278,778,500,500,500,500,333,389,278,500,500,722,500,500,444,480,200,480,541,250,
    333,500,500,500,500,200,500,333,760,276,500,564,333,760,333,400,564,300,300,333,500,453,250,333,300,310,500,750,750,750,444,722,
    722,722,722,722,722,889,667,611,611,611,611,333,333,333,333,722,722,722,722,722,722,722,564,722,722,722,722,722,722,556,500,444,
    444,444,444,444,444,667,444,444,444,444,444,278,278,278,278,500,500,500,500,500,500,500,564,500,500,500,500,500,500,500,500,500,
    1000,333,333,444,444,350,1000,500,
  ];
  const AT = new Map([...STD_CHARS].map((c, i) => [c, i]));
  const AVG = { SANS: 556, SERIF: 500 };
  // The width table for a pdf.js run, from its style's generic family: null = monospace (even per character).
  function tableOf(content, it) {
    const st = (content && content.styles && content.styles[it.fontName]) || {};
    const fam = String(st.fontFamily || 'sans-serif').toLowerCase();
    if (/mono/.test(fam)) return null;
    return /(^|[^-])serif/.test(fam) && !/sans/.test(fam) ? 'SERIF' : 'SANS';
  }
  function measure(str, table) {
    if (!table) return [...str].length;
    const w = table === 'SERIF' ? SERIF : SANS;
    let n = 0;
    for (const c of str) { const i = AT.get(c); n += i == null ? AVG[table] : w[i]; }
    return n;
  }

  function adaptPage(pageNumber, viewport, content) {
    const H = viewport.height;
    const frags = [];
    for (const it of (content && content.items) || []) {
      const s = it.str || '';
      const t = it.transform || [1, 0, 0, 1, 0, 0];
      if (!s.length || Math.abs(t[1]) > 1e-6 || Math.abs(t[2]) > 1e-6) continue; // empty or rotated
      const size = Math.abs(t[3]) || it.height || 0;
      const base = H - t[5];
      const table = tableOf(content, it);
      const scale = (it.width || 0) / (measure(s, table) || 1);
      const re = /\S+/g;
      let m;
      while ((m = re.exec(s))) {
        const x0 = t[4] + measure(s.slice(0, m.index), table) * scale;
        frags.push({ text: m[0], x0, x1: x0 + measure(m[0], table) * scale, base, size,
          joinLeft: m.index === 0, joinRight: m.index + m[0].length === s.length });
      }
    }
    const words = [];
    for (const f of frags) {
      const prev = words[words.length - 1];
      if (prev && prev.joinRight && f.joinLeft && Math.abs(prev.base - f.base) < 0.5 &&
          f.x0 - prev.x1 >= -JOIN_GAP && f.x0 - prev.x1 <= JOIN_GAP) {
        prev.text += f.text;
        prev.x1 = f.x1;
        prev.size = Math.max(prev.size, f.size);
        prev.joinRight = f.joinRight;
      } else words.push({ ...f });
    }
    return { page: pageNumber, width: viewport.width, height: H,
      text: (content && content.items || []).map((it) => it.str + (it.hasEOL ? '\n' : '')).join(''),
      words: words.map((w) => ({ text: w.text,
        bbox: [r1(w.x0), r1(w.base - ASCENT * w.size), r1(w.x1), r1(w.base + DESCENT * w.size)] })) };
  }

  // pdfDoc: a pdf.js PDFDocumentProxy. Returns the whole text layer.
  async function fromPdfjs(pdfDoc) {
    const pages = [];
    for (let n = 1; n <= pdfDoc.numPages; n++) {
      const page = await pdfDoc.getPage(n);
      pages.push(adaptPage(n, page.getViewport({ scale: 1 }), await page.getTextContent()));
    }
    return { pages };
  }

  return { adaptPage, fromPdfjs };
});
