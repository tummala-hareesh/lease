// Run: node --test tests/*.test.js
// B5 parity (ADR-001 item 3, ADR-007 7c): the browser and Python stages 0-1 give the same type, confidence and cues
// for every persona and variant document, and match the true types in expected/documents.json (100% on digital
// PDFs). The Python side runs from selfhost/.venv (`make bench` creates it); without it the cross-check is skipped.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { REPO } = require('./fixture-docs.js');
const { classifyFixtures } = require('./parity/classify-fixtures.js');

const PY = path.join(REPO, 'selfhost', '.venv', 'bin', 'python');

test('JS classify: 100% of digital fixture PDFs get their true type; photos wait for OCR', async () => {
  const rows = await classifyFixtures();
  const pdfs = rows.filter((r) => r.source !== 'image');
  assert.ok(pdfs.length >= 50 && rows.length > pdfs.length);
  assert.deepEqual(pdfs.filter((r) => r.type !== r.trueType), []);
  for (const r of rows.filter((x) => x.source === 'image')) assert.deepEqual([r.type, r.typeConfidence], ['unknown', 0]);
});

test('JS = Python: same source, type, confidence and cues for every fixture document',
  { skip: !fs.existsSync(PY) && 'no selfhost/.venv (run make bench)' }, async () => {
    const js = await classifyFixtures();
    const out = execFileSync(PY, [path.join(REPO, 'selfhost', 'scripts', 'bench_report.py'), '--classify-json'],
      { cwd: path.join(REPO, 'selfhost'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const py = JSON.parse(out);
    assert.equal(py.length, js.length);
    const byKey = Object.fromEntries(py.map((r) => [r.key, r]));
    for (const r of js) assert.deepEqual(byKey[r.key], r, r.key);
  });
