// Simplified screening stages (js/stages.js, pure): five stages, each showing only the facts that matter, with the
// landlord's own Verified / Issue Found mark (stored as pass / fail). Issue Found needs a reason. The mark overrides LEASE's own signals for that stage.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/stages.js');

// A tiny stand-in for js/extract.js nameMatch: enough for these tests.
const nameMatch = (a, b) => { if (!a || !b) return null; const A = a.toLowerCase().split(/\s+/), B = b.toLowerCase().split(/\s+/);
  const hit = A.filter(t => B.includes(t)).length; return hit === A.length && A.length >= 2 ? 'match' : hit ? 'partial' : 'mismatch'; };
const H = { nameMatch, today: '2026-12-17', idSignals: 0 };
const base = () => ({ id: 's1', applicant: { name: 'Ana Tenant', phone: '416-555-0100' }, criteria: { minCredit: '650', lockedAt: '2026-12-01' },
  checks: {}, credit: { score: '' }, income: { monthly: '' }, docs: [] });

test('five stages in order, each mapped to the check it records', () => {
  assert.deepEqual(S.STAGES.map(x => [x.key, x.dim]), [
    ['identity', 'identity'], ['credit', 'credit'], ['employment', 'employment'], ['payslips', 'income'], ['contacts', 'contacts']]);
  S.STAGES.forEach(x => assert.ok(x.name && x.checks, x.key));
});

test('identity: licence authenticity, name and expiry, read from the ID', () => {
  const s = base(); s.docs = [{ type: 'id', f: { kind: 'Ontario driver licence', name: 'Ana Tenant', expiry: '2027-05-01' } }];
  assert.deepEqual(S.stageFacts(s, 'identity', H).map(r => [r.label, r.st]), [
    ['Authenticity', 'ok'], ['Name', 'ok'], ['Expiry', 'ok']]);
  s.docs[0].f.expiry = '2026-01-01'; s.docs[0].f.name = 'Bo Other';
  const f = S.stageFacts(s, 'identity', Object.assign({}, H, { idSignals: 2 }));
  assert.deepEqual(f.map(r => r.st), ['warn', 'bad', 'bad']);
  assert.match(f[0].value, /2 points to verify/);
  assert.match(f[2].value, /expired/i);
});

test('identity with no ID: every fact is still to collect', () => {
  assert.deepEqual(S.stageFacts(base(), 'identity', H).map(r => r.st), ['todo', 'todo', 'todo']);
});

test('credit: name, bureau, date pulled and score (score next to your minimum)', () => {
  const s = base(); s.credit.score = 612;
  s.docs = [{ type: 'credit', nameHit: true, f: { bureau: 'Equifax', reportDate: '2026-12-10', score: 612 } }];
  const f = S.stageFacts(s, 'credit', H);
  assert.deepEqual(f.map(r => r.label), ['Name', 'Bureau', 'Date pulled', 'Score']);
  assert.deepEqual(f.map(r => r.st), ['ok', 'ok', 'ok', 'warn']);
  assert.match(f[3].value, /612 · your minimum 650/);
  s.docs[0].f.reportDate = '2026-09-01';
  assert.equal(S.stageFacts(s, 'credit', H)[2].st, 'warn');
});

test('payslips: name, pay period and monthly pay', () => {
  const s = base();
  s.docs = [{ type: 'paystub', f: { employee: 'Ana Tenant', periodStart: '2026-11-24', periodEnd: '2026-12-07', payDate: '2026-12-12', monthly: 4200 } },
            { type: 'paystub', f: { employee: 'Ana Tenant', periodStart: '2026-11-10', periodEnd: '2026-11-23', payDate: '2026-11-28', monthly: 4400 } }];
  const f = S.stageFacts(s, 'payslips', H);
  assert.deepEqual(f.map(r => [r.label, r.st]), [['Name', 'ok'], ['Pay period', 'ok'], ['Monthly pay', 'ok']]);
  assert.match(f[1].value, /2026-11-24 to 2026-12-07 · 2 payslips/);
  assert.match(f[2].value, /\$4,300/);
});

test('employment: employer, online search and bank deposits', () => {
  const s = base();
  s.docs = [{ type: 'paystub', f: { employer: 'Maple Foods Inc', net: 1500 } }, { type: 'bank', f: { payroll: [{ amt: 1500 }] } }];
  const f = S.stageFacts(s, 'employment', H);
  assert.deepEqual(f.map(r => [r.label, r.st]), [['Employer', 'ok'], ['Online search', 'todo'], ['Bank deposits', 'ok']]);
  s.pack = { opened: { employer: '2026-12-17T10:00:00Z' } };
  assert.equal(S.stageFacts(s, 'employment', H)[1].st, 'ok');
});

