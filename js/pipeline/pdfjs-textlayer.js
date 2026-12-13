/* pdf.js getTextContent() -> the words of the shared text-layer JSON both extractors read
   (selfhost/lease_pipeline/fixtures_gen/textlayer.py):
     {"pages":[{"page":1,"width":612,"height":792,"text":"...","words":[{"text","bbox":[x0,top,x1,bottom]}]}]}
   Top-left origin, PDF points, 1 decimal. pdf.js items are runs of text, not words: a run is split at spaces with
   the run's advance width shared out per character, and fragments that touch on the same baseline are joined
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

  function adaptPage(pageNumber, viewport, content) {
    const H = viewport.height;
    const frags = [];
    for (const it of (content && content.items) || []) {
      const s = it.str || '';
      const t = it.transform || [1, 0, 0, 1, 0, 0];
      if (!s.length || Math.abs(t[1]) > 1e-6 || Math.abs(t[2]) > 1e-6) continue; // empty or rotated
      const size = Math.abs(t[3]) || it.height || 0;
      const base = H - t[5];
      const charW = (it.width || 0) / s.length;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(s))) {
        frags.push({ text: m[0], x0: t[4] + m.index * charW, x1: t[4] + (m.index + m[0].length) * charW, base, size,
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
