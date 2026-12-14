// Data the app saved before B11 (no s.pipeline): one screening read by the earlier document reader. Shared by
// tests/legacy-data.test.js (node) and tests/e2e/smoke.spec.js (a real browser).
'use strict';
const T = '2026-11-20T15:00:00.000Z';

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

module.exports = { preB11, T };
