// Issue #31: the signing panel on the lease page and the signed lease on the tenancy (js/ui-esign.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function setup() {
  const a = loadApp(); const app = a.__app;
  app.data.owner = { name: 'Pat <i>Landlord</i>', address: '1 Main St' };
  const s = a.blankScreening(); s.applicant.name = 'Ana Tenant'; s.agreement = {};
  app.data.screenings = [s]; app.data.tenancies = []; app.ui.id = s.id;
  return { a, app, s };
}
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('before signing: sign on this device, or attach a PDF signed elsewhere; nothing is sent', () => {
  const { a, s } = setup(); const h = a.esignPanelHtml(s);
  assert.match(h, /data-onclick="startSigning\(\)"/);
  assert.match(h, /data-onchange="attachSignedLease\(this.files\[0\]\);this.value=''"/);
  assert.match(h, /Nothing is sent anywhere/);
});

test('while signing: one card per party with consent, a pad and a typed-name field; finish only when all signed', () => {
  const { a, app, s } = setup();
  let sess = a.newSigning(a.signingParties(app.data.owner, s), 'h', '2026-12-16T15:00:00Z');
  app.ui.esign = { sid: s.id, session: sess };
  let h = a.esignPanelHtml(s);
  assert.equal((h.match(/data-es-pad=/g) || []).length, 2);
  assert.match(h, /id="es-consent-landlord"/); assert.match(h, /id="es-typed-tenant"/);
  assert.match(h, /Pat &lt;i&gt;Landlord&lt;\/i&gt;/);
  assert.doesNotMatch(h, /finishSigning/);
  for (const k of ['landlord', 'tenant']) sess = a.signParty(sess, k, { consent: true, method: 'drawn', image: PNG }, '2026-12-16T15:01:00Z');
  app.ui.esign.session = sess; h = a.esignPanelHtml(s);
  assert.match(h, /Signed by everyone/); assert.match(h, /data-onclick="finishSigning\(\)"/);
  assert.doesNotMatch(h, /data-es-pad=/);
});

test('signed: the lease page and the unit page offer the signed copy and say where it is kept', () => {
  const { a, app, s } = setup();
  const t = { id: 't1', unitId: 'u1', tenants: [{ name: 'Ana Tenant' }], start: '2027-01-01', rentHistory: [], term: 'monthly', rentDueDay: 1,
    signedLease: { completedAt: '2026-12-16T15:02:00Z', sha256: 'a'.repeat(64), source: 'signed-here', storeKey: 'signed-lease:t1',
      parties: [{ role: 'Landlord', name: 'Pat', method: 'drawn', signedAt: 'x' }, { role: 'Tenant', name: 'Ana Tenant', method: 'typed', signedAt: 'x' }] } };
  app.data.tenancies = [t]; s.tenancyId = 't1';
  const h = a.esignPanelHtml(s);
  assert.match(h, /downloadSignedLease\('t1'\)/); assert.match(h, /21 days/); assert.match(h, /kept in this browser only/);
  assert.doesNotMatch(h, /startSigning/);
  assert.equal(a.signedLeaseRowHtml({ id: 't2' }), '');
});
