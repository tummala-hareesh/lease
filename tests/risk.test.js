// Document risk check (decision D4: band + points, evidence-linked, never a "fraud %"). Pure: js/risk.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');
const K = loadModule('risk');
const X = loadModule('extract');
const h = { nameMatch: X.nameMatch, orgSame: (a, b) => (a && b ? a.toLowerCase() === b.toLowerCase() : null), today: '2026-12-01', sourceVerified: false };
const scr = docs => ({ applicant: { name: 'Jordan Lee' }, docs });
const stub = (f = {}, extra = {}) => ({ id: 'p' + Math.random(), type: 'paystub', fileName: 'stub.pdf', f: { employee: 'Jordan Lee', employer: 'Acme Ltd', net: 2400, ...f }, notes: [], ...extra });

test('no documents: nothing to assess', () => {
  const r = K.assessRisk(scr([]), h);
  assert.equal(r.band, 'none'); assert.equal(r.score, 0); assert.deepEqual(r.signals, []);
});

test('clean set of documents is Low', () => {
  const r = K.assessRisk(scr([stub({}, { auth: { tier: 'clean', flags: [] } }), { id: 'b', type: 'bank', fileName: 'b.csv', f: { payroll: [{ amt: 2400 }] }, notes: [] }]), h);
  assert.equal(r.band, 'low'); assert.equal(r.score, 0);
});

test('editing-tool traces are a 5-point signal quoting the file metadata', () => {
  const d = stub({}, { auth: { tier: 'high', flags: [{ level: 'high', title: 'Made with Adobe Photoshop' }, { level: 'info', title: 'x' }] } });
  const r = K.assessRisk(scr([d]), h);
  const s = r.signals.find(x => x.id === 'file_edited');
  assert.equal(s.points, 5); assert.match(s.evidence, /Photoshop/); assert.match(s.title, /stub\.pdf/);
});

test('name mismatch and MRZ failure are signals; an expired ID is a 0-point completeness item (ADR-004)', () => {
  const r = K.assessRisk(scr([
    stub({ employee: 'Chris Wong' }),
    { id: 'i', type: 'id', fileName: 'id.jpg', f: { name: 'Jordan Lee', mrzValid: false, expiry: '2026-01-01' }, notes: [] },
  ]), h);
  const ids = r.signals.map(s => s.id).sort();
  assert.deepEqual(ids, ['mrz_failed', 'name_mismatch'].sort());
  assert.equal(r.score, 9);
  assert.deepEqual(r.completeness.map(c => [c.id, c.points]), [['id_expired', 0]]);
  assert.match(r.completeness[0].title, /current ID/);
  assert.equal(r.signals.find(s => s.id === 'name_mismatch').points, 4);
  assert.match(r.signals.find(s => s.id === 'name_mismatch').evidence, /Chris Wong/);
});

test('payslip arithmetic problems link to the CRA rate pages where relevant', () => {
  const d = stub({}, { notes: [{ lvl: 'bad', txt: 'Net pay is higher than gross pay.' }, { lvl: 'warn', txt: 'CPP deducted ($12.00) is far from 5.95%' }, { lvl: 'warn', txt: 'EI deducted ($1) is far from the rate' }] });
  const r = K.assessRisk(scr([d]), h);
  const bad = r.signals.find(s => s.id === 'payslip_math');
  assert.equal(bad.points, 3);
  const cpp = r.signals.find(s => s.id === 'payslip_rates' && /CPP/.test(s.evidence));
  assert.ok(cpp.source.url.startsWith('https://www.canada.ca/'));
  const ei = r.signals.find(s => s.id === 'payslip_rates' && /EI/.test(s.evidence));
  assert.match(ei.source.url, /employment-insurance/);
});

test('paystub net not among bank payroll deposits; employer mismatch', () => {
  const r = K.assessRisk(scr([
    stub({ net: 2610 }),
    { id: 'b', type: 'bank', fileName: 'b.pdf', f: { payroll: [{ amt: 2140 }, { amt: 2140 }] }, notes: [] },
    { id: 'l', type: 'letter', fileName: 'l.pdf', f: { employer: 'Other Co', name: 'Jordan Lee' }, notes: [] },
  ]), h);
  const net = r.signals.find(s => s.id === 'net_not_deposited');
  assert.equal(net.points, 3); assert.match(net.evidence, /2,610/); assert.match(net.evidence, /2,140/);
  assert.ok(r.signals.some(s => s.id === 'employer_mismatch'));
});

test('credit report flagged by the authenticity check, unless confirmed at source', () => {
  const s = { ...scr([]), docCheck: { tier: 'high', fileName: 'credit.pdf', findings: [{ level: 'high', title: 'Incremental saves after creation' }] } };
  assert.equal(K.assessRisk(s, h).signals[0].id, 'credit_edited');
  assert.equal(K.assessRisk(s, { ...h, sourceVerified: true }).signals.length, 0);
});

test('bands: under 3 low, 3-7 medium, 8+ high; repeated note signals are capped', () => {
  assert.equal(K.bandFor(0), 'low'); assert.equal(K.bandFor(2), 'low'); assert.equal(K.bandFor(3), 'medium'); assert.equal(K.bandFor(7), 'medium'); assert.equal(K.bandFor(8), 'high');
  const many = stub({}, { notes: Array.from({ length: 6 }, (_, i) => ({ lvl: 'warn', txt: 'Year-to-date ($' + i + ') odd' })) });
  const r = K.assessRisk(scr([many]), h);
  assert.ok(r.signals.filter(s => s.id === 'payslip_rates' || s.id === 'payslip_other').reduce((a, s) => a + s.points, 0) <= 3);
});

test('wording never calls anything fraud and always says to verify', () => {
  const r = K.assessRisk(scr([stub({ employee: 'Chris Wong' }, { auth: { tier: 'high', flags: [{ level: 'high', title: 'Photoshop' }] } })]), h);
  const all = JSON.stringify(r);
  assert.ok(!/fraud|fake|forged|lying/i.test(all));
  assert.match(r.summary, /verify/i);
  assert.equal(r.version, K.RISK_VERSION);
});
