// ADR-005 5h retention (option A), with an injectable clock. Pure: js/retention.js.
//   decision recorded, applicant not selected:  decision + 90 days  → personal data deleted, minimal record kept
//                                               decision + 365 days → minimal record deleted
//   selected applicant (linked to a tenancy) and lease-only records: exempt (they belong to the tenancy)
//   no decision: never deleted automatically; a gentle reminder after 180 days
// Every deletion writes a receipt (counts, no personal data) to data.auditLog.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadModule } = require('./load-extractors');
const { loadApp } = require('./load-app');

const R = loadModule('retention');
const PII = /Jordan|Rivera|jordan@|416-555|Rejected because|Bank of Nowhere|4500/;

function screening(id, decisionDate, extra = {}) {
  return {
    id, createdAt: '2026-11-01T12:00:00.000Z', unitId: 'u1', policyVersion: 2,
    applicant: { name: 'Jordan Rivera', email: 'jordan@x.ca', phone: '416-555-0199', address: '1 Old Rd' },
    rental: { property: '14 Elm St, Unit 2, Oakville', rent: '2000', moveIn: '' },
    criteria: { minCredit: 650, refRequired: true, lockedAt: '2026-11-01T12:00:00.000Z' },
    consents: { credit: { given: true, at: '2026-11-02T12:00:00.000Z' } },
    checks: { identity: { status: 'clear', source: 'ID sighted', date: '2026-11-02', note: 'Ontario DL' } },
    credit: { score: '702' }, income: { monthly: '4500' },
    decision: { text: 'Rejected because another applicant applied first.', date: decisionDate || '' },
    applicantResponse: 'I can explain', docs: [
      { id: 'd1', type: 'paystub', fileName: 'paystub-jordan.pdf', f: { employer: 'Bank of Nowhere', net: 4500 } },
      { id: 'd2', type: 'paystub', fileName: 'paystub2.pdf', f: { net: 4500 } },
      { id: 'd3', type: 'id', fileName: 'id.jpg', f: { name: 'Jordan Rivera' } }],
    agreement: { generatedAt: null }, ...extra,
  };
}
function store(screenings, more = {}) {
  return { schema: 2, rev: 3, screenings, properties: [], units: [], tenancies: [], ledger: [], notices: [], auditLog: [], owner: {}, ownerProfiles: [], settings: {}, ...more };
}
const signalsOf = () => ({ ruleset: '2026-12', fired: ['payslip_math'], passed: ['name_mismatch', 'mrz_failed'] });
const run = (d, now) => R.applyRetention(d, now, { signalsOf });

test('the retention periods are 90 days and 365 days; reminder after 180 days', () => {
  assert.equal(R.RETENTION.reduceAfterDays, 90);
  assert.equal(R.RETENTION.deleteAfterDays, 365);
  assert.equal(R.RETENTION.reminderAfterDays, 180);
});

test('boundary: day 89 keeps everything, day 90 reduces to the minimal record', () => {
  const d = store([screening('s1', '2027-01-01')]);
  let r = run(d, '2027-03-31T23:59:00.000Z');
  assert.equal(r.receipts.length, 0); assert.equal(r.data.screenings.length, 1);
  r = run(d, '2027-04-01');
  assert.equal(r.receipts.length, 1); assert.equal(r.receipts[0].type, 'retention_reduced');
  assert.equal(r.data.screenings.length, 0);
  assert.equal(r.data.retainedRecords.length, 1);
});

test('the minimal record: decision date, document types, signal ids, policy version, reason flag; no personal data', () => {
  const r = run(store([screening('s1', '2027-01-01')]), '2027-04-01');
  const m = r.data.retainedRecords[0];
  assert.deepEqual(m, {
    id: 's1', kind: 'applicant_minimal', decisionDate: '2027-01-01', reducedOn: '2027-04-01', deleteOn: '2028-01-01',
    unitId: 'u1', policyVersion: 2, docTypes: ['id', 'paystub'], reasonRecorded: true,
    signals: { ruleset: '2026-12', fired: ['payslip_math'], passed: ['name_mismatch', 'mrz_failed'] },
  });
  assert.doesNotMatch(JSON.stringify(r.data), PII);
});

test('a decision with no reason text records reasonRecorded: false', () => {
  const s = screening('s1', '2027-01-01'); s.decision.text = '  ';
  assert.equal(run(store([s]), '2027-04-01').data.retainedRecords[0].reasonRecorded, false);
});

