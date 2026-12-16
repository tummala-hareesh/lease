// Run: node --test tests/*.test.js
// js/pipeline/normalize.js (stage 3): SIN removal (ADR-005 5g, same rule as selfhost/.../stages/normalize.py and
// selfhost/tests/test_normalize_sin.py) and value typing.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const N = require(path.join(__dirname, '..', 'js', 'pipeline', 'normalize.js'));

const LUHN_OK = '046454286'; // SIN-shaped and Luhn-valid (well-known specimen number)
const doc = (id, type) => ({ id, type, typeConfidence: 1, source: 'pdf_text', sha256: '0'.repeat(64) });
const f = (name, value, docId, extra = {}) => ({ docId, name, value, page: null, bbox: null, extractor: 'pdf_text',
  confidence: 1, editedByUser: false, originalValue: null, ...extra });
const names = (fs) => fs.map((x) => x.name);

test('SIN: bank account number that passes Luhn is kept', () => {
  const out = N.run([f('accountNumber', LUHN_OK, 'b1'), f('account_number', '046-454-286', 'b1'),
    f('closingBalance', 1200.5, 'b1')], [doc('b1', 'bank_statement')]);
  assert.deepEqual(names(out), ['accountNumber', 'account_number', 'closingBalance']);
});

test('SIN: SIN-named field dropped on any document type', () => {
  const out = N.run([f('sin', 'x', 'b1'), f('socialInsuranceNumber', LUHN_OK, 'u1'), f('tenant_sin', 'y', 'u1'),
    f('nas', LUHN_OK, 'u1'), f('employer', 'Quillfeather Analytics Inc.', 'u1')],
  [doc('b1', 'bank_statement'), doc('u1', 'unknown')]);
  assert.deepEqual(names(out), ['employer']);
});

test('SIN: shape-only values dropped on T4, NOA and payslip; labelled values anywhere', () => {
  let out = N.run([f('box_12', '046 454 286', 't'), f('ref', LUHN_OK, 'n'), f('employee_id', LUHN_OK, 'p'),
    f('gross', 2400.0, 'p')], [doc('t', 't4'), doc('n', 'notice_of_assessment'), doc('p', 'payslip')]);
  assert.deepEqual(names(out), ['gross']);
  out = N.run([f('line_7', 'SIN: 046 454 286', 'l'), f('line_8', 'NAS 046-454-286', 'l'),
    f('line_9', 'Social insurance number 046454286', 'u'), f('reference', LUHN_OK, 'l'),
    f('employer', 'Quillfeather Analytics Inc.', 'l')], [doc('l', 'employment_letter'), doc('u', 'unknown')]);
  assert.deepEqual(names(out), ['reference', 'employer']);
  assert.deepEqual(names(N.run([f('employee_id', '046454287', 'p')], [doc('p', 'payslip')])), ['employee_id']);
});

test('typing: dates, money, frequency, names, addresses, nationality', () => {
  const D = [doc('d', 'passport')];
  const v = (name, value) => N.run([f(name, value, 'd')], D)[0].value;
  assert.equal(v('payDate', '2026-03-13'), '2026-03-13');
  assert.equal(v('payDate', '2026/03/13'), '2026-03-13');
  assert.equal(v('periodStart', '01 Mar 2026'), '2026-03-01');
  assert.equal(v('letterDate', 'April 10, 2026'), '2026-04-10');
  assert.equal(v('dateOfBirth', '23 JUN 1991'), '1991-06-23');
  assert.equal(v('gross', '14,400.00'), 14400);
  assert.equal(v('transactions[3].amount', '-1,650.00'), -1650);
  assert.equal(v('rate', '$24.50'), 24.5);
  assert.equal(v('frequency', 'Bi-weekly'), 'biweekly');
  assert.equal(v('frequency', 'Semi-monthly'), 'semimonthly');
  assert.equal(v('surname', 'BÉLANGER'), 'Bélanger');
  assert.equal(v('surname', 'OKAFOR-MENSAH'), 'Okafor-Mensah');
  assert.equal(v('employee', 'A. R. Venkataraman'), 'A. R. Venkataraman');
  assert.equal(v('name', 'BÉLANGER, ÉMILIE JOSÉE'), 'Émilie Josée Bélanger');
  assert.equal(v('address', '1209 HERON BAY ROAD, UNIT 6, MISSISSAUGA, ON L5B 0Z8'),
    '1209 Heron Bay Road, Unit 6, Mississauga, ON L5B 0Z8');
  assert.equal(v('nationality', 'CANADIAN / CANADIENNE'), 'CAN');
  assert.equal(v('nationality', 'UTOPIAN (ICAO SPECIMEN STATE)'), 'UTO');
});

test('typing: unparseable value kept as printed with confidence capped at 0.5; corrections keep originalValue', () => {
  const D = [doc('d', 'payslip')];
  const [bad] = N.run([f('payDate', 'next Friday', 'd')], D);
  assert.equal(bad.value, 'next Friday');
  assert.equal(bad.confidence, 0.5);
  const [fixed] = N.run([f('gross', '2,500.00', 'd', { editedByUser: true, originalValue: '2,400.00' })], D);
  assert.equal(fixed.value, 2500);
  assert.equal(fixed.originalValue, '2,400.00');
  assert.equal(fixed.editedByUser, true);
});

test('typing: MRZ dates use 20YY for expiry and the expiry to pick the birth century', () => {
  const fs = N.run([f('mrzDateOfBirth', '910623', 'd'), f('mrzExpiryDate', '290501', 'd')], [doc('d', 'passport')]);
  assert.deepEqual(fs.map((x) => x.value), ['1991-06-23', '2029-05-01']);
  const kid = N.run([f('mrzDateOfBirth', '200115', 'd'), f('mrzExpiryDate', '300101', 'd')], [doc('d', 'passport')]);
  assert.equal(kid[0].value, '2020-01-15');
});
