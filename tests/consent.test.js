// ADR-005 5f consent first. LEASE generates a per-purpose consent form; the landlord records "consent received" per
// purpose (date + how); a document whose purpose has no recorded consent is not read. Pure parts: js/consent.js.
// Older screenings keep working: their v1 consents (credit, reference, employment, public) map onto purposes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadModule } = require('./load-extractors');
const { loadApp } = require('./load-app');

const C = loadModule('consent');
const T1 = '2026-12-01T10:00:00.000Z';
const PII = /Jordan|Rivera|jordan@|416-555|Elm St|Pat Landlord/;
const scr = (extra = {}) => ({ id: 's1', applicant: { name: 'Jordan Rivera', email: 'jordan@x.ca' }, consents: {}, consentPurposes: {}, docs: [], ...extra });

test('six purposes, each with what is collected; every readable document type maps to one', () => {
  assert.deepEqual(C.CONSENT_PURPOSES.map(p => p.key), ['identity', 'credit', 'references', 'income', 'employment', 'public']);
  for (const p of C.CONSENT_PURPOSES) { assert.ok(p.label); assert.ok(p.collects); }
  assert.deepEqual(C.DOC_PURPOSE, { id: 'identity', credit: 'credit', paystub: 'income', letter: 'income', bank: 'income', noa: 'income', t4: 'income', lease: 'references', osb: 'public', court: 'public', police: 'public' });
  assert.deepEqual(Object.keys(C.CONSENT_HOW), ['paper', 'esign', 'email']);
});

test('recording consent: per purpose, with date and how; writes an audit event with purposes only', () => {
  const d = { auditLog: [] }, s = scr();
  C.recordConsent(d, s, { purposes: ['credit', 'income'], date: '2026-12-01', how: 'paper' }, T1);
  const st = C.consentStatus(s);
  assert.equal(st.credit.given, true); assert.equal(st.credit.how, 'paper'); assert.equal(st.credit.date, '2026-12-01');
  assert.equal(st.income.given, true); assert.equal(st.identity.given, false);
  assert.equal(s.consents.credit.given, true, 'mirrored to the v1 key so the checks and the rollback copy agree');
  assert.equal(d.auditLog.length, 1);
  const e = d.auditLog[0];
  assert.equal(e.type, 'consent_recorded'); assert.equal(e.ref, 'screening:s1');
  assert.deepEqual(e.purposes, ['credit', 'income']); assert.equal(e.how, 'paper');
  assert.doesNotMatch(JSON.stringify(d.auditLog), PII);
});

test('recording refuses no purpose, an unknown purpose or method, and a missing date', () => {
  const d = { auditLog: [] }, s = scr();
  assert.throws(() => C.recordConsent(d, s, { purposes: [], date: '2026-12-01', how: 'paper' }, T1), e => e.code === 'no_purpose');
  assert.throws(() => C.recordConsent(d, s, { purposes: ['sin'], date: '2026-12-01', how: 'paper' }, T1), e => e.code === 'no_purpose');
  assert.throws(() => C.recordConsent(d, s, { purposes: ['credit'], date: '2026-12-01', how: 'phone' }, T1), e => e.code === 'how');
  assert.throws(() => C.recordConsent(d, s, { purposes: ['credit'], date: '', how: 'paper' }, T1), e => e.code === 'date');
  assert.equal(d.auditLog.length, 0);
});

test('withdrawal is recorded per purpose and closes the gate again', () => {
  const d = { auditLog: [] }, s = scr();
  C.recordConsent(d, s, { purposes: ['income'], date: '2026-12-01', how: 'email' }, T1);
  C.withdrawConsent(d, s, 'income', T1);
  assert.equal(C.consentStatus(s).income.given, false);
  assert.equal(C.consentGate(s, 'bank').ok, false);
  assert.deepEqual(d.auditLog.map(e => e.type), ['consent_recorded', 'consent_withdrawn']);
});