test('the input is not changed (pure)', () => {
  const d = store([screening('s1', '2027-01-01')]); const before = JSON.stringify(d);
  run(d, '2027-06-01');
  assert.equal(JSON.stringify(d), before);
});

test('boundary: the minimal record stays on day 364 and is deleted on day 365, with a receipt', () => {
  const once = run(store([screening('s1', '2027-01-01')]), '2027-04-01').data;
  let r = run(once, '2027-12-31');
  assert.equal(r.receipts.length, 0, 'already reduced: nothing more to do'); assert.equal(r.data.retainedRecords.length, 1);
  r = run(once, '2028-01-01');
  assert.equal(r.data.retainedRecords.length, 0);
  assert.deepEqual(r.receipts.map(x => x.type), ['retention_deleted']);
  assert.equal(r.receipts[0].ref, 'screening:s1');
});

test('already-reduced records: running again on the same day is a no-op', () => {
  const once = run(store([screening('s1', '2027-01-01')]), '2027-04-01').data;
  const again = run(once, '2027-04-01');
  assert.equal(again.receipts.length, 0);
  assert.deepEqual(again.data, once);
});

test('a decision older than a year is reduced and deleted in one run (two receipts)', () => {
  const r = run(store([screening('s1', '2025-01-01')]), '2027-01-01');
  assert.deepEqual(r.receipts.map(x => x.type), ['retention_reduced', 'retention_deleted']);
  assert.equal(r.data.screenings.length, 0); assert.equal(r.data.retainedRecords.length, 0);
});

test('receipts hold counts and no personal data, and are appended to the audit log', () => {
  const d = store([screening('s1', '2027-01-01')], { auditLog: [{ at: 'x', type: 'policy_created', ref: 'unit:u1@v1' }] });
  const r = run(d, '2027-04-01');
  const rc = r.receipts[0];
  assert.equal(rc.at, '2027-04-01'); assert.equal(rc.ref, 'screening:s1');
  assert.deepEqual(rc.counts, { documents: 3, checks: 1, consents: 1 });
  assert.equal(r.data.auditLog.length, 2);
  assert.deepEqual(r.data.auditLog[1], rc);
  assert.doesNotMatch(JSON.stringify(r.receipts), PII);
});

test('the selected applicant (linked to a tenancy) and lease-only records are exempt', () => {
  const sel = screening('sel', '2026-01-01', { tenancyId: 't1' });
  const viaTenancy = screening('via', '2026-01-01');
  const leaseOnly = screening('lo', '2026-01-01', { leaseOnly: true });
  const d = store([sel, viaTenancy, leaseOnly], { tenancies: [{ id: 't1', screeningId: 'sel' }, { id: 't2', screeningId: 'via' }] });
  const r = run(d, '2028-01-01');
  assert.equal(r.receipts.length, 0);
  assert.equal(r.data.screenings.length, 3);
});

test('a screening whose tenancyId points at nothing is not treated as selected', () => {
  const r = run(store([screening('s1', '2027-01-01', { tenancyId: 'gone' })]), '2027-04-01');
  assert.equal(r.receipts.length, 1);
});

test('no decision: never deleted automatically, even years later', () => {
  const none = screening('n1', ''); const textOnly = screening('n2', ''); textOnly.decision = { text: 'Declined', date: '' };
  const bad = screening('n3', 'not a date');
  const r = run(store([none, textOnly, bad]), '2030-01-01');
  assert.equal(r.receipts.length, 0); assert.equal(r.data.screenings.length, 3);
});

test('schedule: what will be reduced/deleted and when, plus a gentle reminder after 180 days with no decision', () => {
  const d = store([screening('a', '2027-01-01'), screening('b', '2027-01-01'), screening('c', '2027-01-05'),
    screening('n', '', { createdAt: '2026-07-04T12:00:00.000Z' }), screening('m', '', { createdAt: '2026-07-05T12:00:00.000Z' })]);
  const sch = R.retentionSchedule(d, '2026-12-31');
  assert.deepEqual(sch.reduce, [{ on: '2027-04-01', count: 2 }, { on: '2027-04-05', count: 1 }]);
  assert.deepEqual(sch.remove, []);
  assert.deepEqual(sch.reminders.map(x => x.id), ['n'], 'day 180 reminds, day 179 does not');
  const later = run(d, '2027-04-01').data;
  assert.deepEqual(R.retentionSchedule(later, '2027-04-01').remove, [{ on: '2028-01-01', count: 2 }]);
});

