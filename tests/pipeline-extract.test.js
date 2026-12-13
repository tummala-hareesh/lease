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
