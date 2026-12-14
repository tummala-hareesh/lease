// Run: node --test tests/*.test.js
// B11 must not break data saved before it. A screening read by the earlier document reader (s.docs with the legacy
// fields, file flags and paystub notes; no s.pipeline) loads from localStorage and renders on every screen. Its
// document check is the legacy one, labelled as the earlier check with how to re-check the files; its evidence file
// export stays the B9a format (version 1).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadApp } = require('./load-app.js');

const T = '2026-11-20T15:00:00.000Z';
const plain = (x) => JSON.parse(JSON.stringify(x));

// The shape the app saved before B11 (store schema 2, js/doc-reader.js readOne records).
function preB11() {
  const s = {
    id: 'scr1', createdAt: T, updatedAt: T, unitId: 'u1', policyVersion: 1, requiredDocs: ['id', 'credit', 'paystub', 'bank', 'lease'],
    applicant: { name: 'Jordan Rivera', email: 'j@example.com', phone: '416-555-0199', address: '1 Old Rd' },
    rental: { property: '14 Elm St, Unit 2, Oakville', rent: '2100', moveIn: '' },
    criteria: { minCredit: 650, refRequired: true, lockedAt: T },
    consents: { credit: { given: true, at: T } }, checks: { identity: { status: 'clear', source: 'ID sighted', date: '2026-11-20' } },
    consentPurposes: { identity: { date: '2026-11-20', how: 'paper', recordedAt: T }, income: { date: '2026-11-20', how: 'paper', recordedAt: T },
      credit: { date: '2026-11-20', how: 'paper', recordedAt: T } },
    credit: { score: '702' }, income: { monthly: '5200' }, decision: { text: '', date: '' }, applicantResponse: '', docCheck: null,
    sourceVerified: { method: '', date: '', steps: [] }, attestation: { given: false, at: null }, docConfirm: { idPhoto: false, employer: false },
    manual: {}, prelim: null, prelimIn: {}, source: null,
    docs: [
      { id: 'd1', fileName: 'licence.jpg', size: 1200, sha256: 'a'.repeat(64), type: 'id', typeAuto: 'id', method: 'ocr', conf: 88, ocrLabel: 'OCR-T',
        readAt: T, f: { kind: "Ontario driver's licence", name: 'Jordan Rivera', expiry: '2025-01-01' }, notes: [], guess: {}, over: {},
        auth: { tier: 'unassessable', flags: [{ level: 'info', title: 'Photo or scan: edits to the image cannot be detected here' }], producer: '' }, nameHit: true },
      { id: 'd2', fileName: 'stub-nov.pdf', size: 3400, sha256: 'b'.repeat(64), type: 'paystub', typeAuto: 'paystub', method: 'text', conf: null,
        readAt: T, f: { employer: 'Acme Robotics Inc.', employee: 'Jordan Rivera', payDate: '2026-11-13', freq: 'biweekly', gross: 2400, net: 1800, monthly: 5200 },
        notes: [{ lvl: 'bad', txt: 'Gross minus deductions does not equal net pay.' }], guess: {}, over: {},
        auth: { tier: 'high', flags: [{ level: 'high', title: 'Saved by an editing tool (Acrobat)' }], producer: 'Acrobat' }, nameHit: true },
      { id: 'd3', fileName: 'bank-oct.pdf', size: 5600, sha256: 'c'.repeat(64), type: 'bank', typeAuto: 'bank', method: 'text', conf: null,
        readAt: T, f: { periodStart: '2026-10-01', periodEnd: '2026-10-31', txCount: 30, payrollCount: 2, payroll: [{ amt: 1700, date: '2026-10-16' }] },
        notes: [], guess: {}, over: {}, auth: { tier: 'clean', flags: [], producer: 'Bank' }, nameHit: true },
    ],
  };
  return { schema: 2, rev: 4, owner: { name: 'Pat Landlord' }, settings: {}, screenings: [s],
    properties: [{ id: 'p1', address: '14 Elm St, Oakville' }], units: [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null,
      policies: [{ version: 1, lockedAt: T, criteria: { minCredit: 650, refRequired: true }, requiredDocs: ['id', 'credit', 'paystub', 'bank', 'lease'] }] }],
    tenancies: [], ledger: [], notices: [], auditLog: [], retainedRecords: [] };
}

function loaded() {
  const a = loadApp({ crypto: webcrypto });
  a.render = () => {}; a.toast = () => {};
  a.localStorage.setItem('lease:v2', JSON.stringify(preB11()));
  a.load();
  const s = a.__app.data.screenings[0];
  a.__app.ui = { view: 'edit', id: s.id, step: 4, dim: 'all' };
  return { a, s };
}
const el = () => ({ innerHTML: '' });

test('pre-B11 saved data loads unchanged: legacy documents kept, no pipeline record invented', () => {
  const { a, s } = loaded();
  assert.equal(a.__app.data.screenings.length, 1);
  assert.equal(s.docs.length, 3);
  assert.equal(s.pipeline, undefined);
});

test('every screen renders a pre-B11 screening without errors', () => {
  const { a, s } = loaded();
  const e = el(); a.renderEditor(e); assert.match(e.innerHTML, /Jordan Rivera/);
  assert.match(e.innerHTML, /stub-nov\.pdf/);
  a.__app.ui = { view: 'report', id: s.id }; const r = el(); a.renderReport(r); assert.match(r.innerHTML, /Evidence file/);
  assert.ok(a.applicantsPageHtml().includes('Jordan Rivera'));
  assert.match(a.unitPageHtml(a.__app.data.units[0]), /Applicants for this unit/);
  assert.ok(a.homePageHtml().length > 0);
});

test('its document check is the legacy one, labelled as the earlier check, with how to re-check', () => {
  const { a, s } = loaded();
  const r = a.riskOf(s);
  assert.equal(r.v2, undefined);
  assert.deepEqual(plain(r.signals.map((x) => x.id).sort()), ['file_edited', 'net_not_deposited', 'payslip_math']);
  const h = a.riskCardHtml(s);
  assert.match(h, /the numbers on the payslip do not add up/);
  assert.match(h, /earlier document check/);
  assert.match(h, /Add the files again/);
});

test('its evidence file export stays version 1 and the applicant copy still works', () => {
  const { a, s } = loaded();
  const ef = a.evidenceModelFor(s, T);
  assert.equal(ef.version, 1);
  assert.ok(!('documents' in ef) && !('assessment' in ef));
  assert.ok(ef.signals.some((x) => x.ruleId === 'payslip_math'));
  assert.ok(a.applicantCopyModel(ef, {}).items.length > 0);
});