test('scheduleText: "2 applicant files will be reduced on …"', () => {
  const lines = R.scheduleLines({ reduce: [{ on: '2027-03-03', count: 2 }], remove: [{ on: '2028-01-01', count: 1 }], reminders: [] }, d => d);
  assert.deepEqual(lines, ['2 applicant files will be reduced on 2027-03-03', '1 minimal record will be deleted on 2028-01-01']);
});

/* ---------- in the app: load, rollback write-through, backup ---------- */
function app() { const a = loadApp(); a.render = () => {}; a.toast = () => {}; return a; }
function seed(a, screenings, more) {
  const d = store(screenings, more);
  a.localStorage.setItem('lease:v2', JSON.stringify(d));
  a.localStorage.setItem('tenantScreening:v1', JSON.stringify({ screenings, owner: {}, ownerProfiles: [], settings: {} }));
}

test('app: retention runs on load and the v1 rollback copy does not bring deleted data back', () => {
  const a = app();
  seed(a, [screening('s1', '2027-01-01'), screening('keep', '')]);
  a.load();
  const n = a.runRetentionOnLoad('2027-04-02');
  assert.equal(n, 1);
  assert.equal(a.__app.data.screenings.length, 1);
  const v2 = JSON.parse(a.localStorage.getItem('lease:v2')), v1 = a.localStorage.getItem('tenantScreening:v1');
  assert.deepEqual(v2.screenings.map(s => s.id), ['keep'], 'saved store no longer holds the reduced screening');
  assert.equal(v2.retainedRecords.length, 1);
  assert.equal(JSON.parse(v1).screenings.map(s => s.id).join(), 'keep', 'rollback copy rewritten without the reduced screening');
  // Rollback scenario: lease:v2 is lost and the app migrates from the v1 copy again.
  a.localStorage.removeItem('lease:v2');
  a.load();
  assert.deepEqual(a.__app.data.screenings.map(s => s.id), ['keep']);
});

test('app: never deletes when saved data could not be read (load error)', () => {
  const a = app();
  seed(a, [screening('s1', '2027-01-01')]);
  a.localStorage.setItem('lease:v2', '{not json');
  a.load();
  assert.equal(a.runRetentionOnLoad('2028-06-01'), 0);
  assert.equal(a.localStorage.getItem('lease:v2'), '{not json');
  assert.match(a.localStorage.getItem('tenantScreening:v1'), /Jordan Rivera/);
});

test('app: "Run retention now" uses the given clock and toasts a summary', () => {
  const a = app(); const msgs = []; a.toast = m => msgs.push(m);
  seed(a, [screening('s1', '2027-01-01')]);
  a.load();
  a.runRetentionNow('2027-04-01');
  assert.equal(a.__app.data.screenings.length, 0);
  assert.equal(a.__app.data.retainedRecords.length, 1);
  assert.match(msgs.join(' '), /1 applicant file reduced/);
  a.runRetentionNow('2027-04-01');
  assert.match(msgs[msgs.length - 1], /Nothing to delete/);
});

test('app: Settings > Your data shows the schedule, reminders and the "Run retention now" button', () => {
  const a = app();
  const today = a.todayISO();
  const ago = n => { const t = new Date(today + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - n); return t.toISOString(); };
  a.__app.data = store([screening('s1', ago(10).slice(0, 10)), screening('old', '', { createdAt: ago(200) })]);
  const h = a.settingsPageHtml();
  assert.match(h, /runRetentionNow\(\)/);
  assert.match(h, /1 applicant file will be reduced on/);
  assert.match(h, /1 applicant file has no decision after 180 days/);
});

test('app: the encrypted backup is made from the store, so it holds nothing retention removed', async () => {
  const a = app();
  seed(a, [screening('s1', '2027-01-01')]);
  a.load(); a.runRetentionOnLoad('2027-04-01');
  const env = { crypto: webcrypto, isSecureContext: true };
  const B = loadModule('backup');
  const file = await B.encryptBackup(a.__app.data, 'correct horse battery', env, { iterations: 1000 });
  const back = await B.decryptBackup(file, 'correct horse battery', env);
  assert.doesNotMatch(JSON.stringify(back), PII);
  assert.equal(back.retainedRecords.length, 1);
  // and the export button really encrypts the in-memory store
  assert.match(a.exportEncryptedBackup.toString(), /encryptBackup\(data,/);
});
