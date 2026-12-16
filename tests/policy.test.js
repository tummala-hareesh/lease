// ADR-005 5d: same rules for every applicant. Screening criteria + required documents live on the unit as a
// versioned policy; a screening for the unit snapshots the current version and cannot change it; edits create
// version n+1 for new applicants only; create/version events go to data.auditLog (no personal data).
// Screenings not linked to a unit keep their own per-screening criteria. Pure: js/policy.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');
const { loadApp } = require('./load-app');

const P = loadModule('policy');
const S = loadModule('store');
const T1 = '2026-12-01T10:00:00.000Z', T2 = '2026-12-05T10:00:00.000Z';
const store = () => ({ properties: [{ id: 'p1', address: '14 Elm St, Oakville' }], units: [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null }], screenings: [], tenancies: [], auditLog: [] });
const PII = /Jordan|Rivera|jordan@|416-555/;

function app() { const a = loadApp(); a.render = () => {}; a.toast = () => {}; a.scrollTo = () => {}; return a; }
function el() { return { innerHTML: '' }; }
function editorHtml(a, s) { a.__app.ui = { view: 'edit', id: s.id, step: 1, dim: 'all' }; const e = el(); a.renderEditor(e); return e.innerHTML; }

test('first lock creates v1 with criteria, required documents and an audit event', () => {
  const d = store();
  const p = P.lockUnitPolicy(d, 'u1', { minCredit: '650', requiredDocs: ['id', 'credit', 'bogus'] }, T1);
  assert.equal(p.version, 1); assert.equal(p.lockedAt, T1);
  assert.deepEqual(p.criteria, { minCredit: 650, refRequired: true });
  assert.deepEqual(p.requiredDocs, ['id', 'credit'], 'unknown document types are dropped');
  assert.deepEqual(d.units[0].policies, [p]);
  assert.deepEqual(d.auditLog, [{ at: T1, type: 'policy_created', ref: 'unit:u1@v1' }]);
  assert.equal(P.currentPolicy(d.units[0]), p);
});

test('editing creates v2 and keeps v1 unchanged; an unchanged policy is refused', () => {
  const d = store();
  const v1 = P.lockUnitPolicy(d, 'u1', { minCredit: 650, requiredDocs: ['id'] }, T1);
  const before = JSON.parse(JSON.stringify(v1));
  assert.throws(() => P.lockUnitPolicy(d, 'u1', { minCredit: 650, requiredDocs: ['id'] }, T2), e => e.code === 'unchanged');
  const v2 = P.lockUnitPolicy(d, 'u1', { minCredit: 600, requiredDocs: ['id', 'bank'] }, T2);
  assert.equal(v2.version, 2);
  assert.deepEqual(d.units[0].policies[0], before);
  assert.deepEqual(d.auditLog.map(e => e.type), ['policy_created', 'policy_versioned']);
  assert.equal(d.auditLog[1].ref, 'unit:u1@v2');
});

test('credit minimum must be 300 to 900; unknown unit refused; default document set when none given', () => {
  const d = store();
  assert.throws(() => P.lockUnitPolicy(d, 'u1', { minCredit: '200' }, T1), e => e.code === 'min_credit');
  assert.throws(() => P.lockUnitPolicy(d, 'nope', { minCredit: 650 }, T1), e => e.code === 'not_found');
  assert.equal(d.auditLog.length, 0, 'refused locks are not logged');
  const p = P.lockUnitPolicy(d, 'u1', { minCredit: 650 }, T1);
  assert.deepEqual(p.requiredDocs, P.DEFAULT_REQUIRED_DOCS);
});

test('a screening snapshots the current version; later versions do not change it', () => {
  const d = store();
  P.lockUnitPolicy(d, 'u1', { minCredit: 650, requiredDocs: ['id', 'credit'] }, T1);
  const s = { id: 's1', unitId: 'u1', criteria: { minCredit: '', refRequired: true, lockedAt: null } };
  assert.equal(P.applyUnitPolicy(d, s).version, 1);
  assert.equal(s.policyVersion, 1);
  assert.deepEqual(s.criteria, { minCredit: 650, refRequired: true, lockedAt: T1 });
  assert.deepEqual(s.requiredDocs, ['id', 'credit']);
  P.lockUnitPolicy(d, 'u1', { minCredit: 700, requiredDocs: ['id'] }, T2);
  assert.equal(P.applyUnitPolicy(d, s), null, 'already snapshotted: cannot change');
  assert.equal(s.policyVersion, 1); assert.equal(s.criteria.minCredit, 650);
  const s2 = { id: 's2', unitId: 'u1', criteria: { minCredit: '', refRequired: true, lockedAt: null } };
  P.applyUnitPolicy(d, s2);
  assert.equal(s2.policyVersion, 2); assert.equal(s2.criteria.minCredit, 700);
});

