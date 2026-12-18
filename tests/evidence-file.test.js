// ADR-006 6b evidence file and 6c applicant copy. Pure models: js/evidence.js; questions: js/risk.js.
//   Evidence file: header (unit, policy version, ruleset version, generated at), fixed disclaimer, completeness,
//   fired signals with evidence and a question each, one-line passed/abstained summary, the landlord's own decision
//   and reason, audit head hash in the footer. Same model for HTML, PDF and JSON. Realtor summary: shorter, no outcome.
//   Applicant copy ("Points to clarify"): neutral questions and missing items; no points, bands, rule ids.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadModule } = require('./load-extractors');
const { loadApp } = require('./load-app');

const K = loadModule('risk');
const E = loadModule('evidence');
const X = loadModule('extract');
const h = { nameMatch: X.nameMatch, orgSame: (a, b) => (a && b ? a.toLowerCase() === b.toLowerCase() : null), today: '2026-12-01', sourceVerified: false };
const T = '2026-12-10T15:00:00.000Z';
const HEAD = 'ab'.repeat(32);

function riskFixture() {
  return K.assessRisk({ applicant: { name: 'Jordan Lee' }, docs: [
    { id: 'p', type: 'paystub', fileName: 'stub.pdf', f: { employee: 'Jordan Lee', employer: 'Acme Ltd', net: 2610 }, notes: [] },
    { id: 'b', type: 'bank', fileName: 'b.pdf', f: { payroll: [{ amt: 2140 }] }, notes: [] },
    { id: 'i', type: 'id', fileName: 'id.jpg', f: { name: 'Jordan Lee', expiry: '2026-01-01' }, notes: [] }] }, h);
}
function input(extra = {}) {
  return { ref: 'S1', applicant: 'Jordan Lee', unit: '14 Elm St, Unit 2, Oakville', policyVersion: 2, generatedAt: T,
    evaluation: { complete: 5, total: 7, missing: ['Document: Bank statement', 'Rental history and landlord references'], flags: [], docSignals: 1, signalsToReview: 1 },
    risk: riskFixture(), decision: { text: 'Offered to the first complete application.', date: '2026-12-09' }, auditHead: HEAD, auditEvents: 12, ...extra };
}

test('one ruleset constant, ON-2026.12, shared by risk.js and the evidence file', () => {
  assert.equal(K.RULESET_VERSION, 'ON-2026.12');
  assert.equal(K.RISK_VERSION, K.RULESET_VERSION);
  assert.equal(riskFixture().version, 'ON-2026.12');
});

test('every signal risk.js can raise carries a neutral question', () => {
  for (const id of K.RISK_RULE_IDS) {
    const q = K.SIGNAL_QUESTIONS[id];
    assert.ok(q && q.length > 20, id);
    assert.doesNotMatch(q, /fraud|fake|forg|lie|risk|suspicious/i, id);
  }
  assert.ok(K.SIGNAL_QUESTIONS.id_expired);
  const r = riskFixture();
  for (const s of r.signals.concat(r.completeness)) assert.equal(s.question, K.SIGNAL_QUESTIONS[s.id], s.id);
  assert.match(K.SIGNAL_QUESTIONS.net_not_deposited, /original PDF downloaded from your bank/);
});

test('evidence file model (snapshot)', () => {
  const m = E.evidenceFileModel(input());
  assert.deepEqual(m, {
    format: 'lease-evidence-file', version: 1,
    header: { title: 'Evidence file', ref: 'S1', applicant: 'Jordan Lee', unit: '14 Elm St, Unit 2, Oakville', policyVersion: 2, ruleset: 'ON-2026.12', generatedAt: T },
    disclaimer: 'Automated signals for review. Not a determination of authenticity.',
    completeness: { complete: 5, total: 7, text: 'Evidence: 5 of 7 complete', missing: ['Document: Bank statement', 'Rental history and landlord references'],
      toCollect: [{ title: 'Ask for a current ID: Photo ID "id.jpg" has expired', evidence: 'Expiry date read: 2026-01-01.', question: K.SIGNAL_QUESTIONS.id_expired }] },
    signals: [{ ruleId: 'net_not_deposited', points: 3, title: 'Paystub net pay does not appear in the bank deposits',
      evidence: 'Paystub net: $2,610. Payroll deposits on the statement: $2,140.', question: K.SIGNAL_QUESTIONS.net_not_deposited, source: null }],
    rules: { ruleset: 'ON-2026.12', fired: ['net_not_deposited'], passed: K.RISK_RULE_IDS.filter(x => x !== 'net_not_deposited'), abstained: [],
      line: K.RISK_RULE_IDS.length + ' rules ran, the same for every applicant: 1 fired, ' + (K.RISK_RULE_IDS.length - 1) + ' passed, 0 abstained.' },
    decision: { label: "Landlord's decision and reason", note: 'Recorded by the landlord, in their own words. Not produced by LEASE.', text: 'Offered to the first complete application.', date: '2026-12-09' },
    footer: { auditHead: HEAD, auditEvents: 12, note: 'Audit log head (SHA-256). The log is tamper-evident, not tamper-proof.' },
  });
});

