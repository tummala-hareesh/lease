// Run: node --test tests/*.test.js
// B6b: OCR lines -> the shared text layer (js/pipeline/ocr-layer.js = selfhost/lease_pipeline/ocr.py layer_from_lines):
// the detector's padding taken off, the page deskewed, watermark-sized lines dropped, words split by character share,
// each word tagged with its OCR line. Coordinates agree with Python to 0.1 px (Python rounds half to even).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const OCRL = require('../js/pipeline/ocr-layer.js');

const ROOT = path.join(__dirname, '..');
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'parity', 'ocr-layer-cases.json'), 'utf8'));

// deep equality with numbers within 0.1 (one rounding step)
function near(got, want, at = '$') {
  if (typeof want === 'number') {
    assert.equal(typeof got, 'number', at);
    assert.ok(Math.abs(got - want) <= 0.1 + 1e-9, `${at}: ${got} vs ${want}`);
    return;
  }
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got) && got.length === want.length, `${at}: length ${got && got.length} vs ${want.length}`);
    want.forEach((w, i) => near(got[i], w, `${at}[${i}]`));
    return;
  }
  if (want && typeof want === 'object') {
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), at);
    for (const k of Object.keys(want)) near(got[k], want[k], `${at}.${k}`);
    return;
  }
  assert.equal(got, want, at);
}

for (const c of CASES.cases) {
  test(`shared case: ${c.name}`, () => {
    const i = c.input;
    near(OCRL.layerFromLines(i.docId, i.sha256, i.width, i.height, i.lines, i.engine, { unclip: i.unclip }), c.expect);
  });
}

function ocrFiles(dir = path.join(ROOT, 'fixtures')) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...ocrFiles(p));
    else if (path.basename(dir) === 'ocr' && e.name.endsWith('.json')) out.push(p);
  }
  return out;
}

test('every fixture OCR file: JS rebuilds the same words from the stored lines', () => {
  const files = ocrFiles();
  assert.ok(files.length >= 30);
  for (const f of files) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const pg = d.pages[0];
    const got = OCRL.layerFromLines(d.docId, d.sha256, pg.width, pg.height, d.lines, d.extractor);
    const { lines, ...want } = d;
    near(got, want, path.relative(ROOT, f));
  }
});

test('the constants are Python\'s', () => {
  const py = fs.readFileSync(path.join(ROOT, 'selfhost', 'lease_pipeline', 'ocr.py'), 'utf8');
  for (const [k, v] of Object.entries({ SPACE_UNITS: OCRL.SPACE_UNITS, UNCLIP: OCRL.UNCLIP, LONG: OCRL.LONG,
    MIN_DESKEW: OCRL.MIN_DESKEW, TALL: OCRL.TALL })) {
    assert.match(py, new RegExp(`^${k} = ${String(v).replace('.', '\\.')}(\\.0)?(\\s|$)`, 'm'), k);
  }
});