test('migration: a screening locked before the unit had a policy keeps its own criteria', () => {
  const d = store();
  const old = { id: 's0', unitId: 'u1', criteria: { minCredit: 680, refRequired: true, lockedAt: '2026-10-01T00:00:00.000Z' } };
  d.screenings.push(old);
  P.lockUnitPolicy(d, 'u1', { minCredit: 650 }, T1);
  assert.equal(P.applyUnitPolicy(d, old), null);
  assert.deepEqual(old.criteria, { minCredit: 680, refRequired: true, lockedAt: '2026-10-01T00:00:00.000Z' });
  assert.equal(old.policyVersion, undefined);
  assert.equal(P.policyState(d, old).kind, 'own_criteria');
});

test('policyState: unit policy, unit without policy, not linked to a unit', () => {
  const d = store();
  const free = { id: 'f', criteria: { lockedAt: null } };
  assert.equal(P.policyState(d, free).kind, 'unlinked');
  const s = { id: 's', unitId: 'u1', criteria: { lockedAt: null } };
  assert.equal(P.policyState(d, s).kind, 'unit_no_policy');
  P.lockUnitPolicy(d, 'u1', { minCredit: 650 }, T1);
  assert.equal(P.policyState(d, s).kind, 'unit_policy_available');
  P.applyUnitPolicy(d, s);
  const st = P.policyState(d, s);
  assert.equal(st.kind, 'unit_policy'); assert.equal(st.policy.version, 1);
});

test('the audit log never carries personal data', () => {
  const d = store();
  d.screenings.push({ id: 's1', unitId: 'u1', applicant: { name: 'Jordan Rivera', email: 'jordan@x.ca' }, criteria: { lockedAt: null } });
  P.lockUnitPolicy(d, 'u1', { minCredit: 650 }, T1);
  P.lockUnitPolicy(d, 'u1', { minCredit: 640 }, T2);
  P.applyUnitPolicy(d, d.screenings[0]);
  for (const e of d.auditLog) assert.deepEqual(Object.keys(e).sort(), ['at', 'ref', 'type']);
  assert.doesNotMatch(JSON.stringify(d.auditLog), PII);
});

/* ---------- in the app ---------- */
function appWithUnit() {
  const a = app();
  a.__app.data = a.migrateV1(null);
  const d = a.__app.data;
  d.properties.push({ id: 'p1', address: '14 Elm St, Oakville' });
  d.units.push({ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null });
  return a;
}

test('app: a new store has an audit log; old v2 data without one gets one (additive)', () => {
  const a = app();
  assert.equal(JSON.stringify(a.migrateV1(null).auditLog), '[]', 'vm realm: compare as JSON');
  const old = { schema: 2, rev: 4, screenings: [{ id: 's', criteria: { minCredit: 650, refRequired: true, lockedAt: T1 } }], units: [{ id: 'u1', propertyId: 'p1', label: 'Main unit' }] };
  const d = S.migrateV1(old);
  assert.deepEqual(d.auditLog, []);
  assert.deepEqual(d.screenings[0].criteria, old.screenings[0].criteria, 'screening criteria are not rewritten');
  assert.equal(d.units[0].policies, undefined, 'units are not given a policy by migration');
});

test('app: "Screen an applicant" on a unit with a policy snapshots it at once', () => {
  const a = appWithUnit();
  a.__app.ui = { view: 'rentals', unitId: 'u1' };
  a.lockUnitPolicy(a.__app.data, 'u1', { minCredit: 650 }, T1);
  a.screenForUnit('u1');
  const s = a.__app.data.screenings[0];
  assert.equal(s.policyVersion, 1); assert.equal(s.criteria.lockedAt, T1);
  const h = editorHtml(a, s);
  assert.match(h, /Unit policy v1/);
  assert.match(h, /new applicants only/i);
  assert.doesNotMatch(h, /lockCriteria\(\)/, 'no per-screening lock button: the unit policy applies');
});

