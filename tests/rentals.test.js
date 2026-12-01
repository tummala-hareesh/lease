// Rentals (properties, units, tenancies) and the rent ledger. Pure: js/rentals.js, js/ledger.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');
const R = loadModule('rentals');
const L = loadModule('ledger');
let n = 0; const uid = () => 'x' + (++n);
const store = () => ({ properties: [], units: [], tenancies: [], ledger: [], screenings: [] });

test('add a rental: reuses the property for the same address, refuses a duplicate unit', () => {
  const d = store();
  const u1 = R.addRental(d, { address: '14 Elm St, Oakville', label: 'Unit 1', exempt: 'no' }, uid);
  const u2 = R.addRental(d, { address: ' 14 elm st, oakville', label: 'Unit 2', exempt: '' }, uid);
  assert.equal(d.properties.length, 1); assert.equal(u1.propertyId, u2.propertyId);
  assert.equal(u1.rentControlExempt, false); assert.equal(u2.rentControlExempt, null);
  assert.throws(() => R.addRental(d, { address: '14 Elm St, Oakville', label: 'unit 2' }, uid), e => e.code === 'duplicate_unit');
  assert.throws(() => R.addRental(d, { address: '  ', label: 'x' }, uid), e => e.code === 'address_required');
  assert.equal(R.addRental(d, { address: '5 Oak', label: '' }, uid).label, 'Main unit');
});

test('add a tenancy: validates and stores rent history', () => {
  const d = store(); const u = R.addRental(d, { address: '1 A St' }, uid);
  const t = R.addTenancy(d, u.id, { tenants: 'Jo Doe, Sam Doe', email: 'jo@x.ca', start: '2026-12-15', rent: '$2,000', rentDueDay: '1', term: 'fixed', fixedTermEnd: '2027-12-14', deposit: '2000' }, uid);
  assert.deepEqual(t.tenants.map(x => x.name), ['Jo Doe', 'Sam Doe']);
  assert.equal(t.tenants[0].email, 'jo@x.ca');
  assert.deepEqual(t.rentHistory, [{ from: '2026-12-15', amount: 2000 }]);
  assert.equal(t.rentDueDay, 1); assert.equal(t.deposit, 2000);
  assert.throws(() => R.addTenancy(d, u.id, { tenants: 'X', start: '2027-01-01', rent: '100' }, uid), e => e.code === 'unit_occupied');
  const u2 = R.addRental(d, { address: '2 B St' }, uid);
  assert.throws(() => R.addTenancy(d, u2.id, { tenants: '', start: '2026-12-01', rent: '1' }, uid), e => e.code === 'tenant_required');
  assert.throws(() => R.addTenancy(d, u2.id, { tenants: 'A', start: '', rent: '1' }, uid), e => e.code === 'start_required');
  assert.throws(() => R.addTenancy(d, u2.id, { tenants: 'A', start: '2026-12-01', rent: 'abc' }, uid), e => e.code === 'rent_required');
  assert.throws(() => R.addTenancy(d, u2.id, { tenants: 'A', start: '2026-12-01', rent: '1', term: 'fixed', fixedTermEnd: '2026-11-01' }, uid), e => e.code === 'term_end_before_start');
});

test('a unit can take a new tenancy once the old one has ended', () => {
  const d = store(); const u = R.addRental(d, { address: '1 A St' }, uid);
  const t = R.addTenancy(d, u.id, { tenants: 'A', start: '2025-01-01', rent: '1500' }, uid);
  R.endTenancy(d, t.id, '2026-11-30');
  assert.equal(t.endedOn, '2026-11-30');
  assert.throws(() => R.endTenancy(d, t.id, '2024-12-01'), e => e.code === 'end_before_start');
  assert.ok(R.addTenancy(d, u.id, { tenants: 'B', start: '2026-12-01', rent: '1600' }, uid));
  assert.throws(() => R.addTenancy(d, u.id, { tenants: 'C', start: '2026-11-15', rent: '1' }, uid), e => e.code === 'unit_occupied');
});

test('record a rent increase', () => {
  const d = store(); const u = R.addRental(d, { address: '1 A St' }, uid);
  const t = R.addTenancy(d, u.id, { tenants: 'A', start: '2025-01-01', rent: '1500' }, uid);
  R.recordIncrease(t, '2026-01-01', '1537.50');
  assert.deepEqual(t.rentHistory.at(-1), { from: '2026-01-01', amount: 1537.5 });
  assert.equal(t.lastIncreaseDate, '2026-01-01');
  assert.throws(() => R.recordIncrease(t, '2025-06-01', '1600'), e => e.code === 'increase_before_last');
  assert.throws(() => R.recordIncrease(t, '2026-06-01', '0'), e => e.code === 'rent_required');
});

