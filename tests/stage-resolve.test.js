// Run: node --test tests/*.test.js
// B7 stage 4 Resolve (ADR-002): js/pipeline/resolve.js turns names, dates of birth, addresses, employers and deposit
// payers into Comparisons {field, docA, docB, level}. Done when tricky-name variants resolve and nothing produces a
// false conflict; unreadable inputs are `unknown`. Same corpus as selfhost/tests/test_stage_resolve.py; JS = Python
// is checked by selfhost/tests/test_resolve_parity.py (it runs tests/pipeline-resolve-cli.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const bench = require('./pipeline-bench.js');
const { validate, schema } = require('./json-schema.js');
const R = require(path.join(__dirname, '..', 'js', 'pipeline', 'resolve.js'));

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const CORPUS = readJson(path.join(__dirname, 'parity', 'resolve-cases.json'));
const COMPARATORS = { name: R.compareNames, dateOfBirth: R.compareDob, address: R.compareAddresses,
  employer: R.compareEmployers, depositPayer: R.comparePayer };

test('stage is versioned past the stub; six ADR-002 levels', () => {
  assert.notEqual(R.STAGE_VERSION, '0.0.1');
  assert.deepEqual(R.LEVELS, ['exact', 'equivalent', 'compatible', 'partial', 'conflict', 'unknown']);
});

for (const [kind, fn] of Object.entries(COMPARATORS)) {
  test(`comparator corpus: ${kind}`, () => {
    for (const c of CORPUS[kind]) assert.equal(fn(c.a, c.b), c.level, `${c.why}: ${JSON.stringify(c.a)}`);
    if (kind !== 'depositPayer') {
      for (const c of CORPUS[kind]) assert.equal(fn(c.a, c.b), fn(c.b, c.a), `symmetric: ${c.why}`);
    }
  });
}

const doc = (id, type) => ({ id, type, typeConfidence: 1, source: 'pdf_text', sha256: '0'.repeat(64) });
const f = (docId, name, value, confidence = 1) => ({ docId, name, value, page: null, bbox: null, extractor: 'test',
  confidence, editedByUser: false, originalValue: null });
const levels = (cs) => cs.map((c) => [c.field, c.docA, c.docB, c.level]);

test('run: each attribute pairwise in document order; payroll provider abstains', () => {
  const docs = [doc('pp', 'passport'), doc('dl', 'drivers_licence'), doc('ps', 'payslip'), doc('bs', 'bank_statement')];
  const fields = [f('pp', 'surname', 'Okafor-Mensah'), f('pp', 'givenNames', 'Kwame Adjei'),
    f('pp', 'dateOfBirth', '1985-11-04'), f('dl', 'name', 'Kwame Adjei Okafor-Mensah'),
    f('dl', 'dateOfBirth', '1985-11-04'), f('dl', 'address', '1209 Heron Bay Road, Unit 6, Mississauga, ON L5B 0Z8'),
    f('ps', 'employee', 'Kwame Okafor-Mensah'), f('ps', 'employer', 'Brambleton Logistics Ltd.'),
    f('bs', 'accountHolder', 'KWAME ADJEI OKAFOR-MENSAH'),
    f('bs', 'transactions[0].description', 'PAYROLL DEP MAPLE PAYROLL CO'), f('bs', 'transactions[0].amount', 725.77),
    f('bs', 'transactions[1].description', 'E-TRANSFER SENT RENT'), f('bs', 'transactions[1].amount', -1875)];
  const out = R.run(docs, fields);
  const S = schema('Comparison');
  for (const c of out) assert.deepEqual(validate(c, S), []);
  assert.deepEqual(levels(out), [
    ['name', 'pp', 'dl', 'exact'], ['name', 'pp', 'ps', 'compatible'], ['name', 'pp', 'bs', 'exact'],
    ['name', 'dl', 'ps', 'compatible'], ['name', 'dl', 'bs', 'exact'], ['name', 'ps', 'bs', 'compatible'],
    ['dateOfBirth', 'pp', 'dl', 'exact'], ['depositPayer', 'ps', 'bs', 'unknown']]);
});

test('run: unreadable or low-confidence inputs are unknown, never a guess', () => {
  const docs = [doc('pp', 'passport'), doc('dl', 'drivers_licence'), doc('ph', 'passport')];
  const fields = [f('pp', 'surname', 'Bélanger'), f('pp', 'givenNames', 'Émilie Josée'),
    f('pp', 'dateOfBirth', '1991-06-23'), f('dl', 'name', 'Émilie Josée Bélanger', 0.5),
    f('dl', 'dateOfBirth', '23/06/1991', 0.5), f('ph', 'mrz', null, 0)];
  assert.deepEqual(levels(R.run(docs, fields)), [
    ['name', 'pp', 'dl', 'unknown'], ['name', 'pp', 'ph', 'unknown'], ['name', 'dl', 'ph', 'unknown'],
    ['dateOfBirth', 'pp', 'dl', 'unknown'], ['dateOfBirth', 'pp', 'ph', 'unknown'],
    ['dateOfBirth', 'dl', 'ph', 'unknown']]);
});

