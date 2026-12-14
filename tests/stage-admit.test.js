// Run: node --test tests/*.test.js
// B5 stage 0 Admit, browser side (js/pipeline/admit.js; Python twin selfhost/lease_pipeline/stages/admit.py).
// Consent first (ADR-005 5f), magic-byte sniff, size/page limits, encrypted and over-complex PDFs refused, sha256
// with WebCrypto, pdf_text vs pdf_scan from the injected pdfInfo (pdf.js in the browser, the text-layer dump here).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validate, schema } = require('./json-schema.js');
const { FIX, fixtureDocs, pdfInfoOf } = require('./fixture-docs.js');

const K = require('../js/pipeline/constants.js');
const A = require('../js/pipeline/admit.js');
const { DOC_PURPOSE, CONSENT_PURPOSES } = require('../js/consent.js');

const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];
const P01 = path.join(FIX, 'personas', 'p01');
const PAYSLIP = fs.readFileSync(path.join(P01, 'docs', 'payslip-1-2026-03-13.pdf'));
const PAYSLIP_INFO = pdfInfoOf(JSON.parse(fs.readFileSync(path.join(P01, 'textlayer', 'payslip-1-2026-03-13.json'))));
const JPEG = fs.readFileSync(path.join(P01, 'docs', 'passport-photo-blur.jpg'));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic\0\0\0\0mif1heic', 'latin1'), Buffer.alloc(16)]);
const META_KEYS = ['creator', 'creationDate', 'modDate', 'revisions', 'signed'];
const D = schema('Document');

const run = (bytes, o = {}) => A.admit(bytes, { docId: 'd1', consented: ALL, pdfInfo: PAYSLIP_INFO, ...o });
async function refused(bytes, o) {
  const r = await run(bytes, o);
  assert.equal(r.document, null);
  assert.ok(r.refusal && r.refusal.code, 'structured refusal');
  return r.refusal;
}

test('constants: limits, purposes per contract type follow js/consent.js DOC_PURPOSE', () => {
  assert.equal(K.limits.maxBytes, 20 * 1024 * 1024);
  assert.equal(K.limits.maxPages, 30);
  const legacy = { passport: 'id', drivers_licence: 'id', pr_card: 'id', payslip: 'paystub', bank_statement: 'bank',
    employment_letter: 'letter', credit_report: 'credit', notice_of_assessment: 'noa', t4: 't4', previous_lease: 'lease',
    reference_letter: 'lease', unknown: 'other' };
  assert.deepEqual(Object.keys(K.purposeByType).sort(), D.properties.type.enum.slice().sort());
  for (const [t, k] of Object.entries(legacy)) assert.equal(K.purposeByType[t], DOC_PURPOSE[k] || null, t);
  for (const p of CONSENT_PURPOSES) assert.equal(K.purposeLabels[p.key], p.label);
});

test('consent first: nothing at all consented is refused before the file is even sniffed', async () => {
  assert.equal((await refused(PAYSLIP, { consented: [] })).code, 'consent_missing');
  assert.equal((await refused(Buffer.from('MZ junk'), { consented: [] })).code, 'consent_missing');
});

test('consent: a declared type needs its own purpose; an unknown type needs any purpose, re-checked after classify', async () => {
  const r = await refused(PAYSLIP, { consented: ['identity'], declaredType: 'payslip' });
  assert.equal(r.purpose, 'income');
  assert.match(r.message, /Income/);
  const ok = await run(PAYSLIP, { consented: ['identity'] });
  assert.equal(ok.refusal, null);
  assert.equal(ok.document.type, 'unknown', 'admit never types a document; classify does');
  const typed = { ...ok.document, type: 'payslip', typeConfidence: 0.9 };
  assert.equal(A.recheckConsent(typed, ['identity']).code, 'consent_missing');
  assert.equal(A.recheckConsent(typed, ['identity', 'income']), null);
  assert.equal(A.recheckConsent(ok.document, ['identity']), null, 'still unknown: nothing to re-check');
});

test('PDF, JPEG, PNG are admitted with a WebCrypto sha256; images carry no pages or pdfMeta', async () => {
  const { document: d } = await run(PAYSLIP);
  assert.deepEqual(validate(d, D), []);
  assert.equal(d.sha256, crypto.createHash('sha256').update(PAYSLIP).digest('hex'));
  assert.deepEqual([d.source, d.pages, d.type, d.typeConfidence], ['pdf_text', 1, 'unknown', 0]);
  for (const img of [JPEG, PNG]) {
    const { document: i } = await run(img, { pdfInfo: undefined });
    assert.deepEqual([i.source, i.pages, i.pdfMeta], ['image', null, null]);
    assert.deepEqual(validate(i, D), []);
  }
  const ab = PAYSLIP.buffer.slice(PAYSLIP.byteOffset, PAYSLIP.byteOffset + PAYSLIP.length);
  assert.equal((await run(ab)).document.sha256, d.sha256, 'accepts an ArrayBuffer as well');
});

test('HEIC refused with a convert-to-JPEG/PDF message; everything else unsupported', async () => {
  const r = await refused(HEIC);
  assert.equal(r.code, 'heic');
  assert.match(r.message, /JPEG/); assert.match(r.message, /PDF/);
  assert.deepEqual(r, { code: 'heic', message: K.refusals.heic });
  for (const junk of ['MZ\x90\x00 exe', 'PK\x03\x04 zip/docx', 'GIF89a....', 'RIFF\0\0\0\0WEBPVP8 ', 'II*\x00tiff', 'hello']) {
    assert.equal((await refused(Buffer.from(junk, 'latin1'))).code, 'unsupported_type', junk);
  }
});

