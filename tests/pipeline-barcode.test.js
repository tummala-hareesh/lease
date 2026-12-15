// Run: node --test tests/*.test.js
// B6d: the licence back. js/pipeline/barcode.js (zxing-wasm in the browser; the decode itself is tested in
// tests/e2e/barcode.spec.js) and extract.js AAMVA (= selfhost/lease_pipeline/extractors/aamva.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../js/pipeline/barcode.js');
const { AAMVA } = require('../js/pipeline/extract.js');

const FIX = path.join(__dirname, '..', 'fixtures');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

test('decoder: zxing-wasm pinned on jsDelivr; the rotation sweep = Python barcode.ANGLES', () => {
  assert.equal(B.ENGINE, 'barcode/zxing-wasm@3.1.9');
  assert.equal(B.MODULE_URL, 'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/es/reader/index.js');
  assert.deepEqual(B.ANGLES, [2, -2, 4, -4, 6, -6, 8, -8, 10, -10, 12, -12, 14, -14, 16, -16, 18, -18, 20, -20]);
  assert.deepEqual(B.OPTIONS.formats, ['PDF417']);
  assert.equal(B._internal.latin1(new Uint8Array([64, 10, 0xc9])), '@\nÉ');
});

test('AAMVA: every fixture licence back gives the fields the generator wrote (expected/fields.json)', () => {
  let n = 0;
  for (const p of fs.readdirSync(path.join(FIX, 'personas'))) {
    const base = path.join(FIX, 'personas', p);
    const code = path.join(base, 'barcode', 'drivers_licence-back.json');
    if (!fs.existsSync(code)) continue;
    const want = read(path.join(base, 'expected', 'fields.json')).filter((f) => f.docId === 'drivers_licence-back');
    const got = AAMVA.fields('drivers_licence-back', read(code).text);
    assert.deepEqual(got.map((f) => [f.name, f.value, f.extractor]), want.map((f) => [f.name, f.value, f.extractor]), p);
    n += 1;
  }
  assert.equal(n, 5);
});

test('AAMVA: not a payload; date order (Canada CCYYMMDD, United States MMDDCCYY)', () => {
  for (const t of ['', 'hello', '@\n\x1e\rANSI 63601', '@\n\x1e\rANSI 636012100001DL00310009']) {
    assert.equal(AAMVA.parse(t), null);
    assert.deepEqual(AAMVA.fields('d', t), []);
  }
  assert.equal(AAMVA.date('19910623'), '1991-06-23');
  assert.equal(AAMVA.date('06231991'), '1991-06-23');
  assert.equal(AAMVA.date('1991062'), null);
  assert.equal(AAMVA.date('19911323'), null);
  assert.equal(AAMVA.licenceNumber('B75711783910523'), 'B7571-17839-10523');
});

test('stage 2: a licence photo with a decoded barcode gives barcode* Fields named after the decoder', () => {
  const { run } = require('../js/pipeline/extract.js');
  const doc = { id: 'b', type: 'drivers_licence', source: 'image' };
  const code = read(path.join(FIX, 'personas', 'p01', 'barcode', 'drivers_licence-back.json'));
  const got = run(doc, null, { ...code, engine: 'barcode/zxing-wasm@test' });
  assert.ok(got.length > 5 && got.every((f) => f.extractor === 'barcode/zxing-wasm@test+aamva/drivers_licence@0.1.0'));
  assert.equal(run({ ...doc, type: 'passport' }, null, code)[0].name, 'mrz'); // passports never read a barcode
  assert.equal(run(doc, null, null)[0].name, 'text'); // no barcode, no OCR: abstain as before
});