test('a generated lease on a screening creates (once) the unit and tenancy', () => {
  const d = store();
  const s = { id: 's1', applicant: { name: 'Jo', email: 'j@x', phone: '' }, rental: { property: '9 Pine, Unit 3', rent: '1800', moveIn: '2027-01-01' }, agreement: { termType: 'monthly', rentDay: '1' } };
  d.screenings.push(s);
  const t = R.ensureTenancyForScreening(d, s, uid);
  assert.equal(d.units[0].label, 'Unit 3'); assert.equal(t.screeningId, 's1'); assert.equal(s.tenancyId, t.id);
  assert.equal(R.ensureTenancyForScreening(d, s, uid), t);
  assert.equal(d.tenancies.length, 1);
  assert.equal(R.ensureTenancyForScreening(d, { id: 's2', applicant: {}, rental: { property: '' }, agreement: {} }, uid), null);
});

test('current tenancy for a unit', () => {
  const d = store(); const u = R.addRental(d, { address: '1 A St' }, uid);
  const a = R.addTenancy(d, u.id, { tenants: 'A', start: '2025-01-01', rent: '1' }, uid); R.endTenancy(d, a.id, '2026-11-30');
  const b = R.addTenancy(d, u.id, { tenants: 'B', start: '2026-12-01', rent: '1' }, uid);
  assert.equal(R.currentTenancy(d, u.id, '2026-12-05'), b);
  assert.equal(R.currentTenancy(d, u.id, '2026-11-20'), a);
});

// ---------- ledger ----------
const ten = (o = {}) => ({ id: 't1', start: '2026-09-15', rentDueDay: 1, rentHistory: [{ from: '2026-09-15', amount: 2000 }], ...o });

test('periods: first rent on the start date, then on the due day each month', () => {
  const p = L.periodsDue(ten(), '2026-12-01');
  assert.deepEqual(p.map(x => [x.period, x.due, x.amount]), [['2026-09', '2026-09-15', 2000], ['2026-10', '2026-10-01', 2000], ['2026-11', '2026-11-01', 2000], ['2026-12', '2026-12-01', 2000]]);
});

test('due day 31 is clamped to the month end; increases apply from their date', () => {
  const t = ten({ start: '2026-01-31', rentDueDay: 31, rentHistory: [{ from: '2026-01-31', amount: 1000 }, { from: '2026-03-31', amount: 1021 }] });
  const p = L.periodsDue(t, '2026-04-30');
  assert.deepEqual(p.map(x => [x.due, x.amount]), [['2026-01-31', 1000], ['2026-02-28', 1000], ['2026-03-31', 1021], ['2026-04-30', 1021]]);
});

test('periods stop at the end of the tenancy', () => {
  assert.equal(L.periodsDue(ten({ endedOn: '2026-10-31' }), '2026-12-31').length, 2);
});

test('arrears: rent only; partial payments; NSF fees kept separate', () => {
  const entries = [
    { tenancyId: 't1', period: '2026-09', paid: 2000 },
    { tenancyId: 't1', period: '2026-10', paid: 2000 },
    { tenancyId: 't1', period: '2026-11', paid: 500, nsfFee: 45 },
    { tenancyId: 'other', period: '2026-12', paid: 2000 },
  ];
  const a = L.arrears(ten(), entries, '2026-12-05');
  assert.equal(a.rentOwing, 3500);
  assert.equal(a.feesOwing, 45);
  assert.deepEqual(a.rows.filter(r => r.owing > 0).map(r => [r.period, r.owing]), [['2026-11', 1500], ['2026-12', 2000]]);
});

test('rent not yet due is not owing', () => {
  const a = L.arrears(ten(), [], '2026-11-30');
  assert.deepEqual(a.rows.map(r => r.period), ['2026-09', '2026-10', '2026-11']);
});

test('a per-month amount override (e.g. a prorated first month)', () => {
  const a = L.arrears(ten(), [{ tenancyId: 't1', period: '2026-09', amountDue: 1066.67, paid: 1066.67 }], '2026-09-20');
  assert.equal(a.rows[0].amount, 1066.67); assert.equal(a.rentOwing, 0);
});

test('N4 fields from the ledger: period covered and rent owing only', () => {
  const entries = [{ tenancyId: 't1', period: '2026-09', paid: 2000 }, { tenancyId: 't1', period: '2026-10', paid: 2000 }, { tenancyId: 't1', period: '2026-11', paid: 500, nsfFee: 45 }];
  const f = L.n4Fields(ten(), entries, '2026-12-05');
  assert.deepEqual(f, { periodFrom: '2026-11-01', periodTo: '2026-12-31', amountOwed: 3500, rentAmount: 2000 });
  assert.equal(L.n4Fields(ten(), [], '2026-09-01'), null);
});

test('upsert a ledger entry for a month', () => {
  const entries = [];
  L.setEntry(entries, 't1', '2026-11', { paid: 500 }, uid);
  L.setEntry(entries, 't1', '2026-11', { paid: 2000, paidOn: '2026-11-03' }, uid);
  assert.equal(entries.length, 1); assert.equal(entries[0].paid, 2000); assert.equal(entries[0].paidOn, '2026-11-03');
  assert.throws(() => L.setEntry(entries, 't1', '2026-11', { paid: -5 }, uid), e => e.code === 'bad_amount');
});
