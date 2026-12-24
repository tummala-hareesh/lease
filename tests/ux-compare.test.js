// Issue #19 (PR #28, reworked for ADR-004 / ADR-005): a vacant unit's applicants side by side, each with their
// evidence status (n of m complete, what is missing) and the signals to review. LEASE never ranks, scores or
// decides: no result row, no sorting by evidence, no credit scores or income figures.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp } = require('./load-app');

const VERDICT = /Meets criteria|Does not meet|Flagged for owner review|\bResult\b|Outcome|\bapprov|\breject|\bdeclin|pass\/fail|\bpass(ed)?\b|\bfail(ed)?\b|\brank|\bbest\b|\bsort|\bscore|\bwinner|\btop applicant|recommend/i;

function setup() {
  const a = loadApp(); const app = a.__app;
  app.data.properties = [{ id: 'p1', address: '45 Demo Ave, Toronto' }];
  app.data.units = [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null }];
  app.data.tenancies = []; app.data.ledger = []; app.data.notices = [];
  const mk = (name, created, f) => { const s = a.blankScreening(); s.applicant.name = name; s.createdAt = created; s.unitId = 'u1'; f && f(s); return s; };
  const lock = s => { s.criteria.lockedAt = '2026-11-01T00:00:00Z'; s.criteria.minCredit = 650; s.criteria.refRequired = true; s.policyVersion = 1; };
  // Zoe applied first and has little evidence plus one signal; Amy applied second with everything on file.
  const first = mk('Zoe <b>Adams</b>', '2026-11-01T00:00:00Z', s => { lock(s); s.credit.score = '712'; s.checks.ltb = { status: 'concern' }; });
  const second = mk('Amy Brown', '2026-11-02T00:00:00Z', s => { lock(s); s.policyVersion = 2;
    s.credit.score = '801'; s.income.monthly = '9100'; s.checks.identity = { status: 'clear' }; s.checks.references = { status: 'clear' }; });
  const other = mk('Not Here', '2026-11-03T00:00:00Z'); other.unitId = 'u9';
  const hidden = mk('Lease Only', '2026-11-04T00:00:00Z'); hidden.leaseOnly = true;
  app.data.screenings = [second, first, other, hidden];
  return { a, u: app.data.units[0], first, second };
}

test('lists every applicant screened for this unit, in the order they applied', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.ok(h.indexOf('Zoe') > -1 && h.indexOf('Amy Brown') > h.indexOf('Zoe'));
  assert.doesNotMatch(h, /Not Here|Lease Only/);
});

test('order never follows the evidence: a more complete applicant who applied later stays later', () => {
  const { a, u, first, second } = setup();
  assert.ok(a.evaluate(second).complete > a.evaluate(first).complete);
  const h = a.unitApplicantsHtml(u);
  assert.ok(h.indexOf('Zoe') < h.indexOf('Amy Brown'));
});

test('each applicant shows evidence n of m complete and what is missing', () => {
  const { a, u, first, second } = setup(); const h = a.unitApplicantsHtml(u);
  const e1 = a.evaluate(first), e2 = a.evaluate(second);
  assert.match(h, new RegExp(e1.complete + ' of ' + e1.total + ' complete'));
  assert.match(h, new RegExp(e2.complete + ' of ' + e2.total + ' complete'));
  assert.match(h, /Missing/);
  for (const m of e1.missing) assert.ok(h.includes(a.esc(m)), 'missing item shown: ' + m);
  assert.match(h, /Nothing missing/);
});

test('each applicant shows the signals to review by name, and the count', () => {
  const { a, u, first } = setup(); const h = a.unitApplicantsHtml(u);
  const e = a.evaluate(first);
  assert.ok(e.signalsToReview >= 1);
  assert.match(h, /Signals to review/);
  assert.match(h, /LTB decisions \(public record\)/);
  assert.match(h, /None/);
});

test('check rows use the recorded status chips; credit and income are "Recorded", never pass/fail', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  for (const t of ['ID', 'Credit', 'Income', 'Refs', 'LTB', 'Verified', 'Issue Found', 'Not Yet Started', 'Recorded']) assert.match(h, new RegExp(t));
  assert.doesNotMatch(h, /class="chip "/);
});

test('no scores, income figures or other personal details', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.doesNotMatch(h, /712|801|9100|9,100|minimum 650/);
});

test('no verdict, result, ranking or sort wording or controls', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.doesNotMatch(h.replace(/<[^>]+>/g, ' '), VERDICT);
  assert.doesNotMatch(h, /onclick="[^"]*sort|<select|data-sort/i);
});

test('says LEASE does not rank, and the decision is the landlord\'s', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.match(h, /in the order they applied/);
  assert.match(h, /your own decision and reason/);
});

test('shows which policy version each applicant was screened under', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.match(h, /Policy/);
  assert.match(h, /Version 1/); assert.match(h, /Version 2/);
});

