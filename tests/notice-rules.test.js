// Ontario notice rules after Bill 60 (Fighting Delays, Building Faster Act, 2025), in force 2026-09-21.
// N4: every tenancy gets a 7-day termination date for notices given on or after that date (was 14 for monthly/yearly).
// N12: own-use (landlord / family) with >= 120 days' notice needs no compensation; under 120 days, or a purchaser, still 1 month.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');

const R = loadModule('notice-rules');

test('Bill 60 in-force date', () => assert.equal(R.BILL60_DATE, '2026-09-21'));

test('addDays and daysBetween are calendar-day exact, including across DST and month ends', () => {
  assert.equal(R.addDays('2026-10-30', 7), '2026-11-06'); // crosses the Nov 1 DST change
  assert.equal(R.addDays('2027-02-25', 7), '2027-03-04');
  assert.equal(R.daysBetween('2026-12-01', '2027-03-31'), 120);
});

test('N4 is 7 days on or after 2026-09-21', () => {
  assert.equal(R.n4Days('2026-09-21'), 7);
  assert.equal(R.n4TermDate('2026-12-01'), '2026-12-08');
});

test('N4 given before 2026-09-21 kept the old 14 days', () => {
  assert.equal(R.n4Days('2026-09-20'), 14);
  assert.equal(R.n4TermDate('2026-09-01'), '2026-09-15');
});

test('N4 with no date gives no termination date', () => {
  assert.equal(R.n4TermDate(''), '');
  assert.equal(R.n4TermDate(undefined), '');
});

test('N12 minimum termination date is still 60 days', () => {
  assert.equal(R.n12MinTermDate('2026-12-01'), '2027-01-30');
  assert.equal(R.n12MinTermDate(''), '');
});

test('N12 own-use with 120+ days notice needs no compensation', () => {
  for (const who of ['landlord', 'family']) {
    const c = R.n12Compensation({ noticeDate: '2026-12-01', termDate: '2027-03-31', who });
    assert.equal(c.required, false, who);
    assert.equal(c.days, 120);
  }
});

test('N12 own-use under 120 days still needs 1 month', () => {
  const c = R.n12Compensation({ noticeDate: '2026-12-01', termDate: '2027-03-30', who: 'landlord' });
  assert.equal(c.required, true);
  assert.match(c.reason, /120/);
});

test('N12 for a purchaser always needs 1 month, even with 120+ days', () => {
  const c = R.n12Compensation({ noticeDate: '2026-12-01', termDate: '2027-06-30', who: 'purchaser' });
  assert.equal(c.required, true);
  assert.match(c.reason, /purchaser/i);
});

test('N12 served before Bill 60 always needed compensation', () => {
  const c = R.n12Compensation({ noticeDate: '2026-09-01', termDate: '2027-01-31', who: 'landlord' });
  assert.equal(c.required, true);
});

test('N12 with no termination date chosen assumes the 60-day minimum (compensation due)', () => {
  const c = R.n12Compensation({ noticeDate: '2026-12-01', termDate: '', who: 'family' });
  assert.equal(c.required, true);
  assert.equal(c.days, 60);
});

test('N12 with a termination date earlier than 60 days is flagged as too early', () => {
  const c = R.n12Compensation({ noticeDate: '2026-12-01', termDate: '2027-01-15', who: 'landlord' });
  assert.equal(c.tooEarly, true);
});

// Issue #18: checked against the Tribunals Ontario operational update of 2026-09-21
// (tribunalsontario.ca/2026/09/21/ltb-operational-update-legislative-changes-at-the-landlord-and-tenant-board-effective-september-21-2026/).
test('LTB form cutover: old versions refused from 2026-11-30; rules checked 2026-12-01', () => {
  assert.equal(R.FORMS_CUTOVER_DATE, '2026-11-30');
  assert.equal(R.RULES_CHECKED_ON, '2026-12-01');
});

test('forms updated on 2026-09-21 include every form the app drafts except N7', () => {
  for (const f of ['N4', 'N5', 'N8', 'N12', 'N13', 'L1', 'L2']) assert.ok(R.formUpdatedSep21(f), f);
  assert.equal(R.formUpdatedSep21('N7'), false);
});

test('persistent late: rent received more than 7 days late, 3 times within 6 months', () => {
  const rows = [
    { due: '2026-01-01', paidOn: '2026-01-09' }, // 8 days late
    { due: '2026-02-01', paidOn: '2026-02-08' }, // 7 days: not late
    { due: '2026-03-01', paidOn: '2026-03-10' },
    { due: '2026-06-01', paidOn: '2026-06-15' },
  ];
  const r = R.persistentLate(rows);
  assert.deepEqual(r.late.map(x => x.due), ['2026-01-01', '2026-03-01', '2026-06-01']);
  assert.equal(r.maxInSixMonths, 3);
  assert.equal(r.meets, true);
});

test('persistent late: 3 late payments spread over more than 6 months do not meet the test', () => {
  const rows = [
    { due: '2026-01-01', paidOn: '2026-01-20' },
    { due: '2026-04-01', paidOn: '2026-04-20' },
    { due: '2026-07-01', paidOn: '2026-07-20' },
  ];
  const r = R.persistentLate(rows);
  assert.equal(r.maxInSixMonths, 2);
  assert.equal(r.meets, false);
});

test('persistent late: unpaid periods are not counted (that is an N4, not an N8)', () => {
  const r = R.persistentLate([{ due: '2026-01-01', paidOn: '' }, { due: '2026-02-01' }]);
  assert.equal(r.late.length, 0);
  assert.equal(r.meets, false);
});
