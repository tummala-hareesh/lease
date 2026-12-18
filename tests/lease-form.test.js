// The official Form 2229E, filled in by LEASE (js/lease-form.js), and several screened applicants on one lease.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, webcrypto } = require('node:crypto');
const { loadApp } = require('./load-app');
const L = require('../js/lease-form.js');

const owner = { name: 'Jordan Example', address: '88 Sample Cres, Mississauga ON L5B 0A0', phone: '905-555-0142', email: 'jo@example.com' };
const scr = (id, name, o = {}) => ({ id, applicant: { name, email: id + '@example.com', phone: '' }, rental: { property: '45 Demo Ave, Unit 2, Toronto ON M5V 0A0', rent: '2100', moveIn: '2027-02-01' }, decision: { choice: 'offer' }, agreement: {}, ...o });
const plan = (ag, people, r) => { const s = scr('a', 'Alex Sample'); Object.assign(s.agreement, ag); Object.assign(s.rental, r); return L.leaseFormPlan(owner, s, people || [{ name: 'Alex Sample', email: 'alex@example.com' }]); };

test('the template is the unmodified government file', () => {
  const b = fs.readFileSync(path.join(__dirname, '..', 'templates', 'ontario-standard-lease-2229e.pdf'));
  assert.equal(createHash('sha256').update(b).digest('hex'), 'bb5df10cd31bd614329a3f4c18b1129191a7f7e85ec0390f529f4bbb4cf74f90');
});

test('addresses and names split into the form\'s boxes', () => {
  assert.deepEqual(L.splitLeaseAddress('45 Demo Ave, Unit 2, Toronto ON m5v0a0'), { unit: '2', no: '45', street: 'Demo Ave', city: 'Toronto', prov: 'Ontario', pc: 'M5V 0A0' });
  assert.deepEqual(L.splitLeaseAddress('12B King St W Apt 301, Hamilton, Ontario'), { unit: '301', no: '12B', street: 'King St W', city: 'Hamilton', prov: 'Ontario', pc: '' });
  assert.equal(L.splitLeaseAddress('14 Elm St, Oakville ON, Basement').unit, 'Basement');
  assert.equal(L.splitLeaseAddress('302-88 Bay St, Toronto ON').unit, '302');
  assert.equal(L.splitLeaseAddress('14 Upper Canada Dr, Toronto').street, 'Upper Canada Dr');
  assert.equal(L.splitLeaseAddress('').street, '');
  assert.deepEqual(L.splitPersonName('Maria de la Cruz'), { last: 'Cruz', first: 'Maria de la' });
  assert.deepEqual(L.splitPersonName('Maria de la Cruz', 'de la Cruz'), { last: 'de la Cruz', first: 'Maria' });
  assert.equal(L.leaseAddress('1 A St', { for: '2 B St', parts: { street: 'B St' } }).street, 'A St', 'a correction for another address is ignored');
});