test('empty and oversize files refused', async () => {
  assert.equal((await refused(Buffer.alloc(0))).code, 'empty');
  assert.equal((await refused(Buffer.concat([PAYSLIP, Buffer.alloc(K.limits.maxBytes)]))).code, 'too_large');
});

test('encrypted PDFs refused politely, before pdf.js is asked', async () => {
  const enc = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<</Root 1 0 R /Encrypt 2 0 R>>\n%%EOF\n', 'latin1');
  let asked = false;
  const r = await refused(enc, { pdfInfo: async () => { asked = true; return PAYSLIP_INFO; } });
  assert.equal(r.code, 'encrypted');
  assert.match(r.message, /password/i);
  assert.equal(asked, false);
});

test('PDF bomb guard: object and stream counts capped before parsing', async () => {
  let objs = '%PDF-1.7\n';
  for (let i = 0; i <= K.limits.maxPdfObjects; i++) objs += i + ' 0 obj\n<<>>\nendobj\n';
  assert.equal((await refused(Buffer.from(objs + '%%EOF\n'))).code, 'pdf_too_complex');
  let st = '%PDF-1.7\n';
  for (let i = 0; i <= K.limits.maxPdfStreams; i++) st += i + ' 0 obj\n<</Length 1>>stream\nx\nendstream\nendobj\n';
  assert.equal((await refused(Buffer.from(st + '%%EOF\n'))).code, 'pdf_too_complex');
  assert.ok(A.structureCounts(PAYSLIP).objects < 50);
});

test('page limit, unreadable PDFs, pdf_scan without a text layer', async () => {
  assert.equal((await refused(PAYSLIP, { pdfInfo: { ...PAYSLIP_INFO, numPages: K.limits.maxPages + 1 } })).code, 'too_many_pages');
  assert.equal((await run(PAYSLIP, { pdfInfo: { ...PAYSLIP_INFO, numPages: K.limits.maxPages } })).document.pages, K.limits.maxPages);
  assert.equal((await refused(PAYSLIP, { pdfInfo: async () => { throw new Error('Invalid PDF structure'); } })).code, 'pdf_unreadable');
  assert.equal((await refused(PAYSLIP, { pdfInfo: { numPages: 0, info: {}, pageTexts: [] } })).code, 'pdf_unreadable');
  const scan = await run(PAYSLIP, { pdfInfo: { ...PAYSLIP_INFO, pageTexts: ['', ' \n '] } });
  assert.equal(scan.document.source, 'pdf_scan');
  await assert.rejects(() => A.admit(PAYSLIP, { docId: 'd1', consented: ALL }), /pdfInfo/, 'PDFs need pdfInfo');
});

test('PDF dates become ISO 8601 like the fixtures', () => {
  assert.equal(A.pdfDate("D:20260412191200-04'00'"), '2026-04-12T19:12:00-04:00');
  assert.equal(A.pdfDate('D:20260202030000Z'), '2026-02-02T03:00:00+00:00');
  assert.equal(A.pdfDate('D:2026'), null);
  assert.equal(A.pdfDate(null), null);
});

test('golden: every fixture document admits to its expected Document (source, sha256, pages, pdfMeta)', async () => {
  const docs = fixtureDocs();
  assert.ok(docs.length > 100);
  for (const f of docs) {
    const bytes = fs.readFileSync(f.file);
    const { document: d, refusal } = await A.admit(bytes, { docId: f.manifest.id, name: path.basename(f.file),
      consented: ALL, pdfInfo: f.isPdf ? pdfInfoOf(f.textlayer) : undefined });
    assert.equal(refusal, null, f.key);
    assert.deepEqual(validate(d, D), [], f.key);
    for (const k of ['id', 'source', 'sha256', 'pages']) assert.equal(d[k], f.expected[k], `${f.key} ${k}`);
    if (f.expected.pdfMeta === null) assert.equal(d.pdfMeta, null);
    else {
      for (const k of META_KEYS) assert.equal(d.pdfMeta[k], f.expected.pdfMeta[k], `${f.key} pdfMeta.${k}`);
      assert.equal(d.pdfMeta.fontSubsets, f.expected.pdfMeta.fontSubsets, `${f.key} pdfMeta.fontSubsets`);
      // the signer appends itself to the Producer (signed_pdf: "...; pyHanko 0.38.2"); the file is the truth
      assert.ok(d.pdfMeta.producer.startsWith(f.expected.pdfMeta.producer), f.key);
    }
  }
});

test('stage version', () => {
  assert.equal(A.STAGE_VERSION, '1.1.0'); // 1.1.0 (B8b): pdfMeta.fontSubsets
});

test('font subsets (X-META-02 input) are read from the raw bytes, like admit.py', () => {
  const raw = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Font /BaseFont /QWERTY+ArialMT >> endobj\n' +
    '2 0 obj << /Type /Font /BaseFont/ABCDEF+Arial-BoldMT /Subtype /TrueType >> endobj\n' +
    '3 0 obj << /Type /Font /BaseFont /Helvetica >> endobj\n4 0 obj << /BaseFont /QWERTY+ArialMT >> endobj\n%%EOF\n');
  assert.equal(A.fontSubsets(raw), 'ABCDEF+Arial-BoldMT QWERTY+ArialMT');
  assert.equal(A.pdfMeta({}, raw).fontSubsets, 'ABCDEF+Arial-BoldMT QWERTY+ArialMT');
  assert.equal(A.fontSubsets(PAYSLIP), null);
  assert.equal('fontSubsets' in A.pdfMeta({}, PAYSLIP), false);
});