test('no documents: every rule abstained; no decision recorded yet; no head yet', () => {
  const m = E.evidenceFileModel(input({ risk: K.assessRisk({ applicant: {}, docs: [] }, h), decision: { text: '', date: '' }, auditHead: null, auditEvents: 0 }));
  assert.deepEqual(m.rules.fired, []); assert.deepEqual(m.rules.passed, []);
  assert.deepEqual(m.rules.abstained, K.RISK_RULE_IDS);
  assert.match(m.rules.line, /0 fired, 0 passed, 15 abstained/);
  assert.equal(m.decision.text, ''); assert.equal(m.footer.auditHead, null);
});

test('the evidence file never carries an outcome', () => {
  const all = JSON.stringify(E.evidenceFileModel(input()));
  assert.ok(!/"outcome"|"band"|Meets criteria|Does not meet|\bapprov|\breject|\bdeclin/i.test(all));
});

test('applicant copy: neutral questions and missing items, no points, bands, rule ids, "fraud" or "risk"', () => {
  const ef = E.evidenceFileModel(input());
  const m = E.applicantCopyModel(ef, { landlord: 'Pat Landlord', today: '2026-12-10' });
  assert.equal(m.title, 'Points to clarify');
  assert.equal(m.unit, '14 Elm St, Unit 2, Oakville');
  assert.ok(m.items.includes(K.SIGNAL_QUESTIONS.net_not_deposited));
  assert.ok(m.items.includes(K.SIGNAL_QUESTIONS.id_expired));
  assert.ok(m.items.some(x => /Bank statement/.test(x)));
  assert.ok(!m.items.some(x => /Rental history/.test(x)), 'with required documents listed, the landlord\'s check names are not repeated');
  const noDocs = E.applicantCopyModel(E.evidenceFileModel(input({ evaluation: { complete: 1, total: 2, missing: ['Rental history and landlord references'], flags: [] } })), {});
  assert.ok(noDocs.items.includes('Still to be completed: Rental history and landlord references.'), 'unlinked screenings: the missing check is listed');
  const text = E.applicantCopyText(m);
  const all = JSON.stringify(m) + text;
  assert.doesNotMatch(all, /\d+\s*(?:pts?|points?)\b/i);
  assert.doesNotMatch(all, /\b(?:band|low|medium|high)\b/i);
  assert.doesNotMatch(all, /fraud|risk/i);
  for (const id of K.RISK_RULE_IDS.concat(['id_expired'])) assert.ok(!all.includes(id), id);
  assert.doesNotMatch(all, /2,610|2,140|Photo ID "id\.jpg"/, 'no evidence text from the landlord file');
  assert.match(text, /^Points to clarify/);
  assert.match(text, /respond|explain/i);
  assert.match(text, /see the information/i);
});

test('applicant copy: duplicate questions are listed once; nothing to clarify says so', () => {
  const ef = E.evidenceFileModel(input());
  ef.signals.push({ ...ef.signals[0] });
  assert.equal(E.applicantCopyModel(ef, {}).items.filter(x => x === K.SIGNAL_QUESTIONS.net_not_deposited).length, 1);
  const none = E.evidenceFileModel(input({ risk: K.assessRisk({ applicant: {}, docs: [] }, h), evaluation: { complete: 5, total: 5, missing: [], flags: [], docSignals: 0, signalsToReview: 0 } }));
  assert.match(E.applicantCopyText(E.applicantCopyModel(none, {})), /nothing to clarify/i);
});

