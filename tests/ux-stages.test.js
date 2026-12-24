// Step 3 · Checks shows the five stages a small landlord needs (js/ui-stages.js), one card open at a time, with
// Verified / Issue Found; the other checks sit in one collapsed "More checks" section. No tab rows, no "Next check" buttons.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function setup() {
  const a = loadApp(); const app = a.__app; a.render = () => {}; // render() lives in main.js, which tests do not load
  const s = a.blankScreening(); s.applicant.name = 'Ana Tenant'; s.applicant.phone = '416-555-0100';
  s.criteria.lockedAt = '2026-12-01T00:00:00Z';
  app.data.screenings = [s]; app.ui.id = s.id;
  return { a, app, s };
}

test('five stage cards in order, the first unmarked one open; the other checks under More checks', () => {
  const { a, s } = setup(); const h = a.stagesHtml(s);
  const names = [...h.matchAll(/<span class="stage-t"><b>([^<]+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(names, ['Identity', 'Credit report', 'Employment', 'Payslips', 'Emergency contacts']);
  assert.equal((h.match(/class="stage open"/g) || []).length, 1);
  assert.match(h, /aria-expanded="true" data-onclick="openStage\('identity'\)"/);
  assert.match(h, /<details class="more-checks"><summary[^>]*>More checks/);
  assert.match(h, /Rental history and landlord references/);
  assert.doesNotMatch(h, /dimnav|goDim|Next check|Must haves|Nice to haves/);
});

test('identity card: facts, the ServiceOntario link, Verified and Issue Found', () => {
  const { a, s } = setup();
  s.docs = [{ type: 'id', f: { kind: 'Ontario driver licence', name: 'Ana Tenant', expiry: '2030-01-01' } }];
  const h = a.stagesHtml(s);
  assert.match(h, /<dt><span class="fi" aria-hidden="true">✓<\/span>Name<\/dt><dd>Ana Tenant \(matches the application\)<\/dd>/);
  assert.match(h, /href="https:\/\/www\.ontario\.ca\/page\/drivers-licence" target="_blank" rel="noopener"/);
  assert.match(h, /data-onclick="passStage\('identity'\)"/);
});

test('pass moves on to the next stage; fail asks for a reason first', () => {
  const { a, app, s } = setup();
  a.passStage('identity');
  assert.equal(s.checks.identity.mark, 'pass');
  assert.equal(app.data.auditLog.at(-1).type, 'stage_marked');
  assert.match(a.stagesHtml(s), /aria-expanded="true" data-onclick="openStage\('credit'\)"/);
  app.ui.stage = 'employment'; app.ui.failing = 'employment';
  const h = a.stagesHtml(s);
  assert.match(h, /id="fail-employment"/); assert.match(h, /confirmStageFail\('employment'\)/);
});

test('credit cannot be marked before the applicant consents', () => {
  const { a, app, s } = setup(); app.ui.stage = 'credit';
  const h = a.stagesHtml(s);
  assert.match(h, /toggleConsent\('credit',this.checked\)/);
  assert.match(h, /disabled data-onclick="passStage\('credit'\)"/);
});

test('emergency contacts: call and text links once the number is valid', () => {
  const { a, app, s } = setup(); app.ui.stage = 'contacts';
  s.contacts = [{ name: 'Mo Friend', relation: 'Friend', phone: '647 555 0123' }];
  const h = a.stagesHtml(s);
  assert.match(h, /href="tel:\+16475550123"/); assert.match(h, /href="sms:\+16475550123"/);
  a.setContact(1, 'name', 'Jo Aunt');
  assert.equal(s.contacts[1].name, 'Jo Aunt');
});

test('a mark on credit or payslips becomes their result (the landlord\'s own)', () => {
  const { a, s } = setup(); s.consents = { credit: { given: true, at: 'x' } };
  a.markStage(s, 'credit', 'fail', 'Report is 90 days old', '2026-12-17T10:00:00Z');
  assert.equal(a.dimStatus(s, 'credit'), 'concern');
  a.markStage(s, 'payslips', 'pass', '', '2026-12-17T10:00:00Z');
  assert.equal(a.dimStatus(s, 'income'), 'clear');
});

test('the stepper is the one way between steps: the footer only goes forward', () => {
  const { a, app } = setup(); app.ui.step = 3;
  const f = a.stepFootHtml();
  assert.doesNotMatch(f, /← /); assert.match(f, /Next: Decision →/);
});

test('every stage has a Verified | Issue Found switch on its header, usable without opening the card', () => {
  const { a, app, s } = setup(); const h = a.stagesHtml(s);
  assert.match(h, />Verified<\/button>.*?>Issue Found<\/button>/s); assert.match(h, /Not Yet Started/);
  assert.doesNotMatch(h.replace(/<[^>]+>/g, ' '), /\b(Pass|Fail)\b/);
  for (const st of ['identity', 'credit', 'employment', 'payslips', 'contacts']) {
    assert.match(h, new RegExp(`data-onclick="passStage\\('${st}'\\)"`)); assert.match(h, new RegExp(`data-onclick="failStage\\('${st}'\\)"`));
  }
  a.failStage('contacts');
  assert.equal(app.ui.stage, 'contacts');
  assert.match(a.stagesHtml(s), /id="fail-contacts"/, 'Issue Found still asks for its reason');
  assert.equal(a.stageMark(s, 'contacts'), null, 'and marks nothing until it has one');
});

test('apply Verified to all: every stage that can be marked, one audit event each; the blocked ones are named', () => {
  const { a, app, s } = setup(); const said = []; a.toast = (m) => said.push(m);
  a.applyAllStages('pass');
  const marks = () => ['identity', 'credit', 'employment', 'payslips', 'contacts'].map(k => a.stageMark(s, k));
  const blocked = ['credit', 'payslips'];
  assert.equal(a.stageMark(s, 'identity'), 'pass'); assert.equal(a.stageMark(s, 'contacts'), 'pass');
  assert.equal(a.stageMark(s, 'credit'), null, 'no consent recorded: not marked');
  assert.match(said.at(-1), /Not marked.*Credit report/);
  const n = marks().filter(Boolean).length;
  assert.equal(app.data.auditLog.filter(e => e.type === 'stage_marked').length, n);
  assert.match(s.checks.identity.source, /applied to all/);
});

test('apply Issue Found to all asks for one reason, then uses it on each stage', () => {
  const { a, app, s } = setup(); app.ui.failing = 'all'; a.toast = () => {};
  assert.match(a.stagesHtml(s), /id="fail-all"/);
  a.document.getElementById = () => ({ value: '' });
  a.applyAllStages('fail'); assert.equal(a.stageMark(s, 'identity'), null, 'no reason, no mark');
  a.document.getElementById = () => ({ value: 'Documents withdrawn' });
  a.applyAllStages('fail');
  assert.equal(s.checks.identity.reason, 'Documents withdrawn'); assert.equal(s.checks.contacts.mark, 'fail');
  assert.equal(app.ui.failing, null);
});

test('the same four names in the evidence file: Pending once a document is in, Not Yet Started before', () => {
  const { a, s } = setup(); const label = (k) => a.reportModel(s).dims.find(d => d.key === k).label;
  assert.equal(label('identity'), 'Not Yet Started');
  s.docs = [{ type: 'id', f: { name: 'Ana Tenant' } }];
  assert.equal(label('identity'), 'Pending');
  a.markStage(s, 'identity', 'fail', 'Name differs', '2026-12-17T10:00:00Z');
  assert.equal(label('identity'), 'Issue Found');
});

test('a result LEASE worked out itself is Pending until the landlord reviews it, and still counts as a point to review', () => {
  const { a, s } = setup(); const dim = (k) => a.reportModel(s).dims.find(d => d.key === k);
  for (const status of ['clear', 'concern']) {
    s.checks.ltb = { status, auto: true, source: 'LTB Open Data Catalogue (Order Catalogue CSV)', note: 'x' };
    s.checks.identity = { status, auto: true, note: 'Auto-read from ID copy' };
    assert.equal(dim('ltb').label, 'Pending'); assert.equal(dim('ltb').tone, 'review');
    assert.equal(a.stageMark(s, 'identity'), null); assert.equal(dim('identity').label, 'Pending');
    assert.equal(a.stageStatusOf(s, 'identity'), 'pending');
  }
  assert.ok(a.evaluate(s).flags.some(f => /LTB/.test(f)), 'an automatic concern is still listed to review');
  assert.match(a.dimCard(s, { key: 'ltb', name: 'LTB', sources: [] }), /<option value="unchecked" selected>Pending</);
  a.setvR('checks.ltb.status', 'concern');
  assert.equal(dim('ltb').label, 'Issue Found', 'the landlord chose it');
  a.markStage(s, 'identity', 'pass', '', '2026-12-24T10:00:00Z');
  assert.equal(dim('identity').label, 'Verified');
});

test('automatic results saved before they were tagged are recognised; what the landlord recorded stays theirs', () => {
  const { a, s } = setup(); const label = (k) => a.dimLabel(s, k);
  s.checks.identity = { status: 'concern', note: 'Auto-read from ID copy (90% confidence)' };
  s.checks.ltb = { status: 'clear', source: 'LTB Open Data Catalogue (Order Catalogue CSV)', note: 'No match' };
  assert.equal(label('identity'), 'Pending'); assert.equal(label('ltb'), 'Pending');
  s.checks.employment = { status: 'clear', note: 'Auto-read: Acme. Confirmed directly by the owner.' };
  s.checks.court = { status: 'concern', note: 'Order from 2024' };
  assert.equal(label('employment'), 'Verified'); assert.equal(label('court'), 'Issue Found');
});

test('the employer check: automatic until the landlord confirms the employer', () => {
  const { a, s } = setup(); a.toast = () => {};
  s.docs = [{ type: 'letter', f: { employee: 'Ana Tenant', employer: 'Acme' } }]; s.prelim = { result: 'pass', score: 80 };
  a.applyPrelim(); assert.equal(a.dimLabel(s, 'employment'), 'Pending');
  s.docConfirm = { employer: true }; a.applyPrelim(); assert.equal(a.dimLabel(s, 'employment'), 'Verified');
});

test('the reason for Issue Found is in the evidence file, on screen and in the PDF, labelled as the landlord\'s; not in the realtor summary', () => {
  const { a, s } = setup(); const why = 'Report is <b>90 days</b> old';
  s.consents = { credit: { given: true, at: 'x' } }; s.credit.score = '702';
  a.markStage(s, 'credit', 'fail', why, '2026-12-24T10:00:00Z');
  a.markStage(s, 'employment', 'fail', 'Employer has closed', '2026-12-24T10:00:00Z'); // no employer-contact consent recorded
  a.markStage(s, 'identity', 'pass', '', '2026-12-24T10:00:00Z');
  const el = {}; a.renderReport(el);
  assert.match(el.innerHTML, /Landlord&#39;s reason: Report is &lt;b&gt;90 days&lt;\/b&gt; old/); assert.match(el.innerHTML, /Score 702/);
  assert.match(el.innerHTML, /Landlord&#39;s reason: Employer has closed/, 'missing consent does not hide it');
  assert.equal((el.innerHTML.match(/Landlord&#39;s reason:/g) || []).length, 2, 'none for a Verified check');
  const out = []; const doc = new Proxy({ internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 } } }, {
    get: (t, k) => k in t ? t[k] : k === 'text' ? (x) => { out.push([].concat(x).join(' ')); } : k === 'splitTextToSize' ? (x) => [String(x)]
      : k === 'getTextWidth' ? () => 40 : /^get.*Pages$/.test(String(k)) ? () => 1 : () => doc });
  a.buildPdf(a.reportModel(s), function () { return doc; });
  assert.ok(out.some(x => x.includes("Landlord's reason: Report is <b>90 days</b> old")), 'PDF: credit');
  assert.ok(out.some(x => x.includes("Landlord's reason: Employer has closed")), 'PDF: employment');
  assert.doesNotMatch(JSON.stringify(a.realtorInput(s)), /90 days|has closed/);
});