test('run: two employers are not a conflict, a letter from an employer with no payslips is', () => {
  const docs = [doc('a1', 'payslip'), doc('b1', 'payslip'), doc('a2', 'payslip'), doc('lt', 'employment_letter')];
  const orchard = 'Orchard Lane Dental Studio Professional Corporation';
  const fields = [f('a1', 'employer', orchard), f('b1', 'employer', 'Copperkettle Bakery Co-operative Inc.'),
    f('a2', 'employer', orchard), f('lt', 'employer', orchard)];
  const emp = (fs) => levels(R.run(docs, fs)).filter((x) => x[0] === 'employer');
  assert.deepEqual(emp(fields), [['employer', 'a1', 'a2', 'exact'], ['employer', 'a1', 'lt', 'exact'],
    ['employer', 'a2', 'lt', 'exact']]);
  fields[3] = f('lt', 'employer', 'Northwind Trading Ltd.');
  assert.deepEqual(emp(fields), [['employer', 'a1', 'a2', 'exact'], ['employer', 'a1', 'lt', 'conflict'],
    ['employer', 'b1', 'lt', 'conflict'], ['employer', 'a2', 'lt', 'conflict']]);
});

test('run: genuine date-of-birth mismatch between IDs is a conflict', () => {
  const docs = [doc('pp', 'passport'), doc('dl', 'drivers_licence')];
  const fields = [f('pp', 'mrzSurname', 'VENKATARAMAN'), f('pp', 'mrzGivenNames', 'ANJALI RAO'),
    f('pp', 'mrzDateOfBirth', '1994-09-02'), f('dl', 'name', 'Anjali Rao Venkataraman'),
    f('dl', 'dateOfBirth', '1994-09-03')];
  assert.deepEqual(levels(R.run(docs, fields)), [['name', 'pp', 'dl', 'exact'],
    ['dateOfBirth', 'pp', 'dl', 'conflict']]);
});

/* ---------------- fixtures: extract -> normalize -> resolve, against expected/comparisons.json ---------------- */
function fixtureInputs(base) {
  const man = Object.fromEntries(readJson(path.join(base, 'manifest.json')).documents.map((m) => [m.id, m]));
  const cases = Object.fromEntries(bench.cases().filter((c) => c.base === base).map((c) => [c.doc.id, c]));
  const docs = readJson(path.join(base, 'expected', 'documents.json')).filter((d) => man[d.id].role === 'primary');
  return { docs, fields: docs.flatMap((d) => bench.runCase(cases[d.id])) };
}

const BASES = [...new Set(bench.cases().map((c) => c.base))];

test('every fixture: comparisons equal expected/comparisons.json and validate against schema/Comparison.json', () => {
  assert.ok(BASES.length >= 6 + 16);
  const S = schema('Comparison');
  for (const base of BASES) {
    const { docs, fields } = fixtureInputs(base);
    const got = R.run(docs, fields);
    const want = readJson(path.join(base, 'expected', 'comparisons.json'));
    assert.deepEqual(got, want, path.basename(base));
    for (const c of want) assert.deepEqual(validate(c, S), [], path.basename(base));
  }
});

// Tamper signal -> the only Comparison field allowed to conflict in its variant (B8b: name, employer, payer tampers).
const CONFLICT_FIELD = { 'X-ID-01': 'name', 'X-ID-04': 'name', 'X-EMP-01': 'employer', 'X-PAY-02': 'depositPayer' };

test('no false conflicts: personas and tricky variants have none; tampers only in their own field', () => {
  for (const base of BASES) {
    const conflicts = readJson(path.join(base, 'expected', 'comparisons.json')).filter((c) => c.level === 'conflict');
    const vPath = path.join(base, 'variant.json');
    const v = fs.existsSync(vPath) ? readJson(vPath) : { kind: 'persona', expectedSignals: [] };
    const fields = new Set(v.expectedSignals.filter((r) => CONFLICT_FIELD[r]).map((r) => CONFLICT_FIELD[r]));
    if (v.expectedSignals.includes('X-ID-02')) {
      assert.deepEqual(conflicts, [{ field: 'dateOfBirth', docA: 'passport', docB: 'drivers_licence', level: 'conflict' }]);
    } else if (fields.size) {
      assert.ok(conflicts.length, path.basename(base));
      assert.deepEqual(new Set(conflicts.map((c) => c.field)), fields, path.basename(base));
    } else assert.deepEqual(conflicts, [], path.basename(base));
  }
});
