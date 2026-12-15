// Run: node --test tests/*.test.js
// B6b: the browser photo reader (js/pipeline/ocr.js). The engine itself runs in Chromium (tests/e2e/ocr.spec.js);
// here: its model files are the ones the self-host pins, they are served by this site with those hashes, and the
// runner's constants are RapidOCR's.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const OCR = require('../js/pipeline/ocr.js');

const ROOT = path.join(__dirname, '..');

test('the model files are the self-host\'s (same names and sha256 as lease_pipeline/ocr.py)', () => {
  const py = fs.readFileSync(path.join(ROOT, 'selfhost', 'lease_pipeline', 'ocr.py'), 'utf8');
  for (const role of ['det', 'rec']) {
    const m = OCR.MODELS[role];
    assert.ok(py.includes(`"file": "${m.file}"`), m.file);
    assert.ok(py.includes(`"sha256": "${m.sha256}"`), m.sha256);
  }
});

test('the site serves every model file with its pinned sha256', () => {
  for (const m of Object.values(OCR.MODELS)) {
    const buf = fs.readFileSync(path.join(ROOT, 'models', 'ocr', m.file));
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), m.sha256, m.file);
  }
});

test('RapidOCR 3.10.1 constants (spike 08) and the unclip the layer builder takes off', () => {
  assert.deepEqual(OCR.CFG, { maxSide: 2000, limitSide: 736, thresh: 0.3, boxThresh: 0.5, unclip: 1.6, maxCandidates: 1000,
    recH: 48, recW: 320, recBatch: 6, textScore: 0.5 });
  assert.equal(OCR.CFG.unclip, require('../js/pipeline/ocr-layer.js').UNCLIP);
});

test('the engine names the runner, so the evidence file says how a value was read', () => {
  assert.match(OCR.ENGINE, /^ocr\/ppocr-web@\d+\.\d+\.\d+$/);
  assert.match(OCR.TESSERACT_ENGINE, /^ocr\/tesseract\.js@5\.1\.1$/);
});

test('geometry helpers: a rectangle\'s min-area box is itself; unclip grows it by d on every side', () => {
  const { convexHull, miniBox, unclipRect } = OCR._internal;
  const pts = [];
  for (let x = 10; x <= 50; x++) { pts.push([x, 20]); pts.push([x, 30]); }
  const [box, side] = miniBox(convexHull(pts));
  assert.equal(side, 10);
  assert.deepEqual(box.map((p) => p.map((v) => Math.round(v))), [[10, 20], [50, 20], [50, 30], [10, 30]]);
  const d = (40 * 10 * 1.6) / (2 * 50);
  const big = unclipRect(box, 1.6).map((p) => p.map((v) => Math.round(v * 10) / 10));
  assert.deepEqual(big[0], [10 - d, 20 - d].map((v) => Math.round(v * 10) / 10));
});

test('one photo at a time, and a failure reads as null (stage 2 then abstains)', async () => {
  // no browser here: the engine cannot load, so read() resolves to null rather than throwing
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(await OCR.read(new Uint8Array([0xff, 0xd8]), 'x'), null); } finally { console.warn = warn; }
});
