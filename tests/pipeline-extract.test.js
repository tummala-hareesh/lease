// Run: node --test tests/*.test.js
// B6 (ADR-002 stages 2-3, BUILD-ORDER B6): js/pipeline extract + normalize against the fixtures' ground truth
// (expected/fields.json), one document type at a time, reading the same fixtures/**/textlayer/*.json as Python.
// JS = Python on every Field is checked by selfhost/tests/test_extract_parity.py (it runs tests/pipeline-cli.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const bench = require('./pipeline-bench.js');

function typeSuite(docType, extractorIds) {
  const cs = bench.cases(docType);
  test(`${docType}: fixtures exist and every case has a text layer`, () => {
    assert.ok(cs.length > 0);
    for (const c of cs) assert.ok(fs.existsSync(c.layerPath), c.id);
  });
  for (const c of cs) {
    test(`${docType}: ${c.id} matches expected/fields.json`, () => {
      const got = bench.runCase(c);
      assert.deepEqual(bench.misses(c, got), []);
      assert.deepEqual([...new Set(got.map((f) => f.extractor))].sort(), extractorIds);
    });
  }
}

typeSuite('payslip', ['pdf_text/payslip@0.1.0']);
typeSuite('bank_statement', ['pdf_text/bank_statement@0.1.0']);

test('bank_statement: the full account number is never kept (masked + last 4 only)', () => {
  const { maskAccount } = require('../js/pipeline/extract.js');
  assert.deepEqual(maskAccount('1234567890'), ['XXXXXX7890', '7890']);
  assert.deepEqual(maskAccount('12-345 6789'), ['XXXXX6789', '6789']);
  assert.deepEqual(maskAccount('XXXXXX4821'), ['XXXXXX4821', '4821']);
  for (const c of bench.cases('bank_statement')) {
    const acct = bench.runCase(c).filter((f) => /^account(Masked|Last4|Number)?$/.test(f.name));
    assert.deepEqual(acct.map((f) => f.name), ['accountMasked', 'accountLast4'], c.id);
    assert.equal([...acct[0].value].filter((ch) => /\d/.test(ch)).length, 4, c.id);
  }
});

typeSuite('passport', ['mrz/passport@0.1.0', 'pdf_text/passport@0.1.0']);

test('passport: MRZ fields and check digits (incl. composite) next to the printed page', () => {
  const checks = ['mrzCheckDocumentNumber', 'mrzCheckDateOfBirth', 'mrzCheckExpiryDate', 'mrzCheckPersonalNumber',
    'mrzCheckComposite'];
  for (const c of bench.cases('passport')) {
    const v = Object.fromEntries(bench.runCase(c).map((f) => [f.name, f.value]));
    const pp = JSON.parse(fs.readFileSync(require('node:path').join(c.base, 'persona.json'), 'utf8')).passport;
    assert.equal(v.mrzDocumentNumber, pp.number, c.id);
    assert.equal(v.mrzExpiryDate, v.expiryDate, c.id);
    assert.equal(v.mrzDateOfBirth, v.dateOfBirth, c.id);
    const broken = c.id === 'p02--mrz_digit_break/passport';
    for (const k of checks) assert.equal(v[k], !(broken && k === 'mrzCheckDocumentNumber'), `${c.id} ${k}`);
  }
});

test('photos abstain until OCR lands (needs OCR, confidence 0)', () => {
  const extract = require('../js/pipeline/extract.js');
  const photo = { id: 'passport-photo-tilt', type: 'passport', typeConfidence: 1, source: 'image', sha256: '0'.repeat(64) };
  const [f] = extract.run(photo, null);
  assert.deepEqual([f.name, f.value, f.confidence, f.extractor], ['mrz', null, 0, 'abstain/needs_ocr@0.1.0']);
});