test('app: locking criteria on a unit-linked screening with no policy creates the unit policy v1', () => {
  const a = appWithUnit();
  a.screenForUnit('u1');
  const s = a.__app.data.screenings[0];
  assert.equal(s.policyVersion, undefined);
  let h = editorHtml(a, s);
  assert.match(h, /becomes version 1 of the screening policy/i);
  s.applicant.name = 'Jordan Rivera'; s.criteria.minCredit = '660';
  a.__app.ui.id = s.id;
  a.lockCriteria();
  const u = a.__app.data.units[0];
  assert.equal(u.policies.length, 1); assert.equal(u.policies[0].criteria.minCredit, 660);
  assert.equal(s.policyVersion, 1);
  assert.equal(a.__app.data.auditLog[0].type, 'policy_created');
  assert.doesNotMatch(JSON.stringify(a.__app.data.auditLog), PII);
});

test('app: a screening not linked to a unit keeps per-screening criteria and says so', () => {
  const a = app();
  a.newScreening();
  const s = a.__app.data.screenings[0];
  const h = editorHtml(a, s);
  assert.match(h, /not linked to a unit/i);
  assert.match(h, /lockCriteria\(\)/);
  s.applicant.name = 'Jordan Rivera'; s.criteria.minCredit = '650';
  a.lockCriteria();
  assert.ok(s.criteria.lockedAt); assert.equal(s.policyVersion, undefined);
  assert.equal((a.__app.data.auditLog || []).length, 0);
});

test('app: unit page shows the policy panel; saving a change makes v2 for new applicants only', () => {
  const a = appWithUnit();
  const u = a.__app.data.units[0];
  let h = a.unitPageHtml(u);
  assert.match(h, /Screening policy/); assert.match(h, /saveUnitPolicy\('u1'\)/);
  a.lockUnitPolicy(a.__app.data, 'u1', { minCredit: 650 }, T1);
  a.screenForUnit('u1');
  h = a.unitPageHtml(u);
  assert.match(h, /Version 1/); assert.match(h, /new applicants only/i);
  a.lockUnitPolicy(a.__app.data, 'u1', { minCredit: 620 }, T2);
  assert.equal(a.__app.data.screenings[0].criteria.minCredit, 650, 'existing applicant keeps v1');
});

test('app: the document checklist follows the policy\'s required documents', () => {
  const a = appWithUnit();
  a.lockUnitPolicy(a.__app.data, 'u1', { minCredit: 650, requiredDocs: ['id', 'credit', 'noa'] }, T1);
  a.screenForUnit('u1');
  const s = a.__app.data.screenings[0];
  const rows = a.docListState(s);
  const tier = t => rows.find(r => r.type === t).tier;
  assert.equal(tier('noa'), 'req'); assert.equal(tier('id'), 'req');
  assert.notEqual(tier('bank'), 'req', 'not in the policy');
});

test('app: an old lease:v2 save (per-screening criteria, no policies, no audit log) loads and works', () => {
  const a = app();
  const saved = { schema: 2, rev: 7, owner: { name: 'O' }, ownerProfiles: [], settings: {},
    properties: [{ id: 'p1', address: '14 Elm St, Oakville' }], units: [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null }],
    tenancies: [], ledger: [], notices: [],
    screenings: [{ id: 's1', unitId: 'u1', createdAt: T1, applicant: { name: 'Jordan Rivera', email: '', phone: '' }, rental: { property: '14 Elm St, Unit 2, Oakville', rent: '2000', moveIn: '' },
      criteria: { minCredit: 640, refRequired: true, lockedAt: T1 }, consents: {}, checks: {}, credit: { score: '' }, income: { monthly: '' }, decision: { text: '', date: '' }, docs: [], agreement: {} }] };
  a.localStorage.setItem('lease:v2', JSON.stringify(saved));
  a.load();
  assert.equal(a.__app.data.screenings.length, 1);
  assert.equal(JSON.stringify(a.__app.data.auditLog), '[]');
  const s = a.__app.data.screenings[0];
  assert.deepEqual(s.criteria, saved.screenings[0].criteria);
  const h = editorHtml(a, s);
  assert.match(h, /LOCKED/); assert.match(h, /640/);
});