test('missing items the landlord must do (criteria) are not put to the applicant', () => {
  const ef = E.evidenceFileModel(input({ evaluation: { complete: 1, total: 3, missing: ['Criteria not locked yet', 'Document: Photo ID'], flags: [], docSignals: 0, signalsToReview: 0 } }));
  const items = E.applicantCopyModel(ef, {}).items;
  assert.ok(!items.some(x => /Criteria/.test(x)));
  assert.ok(items.some(x => /Photo ID/.test(x)));
});

/* ---------- in the app ---------- */
function app() { const a = loadApp({ crypto: webcrypto }); a.render = () => {}; a.toast = () => {}; return a; }
function withSample() { const a = app(); a.sampleScreening(); const s = a.__app.data.screenings[0]; a.__app.ui.id = s.id; return { a, s }; }
function reportHtml(a, s) { a.__app.ui = { view: 'report', id: s.id }; const e = { innerHTML: '' }; a.renderReport(e); return e.innerHTML; }
function fakePdf() {
  const texts = [];
  const doc = new Proxy({}, { get: (t, k) => {
    if (k === 'text') return (s) => { texts.push([].concat(s).join(' ')); };
    if (k === 'splitTextToSize') return (s) => [String(s)];
    if (k === 'getNumberOfPages') return () => 2;
    if (k === 'getTextWidth') return () => 10;
    if (k === 'save' || k === 'output') return () => {};
    return () => doc;
  } });
  return { J: function () { return doc; }, texts };
}

