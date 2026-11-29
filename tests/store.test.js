// v1 → v2 data migration and the pure parts of the store. See js/store.js for the diagram.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');

const S = loadModule('store');
let n = 0;
const det = () => ({ uid: () => 'id' + (++n), now: () => '2026-12-01T12:00:00.000Z' });
const reset = () => { n = 0; };

const scr = (id, property, extra = {}) => ({
  id, applicant: { name: 'A ' + id, email: id + '@x.ca', phone: '' },
  rental: { property, rent: '1850', moveIn: '2026-12-15' },
  agreement: { termType: 'fixed', termEnd: '2027-12-14', rentDay: '1', generatedAt: null }, ...extra,
});
const v1 = (screenings, more = {}) => ({
  screenings, owner: { name: 'Owner One', address: '9 Home Rd, Milton', phone: '', email: '', _id: 'o1' },
  ownerProfiles: [{ id: 'o1', name: 'Owner One', address: '9 Home Rd, Milton' }], ...more,
});

test('storage keys', () => {
  assert.equal(S.STORE_V1_KEY, 'tenantScreening:v1');
  assert.equal(S.STORE_V2_KEY, 'lease:v2');
});

test('no v1 data gives an empty v2 store', () => {
  reset(); const d = S.migrateV1(null, det());
  assert.equal(d.schema, 2);
  for (const k of ['screenings', 'ownerProfiles', 'properties', 'units', 'tenancies', 'ledger', 'notices']) assert.deepEqual(d[k], [], k);
  assert.deepEqual(d.owner, { name: '', address: '', phone: '', email: '' });
  assert.equal(d.rev, 1);
});

test('owners, profiles, settings and backup date carry over unchanged', () => {
  reset(); const src = v1([], { settings: { pulse: false }, lastBackupAt: '2026-11-29T10:00:00Z' });
  const d = S.migrateV1(src, det());
  assert.deepEqual(d.owner, src.owner);
  assert.deepEqual(d.ownerProfiles, src.ownerProfiles);
  assert.deepEqual(d.settings, { pulse: false });
  assert.equal(d.lastBackupAt, '2026-11-29T10:00:00Z');
  assert.equal(d.migratedFromV1At, '2026-12-01T12:00:00.000Z');
});

test('properties come from the rental address, never the owner address', () => {
  reset(); const d = S.migrateV1(v1([scr('s1', '14 Elm St, Oakville')]), det());
  assert.equal(d.properties.length, 1);
  assert.equal(d.properties[0].address, '14 Elm St, Oakville');
  assert.ok(!d.properties.some(p => /Home Rd/.test(p.address)));
});

test('same address typed differently is one property and one unit', () => {
  reset(); const d = S.migrateV1(v1([scr('s1', '14 Elm St, Oakville'), scr('s2', '  14 elm st,  oakville ')]), det());
  assert.equal(d.properties.length, 1);
  assert.equal(d.units.length, 1);
  assert.equal(d.screenings[0].unitId, d.screenings[1].unitId);
});

test('unit designators split one building into units', () => {
  reset(); const d = S.migrateV1(v1([
    scr('s1', '12 Elm St, Unit 2, Oakville'), scr('s2', '12 Elm St Unit 3 Oakville'),
    scr('s3', 'Basement, 22 Oak Ave'), scr('s4', '45 Pine Cres'),
  ]), det());
  const unitOf = id => d.units.find(u => u.id === d.screenings.find(s => s.id === id).unitId);
  const propOf = u => d.properties.find(p => p.id === u.propertyId);
  assert.equal(unitOf('s1').label, 'Unit 2');
  assert.equal(unitOf('s2').label, 'Unit 3');
  assert.equal(unitOf('s1').propertyId, unitOf('s2').propertyId);
  assert.equal(propOf(unitOf('s1')).address, '12 Elm St, Oakville');
  assert.equal(unitOf('s3').label, 'Basement');
  assert.equal(propOf(unitOf('s3')).address, '22 Oak Ave');
  assert.equal(unitOf('s4').label, 'Main unit');
  assert.equal(d.properties.length, 3);
});

test('unit is not yet known to be rent-control exempt', () => {
  reset(); const d = S.migrateV1(v1([scr('s1', '45 Pine Cres')]), det());
  assert.equal(d.units[0].rentControlExempt, null);
});