test('the gate: a document type whose purpose has no consent is blocked with a clear message', () => {
  const s = scr();
  const g = C.consentGate(s, 'paystub');
  assert.equal(g.ok, false); assert.equal(g.purpose, 'income');
  assert.match(g.message, /consent/i); assert.match(g.message, /Income/);
  assert.equal(C.consentGate(s, 'other').ok, true, 'unrecognised files carry no purpose');
  C.recordConsent({ auditLog: [] }, s, { purposes: ['income'], date: '2026-12-01', how: 'esign' }, T1);
  assert.equal(C.consentGate(s, 'paystub').ok, true);
});

test('old screenings: v1 consents map onto purposes and keep working', () => {
  const old = { id: 'o1', consents: { credit: { given: true, at: T1 }, reference: { given: true, at: T1 }, employment: { given: false, at: null }, public: { given: true, at: T1 } } };
  const st = C.consentStatus(old);
  assert.equal(st.credit.given, true); assert.equal(st.income.given, true, 'income was read alongside the credit consent');
  assert.equal(st.references.given, true); assert.equal(st.public.given, true);
  assert.equal(st.employment.given, false);
  assert.equal(st.identity.given, true, 'before purposes existed, ID was read without a separate consent');
  assert.equal(st.credit.legacy, true);
  for (const t of ['id', 'credit', 'paystub', 'bank', 'lease', 'court']) assert.equal(C.consentGate(old, t).ok, true, t);
  assert.equal(C.consentGate({ id: 'o2', consents: {} }, 'id').ok, false, 'an old screening with no consent given at all');
  assert.equal(C.consentStatus({ id: 'n', consents: { credit: { given: true } }, consentPurposes: {} }).identity.given, false, 'new screenings record identity explicitly');
});

test('an explicit record takes precedence over the mapped v1 consent', () => {
  const s = { id: 'o3', consents: { credit: { given: true, at: T1 } } };
  C.withdrawConsent({ auditLog: [] }, s, 'income', T1);
  assert.equal(C.consentStatus(s).income.given, false);
  assert.equal(C.consentStatus(s).credit.given, true);
});

