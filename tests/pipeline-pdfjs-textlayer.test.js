// Run: node --test tests/*.test.js
// js/pipeline/pdfjs-textlayer.js: pdf.js getTextContent() items -> the shared text-layer JSON (B6). pdf.js cannot
// run in these Node tests (no npm), so the items below are hand-made in pdf.js's shape: {str, width, height,
// transform: [a, b, c, d, x, baselineFromBottom]}.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { adaptPage, fromPdfjs } = require(path.join(__dirname, '..', 'js', 'pipeline', 'pdfjs-textlayer.js'));
const extract = require(path.join(__dirname, '..', 'js', 'pipeline', 'extract.js'));
const normalize = require(path.join(__dirname, '..', 'js', 'pipeline', 'normalize.js'));

const H = 792;
// Helvetica 9.5 pt; baseline 99.67 pt from the top (as the fixture payslips draw "Employer: ..." at top 92).
const item = (str, x, width, baseTop, size = 9.5) =>
  ({ str, width, height: size, dir: 'ltr', fontName: 'g_d0_f1', hasEOL: false,
    transform: [size, 0, 0, size, x, H - baseTop] });

const ITEMS = [
  item('Employer: ', 54, 49.1, 99.67),
  item('Bellwood Analytics Inc.', 103.1, 97.1, 99.67),
  item('Gross Pay', 60, 47, 234.67),
  item('2,400', 413, 22.4, 234.67), // one amount cut into two runs (kerning / font change)
  item('.00', 435.4, 14.6, 234.67),
  item('14,400.00', 505.7, 42.3, 234.67),
  item('', 0, 0, 0),
  { str: 'ROTATED', width: 30, height: 9, transform: [0, 9, -9, 0, 20, 400] },
];

test('runs are split into words at spaces, with x shared out per character', () => {
  const pg = adaptPage(1, { width: 612, height: H }, { items: ITEMS });
  assert.equal(pg.page, 1);
  assert.equal(pg.width, 612);
  const texts = pg.words.map((w) => w.text);
  assert.deepEqual(texts, ['Employer:', 'Bellwood', 'Analytics', 'Inc.', 'Gross', 'Pay', '2,400.00', '14,400.00']);
  const emp = pg.words[0];
  assert.equal(emp.x0, 54);
  assert.ok(Math.abs(emp.x1 - (54 + 9 * 49.1 / 10)) < 0.01);
  // top-left origin, pdfplumber-like vertical extent: top = baseline - 0.79 size, bottom = baseline + 0.21 size
  assert.ok(Math.abs(emp.y0 - (99.67 - 0.79 * 9.5)) <= 0.01, String(emp.y0));
  assert.ok(Math.abs(emp.y1 - (99.67 + 0.21 * 9.5)) <= 0.01, String(emp.y1));
});

test('touching runs on one baseline join into one word; rotated and empty runs are skipped', () => {
  const pg = adaptPage(1, { width: 612, height: H }, { items: ITEMS });
  const amt = pg.words.find((w) => w.text === '2,400.00');
  assert.ok(amt);
  assert.equal(amt.x0, 413);
  assert.equal(amt.x1, 450);
  assert.ok(!pg.words.some((w) => w.text === 'ROTATED'));
});

test('the adapted layer feeds the same extractor the fixtures use', async () => {
  const fake = { numPages: 1, getPage: async () => ({ getViewport: () => ({ width: 612, height: H }),
    getTextContent: async () => ({ items: [...ITEMS,
      item('Earnings', 60, 38.5, 199.27, 9), item('Current', 417.5, 32.5, 199.27, 9),
      item('Year to date', 496.5, 51.5, 199.27, 9)] }) }) };
  const layer = await fromPdfjs(fake);
  const doc = { id: 'p1', type: 'payslip', typeConfidence: 1, source: 'pdf_text', sha256: '0'.repeat(64) };
  const fields = normalize.run(extract.run(doc, layer), [doc]);
  const v = Object.fromEntries(fields.map((f) => [f.name, f.value]));
  assert.equal(v.employer, 'Bellwood Analytics Inc.');
  assert.equal(v.gross, 2400);
  assert.equal(v.ytdGross, 14400);
});