test('terms, rent and choices land in the right boxes; unanswered questions stay blank', () => {
  const { values: v } = plan({ termType: 'fixed', termEnd: '2028-01-31', rentDay: '1', parkingSpaces: '1', parkingCost: '75', includesHeat: true, depositHeld: true, smokingAllowed: 'false', insuranceRequired: true });
  assert.equal(v['section4.question2.date'], '2028/01/31'); assert.equal(v['section5.text'], '1st');
  assert.equal(v['section5.Table1.Row6.totalcost'], '2,175.00'); assert.equal(v['section8.question2.deposit'], '2,100.00');
  assert.ok(v['section6.utilities.Landlord[1]'] && v['section6.utilities.tenant']); assert.match(v['section10.comment'], /not permitted/);
  for (const k of Object.keys(v)) assert.doesNotMatch(k, /section2\.#subform|section3\.question1|service\.(yes|no)$|service\.(yes|no)\[[134]\]|questione|questionf/, k);
  const w = plan({ condo: 'no', emailNotices: 'yes', gas: 'yes', laundry: 'paid', guestParking: 'no', nsfCharge: '50' }).values;
  assert.ok(w['section2.#subform.no'] && w['section6.suggestions.service.yes'] && w['section6.suggestions.service.payperuse1'] && w['section6.suggestions.service.no[4]']);
  assert.equal(w['section3.question1.email'], 'jo@example.com, alex@example.com'); assert.equal(w['section5.questionf.day'], '20.00', 'the legal maximum');
});

test('a partial first month gets its dates', () => {
  assert.equal(L.partialPeriodEnd('2027-02-15', 1), '2027-02-28'); assert.equal(L.partialPeriodEnd('2027-02-01', 1), null); assert.equal(L.partialPeriodEnd('2027-12-20', 1), '2027-12-31');
  const v = plan({ firstRentAmount: '1050', rentDay: '1' }, null, { moveIn: '2027-02-15' }).values;
  assert.equal(v['section5.questione.day'], '1,050.00'); assert.equal(v['section5.questione.RWTO'], '2027/02/28');
});

test('long text is never lost: shortened in the box, in full on the attachment', () => {
  const long = 'Pay by e-Transfer '.repeat(30).trim(), p = plan({ rentMethod: long, additionalTerms: 'One\nTwo' });
  assert.match(p.values['section5.#subform[3].questiond'], /\(see attachment\)$/);
  assert.ok(p.notes.some(n => n.text === long)); assert.equal(p.notes.at(-1).text, 'One\nTwo'); assert.ok(p.values['section15.choice1[1]']);
  assert.deepEqual(plan({}).notes, []); assert.ok(plan({}).values['section15.choice1']);
});

test('six tenants: four in section 1, the rest on the attachment, all six sign', () => {
  const p = plan({}, ['A B', 'C D', 'E F', 'G H', 'I J', 'K L'].map(name => ({ name })));
  assert.equal(p.values['section1.tenantsnames.tenant[3].instructorInfo.instructorName.instrName'], 'H');
  assert.equal(p.notes[0].text, 'I J\nK L'); assert.equal(p.values['section17.tenants.signature6.name'], 'K L');
});

test('screened applicants on one lease: who can be added, and the tenancy they share', () => {
  const a = loadApp({ crypto: webcrypto }), lead = scr('a', 'Alex Sample'), b = scr('b', 'Bo Two'), no = scr('c', 'Cy Three', { decision: { choice: 'decline' } }), other = scr('d', 'Di Four', { tenancyId: 'tX' }), und = scr('e', 'Ed Five', { decision: {} });
  const d = { screenings: [lead, b, no, other, und], tenancies: [], units: [], properties: [] };
  assert.deepEqual(L.leaseCandidates(d, lead).map(x => x.id), ['b']);
  lead.agreement.coTenants = ['b']; lead.agreement.additionalTenants = 'Zed Nine';
  assert.deepEqual(L.leaseTenants(d, lead).map(p => p.name), ['Alex Sample', 'Bo Two', 'Zed Nine']);
  assert.equal(L.leadLeaseOf(d, b), lead); assert.deepEqual(L.leaseCandidates(d, no).map(x => x.id), [], 'nobody can be on two leases');
  const t = a.ensureTenancyForScreening(d, lead, a.uid); L.syncLeaseTenants(d, lead, t); L.syncLeaseTenants(d, lead, t);
  assert.equal(t.tenants.map(x => x.name).join(), 'Alex Sample,Bo Two,Zed Nine'); assert.equal(t.tenants[1].email, 'b@example.com');
  assert.equal(b.tenancyId, t.id); assert.ok(a.isSelectedApplicant(d, b), 'retention keeps a co-tenant');
  lead.agreement.coTenants = []; L.syncLeaseTenants(d, lead, t);
  assert.equal(t.tenants.map(x => x.name).join(), 'Alex Sample,Zed Nine'); assert.ok(!b.tenancyId);
});

test('every person signs, and changing who is on the lease changes the terms fingerprint', async () => {
  const a = loadApp({ crypto: webcrypto }), s = scr('a', 'Alex Sample'), people = [{ name: 'Alex Sample' }, { name: 'Bo Two' }];
  assert.deepEqual(a.signingParties(owner, s, people).map(p => p.name).join(), 'Jordan Example,Alex Sample,Bo Two');
  assert.notEqual(await a.termsHash(webcrypto, owner, s, people), await a.termsHash(webcrypto, owner, s, people.slice(0, 1)));
});

test('lease page: tick co-tenants; unit page: one lease for everyone ticked', () => {
  const a = loadApp(), app = a.__app; a.toast = () => {}; a.render = () => {}; a.scrollTo = () => {}; Object.assign(app.data, { properties: [], units: [], tenancies: [], screenings: [], ledger: [], notices: [] });
  const u = a.addRental(app.data, { address: '45 Demo Ave, Toronto ON', label: 'Unit 2' }, a.uid);
  const mk = name => { const s = a.blankScreening(); s.unitId = u.id; s.applicant.name = name; s.rental.property = '45 Demo Ave, Toronto ON, Unit 2'; s.decision = { choice: 'offer' }; app.data.screenings.push(s); return s; };
  const x = mk('Alex Sample'), y = mk('Bo <b>Two</b>'); app.ui.id = x.id;
  const el = {}; a.renderAgreement(el); assert.match(el.innerHTML, /Other screened applicants on this lease/); assert.match(el.innerHTML, /Bo &lt;b&gt;Two/);
  a.toggleCoTenant(y.id, true); assert.equal(x.agreement.coTenants.join(), y.id);
  a.renderAgreement(el); assert.match(el.innerHTML, /Alex Sample, Bo &lt;b&gt;Two/); assert.doesNotMatch(el.innerHTML, /window\.print/);
  assert.match(a.evidenceStatusHtml(y), /On Alex Sample's lease/);
  a.toggleCoTenant(y.id, false); assert.equal(x.agreement.coTenants.length, 0);
  assert.match(a.unitPageHtml(u), /Prepare one lease/);
  a.document.getElementById = id => (id.startsWith('ul-') ? { type: 'checkbox', checked: true } : null);
  a.leaseForUnit(u.id); assert.equal(app.ui.view, 'agreement'); assert.equal(x.agreement.coTenants.join(), y.id);
});

test('the PDF is named [start date]-[address]', () => {
  assert.equal(L.leaseFileName({ rental: { property: '45 Demo Ave, Unit 2/3, Toronto ON', moveIn: '2027-02-01' } }), '2027-02-01-45-Demo-Ave-Unit-2-3-Toronto-ON');
  assert.equal(L.leaseFileName({ rental: { property: '9 Rue Montréal' } }), 'no-start-date-9-Rue-Montréal');
});