test('app: the report is the evidence file: header, disclaimer, questions, decision, audit head', async () => {
  const { a, s } = withSample();
  s.decision = { text: 'Offered the unit.', date: '2026-12-10' };
  a.appendAudit(a.__app.data, { type: 'decision_recorded', ref: 'screening:' + s.id, reasonRecorded: true }, T);
  await a.sealAudit(a.__app.data, webcrypto);
  const m = a.reportModel(s);
  assert.equal(m.ef.header.ruleset, 'ON-2026.12');
  assert.equal(m.ef.footer.auditHead, a.auditHead(a.__app.data.auditLog));
  const html = reportHtml(a, s);
  assert.match(html, /Evidence file/);
  assert.match(html, /Automated signals for review\. Not a determination of authenticity\./);
  assert.match(html, /ON-2026\.12/);
  assert.match(html, /Landlord's decision and reason/); assert.match(html, /Offered the unit\./);
  assert.match(html, new RegExp(m.ef.footer.auditHead.slice(0, 16)));
  assert.match(html, /tamper-evident, not tamper-proof/);
  assert.match(html, /downloadEvidenceJson\(\)/); assert.match(html, /downloadApplicantCopyPdf\(\)/); assert.match(html, /copyApplicantCopy\(\)/);
  const { J, texts } = fakePdf();
  a.buildPdf(m, J);
  const all = texts.join('\n');
  assert.match(all, /Evidence file/); assert.match(all, /Not a determination of authenticity/); assert.match(all, /ON-2026\.12/);
  assert.match(all, new RegExp(m.ef.footer.auditHead.slice(0, 16)));
});

test('app: exporting the evidence file (JSON) logs evidence_exported and the footer head includes that event', async () => {
  const { a, s } = withSample();
  let out = null; a.downloadText = (text) => { out = text; };
  await a.downloadEvidenceJson();
  const j = JSON.parse(out);
  assert.equal(j.format, 'lease-evidence-file');
  const log = a.__app.data.auditLog; const last = log.at(-1);
  assert.equal(last.type, 'evidence_exported'); assert.equal(last.format, 'json'); assert.equal(last.ref, 'screening:' + s.id);
  assert.equal(j.footer.auditHead, last.hash);
  assert.equal((await a.verifyAudit(log, webcrypto)).ok, true);
});

test('app: applicant copy (text) is logged and neutral', async () => {
  const { a, s } = withSample();
  const text = await a.applicantCopyTextFor(s);
  assert.match(text, /^Points to clarify/);
  assert.doesNotMatch(text, /fraud|risk|\bband\b/i);
});

test('app: realtor summary is the short variant: ruleset and disclaimer, still no outcome', () => {
  const { a, s } = withSample();
  a.__app.data.settings = { agent: { name: 'Pat Agent', brokerage: 'Maple Realty Inc., Brokerage' } };
  const m = a.realtorSummary(a.realtorInput(s));
  assert.equal(m.ruleset, 'ON-2026.12');
  assert.equal(m.signalsDisclaimer, 'Automated signals for review. Not a determination of authenticity.');
  assert.ok(!('outcome' in m)); assert.ok(!('decision' in m));
  const { J, texts } = fakePdf();
  a.buildRealtorPdf(m, J);
  assert.match(texts.join('\n'), /Not a determination of authenticity/);
});

test('app: a realistic flow leaves no personal data anywhere in the audit log', async () => {
  const a = app();
  a.__app.data = a.migrateV1(null);
  const d = a.__app.data;
  d.owner = { name: 'Pat Landlord', address: '9 Owner Rd', phone: '905-555-0101', email: 'pat@owner.ca' };
  d.properties.push({ id: 'p1', address: '14 Elm St, Oakville' });
  d.units.push({ id: 'u1', propertyId: 'p1', label: 'Unit 2', rentControlExempt: null });
  const s = a.blankScreening(); s.unitId = 'u1';
  s.applicant = { name: 'Jordan Rivera', email: 'jordan@x.ca', phone: '416-555-0199', address: '1 Old Rd' };
  s.rental = { property: '14 Elm St, Unit 2, Oakville', rent: '2100', moveIn: '' };
  s.criteria.minCredit = 650;
  d.screenings.push(s); a.__app.ui = { view: 'edit', id: s.id };
  a.lockCriteria();
  a.recordConsent(d, s, { purposes: ['identity', 'credit', 'references', 'income', 'employment', 'public'], date: '2026-12-01', how: 'esign' }, T);
  const b = Buffer.from('Jordan Rivera\nAccount 12345678\nBank of Nowhere\nDeposit PAYROLL 4500.00', 'utf8');
  await a.readDocFiles([{ name: 'jordan-rivera-statement.txt', size: b.length, type: 'text/plain', arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }], 'bank');
  const doc = s.docs[0]; a.setDocField(doc.id, 'nsf', '2');
  a.setDecision('decision.text', 'Offered to Jordan Rivera: first complete application.');
  a.setDecision('decision.date', '2026-12-10');
  a.downloadText = () => {};
  await a.downloadEvidenceJson();
  await a.applicantCopyTextFor(s);
  await a.exportAuditLog();
  await a.sealAudit(d, webcrypto);
  const types = d.auditLog.map(e => e.type);
  for (const t of ['policy_created', 'consent_recorded', 'document_admitted', 'signals_run', 'field_corrected', 'decision_recorded', 'evidence_exported']) assert.ok(types.includes(t), t + ' in ' + types.join(','));
  const log = JSON.stringify(d.auditLog);
  assert.doesNotMatch(log, /Jordan|Rivera|jordan@|416-555|1 Old Rd|Elm St|Pat Landlord|pat@owner|905-555|12345678|Bank of|4500|Offered|statement\.txt/);
  const fc = d.auditLog.find(e => e.type === 'field_corrected');
  assert.equal(fc.field, 'nsf'); assert.ok(!('from' in fc) && !('to' in fc));
  const sr = d.auditLog.find(e => e.type === 'signals_run');
  assert.equal(sr.ruleset, 'ON-2026.12'); assert.ok(Array.isArray(sr.fired) && Array.isArray(sr.passed) && Array.isArray(sr.abstained));
  assert.equal((await a.verifyAudit(d.auditLog, webcrypto)).ok, true);
});

test('app: Settings > Privacy and advanced shows the audit status line and the export button', async () => {
  const a = app();
  a.__app.data = a.migrateV1(null);
  a.appendAudit(a.__app.data, { type: 'policy_created', ref: 'unit:u1@v1' }, T);
  await a.refreshAuditStatus();
  const h = a.settingsPageHtml();
  assert.match(h, /Audit log: 1 event · chain verified ✓/);
  assert.match(h, /exportAuditLog\(\)/); assert.match(h, /Export audit log \(JSON\)/);
  assert.match(h, /tamper-evident, not tamper-proof/);
});
