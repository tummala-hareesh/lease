// The app redesign (design canvas "LEASE app redesign: every page", approved 2026-12-18): each page leads with one
// action, screening is 4 steps (Applicant, Documents, Checks, Decision), and the five stages drive the lists.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function app() {
  const a = loadApp(); a.render = () => {};
  Object.assign(a.__app.data, { properties: [], units: [], tenancies: [], ledger: [], notices: [] });
  return a;
}
function withSample() { const a = app(); a.sampleScreening(); const s = a.__app.data.screenings[0]; a.__app.ui.id = s.id; return { a, s }; }

test('Home: a headline counting what needs you today, summary tiles and quick start', () => {
  const { a } = withSample();
  const h = a.homePageHtml();
  assert.match(h, /<h1 class="page-h page-xl">\d+ things? needs? you <span class="hl">today<\/span><\/h1>|Nothing needs you <span class="hl">today/);
  assert.match(h, /class="tiles3"/); assert.match(h, />Quick start</);
  assert.match(h, /class="todo-k">Backup</);
});

test('Applicants: five stage squares per row, the next step, and In progress / Decided', () => {
  const { a, s } = withSample();
  let h = a.applicantsPageHtml();
  assert.equal((h.split('sq-key')[0].match(/class="sq[ "]/g) || []).length, 5);
  assert.match(h, /In progress · 1/); assert.match(h, /Decided · 0/);
  assert.match(h, /aria-label="Identity: Verified, Credit report: (Pending|Not Yet Started)/);
  s.decision = { choice: 'offer', text: 'First complete application' };
  h = a.applicantsPageHtml();
  assert.match(h, /Decided · 1/);
});

test('Rentals: one card per rental, vacant ones marked', () => {
  const a = app(); let n = 0;
  a.addRental(a.__app.data, { address: '45 Demo Ave, Toronto ON', label: 'Unit 2', exempt: '' }, () => 'id' + (n++));
  const h = a.rentalsPageHtml();
  assert.match(h, /class="rcard r-vacant"/); assert.match(h, />Vacant</);
});

test('Step 1: pick one of your rentals; recorded consent folds to one line', () => {
  const { a, s } = withSample();
  let n = 0; const u = a.addRental(a.__app.data, { address: '9 Oak St, Toronto ON', label: 'Upper', exempt: '' }, () => 'u' + (n++));
  s.criteria.lockedAt = null;
  assert.match(a.rentalPickerHtml(s), /data-onchange="pickScreeningUnit\(this.value\)"/);
  a.pickScreeningUnit(u.id);
  assert.equal(s.unitId, u.id); assert.match(s.rental.property, /9 Oak St/);
  assert.match(a.consentSummaryHtml(s), /Consent recorded for all \d+ purposes/);
});

test('Step 2: one drop zone that sorts the files, and a slot per document', () => {
  const { a, s } = withSample();
  const h = a.docsPanelHtml(s);
  assert.match(h, /Drop all the applicant's files here/);
  assert.match(h, /readAnyDocFiles\(this.files\)/);
  for (const l of ["Driver's licence", 'Credit report', 'Payslips', 'Bank statements', 'Employment letter', 'Emergency contacts'])
    assert.ok(h.includes(l.replace("'", '&#39;')) || h.includes(l), l);
});

test('Step 4: Offer / Don\'t offer / Wait, and the lease only once you offer', () => {
  const { a, s } = withSample();
  let h = a.evidenceStatusHtml(s);
  assert.match(h, /setDecision\('decision.choice','offer'\)/); assert.match(h, /Wait for the applicant/);
  assert.doesNotMatch(h, /Prepare the lease/);
  s.decision = { choice: 'offer' };
  assert.match(a.evidenceStatusHtml(s), /Prepare the lease/);
});

test('the report shows the landlord\'s choice with their reason', () => {
  const { a, s } = withSample();
  s.decision = { choice: 'decline', text: 'Second contact could not be reached', date: '2026-12-17' };
  assert.equal(a.reportModel(s).decision.text, 'Not offered: Second contact could not be reached');
});

test('Lease: each section is one summary line with Edit; signing sits beside', () => {
  const { a, s } = withSample();
  const h = a.leaseLayout(s, '<div>top</div><h3 style="margin-top:20px">Section 5 — Rent</h3><p>body</p><div class="note" style="margin-top:24px">end</div>');
  assert.match(h, /<details class="lsec"><summary><span class="lsec-t"><b>Rent<\/b><span>\$2,100\.00 due on day/);
  assert.match(h, /<aside class="lease-side">/);
  assert.match(h, /<\/details><div class="note"/);
});

test('Notices: drafts are listed under the situations', () => {
  const a = app(); let n = 0;
  const u = a.addRental(a.__app.data, { address: '1 Elm St, Toronto ON', label: 'Main unit', exempt: '' }, () => 'k' + (n++));
  a.__app.data.tenancies.push({ id: 't1', unitId: u.id, tenants: [{ name: 'Jo Park' }], start: '2025-03-01', rentHistory: [] });
  a.__app.data.notices.push({ id: 'n1', tenancyId: 't1', form: 'n4', noticeDate: '2026-12-17', terminationDate: '2026-12-31' });
  const h = a.noticeDraftsHtml();
  assert.match(h, /class="todo-k">N4</); assert.match(h, /Jo Park/);
});

test('Settings: landlord first, then Backup, then everything else folded away', () => {
  const a = app(); const h = a.settingsPageHtml();
  assert.ok(h.indexOf('You, as the landlord') < h.indexOf('>Backup</h2>'));
  assert.match(h, /<details class="unit-more"><summary>Privacy and advanced<\/summary>/);
});
