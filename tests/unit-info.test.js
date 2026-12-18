// Unit-level questions (parking, services, house rules): asked once on the unit, used by every lease (js/unit-info.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');
const U = require('../js/unit-info.js');

const INFO = { parkingSpaces: '1', parkingDescription: 'Stall 3', includesHeat: 'yes', includesWater: 'no', internet: 'yes', otherServices: 'Cable TV', smokingAllowed: 'false', noAdhesive: 'yes', houseRules: 'Quiet after 11 p.m.\n\n' };
const D = { parkingSpaces: '0', parkingDescription: '', includesHeat: false, includesWater: false, otherServices: '', smokingAllowed: false, additionalTerms: '' };

test('unit answers become lease answers; unanswered ones stay out', () => {
  const f = U.unitLeaseFields(INFO);
  assert.equal(f.otherServices, 'High-speed internet, Cable TV');
  assert.equal(f.includesHeat, true); assert.equal(f.includesWater, false); assert.ok(!('includesElectricity' in f));
  assert.deepEqual(f.additionalTerms.split('\n'), [U.UNIT_RULES[0][2], 'Quiet after 11 p.m.']);
  assert.deepEqual(U.unitLeaseFields(undefined), {});
});

test('a lease follows the unit until that answer is edited on the lease', () => {
  const ag = { ...D };
  assert.equal(U.applyUnitInfo(ag, INFO, D), true); assert.equal(ag.parkingSpaces, '1');
  assert.equal(U.applyUnitInfo(ag, INFO, D), false, 'nothing to do the second time');
  ag.parkingSpaces = '0'; ag.edited = { parkingSpaces: true };
  U.applyUnitInfo(ag, { ...INFO, parkingSpaces: '2', parkingDescription: 'Stall 9' }, D);
  assert.equal(ag.parkingSpaces, '0'); assert.equal(ag.parkingDescription, 'Stall 9');
  U.applyUnitInfo(ag, { ...INFO, parkingDescription: '' }, D); assert.equal(ag.parkingDescription, '', 'cleared on the unit');
});

test('a lease filled in before this existed keeps its own answers', () => {
  const ag = { ...D, parkingSpaces: '3', additionalTerms: 'Mine' };
  U.applyUnitInfo(ag, INFO, D); assert.equal(ag.parkingSpaces, '3'); assert.equal(ag.additionalTerms, 'Mine'); assert.equal(ag.includesHeat, true);
});

test('the unit page asks the questions and the lease page starts from them, but not once generated', () => {
  const a = loadApp(), app = a.__app; a.toast = () => {};
  Object.assign(app.data, { properties: [], units: [], tenancies: [], screenings: [], ledger: [], notices: [] });
  const u = a.addRental(app.data, { address: '45 Demo Ave, Toronto ON', label: 'Unit 2' }, a.uid);
  const h = a.unitPageHtml(u);
  for (const t of ['High-speed internet', 'Parking spaces', 'No adhesives on the walls', 'No smoking or vaping anywhere']) assert.ok(h.includes(t), t);
  a.setUnitInfo(u.id, 'parkingSpaces', '2'); a.setUnitInfo(u.id, 'noAdhesive', true);
  const s = a.blankScreening(); s.unitId = u.id; s.applicant.name = 'Ana B'; app.data.screenings.push(s); app.ui.id = s.id;
  a.renderAgreement({}); assert.equal(s.agreement.parkingSpaces, '2'); assert.match(s.agreement.additionalTerms, /adhesives/);
  s.agreement.generatedAt = 'x'; a.setUnitInfo(u.id, 'parkingSpaces', '3'); a.renderAgreement({}); assert.equal(s.agreement.parkingSpaces, '2');
});
