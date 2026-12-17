// Issue #31: e-signing the Standard Lease on this device (js/esign.js, pure). Every party gives consent to sign
// electronically and signs by drawing or typing their name; the terms are fingerprinted when signing starts and must
// be unchanged when it finishes; the audit event holds no personal data.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const E = require('../js/esign.js');

const owner = { name: 'Pat Landlord', address: '1 Main St, Toronto ON' };
const s = { id: 's1', applicant: { name: 'Ana Tenant' }, rental: { property: '45 Demo Ave, Unit 2, Toronto ON', rent: '2100' },
  agreement: { coLandlord: 'Sam Co', additionalTenants: 'Bo Two\n\n  Cy Three ', termType: 'fixed', rentDay: '1' } };
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const T0 = '2026-12-16T15:00:00.000Z';

test('parties: landlord, co-landlord, tenant, additional tenants (the order of section 17)', () => {
  assert.deepEqual(E.signingParties(owner, s).map(p => [p.key, p.role, p.name]), [
    ['landlord', 'Landlord', 'Pat Landlord'], ['co-landlord', 'Co-landlord', 'Sam Co'], ['tenant', 'Tenant', 'Ana Tenant'],
    ['tenant-2', 'Additional Tenant', 'Bo Two'], ['tenant-3', 'Additional Tenant', 'Cy Three']]);
});

test('a party without a name cannot sign: the session will not start', () => {
  assert.throws(() => E.newSigning(E.signingParties({ name: '' }, s), 'h', T0), e => e.code === 'party_name_missing');
});

test('signing needs consent and a signature; a typed signature must match the printed name', () => {
  let x = E.newSigning(E.signingParties(owner, s), 'abc', T0);
  assert.throws(() => E.signParty(x, 'tenant', { method: 'drawn', image: PNG }, T0), e => e.code === 'consent_required');
  assert.throws(() => E.signParty(x, 'tenant', { consent: true, method: 'drawn' }, T0), e => e.code === 'signature_required');
  assert.throws(() => E.signParty(x, 'tenant', { consent: true, method: 'drawn', image: 'data:text/html,<b>' }, T0), e => e.code === 'signature_required');
  assert.throws(() => E.signParty(x, 'tenant', { consent: true, method: 'typed', typed: 'Someone Else' }, T0), e => e.code === 'typed_name_mismatch');
  assert.throws(() => E.signParty(x, 'nobody', { consent: true, method: 'typed', typed: 'x' }, T0), e => e.code === 'unknown_party');
  x = E.signParty(x, 'tenant', { consent: true, method: 'typed', typed: '  ana   TENANT ' }, T0);
  const p = x.parties.find(q => q.key === 'tenant');
  assert.equal(p.signedAt, T0); assert.equal(p.method, 'typed'); assert.equal(p.consent, true);
  assert.throws(() => E.signParty(x, 'tenant', { consent: true, method: 'drawn', image: PNG }, T0), e => e.code === 'already_signed');
});

test('status counts signatures and is complete only when everyone signed', () => {
  let x = E.newSigning(E.signingParties(owner, { ...s, agreement: {} }), 'abc', T0);
  assert.deepEqual(E.signingStatus(x), { signed: 0, total: 2, complete: false, label: 'Not signed yet' });
  x = E.signParty(x, 'landlord', { consent: true, method: 'drawn', image: PNG }, T0);
  assert.equal(E.signingStatus(x).label, '1 of 2 signed');
  x = E.signParty(x, 'tenant', { consent: true, method: 'drawn', image: PNG }, T0);
  assert.deepEqual(E.signingStatus(x), { signed: 2, total: 2, complete: true, label: 'Signed by everyone' });
});

