// Run: node --test tests/*.test.js
// B9 stage 7 Assess, browser side (js/pipeline/assess.js; Python twin selfhost/lease_pipeline/stages/assess.py).
// ADR-004 scoring: bands <3 low / 3-7 medium / >=8 high; at most 10 points per family; high also needs one
// high-precision signal or two medium-precision signals from different families; observe mode counts 0; an expired ID
// is a completeness item with 0 points. The corpus tests/parity/assess-cases.json is shared with pytest.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validate } = require('./json-schema.js');

const A = require('../js/pipeline/assess.js');
const S = require('../js/pipeline/per-doc-signals.js');
const RISK = require('../js/risk.js');
const POLICY = require('../js/policy.js');

const REPO = path.join(__dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const CORPUS = readJson(path.join(__dirname, 'parity', 'assess-cases.json')).cases;
const ASSESSMENT = readJson(path.join(REPO, 'schema', 'Assessment.json'));

// Shorthand -> contract objects (same expansion as selfhost/tests/test_stage_assess.py).
const signal = ([ruleId, status, points]) => ({ ruleId, ruleVersion: '1', status, points, title: 'Test rule ' + ruleId,
  evidence: [], question: 'Can you send the original document?', sourceLink: null,
  assessability: status === 'abstained' ? 'unassessable' : 'assessable' });
const documentOf = (d) => ({ id: d.id, type: d.type, typeConfidence: 1, source: d.source || 'pdf_text', sha256: '0'.repeat(64),
  pages: d.source === 'image' ? null : 1, pdfMeta: null, typeCues: [], typeOverriddenByUser: false });
const fieldOf = (f) => ({ docId: f.docId, name: f.name, value: f.value, page: 1, bbox: null, extractor: 'test', confidence: 1,
  editedByUser: false, originalValue: null });
const evaluate = (c) => A.evaluate(c.signals.map(signal), { missing: c.missing || [], docs: (c.docs || []).map(documentOf),
  fields: (c.fields || []).map(fieldOf), policy: c.policy || null, asOf: c.asOf || null, observe: c.observe || [] });

for (const c of CORPUS) {
  test('corpus: ' + c.why, () => {
    const { assessment: a, basis, completeness: comp } = evaluate(c);
    const got = { band: a.band, points: basis.points, families: basis.families, strongEvidence: basis.strongEvidence,
      missing: a.missing, complete: comp.complete, total: comp.total, toCollect: comp.toCollect,
      signalPoints: a.signals.map((s) => s.points), observed: basis.observed };
    const want = c.expect;
    assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, got[k]])), want);
    assert.deepEqual(a.signals.map((s) => [s.ruleId, s.status]), c.signals.map((s) => [s[0], s[1]]));
    assert.deepEqual(comp.missing, a.missing);
    assert.equal(a.rulesetVersion, 'ON-2026.12');
    assert.deepEqual(validate(a, ASSESSMENT), [], 'contract Assessment');
  });
}

test('one ruleset version: the pipeline, risk.js and the evidence file agree', () => {
  assert.equal(A.RULESET_VERSION, RISK.RULESET_VERSION);
  assert.notEqual(A.STAGE_VERSION, '0.0.1');
});

test('families and precision for every per-document rule; D-PDF and X-META are one family', () => {
  for (const r of S.RULES) assert.ok(['high', 'medium'].includes(A.precision(r.ruleId)), r.ruleId);
  assert.equal(A.family('D-PDF-01'), 'PDF');
  assert.equal(A.family('X-META-02'), 'PDF');
  assert.equal(A.family('X-PAY-01'), A.family('D-PAY-01'));
  assert.equal(A.family('X-ID-02'), 'ID');
  assert.equal(A.family('D-NEW-07'), 'NEW');
  assert.equal(A.family('file_edited'), 'file_edited');
  assert.equal(A.precision('Z-NEW-01'), null);
  assert.equal(A.precision('X-META-01'), 'medium', 'ADR-004 "M-H" counts as medium until the bench says otherwise');
});

test('policy documents: the browser unit policy types, in its order, with the labels the app shows', () => {
  assert.deepEqual(Object.keys(A.TABLES.policyDocs), POLICY.POLICY_DOC_TYPES);
  const reader = fs.readFileSync(path.join(REPO, 'js', 'doc-reader.js'), 'utf8');
  for (const [k, v] of Object.entries(A.TABLES.policyDocs)) assert.ok(reader.includes(`${k}:'${v.label}'`), k);
  assert.throws(() => A.evaluate([], { policy: { version: 1, requiredDocs: ['passport_photo'] } }), /policy/i);
});

test('bands: the ADR-004 numbers', () => {
  assert.deepEqual(A.TABLES.bands, { medium: 3, high: 8 });
  assert.equal(A.TABLES.familyCap, 10);
  assert.deepEqual([0, 2, 3, 7, 8, 30].map(A.bandFor), ['low', 'low', 'medium', 'medium', 'high', 'high']);
});

test('run() returns the contract Assessment; no outcome; inputs are not mutated', () => {
  const sigs = [signal(['D-MRZ-01', 'fired', 5])];
  const a = A.run(sigs, { missing: ['payslip'], observe: ['D-MRZ-01'] });
  assert.deepEqual(Object.keys(a).sort(), ['band', 'missing', 'rulesetVersion', 'signals']);
  assert.equal(a.band, 'low');
  assert.equal(sigs[0].points, 5, 'input not mutated');
  assert.doesNotMatch(JSON.stringify(a), /outcome|approv|reject|declin|verdict/i);
});
