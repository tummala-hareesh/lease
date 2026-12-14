/* ======================= STAGE 0 ADMIT (ADR-002) ======================= */
// Consent first (ADR-005 5f), magic-byte sniff, size/page limits, sha256 (WebCrypto), encrypted and over-complex
// PDFs refused. Browser twin of selfhost/lease_pipeline/stages/admit.py; limits, purposes and messages come from
// js/pipeline/constants.js (= Python pipeline_constants.py).
//
//   admit(bytes, {docId, name, consented:[purpose], declaredType, pdfInfo}) -> Promise<{document, refusal}>
//     document: contract Document, type "unknown" (stage 1 types it); refusal: {code, message[, purpose]}.
//     pdfInfo (PDFs only): {numPages, info:{Producer,Creator,CreationDate,ModDate}, pageTexts:[...]} or an async
//     function (bytes) -> that object. In the browser it wraps pdf.js and is only called after the byte-level checks
//     (encryption, object/stream caps) have passed; in Node tests it comes from fixtures/**/textlayer/<doc>.json.
//
// Consent before the type is known: a declared type needs its own purpose; with no declared type, at least one
// purpose must be consented, and recheckConsent() runs again after classify (the same two gates js/doc-reader.js
// uses). Pure apart from WebCrypto; no DOM, no pdf.js.
const LeaseAdmit = (() => {
  const K = (typeof LEASE_PIPELINE !== 'undefined') ? LEASE_PIPELINE : require('./constants.js');
  const STAGE_VERSION = '1.1.0'; // 1.1.0 (B8b): pdfMeta.fontSubsets for X-META-02
  const L = K.limits;
  const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

  const toBytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  const latin1 = (u8, a = 0, z = u8.length) => { let s = ''; for (let i = a; i < z; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(z, i + 8192))); return s; };
  const startsWith = (u8, sig) => sig.every((v, i) => u8[i] === v);

  function sniff(bytes) {
    const u = toBytes(bytes);
    if (startsWith(u, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf';
    if (startsWith(u, [0xff, 0xd8, 0xff])) return 'jpeg';
    if (startsWith(u, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
    if (u.length >= 12 && latin1(u, 4, 8) === 'ftyp' && HEIF_BRANDS.has(latin1(u, 8, 12))) return 'heic';
    return null;
  }

  const refusal = (code, extra) => ({ code, message: K.refusals[code], ...(extra || {}) });

  function consentCheck(consented, docType) {
    const have = new Set(consented || []);
    if (docType && docType !== 'unknown') {
      const purpose = K.purposeByType[docType];
      if (purpose == null || have.has(purpose)) return null;
      return { code: 'consent_missing', message: K.refusals.consent_missing.replace('{purpose}', K.purposeLabels[purpose]), purpose };
    }
    return have.size ? null : { code: 'consent_missing', message: K.refusals.consent_none };
  }
  const recheckConsent = (doc, consented) => consentCheck(consented, doc.type);

  const count = (s, rx) => { let n = 0; rx.lastIndex = 0; while (rx.exec(s)) n++; return n; };
  function structureCounts(bytes) {
    const s = latin1(toBytes(bytes));
    return { objects: count(s, /\d+\s+\d+\s+obj\b/g), streams: count(s, /(?<!end)stream\r?\n/g), revisions: count(s, /%%EOF/g) };
  }

  const PDF_DATE = /^D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:(Z)|([+-])(\d{2})'?(\d{2})'?)?/;
  function pdfDate(raw) {
    const m = PDF_DATE.exec(raw || '');
    if (!m) return null;
    const tz = m[7] ? '+00:00' : (m[8] ? m[8] + m[9] + ':' + m[10] : '');
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${tz}`;
  }

  // Embedded subset font names ("ABCDEF+Arial-BoldMT"), sorted, space separated; null if none (= admit.py). Font
  // dictionaries inside compressed object streams are not seen (then null: not a finding).
  function fontSubsets(bytes) {
    const raw = typeof bytes === 'string' ? bytes : latin1(toBytes(bytes));
    const names = new Set();
    for (const m of raw.matchAll(/\/BaseFont\s*\/([A-Z]{6}\+[^\s/[\]<>(){}%]+)/g)) names.add(m[1]);
    return names.size ? [...names].sort().join(' ') : null;
  }

  function pdfMeta(info, bytes) {
    const i = info || {};
    const s = (k) => (i[k] == null ? null : String(i[k]));
    const raw = latin1(toBytes(bytes));
    const out = { producer: s('Producer'), creator: s('Creator'), creationDate: pdfDate(s('CreationDate')),
      modDate: pdfDate(s('ModDate')), revisions: count(raw, /%%EOF/g), signed: raw.includes('/ByteRange') };
    const subsets = fontSubsets(raw);
    if (subsets) out.fontSubsets = subsets;
    return out;
  }

  async function sha256Hex(u8) {
    const subtle = (globalThis.crypto && globalThis.crypto.subtle) || require('node:crypto').webcrypto.subtle;
    const h = new Uint8Array(await subtle.digest('SHA-256', u8));
    return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const textChars = (pageTexts) => (pageTexts || []).reduce((n, t) => n + [...String(t || '').replace(/\s/g, '')].length, 0);

  async function admit(bytes, opts) {
    const o = opts || {};
    const c = consentCheck(o.consented, o.declaredType);
    if (c) return { document: null, refusal: c };
    const u = toBytes(bytes || new Uint8Array(0));
    if (!u.length) return { document: null, refusal: refusal('empty') };
    if (u.length > L.maxBytes) return { document: null, refusal: refusal('too_large') };
    let kind = sniff(u);
    if (!kind && /\.hei[cf]$/i.test(o.name || '')) kind = 'heic';
    if (kind === 'heic') return { document: null, refusal: refusal('heic') };
    if (!kind) return { document: null, refusal: refusal('unsupported_type') };
    const base = { id: o.docId, type: 'unknown', typeConfidence: 0, sha256: await sha256Hex(u), typeCues: [], typeOverriddenByUser: false };
    if (kind !== 'pdf') return { document: { ...base, source: 'image', pages: null, pdfMeta: null }, refusal: null };
    if (/\/Encrypt[\s/<\d]/.test(latin1(u))) return { document: null, refusal: refusal('encrypted') };
    const counts = structureCounts(u);
    if (counts.objects > L.maxPdfObjects || counts.streams > L.maxPdfStreams) return { document: null, refusal: refusal('pdf_too_complex') };
    if (o.pdfInfo == null) throw new TypeError('admit: PDFs need pdfInfo (pdf.js numPages, info and page texts)');
    let info;
    try { info = typeof o.pdfInfo === 'function' ? await o.pdfInfo(u) : o.pdfInfo; } catch (e) { return { document: null, refusal: refusal('pdf_unreadable') }; }
    if (info && info.encrypted) return { document: null, refusal: refusal('encrypted') };
    const pages = info && Number.isInteger(info.numPages) ? info.numPages : 0;
    if (pages > L.maxPages) return { document: null, refusal: refusal('too_many_pages') };
    if (pages < 1) return { document: null, refusal: refusal('pdf_unreadable') };
    const source = textChars(info.pageTexts) >= L.minTextChars ? 'pdf_text' : 'pdf_scan';
    return { document: { ...base, source, pages, pdfMeta: pdfMeta(info.info, u) }, refusal: null };
  }

  return { STAGE_VERSION, sniff, consentCheck, recheckConsent, structureCounts, pdfDate, pdfMeta, fontSubsets, sha256Hex,
    admit };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LeaseAdmit;