test('the terms fingerprint changes when any lease term, party or the unit changes, and not otherwise', async () => {
  const h1 = await E.termsHash(webcrypto, owner, s);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(await E.termsHash(webcrypto, owner, JSON.parse(JSON.stringify(s))), h1);
  assert.notEqual(await E.termsHash(webcrypto, owner, { ...s, agreement: { ...s.agreement, rentDay: '2' } }), h1);
  assert.notEqual(await E.termsHash(webcrypto, { ...owner, name: 'Other' }, s), h1);
  assert.notEqual(await E.termsHash(webcrypto, owner, { ...s, rental: { ...s.rental, rent: '2200' } }), h1);
  // when the PDF was last generated is not a term
  assert.equal(await E.termsHash(webcrypto, owner, { ...s, agreement: { ...s.agreement, generatedAt: T0 } }), h1);
});

test('the record page lists each party, how and when they signed, and the fingerprints', () => {
  let x = E.newSigning(E.signingParties(owner, { ...s, agreement: {} }), 'f'.repeat(64), T0);
  x = E.signParty(x, 'landlord', { consent: true, method: 'drawn', image: PNG }, T0);
  x = E.signParty(x, 'tenant', { consent: true, method: 'typed', typed: 'Ana Tenant' }, '2026-12-16T15:05:00.000Z');
  const lines = E.signingRecordLines(x).join('\n');
  assert.match(lines, /Landlord: Pat Landlord · drew a signature · 2026-12-16 15:00 UTC/);
  assert.match(lines, /Tenant: Ana Tenant · typed their name · 2026-12-16 15:05 UTC/);
  assert.match(lines, /consent/i);
  assert.match(lines, new RegExp('f'.repeat(64)));
});

test('what the tenancy keeps: hashes, times and methods, no signature images', () => {
  let x = E.newSigning(E.signingParties(owner, { ...s, agreement: {} }), 'abc', T0);
  x = E.signParty(x, 'landlord', { consent: true, method: 'drawn', image: PNG }, T0);
  x = E.signParty(x, 'tenant', { consent: true, method: 'typed', typed: 'Ana Tenant' }, T0);
  const m = E.signedLeaseMeta(x, 'd'.repeat(64), 'signed-lease:t1', T0);
  assert.deepEqual(m, { completedAt: T0, sha256: 'd'.repeat(64), termsSha256: 'abc', source: 'signed-here', storeKey: 'signed-lease:t1',
    parties: [{ role: 'Landlord', name: 'Pat Landlord', method: 'drawn', signedAt: T0 }, { role: 'Tenant', name: 'Ana Tenant', method: 'typed', signedAt: T0 }] });
  assert.doesNotMatch(JSON.stringify(m), /data:image/);
  assert.throws(() => E.signedLeaseMeta(E.newSigning(E.signingParties(owner, { ...s, agreement: {} }), 'abc', T0), 'd', 'k', T0), e => e.code === 'not_complete');
});

test('the audit event holds ids, hashes and counts only', () => {
  const ev = E.leaseSignedEvent('t1', { sha256: 'd'.repeat(64), source: 'signed-here', parties: [{ role: 'Landlord', name: 'Pat Landlord' }, { role: 'Tenant', name: 'Ana Tenant' }] });
  assert.deepEqual(ev, { type: 'lease_signed', ref: 'tenancy:t1', sha256: 'd'.repeat(64), source: 'signed-here', parties: 2 });
});

test('a lease signed elsewhere: a PDF only, kept with its hash', () => {
  assert.throws(() => E.attachedLeaseMeta({ name: 'x.png', type: 'image/png', size: 10 }, 'd', 'k', T0), e => e.code === 'not_pdf');
  assert.throws(() => E.attachedLeaseMeta({ name: 'x.pdf', type: 'application/pdf', size: 30e6 }, 'd', 'k', T0), e => e.code === 'too_large');
  assert.deepEqual(E.attachedLeaseMeta({ name: 'Signed lease.pdf', type: 'application/pdf', size: 1000 }, 'd', 'k', T0),
    { completedAt: T0, sha256: 'd', source: 'attached', storeKey: 'k', parties: [] });
});
