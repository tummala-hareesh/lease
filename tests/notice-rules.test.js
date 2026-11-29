// Ontario notice rules after Bill 60 (Fighting Delays, Building Faster Act, 2025), in force 2026-09-21.
// N4: every tenancy gets a 7-day termination date for notices given on or after that date (was 14 for monthly/yearly).
// N12: own-use (landlord / family) with >= 120 days' notice needs no compensation; under 120 days, or a purchaser, still 1 month.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBlock } = require('./load-extractors');

const R = loadBlock('/* ---------- notice rules ---------- */', '/* ---------- end notice rules ---------- */',
  ['BILL60_DATE', 'addDays', 'daysBetween', 'n4Days', 'n4TermDate', 'n12MinTermDate', 'n12Compensation']);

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
