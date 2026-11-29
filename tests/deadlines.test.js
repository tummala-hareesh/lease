// Ontario tenancy dates shown on Home. Pure: js/deadlines.js.
// Rent increase (RTA ss.119, 116, 120; O. Reg. 516/06): 12 months since the tenancy began or the last increase,
// at least 90 days' written notice (N1), capped by the yearly guideline unless the unit was first occupied as a
// residence after 2018-11-15 (s.6.1). A fixed term ending does not end the tenancy (s.38).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');

const D = loadModule('deadlines');

test('calendar helpers', () => {
  assert.equal(D.dlAddMonths('2026-03-15', 12), '2027-03-15');
  assert.equal(D.dlAddMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(D.dlAddMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(D.dlAddDays('2027-04-01', -90), '2027-01-01');
  assert.equal(D.dlDaysBetween('2026-12-01', '2026-12-31'), 30);
});

test('guideline by the year the increase takes effect', () => {
  assert.equal(D.guidelineFor('2026-06-01'), 2.1);
  assert.equal(D.guidelineFor('2027-04-01'), 1.9);
  assert.equal(D.guidelineFor('2031-01-01'), null);
});

test('rent increase: 12 months from start, N1 at least 90 days before', () => {
  const r = D.rentIncrease({ start: '2026-04-01', rentHistory: [{ from: '2026-04-01', amount: 2000 }] }, { rentControlExempt: false }, '2026-12-01');
  assert.equal(r.earliest, '2027-04-01');
  assert.equal(r.serveBy, '2027-01-01');
  assert.equal(r.guideline, 1.9);
  assert.equal(r.currentRent, 2000);
  assert.equal(r.maxRent, 2038);
});

test('rent increase counts from the last increase, not the start', () => {
  const t = { start: '2024-01-01', lastIncreaseDate: '2026-02-01', rentHistory: [{ from: '2024-01-01', amount: 1800 }, { from: '2026-02-01', amount: 1850 }] };
  const r = D.rentIncrease(t, { rentControlExempt: false }, '2026-10-01');
  assert.equal(r.earliest, '2027-02-01');
  assert.equal(r.serveBy, '2026-11-03');
  assert.equal(r.currentRent, 1850);
});

test('last increase is read from rent history when lastIncreaseDate is missing', () => {
  const t = { start: '2024-01-01', rentHistory: [{ from: '2024-01-01', amount: 1800 }, { from: '2025-09-01', amount: 1850 }] };
  assert.equal(D.rentIncrease(t, { rentControlExempt: false }, '2026-12-01').earliest, '2027-03-01');
  assert.equal(D.rentIncrease(t, { rentControlExempt: false }, '2026-05-01').earliest, '2026-09-01');
});

test('if the 12 months have passed, the earliest increase is 90 days from today (serve now)', () => {
  const r = D.rentIncrease({ start: '2023-01-01', rentHistory: [{ from: '2023-01-01', amount: 1500 }] }, { rentControlExempt: false }, '2026-12-01');
  assert.equal(r.serveBy, '2026-12-01');
  assert.equal(r.earliest, '2027-03-01');
});

test('exempt units have no cap but the same timing; unknown exemption is flagged', () => {
  const t = { start: '2026-04-01', rentHistory: [{ from: '2026-04-01', amount: 2000 }] };
  const ex = D.rentIncrease(t, { rentControlExempt: true }, '2026-12-01');
  assert.equal(ex.capped, false); assert.equal(ex.maxRent, null); assert.equal(ex.earliest, '2027-04-01');
  const un = D.rentIncrease(t, { rentControlExempt: null }, '2026-12-01');
  assert.equal(un.exemptUnknown, true); assert.equal(un.capped, true);
});

test('no start date or rent: cannot work it out', () => {
  assert.equal(D.rentIncrease({ start: '', rentHistory: [] }, {}, '2026-12-01'), null);
});

const base = () => ({
  owner: { name: 'Owner', address: '9 Home Rd' }, lastBackupAt: '2026-11-25T10:00:00Z',
  properties: [{ id: 'p1', address: '14 Elm St' }],
  units: [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: false }],
  tenancies: [{ id: 't1', unitId: 'u1', tenants: [{ name: 'Jo' }], start: '2026-04-01', term: 'fixed', fixedTermEnd: '2027-03-31',
    rentHistory: [{ from: '2026-04-01', amount: 2000 }], endedOn: null }],
  screenings: [],
});

test('Home items: rent increase, term ending, sorted and bucketed', () => {
  const items = D.attentionItems(base(), '2026-12-01');
  const n1 = items.find(i => i.kind === 'rent_increase');
  assert.equal(n1.bucket, 'month');
  assert.equal(n1.due, '2027-01-01');
  assert.match(n1.title, /Unit 2/);
  assert.match(n1.detail, /1\.9%/);
  const term = items.find(i => i.kind === 'term_end');
  assert.equal(term.due, '2027-03-31');
  assert.match(term.detail, /month to month/);
  assert.ok(items.map(i => i.due).every((d, i, a) => !i || a[i - 1] <= d), 'sorted by date');
});

test('buckets: now (≤7 days or past), month (≤31), later (≤120); beyond 120 days hidden', () => {
  assert.equal(D.bucketFor('2026-12-01', '2026-11-20'), 'now');
  assert.equal(D.bucketFor('2026-12-01', '2026-12-08'), 'now');
  assert.equal(D.bucketFor('2026-12-01', '2026-12-20'), 'month');
  assert.equal(D.bucketFor('2026-12-01', '2027-03-01'), 'later');
  assert.equal(D.bucketFor('2026-12-01', '2027-06-01'), null);
});

test('unknown rent-control status asks once per unit with a current tenancy', () => {
  const d = base(); d.units[0].rentControlExempt = null;
  const q = D.attentionItems(d, '2026-12-01').filter(i => i.kind === 'exempt_unknown');
  assert.equal(q.length, 1); assert.equal(q[0].unitId, 'u1');
});

test('backup reminder: never, or older than 30 days', () => {
  const d = base(); d.lastBackupAt = null;
  assert.ok(D.attentionItems(d, '2026-12-01').some(i => i.kind === 'backup' && /never/i.test(i.title)));
  d.lastBackupAt = '2026-10-01T00:00:00Z';
  assert.ok(D.attentionItems(d, '2026-12-01').some(i => i.kind === 'backup' && /61 days/.test(i.title)));
  d.lastBackupAt = '2026-11-25T00:00:00Z';
  assert.ok(!D.attentionItems(d, '2026-12-01').some(i => i.kind === 'backup'));
});

test('no backup nag for a brand-new empty store', () => {
  const items = D.attentionItems({ owner: {}, lastBackupAt: null, units: [], tenancies: [], screenings: [], properties: [] }, '2026-12-01');
  assert.ok(!items.some(i => i.kind === 'backup'));
});

test('tenancy starting within 14 days', () => {
  const d = base(); d.tenancies[0].start = '2026-12-10'; d.tenancies[0].rentHistory = [{ from: '2026-12-10', amount: 2000 }];
  const s = D.attentionItems(d, '2026-12-01').find(i => i.kind === 'tenancy_start');
  assert.equal(s.bucket, 'month'); assert.match(s.title, /starts/i);
});

test('applicants waiting: incomplete or flagged screenings without a tenancy, last 60 days', () => {
  const d = base();
  d.screenings = [
    { id: 'a', createdAt: '2026-11-20T00:00:00Z' }, { id: 'b', createdAt: '2026-11-21T00:00:00Z' },
    { id: 'c', createdAt: '2026-11-21T00:00:00Z', tenancyId: 't1' }, { id: 'd', createdAt: '2026-06-01T00:00:00Z' },
    { id: 'e', createdAt: '2026-11-22T00:00:00Z' },
  ];
  const outcome = { a: 'incomplete', b: 'review', c: 'review', d: 'review', e: 'met' };
  const w = D.attentionItems(d, '2026-12-01', { outcomeOf: s => outcome[s.id] }).find(i => i.kind === 'applicants');
  assert.match(w.title, /2 applicants/);
  assert.equal(w.action.href, '#/applicants');
});

test('owner details missing is a setup item', () => {
  const d = base(); d.owner = { name: '', address: '' };
  assert.ok(D.attentionItems(d, '2026-12-01').some(i => i.kind === 'owner_missing'));
});

test('ended tenancies produce nothing', () => {
  const d = base(); d.tenancies[0].endedOn = '2026-11-01';
  assert.ok(!D.attentionItems(d, '2026-12-01').some(i => ['rent_increase', 'term_end'].includes(i.kind)));
});

test('next date when nothing is due soon', () => {
  const d = base(); d.tenancies[0].fixedTermEnd = ''; d.tenancies[0].start = '2026-11-01';
  d.tenancies[0].rentHistory = [{ from: '2026-11-01', amount: 2000 }];
  assert.deepEqual(D.attentionItems(d, '2026-12-01').filter(i => i.bucket), []);
  const nx = D.nextDate(d, '2026-12-01');
  assert.equal(nx.due, '2027-08-03'); // serve N1 by: 2027-11-01 minus 90 days
});

test('unpaid rent is a "now" item dated from the oldest unpaid month, linking to the unit', () => {
  const d = base();
  const arrearsOf = () => ({ rentOwing: 3500, rows: [{ due: '2026-10-01', owing: 0 }, { due: '2026-11-01', owing: 1500 }, { due: '2026-12-01', owing: 2000 }] });
  const it = D.attentionItems(d, '2026-12-05', { arrearsOf }).find(i => i.kind === 'rent_unpaid');
  assert.equal(it.bucket, 'now'); assert.equal(it.due, '2026-11-01');
  assert.match(it.title, /\$3,500 rent unpaid since Nov 1, 2026/);
  assert.equal(it.action.href, '#/rentals/u1');
});

test('lease-only records are never "applicants to review"', () => {
  const d = base(); d.screenings = [{ id: 'z', createdAt: '2026-11-30T00:00:00Z', leaseOnly: true }];
  assert.ok(!D.attentionItems(d, '2026-12-01', { outcomeOf: () => 'incomplete' }).some(i => i.kind === 'applicants'));
});
