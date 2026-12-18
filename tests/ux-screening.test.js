// Issue #12: every screening step says whose screening it is, and the Result step has one primary action.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function withSample() {
  const a = loadApp();
  a.render = () => {}; a.toast = () => {};
  a.sampleScreening();
  const s = a.__app.data.screenings[0];
  return { a, s };
}
const count = (h, re) => (h.match(re) || []).length;

test('header names the applicant, address and rent, with a way back to Applicants', () => {
  const { a, s } = withSample();
  const h = a.screeningHeaderHtml(s);
  assert.match(h, /<h1[^>]*>Sample Applicant<\/h1>/);
  assert.match(h, /45 Demo Ave, Unit 2, Toronto ON/);
  assert.match(h, /\$2,100\/month/);
  assert.match(h, /Criteria locked/);
  assert.match(h, /href="#\/applicants"/);
});

test('header for a new, empty screening still has an h1', () => {
  const a = loadApp();
  const s = a.blankScreening();
  assert.match(a.screeningHeaderHtml(s), /<h1[^>]*>New applicant<\/h1>/);
});

test('applicant names are escaped in the header', () => {
  const a = loadApp();
  const s = a.blankScreening(); s.applicant.name = '<img src=x onerror=alert(1)>';
  assert.doesNotMatch(a.screeningHeaderHtml(s), /<img/);
});

test('Documents step reads "Skipped" once checks have moved on without documents', () => {
  const { a, s } = withSample();
  const i = a.stepInfo(s);
  assert.equal(i[2].c, 'skip'); assert.equal(i[2].t, 'Skipped');
  const fresh = a.blankScreening();
  assert.equal(a.stepInfo(fresh)[2].t, 'Optional');
});

test('Result step: exactly one primary button between the evidence status and the footer', () => {
  const { a, s } = withSample();
  a.__app.ui.step = 4; s.decision = { choice: 'offer' }; // the lease is offered once the landlord chooses to offer the unit
  const h = a.evidenceStatusHtml(s) + a.stepFootHtml();
  assert.equal(count(h, /class="primary"/g), 1, 'one primary action only');
  assert.match(h, /class="primary"[^>]*>Prepare the lease/);
  assert.match(h, /View report/);
});

// ADR-005 5a: there is no "does not meet criteria" outcome or override any more; a point to review makes the report primary.
test('when there are points to review the report is the primary action', () => {
  const { a, s } = withSample();
  s.checks.ltb.status = 'concern';
  a.__app.ui.step = 4;
  const h = a.evidenceStatusHtml(s) + a.stepFootHtml();
  assert.equal(count(h, /class="primary"/g), 1);
  assert.match(h, /class="primary"[^>]*>View report/);
});

test('tenancy tools are grouped, and Delete sits on its own row', () => {
  const { a, s } = withSample();
  const h = a.screeningToolsHtml(s);
  assert.match(h, /During the tenancy/);
  for (const t of ['LTB notices', 'Realtor summary', 'Copy to a new screening']) assert.match(h, new RegExp(t));
  assert.match(h, /class="danger-row[^"]*"[\s\S]*Delete this screening/);
});

test('the sample opens on step 1 with a banner saying it is a sample', () => {
  const { a, s } = withSample();
  assert.equal(a.__app.ui.step, 1);
  assert.match(a.screeningHeaderHtml(s), /Sample/);
  assert.match(a.screeningHeaderHtml(s), /class="note[^"]*"/);
});