test('the consent form: names, unit, every purpose as its own box, retention, rights, no fee, no SIN', () => {
  const m = C.consentFormModel({ applicant: 'Jordan Rivera', unit: '14 Elm St, Unit 2, Oakville', landlord: 'Pat Landlord', today: '2026-12-01' });
  assert.equal(m.applicant, 'Jordan Rivera'); assert.equal(m.unit, '14 Elm St, Unit 2, Oakville'); assert.equal(m.landlord, 'Pat Landlord');
  assert.deepEqual(m.purposes.map(p => p.key), C.CONSENT_PURPOSES.map(p => p.key));
  const all = JSON.stringify(m);
  assert.match(all, /90 days/); assert.match(all, /1 year/);
  assert.match(all, /withdraw/i); assert.match(all, /see the information/i);
  assert.match(all, /no fee/i); assert.match(all, /Social Insurance Number/);
  assert.match(all, /Signature/); assert.match(all, /Date/);
  assert.doesNotMatch(all.replace(/do not (?:need to )?(?:give|provide)[^".]*Social Insurance Number/gi, ''), /Social Insurance Number/, 'SIN only mentioned to say it is not asked for');
  const blank = C.consentFormModel({ today: '2026-12-01' });
  assert.match(blank.applicant, /_{6,}/, 'blank lines when a name is missing');
});

/* ---------- in the app: the document read path ---------- */
function app() { const a = loadApp({ crypto: webcrypto }); a.render = () => {}; a.toast = (m) => { a.__toasts.push(m); }; a.__toasts = []; return a; }
function file(name, text) { const b = Buffer.from(text, 'utf8'); return { name, size: b.length, type: 'text/plain', arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }

test('app: reading a bank statement without income consent is blocked; with it the document is admitted and logged', async () => {
  const a = app();
  a.__app.data = a.migrateV1(null);
  const s = a.blankScreening(); s.applicant.name = 'Jordan Rivera'; a.__app.data.screenings.push(s); a.__app.ui = { view: 'edit', id: s.id };
  await a.readDocFiles([file('statement.txt', 'Some lines of text\nthat do not classify\nas anything in particular')], 'bank');
  assert.equal(s.docs.length, 0, 'not read');
  assert.ok(a.__toasts.some(t => /consent/i.test(t) && /Income/.test(t)), a.__toasts.join(' | '));
  a.recordConsent(a.__app.data, s, { purposes: ['income'], date: '2026-12-01', how: 'paper' }, T1);
  await a.readDocFiles([file('statement.txt', 'Some lines of text\nthat do not classify\nas anything in particular')], 'bank');
  assert.equal(s.docs.length, 1); assert.equal(s.docs[0].type, 'bank');
  const ev = a.__app.data.auditLog.find(e => e.type === 'document_admitted');
  assert.ok(ev); assert.equal(ev.docType, 'bank'); assert.match(ev.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(ev).sort(), ['at', 'docType', 'hash', 'prev', 'ref', 'seq', 'sha256', 'type']);
});

test('app: a file that classifies as a type without consent is dropped after classification', async () => {
  const a = app();
  a.__app.data = a.migrateV1(null);
  const s = a.blankScreening(); a.__app.data.screenings.push(s); a.__app.ui = { view: 'edit', id: s.id };
  a.recordConsent(a.__app.data, s, { purposes: ['credit'], date: '2026-12-01', how: 'paper' }, T1);
  a._docHint = null;
  const L = 'RESIDENTIAL TENANCY AGREEMENT\nStandard Form of Lease\nLandlord(s) Legal Name\nTenant Names\nRent is to be paid on the first day of each month\nRental Unit address 1 Old Rd';
  assert.equal(a.classifyDoc(L, 'lease.txt', L.split('\n')), 'lease', 'fixture classifies as a previous lease');
  await a.readOne(s, file('lease.txt', L));
  assert.equal(s.docs.length, 0, 'a lease without references consent is not read');
  assert.ok(a.__toasts.some(t => /consent/i.test(t) && /References and rental history/.test(t)), a.__toasts.join(' | '));
  assert.equal(a.__app.data.auditLog.filter(e => e.type === 'document_admitted').length, 0);
});

test('app: the old consent checkbox still works and is logged as consent for the mapped purposes', () => {
  const a = app();
  a.__app.data = a.migrateV1(null);
  const s = a.blankScreening(); a.__app.data.screenings.push(s); a.__app.ui = { view: 'edit', id: s.id };
  a.toggleConsent('credit', true);
  assert.equal(a.consentGate(s, 'credit').ok, true);
  const ev = a.__app.data.auditLog.at(-1);
  assert.equal(ev.type, 'consent_recorded'); assert.equal(JSON.stringify(ev.purposes), '["credit","income"]', 'vm realm: compare as JSON');
});

test('app: the setup step shows the consent panel with the form download and a row per purpose', () => {
  const a = app();
  a.__app.data = a.migrateV1(null);
  const s = a.blankScreening(); a.__app.data.screenings.push(s);
  a.__app.ui = { view: 'edit', id: s.id, step: 1, dim: 'all' };
  const e = { innerHTML: '' }; a.renderEditor(e);
  assert.match(e.innerHTML, /Applicant consent/); assert.match(e.innerHTML, /downloadConsentForm\(\)/);
  for (const p of C.CONSENT_PURPOSES) assert.match(e.innerHTML, new RegExp(p.label.replace(/[()]/g, '.')));
  assert.match(e.innerHTML, /recordConsentFromForm\(\)/);
});

test('app: old saved data (B10 audit entries, v1 consents, v1 rollback copy) loads, renders, seals once and stays in sync', async () => {
  const a = app();
  const old = { id: 'old1', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z', applicant: { name: 'Jordan Rivera', email: '', phone: '', address: '' },
    rental: { property: '14 Elm St, Oakville', rent: '2000', moveIn: '' }, criteria: { minCredit: 650, refRequired: true, lockedAt: '2026-10-01T00:00:00Z' },
    consents: { credit: { given: true, at: '2026-10-01T00:00:00Z' }, reference: { given: true, at: '2026-10-01T00:00:00Z' } },
    checks: {}, credit: { score: '' }, income: { monthly: '' }, decision: { text: '', date: '' }, docs: [], agreement: {} };
  const v2 = { schema: 2, rev: 5, screenings: [old], owner: { name: '', address: '', phone: '', email: '' }, ownerProfiles: [], settings: {},
    properties: [], units: [], tenancies: [], ledger: [], notices: [], retainedRecords: [],
    auditLog: [{ at: '2026-10-01T00:00:00Z', type: 'policy_created', ref: 'unit:u1@v1' }, { at: '2026-11-01', type: 'retention_deleted', ref: 'screening:x', counts: { records: 1 } }] };
  a.localStorage.setItem('lease:v2', JSON.stringify(v2));
  a.load();
  const s = a.__app.data.screenings[0];
  assert.equal(a.consentGate(s, 'id').ok, true); assert.equal(a.consentGate(s, 'paystub').ok, true); assert.equal(a.consentGate(s, 'lease').ok, true);
  assert.equal(a.consentGate(s, 'osb').ok, false, 'no public-records consent was given before');
  a.__app.ui = { view: 'edit', id: s.id, step: 1, dim: 'all' };
  const e = { innerHTML: '' }; a.renderEditor(e); assert.match(e.innerHTML, /Given before per-purpose consent/);
  a.__app.ui = { view: 'report', id: s.id }; a.renderReport(e); assert.match(e.innerHTML, /Evidence file/);
  const v = await a.refreshAuditStatus();
  assert.equal(v.ok, true); assert.equal(v.sealed, 2);
  const stored = JSON.parse(a.localStorage.getItem('lease:v2'));
  assert.ok(stored.auditLog.every(x => /^[0-9a-f]{64}$/.test(x.hash)), 'sealed entries were saved');
  assert.equal(stored.auditLog[1].counts.records, 1);
  const v1 = JSON.parse(a.localStorage.getItem('tenantScreening:v1'));
  assert.equal(v1.screenings[0].id, 'old1'); assert.equal(v1.screenings[0].consents.credit.given, true);
  // recording a new purpose on the old screening keeps the consents it already had
  a.recordConsent(a.__app.data, s, { purposes: ['public'], date: '2026-12-01', how: 'email' }, T1);
  assert.equal(a.consentGate(s, 'id').ok, true); assert.equal(a.consentGate(s, 'osb').ok, true);
  await a.refreshAuditStatus();
  assert.match(a.yourDataPanelHtml(), /Audit log: 3 events · chain verified ✓/);
});

test('app: v1-only saved data still upgrades and works', async () => {
  const a = app();
  a.localStorage.setItem('tenantScreening:v1', JSON.stringify({ screenings: [{ id: 'v1s', applicant: { name: 'A' }, rental: { property: '1 Main St' }, criteria: { lockedAt: null }, consents: {}, checks: {}, credit: {}, income: {}, decision: {}, docs: [] }], owner: {}, ownerProfiles: [] }));
  a.load();
  assert.equal(a.__app.data.screenings.length, 1);
  assert.equal(JSON.stringify(a.__app.data.auditLog), '[]');
  assert.equal(a.consentGate(a.__app.data.screenings[0], 'id').ok, false, 'no consent was ever given: nothing is implied');
  const v = await a.refreshAuditStatus(); assert.equal(v.ok, true);
});