test('a screening with no address gets no property or unit', () => {
  reset(); const d = S.migrateV1(v1([scr('s1', '')]), det());
  assert.equal(d.properties.length, 0);
  assert.equal(d.screenings[0].unitId, undefined);
});

test('a generated lease becomes a tenancy that points at the screening (lease not copied)', () => {
  reset(); const s = scr('s1', '45 Pine Cres'); s.agreement.generatedAt = '2026-11-20T10:00:00Z';
  const d = S.migrateV1(v1([s, scr('s2', '45 Pine Cres')]), det());
  assert.equal(d.tenancies.length, 1);
  const t = d.tenancies[0];
  assert.equal(t.screeningId, 's1');
  assert.equal(t.unitId, d.units[0].id);
  assert.deepEqual(t.tenants, [{ name: 'A s1', email: 's1@x.ca', phone: '' }]);
  assert.equal(t.start, '2026-12-15');
  assert.equal(t.term, 'fixed');
  assert.equal(t.fixedTermEnd, '2027-12-14');
  assert.equal(t.rentDueDay, 1);
  assert.deepEqual(t.rentHistory, [{ from: '2026-12-15', amount: 1850 }]);
  assert.equal(t.lease, undefined);
  assert.deepEqual(d.screenings[0].agreement, s.agreement);
  assert.equal(d.screenings[0].tenancyId, t.id);
});

test('rent with $ and commas is read as a number; missing rent gives empty history', () => {
  reset(); const a = scr('s1', '45 Pine Cres'); a.agreement.generatedAt = 'x'; a.rental.rent = '$2,150.50';
  const b = scr('s2', '9 Birch Rd'); b.agreement.generatedAt = 'x'; b.rental.rent = '';
  const d = S.migrateV1(v1([a, b]), det());
  assert.deepEqual(d.tenancies[0].rentHistory, [{ from: '2026-12-15', amount: 2150.5 }]);
  assert.deepEqual(d.tenancies[1].rentHistory, []);
});

test('migration is idempotent: running it on v2 data changes nothing', () => {
  reset(); const once = S.migrateV1(v1([scr('s1', '12 Elm St, Unit 2')]), det());
  const twice = S.migrateV1(JSON.parse(JSON.stringify(once)), det());
  assert.deepEqual(twice, once);
});

test('import accepts an old export wrapper, raw v1, or v2', () => {
  reset();
  const raw = v1([scr('s1', '45 Pine Cres')]);
  assert.equal(S.migrateV1({ exportedAt: 'x', version: 1, data: raw }, det()).schema, 2);
  assert.equal(S.migrateV1(raw, det()).screenings.length, 1);
});

test('things that are not app data are refused with a code', () => {
  for (const bad of ['hello', 42, [1, 2], { screenings: 'nope' }]) {
    assert.throws(() => S.migrateV1(bad, det()), e => e.code === 'bad_data', JSON.stringify(bad));
  }
});

test('write-through copy for v1 holds only what the old app reads', () => {
  reset(); const d = S.migrateV1(v1([scr('s1', '45 Pine Cres')], { settings: { pulse: true }, lastBackupAt: 'x' }), det());
  const p = S.projectToV1(d);
  assert.deepEqual(Object.keys(p).sort(), ['lastBackupAt', 'owner', 'ownerProfiles', 'screenings', 'settings']);
  assert.equal(p.screenings[0].id, 's1');
});

test('tenancy status is worked out from dates; a fixed term ending does not end the tenancy', () => {
  const t = { start: '2026-12-15', fixedTermEnd: '2027-12-14' };
  assert.equal(S.tenancyStatus(t, '2026-12-01'), 'upcoming');
  assert.equal(S.tenancyStatus(t, '2026-12-15'), 'current');
  assert.equal(S.tenancyStatus(t, '2028-06-01'), 'current'); // continues month to month (RTA s.38)
  assert.equal(S.tenancyStatus({ ...t, endedOn: '2028-01-31' }, '2028-01-31'), 'current');
  assert.equal(S.tenancyStatus({ ...t, endedOn: '2028-01-31' }, '2028-02-01'), 'ended');
  assert.equal(S.tenancyStatus({ start: '' }, '2026-12-01'), 'current');
});

test('another tab saved newer data: we must not overwrite it', () => {
  assert.equal(S.isStale(5, '{"rev":6}'), true);
  assert.equal(S.isStale(6, '{"rev":6}'), false);
  assert.equal(S.isStale(6, null), false);
  assert.equal(S.isStale(6, 'garbage'), false);
});
