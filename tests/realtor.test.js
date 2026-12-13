// One-page summary a realtor can hand a landlord client. Minimum data; RECO identification. Pure: js/realtor.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');
const RL = loadModule('realtor');
const agent = { name: 'Pat Agent', brokerage: 'Maple Realty Inc., Brokerage', reco: '1234567', phone: '905-555-0100', email: 'pat@maple.ca' };
const input = {
  applicantName: 'Jordan Lee', property: '14 Elm St, Unit 2, Oakville', evidence: 'Evidence: 5 of 5 complete · 2 signals to review', today: '2026-12-01',
  checks: [{ name: 'Identity verification', status: 'Clear' }, { name: 'Credit report', status: 'Concern' }],
  risk: { band: 'medium', score: 4, version: '2026-12', signals: [{ title: 'Paystub net pay does not appear in the bank deposits', evidence: 'Paystub net: $2,610', points: 3 }] },
  agent,
};

test('needs the agent name and brokerage (RECO: identify the registrant and brokerage)', () => {
  assert.throws(() => RL.realtorSummary({ ...input, agent: { name: 'Pat' } }), e => e.code === 'agent_required');
  assert.throws(() => RL.realtorSummary({ ...input, agent: null }), e => e.code === 'agent_required');
});

test('contains only the minimum: no score, amounts or evidence details', () => {
  const m = RL.realtorSummary(input);
  const all = JSON.stringify(m);
  assert.ok(!/2,610|\$|score/i.test(all.replace(/"risk":\{[^}]*\}/, '')), 'no money amounts or scores');
  assert.deepEqual(m.risk.items, ['Paystub net pay does not appear in the bank deposits']);
  assert.equal(m.risk.label, 'Medium');
});

test('footer identifies the agent and brokerage and makes no guarantee', () => {
  const m = RL.realtorSummary(input);
  assert.match(m.footer.join(' '), /Pat Agent/); assert.match(m.footer.join(' '), /Maple Realty Inc\., Brokerage/);
  assert.match(m.footer.join(' '), /1234567/);
  assert.match(m.disclaimer, /not a guarantee/i);
  assert.match(m.disclaimer, /not legal advice/i);
  assert.ok(!/guaranteed tenant|approved tenant/i.test(JSON.stringify(m)));
});

test('title, applicant, address, date and checks carried through', () => {
  const m = RL.realtorSummary(input);
  assert.equal(m.applicant, 'Jordan Lee'); assert.equal(m.property, '14 Elm St, Unit 2, Oakville');
  assert.deepEqual(m.checks, input.checks); assert.equal(m.date, '2026-12-01');
  assert.match(m.title, /summary/i);
});

test('no documents: risk section says so', () => {
  assert.match(RL.realtorSummary({ ...input, risk: { band: 'none', signals: [] } }).risk.label, /No documents/);
});