test('phone numbers are checked on the device (North American format)', () => {
  assert.deepEqual(S.phoneCheck('(416) 555-0199'), { ok: true, display: '(416) 555-0199', tel: '+14165550199' });
  assert.equal(S.phoneCheck('1-647-555-0123').tel, '+16475550123');
  assert.equal(S.phoneCheck('555-0123').ok, false);
  assert.equal(S.phoneCheck('(116) 555-0199').ok, false); // area codes never start with 0 or 1
  assert.equal(S.phoneCheck('').ok, false);
});

test('emergency contacts: each needs a name and a working-format number, not the applicant\'s own', () => {
  const s = base();
  assert.deepEqual(S.stageFacts(s, 'contacts', H).map(r => r.st), ['todo']);
  s.contacts = [{ name: 'Mo Friend', relation: 'Friend', phone: '647-555-0123' }, { name: 'Self', relation: '', phone: '416 555 0100' }, { name: '', phone: '12' }];
  const f = S.stageFacts(s, 'contacts', H);
  assert.deepEqual(f.map(r => r.st), ['ok', 'bad', 'bad']);
  assert.match(f[0].value, /Mo Friend \(Friend\) · \(647\) 555-0123/);
  assert.match(f[1].value, /same as the applicant/);
});

test('marking: Pass, or Fail with a reason; the mark becomes the check\'s result', () => {
  const s = base();
  assert.throws(() => S.markStage(s, 'credit', 'fail', ' ', 'T'), e => e.code === 'reason_required');
  assert.throws(() => S.markStage(s, 'nope', 'pass', '', 'T'), e => e.code === 'unknown_stage');
  assert.throws(() => S.markStage(s, 'credit', 'maybe', '', 'T'), e => e.code === 'bad_mark');
  const ev = S.markStage(s, 'credit', 'fail', 'Report older than 30 days', '2026-12-17T10:00:00Z');
  assert.deepEqual(s.checks.credit, { status: 'concern', mark: 'fail', reason: 'Report older than 30 days', date: '2026-12-17', at: '2026-12-17T10:00:00Z', source: 'Marked by the landlord' });
  assert.deepEqual(ev, { type: 'stage_marked', ref: 'screening:s1', stage: 'credit', mark: 'fail' }); // no reason text in the audit log
  assert.equal(S.stageMark(s, 'credit'), 'fail');
  S.markStage(s, 'payslips', 'pass', '', '2026-12-17T10:00:00Z');
  assert.equal(s.checks.income.status, 'clear');
  assert.equal(S.stageMark(s, 'payslips'), 'pass');
  s.checks.employment = { status: 'concern', note: 'Old result' }; // recorded before stages existed
  assert.equal(S.stageMark(s, 'employment'), 'fail');
  S.clearStageMark(s, 'payslips');
  assert.equal(S.stageMark(s, 'payslips'), null);
  assert.equal(s.checks.income, undefined);
});

test('stage status: Not Yet Started until something is on file, then Pending, then the landlord\'s Verified / Issue Found', () => {
  const s = base(); s.docs = []; s.contacts = []; s.credit = {}; s.income = {}; s.checks = {};
  for (const st of S.STAGES) assert.equal(S.stageStatus(s, st.key, H), 'todo', st.key);
  s.income = { monthly: 6400 }; assert.equal(S.stageStatus(s, 'payslips', H), 'pending', 'income typed in, no payslip'); s.income = {};
  s.docs = [{ type: 'id', f: {} }, { type: 'letter', f: {} }, { type: 'credit', f: {} }, { type: 'paystub', f: {} }]; // added, nothing read
  s.contacts = [{ name: 'Mo Friend' }];
  for (const st of S.STAGES) assert.equal(S.stageStatus(s, st.key, H), 'pending', st.key);
  S.markStage(s, 'identity', 'pass', '', 'T'); S.markStage(s, 'credit', 'fail', 'Old report', 'T');
  assert.equal(S.STAGE_STATUS_LABEL[S.stageStatus(s, 'identity', H)], 'Verified');
  assert.equal(S.STAGE_STATUS_LABEL[S.stageStatus(s, 'credit', H)], 'Issue Found');
  assert.equal(S.STAGE_STATUS_LABEL.todo, 'Not Yet Started'); assert.equal(S.STAGE_STATUS_LABEL.pending, 'Pending');
});

test('stage summary: marked, else how many facts look fine', () => {
  const s = base(); s.docs = []; assert.equal(S.stageSummary(s, 'identity', H), 'Not Yet Started');
  s.docs = [{ type: 'id', f: { name: 'Ana Tenant', expiry: '2027-05-01' } }];
  assert.equal(S.stageSummary(s, 'identity', H), 'Pending · 3 of 3 look fine');
  S.markStage(s, 'identity', 'pass', '', '2026-12-17T10:00:00Z');
  assert.equal(S.stageSummary(s, 'identity', H), 'Verified · 2026-12-17');
});