test('names are escaped and link to the screening', () => {
  const { a, u, first } = setup(); const h = a.unitApplicantsHtml(u);
  assert.match(h, /Zoe &lt;b&gt;Adams&lt;\/b&gt;/);
  assert.match(h, new RegExp('href="#/applicants/' + first.id + '"'));
});

test('phone layout: one card per applicant with the same rows', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.equal((h.match(/class="cmp-card"/g) || []).length, 2);
  const css = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
  assert.match(css, /@media\(max-width:820px\)\{\.cmp-table\{display:none\}\.cmp-cards\{display:block\}\}/);
});

test('nothing when no applicant is linked to the unit', () => {
  const { a, u } = setup(); a.__app.data.screenings = [];
  assert.equal(a.unitApplicantsHtml(u), '');
});

test('vacant unit page shows the comparison; an occupied unit does not', () => {
  const { a, u } = setup();
  assert.match(a.unitPageHtml(u), /Applicants for this unit/);
  a.addTenancy(a.__app.data, 'u1', { tenants: 'Current Tenant', start: '2026-01-01', rent: '2000', rentDueDay: '1', term: 'monthly' }, () => 't1');
  assert.doesNotMatch(a.unitPageHtml(u), /Applicants for this unit/);
});

// B11: an applicant whose documents the v2 pipeline read is compared on its evidence file (fired signals by title,
// observe-mode ones marked as in the Result card; completeness as the evidence file states it); an applicant read
// before B11 keeps the legacy check. Still no ranking: order of application only.
const { webcrypto } = require('node:crypto');
const { filesOf, FIX } = require('./pipeline-run-cli.js');
async function setupV2() {
  const a = loadApp({ crypto: webcrypto }); const app = a.__app;
  a.render = () => {}; a.toast = () => {};
  app.data = a.migrateV1(null);
  app.data.properties = [{ id: 'p1', address: '45 Demo Ave, Toronto' }];
  app.data.units = [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null }];
  const mk = (name, created) => { const s = a.blankScreening(); s.applicant.name = name; s.createdAt = created; s.unitId = 'u1';
    a.recordConsent(app.data, s, { purposes: ['identity', 'credit', 'references', 'income', 'employment', 'public'], date: '2026-04-01', how: 'paper' }, created);
    app.data.screenings.push(s); return s; };
  const v2 = mk('Émilie Bélanger', '2026-11-01T00:00:00Z');
  const base = path.join(FIX, 'variants', 'p01--pdf_incremental_amount_edit');
  for (const f of filesOf(base)) {
    const d = { id: f.id, fileName: f.name, type: f.textlayer ? 'other' : 'id', f: { kind: 'Passport' }, notes: [], over: {}, auth: { tier: 'clean', flags: [] } };
    v2.docs.push(d);
    await a.pipelineReadDoc(v2, d, f.bytes, { textlayer: f.textlayer });
  }
  await a.pipelineEvaluate(v2);
  const old = mk('Legacy Applicant', '2026-11-02T00:00:00Z');
  old.docs.push({ id: 'old1', fileName: 'stub.pdf', type: 'paystub', f: { employer: 'Acme', net: 1800 }, notes: [{ lvl: 'bad', txt: 'Gross minus deductions does not equal net pay.' }],
    over: {}, auth: { tier: 'clean', flags: [] } });
  return { a, u: app.data.units[0], v2, old };
}

test('v2 applicant: fired signals from the evidence file, observe mode marked; legacy applicant: the legacy check', async () => {
  const { a, u, v2 } = await setupV2(); const h = a.unitApplicantsHtml(u);
  assert.ok(a.hasPipeline(v2));
  assert.match(h, /PDF was edited after it was created \(observe mode\)/);
  assert.match(h, /Paystub &quot;stub\.pdf&quot;: the numbers on the payslip do not add up/);
  assert.doesNotMatch(h, /payslip do not add up \(observe mode\)/);
  assert.ok(h.indexOf('Émilie') < h.indexOf('Legacy Applicant'), 'order of application');
});

test('v2 applicant: completeness is the evidence file\'s', async () => {
  const { a, u, v2, old } = await setupV2(); const h = a.unitApplicantsHtml(u);
  for (const s of [v2, old]) {
    const c = a.evidenceModelFor(s).completeness;
    assert.match(h, new RegExp(c.complete + ' of ' + c.total + ' complete'));
    for (const m of c.missing) assert.ok(h.includes(a.esc(m)), 'missing item shown: ' + m);
  }
});

test('v2 applicants: still no verdict, score, band or points', async () => {
  const { a, u } = await setupV2(); const h = a.unitApplicantsHtml(u);
  const text = h.replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(text, VERDICT);
  assert.doesNotMatch(text, /Review attention|\bpts?\b|\bpoints?\b|\bband\b|\b(low|medium|high)\b/i);
});
