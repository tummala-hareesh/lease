// Issue #19: compare all applicants for one unit on the locked criteria and red flags only. No ranking.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function setup() {
  const a = loadApp(); const app = a.__app;
  app.data.properties = [{ id: 'p1', address: '45 Demo Ave, Toronto' }];
  app.data.units = [{ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null }];
  app.data.tenancies = []; app.data.ledger = []; app.data.notices = [];
  const mk = (name, created, f) => { const s = a.blankScreening(); s.applicant.name = name; s.createdAt = created; s.unitId = 'u1'; f && f(s); return s; };
  const first = mk('Zoe <b>Adams</b>', '2026-11-01T00:00:00Z', s => { s.criteria.lockedAt = '2026-11-01'; s.criteria.minCredit = 650;
    s.credit.score = 712; s.income.monthly = 9100; s.income.sufficient = 'yes'; s.checks.ltb = { status: 'concern' }; });
  const second = mk('Amy Brown', '2026-11-02T00:00:00Z', s => { s.criteria.lockedAt = '2026-11-01'; s.criteria.minCredit = 650;
    s.credit.score = 801; s.income.sufficient = 'no'; });
  const other = mk('Not Here', '2026-11-03T00:00:00Z'); other.unitId = 'u9';
  const hidden = mk('Lease Only', '2026-11-04T00:00:00Z'); hidden.leaseOnly = true;
  app.data.screenings = [second, first, other, hidden];
  return { a, u: app.data.units[0] };
}

test('lists every applicant screened for this unit, in the order they were added', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.ok(h.indexOf('Zoe') > -1 && h.indexOf('Amy Brown') > h.indexOf('Zoe'));
  assert.doesNotMatch(h, /Not Here|Lease Only/);
});

test('rows are the outcome, each check status and red flags; nothing else', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  for (const t of ['Result', 'Red flags', 'Credit', 'Income', 'LTB', 'Clear', 'Concern', 'Not checked']) assert.match(h, new RegExp(t));
  assert.doesNotMatch(h, /712|801|9100|9,100/);            // no scores or income figures
});

test('no ranking or sort controls', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.doesNotMatch(h, /rank|best|sort|score/i);
});

test('names are escaped and link to the screening', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.match(h, /Zoe &lt;b&gt;Adams&lt;\/b&gt;/);
  assert.match(h, /openScreening\('/);
});

test('phone layout: one card per applicant with the same rows', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.equal((h.match(/class="cmp-card"/g) || []).length, 2);
});

test('nothing when no applicant is linked to the unit', () => {
  const { a, u } = setup(); a.__app.data.screenings = [];
  assert.equal(a.unitApplicantsHtml(u), '');
});

test('vacant unit page shows the comparison', () => {
  const { a, u } = setup();
  assert.match(a.unitPageHtml(u), /Applicants for this unit/);
});

test('every status chip has a colour class (Not checked is readable)', () => {
  const { a, u } = setup(); const h = a.unitApplicantsHtml(u);
  assert.doesNotMatch(h, /class="chip "/);
  assert.match(h, /chip c-unchecked">Not checked/);
});

test('the "Not checked" chip has a style', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(css, /\.c-unchecked\{background:#6E6A5E\}/);
});
