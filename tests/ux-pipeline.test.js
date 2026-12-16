// Run: node --test tests/*.test.js
// B11: the v2 pipeline in the screening flow (js/ui-pipeline.js). When the landlord adds a file the browser runs
// stages 0-3 on it and keeps only the contract Document and Fields on the screening (s.pipeline; never bytes, images
// or text: ADR-005 5h); any change re-runs stages 4-8 and stores the evidence file. For a screening that has one, the
// document check (riskOf, the Result step card, the evidence file, the audit log, the retention record) comes from it;
// legacy signals the v2 rules do not cover yet are kept with 0 points as "earlier checks". Old screenings keep the
// legacy check, labelled as such. In Node the fixtures' text layers stand in for pdf.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const { loadApp } = require('./load-app.js');
const { filesOf, FIX } = require('./pipeline-run-cli.js');

const NOW = '2026-04-15T12:00:00.000Z';
const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];
const LEGACY = { passport: 'id', drivers_licence: 'id', payslip: 'paystub', bank_statement: 'bank', employment_letter: 'letter',
  t4: 't4', notice_of_assessment: 'noa', credit_report: 'credit' };
const plain = (x) => JSON.parse(JSON.stringify(x));
const manifest = (base) => JSON.parse(fs.readFileSync(path.join(FIX, base, 'manifest.json'), 'utf8'));

function app() {
  const a = loadApp({ crypto: webcrypto });
  a.render = () => {}; a.toast = () => {}; a.nowISO = () => NOW; a.todayISO = () => NOW.slice(0, 10);
  a.__app.data = a.migrateV1(null);
  return a;
}
function screening(a, consent = ALL) {
  const s = a.blankScreening();
  s.applicant.name = 'Émilie Josée Bélanger';
  if (consent.length) a.recordConsent(a.__app.data, s, { purposes: consent, date: '2026-04-01', how: 'paper' }, NOW);
  a.__app.data.screenings.push(s); a.__app.ui = { view: 'edit', id: s.id, step: 4 };
  return s;
}
// What readOne leaves for the legacy reader, enough for the legacy check to run.
function legacyDoc(s, f, type) {
  const photo = !!f.type; // fixture photos carry the landlord's type (and their OCR layer, B6b)
  const d = { id: f.id, fileName: f.name, size: f.bytes.length, sha256: '', type, typeAuto: type, method: photo ? 'ocr' : 'text',
    conf: null, readAt: NOW, f: {}, notes: [], guess: {}, over: {}, auth: { tier: photo ? 'unassessable' : 'clean', flags: [] }, nameHit: null };
  s.docs.push(d); return d;
}
async function addFixture(a, s, base, only) {
  const types = Object.fromEntries(manifest(base).documents.map((d) => [d.id, d.type]));
  for (const f of filesOf(path.join(FIX, base))) {
    if (only && !only(f)) continue;
    const d = legacyDoc(s, f, LEGACY[types[f.id]] || 'other');
    await a.pipelineReadDoc(s, d, f.bytes, { textlayer: f.textlayer, kind: types[f.id] === 'passport' ? 'Passport' : "Driver's licence" });
  }
  await a.pipelineEvaluate(s);
  return s;
}

test('a read PDF keeps only its Document and Fields on the screening, under the same id as its document card', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'personas/p01', (f) => f.id === 'payslip-1-2026-03-13');
  assert.deepEqual(plain(s.pipeline.documents.map((d) => [d.id, d.type])), [['payslip-1-2026-03-13', 'payslip']]);
  assert.ok(s.pipeline.fields.length > 5);
  const json = JSON.stringify(s.pipeline);
  assert.doesNotMatch(json, /"words"|"bytes"|"pages"\s*:\s*\[/);
  const tl = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.id === 'payslip-1-2026-03-13').textlayer;
  assert.ok(!json.includes(tl.pages[0].text.slice(0, 60)), 'no page text');
});

test('consent first: a payslip without income consent is refused and nothing it held is kept', async () => {
  const a = app(); const s = screening(a, ['identity']);
  await addFixture(a, s, 'personas/p01', (f) => f.id === 'payslip-1-2026-03-13');
  assert.deepEqual(plain([s.pipeline.documents, s.pipeline.fields]), [[], []]);
  assert.equal(s.pipeline.refused[0].code, 'consent_missing');
  assert.equal(s.pipeline.refused[0].purpose, 'income');
});

test('public-records results, other files and photos with no v2 type stay on the legacy reader only', async () => {
  const a = app(); const s = screening(a);
  const pdf = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.textlayer);
  for (const t of ['osb', 'court', 'police']) {
    assert.equal(await a.pipelineReadDoc(s, legacyDoc(s, { ...pdf, id: 'x-' + t }, t), pdf.bytes, { textlayer: pdf.textlayer }), null, t);
  }
  const csv = new TextEncoder().encode('Date,Description,Amount\n2026-03-01,PAYROLL,1859.13\n');
  assert.equal(await a.pipelineReadDoc(s, legacyDoc(s, { id: 'csv', name: 'a.csv', bytes: csv }, 'bank'), csv, {}), null);
  const photo = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.type);
  assert.equal(await a.pipelineReadDoc(s, legacyDoc(s, { ...photo, id: 'ph' }, 'other'), photo.bytes, {}), null);
  assert.equal((s.pipeline || { documents: [] }).documents.length, 0);
});

test('a photo gets the landlord type (passport from the ID kind) and its repaired MRZ is checked (B6c)', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'personas/p01', (f) => f.id === 'passport-photo-tilt');
  const d = s.pipeline.documents[0];
  assert.deepEqual(plain([d.type, d.source, d.typeOverriddenByUser]), ['passport', 'image', true]);
  const ev = a.pipelineEvidence(s);
  const mrz = ev.assessment.signals.filter((x) => x.ruleId === 'D-MRZ-01');
  assert.ok(mrz.length && mrz.every((x) => x.status === 'passed' && x.points === 0));
});

test('B6d: a licence photo is also read by the browser barcode reader (LEASE_PIPELINE.barcode)', async () => {
  const a = app(); const s = screening(a);
  const back = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.id === 'drivers_licence-back');
  const seen = [];
  a.LEASE_PIPELINE.ocr = { read: async () => back.textlayer };
  a.LEASE_PIPELINE.barcode = { read: async (bytes, id) => { seen.push(id); return back.barcode; } };
  const d = legacyDoc(s, back, 'id');
  assert.equal(await a.pipelineReadDoc(s, d, back.bytes, { kind: "Driver's licence" }), 'read');
  assert.deepEqual(seen, ['drivers_licence-back']);
  const fields = s.pipeline.fields.filter((f) => f.docId === d.id);
  assert.ok(fields.find((f) => f.name === 'barcodeLicenceNumber' && f.value === 'B7571-17839-10523'));
});

test('B6b: a photo with no OCR layer yet is read by the browser OCR engine (LEASE_PIPELINE.ocr), progress shown', async () => {
  const a = app(); const s = screening(a);
  const photo = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.id === 'drivers_licence-photo-blur');
  const seen = [], busy = [];
  a.setBusy = (m) => busy.push(m);
  a.LEASE_PIPELINE.ocr = { read: async (bytes, id, o) => { seen.push(id); o.status('Reading the photo...'); return photo.textlayer; } };
  const d = legacyDoc(s, photo, 'id');
  assert.equal(await a.pipelineReadDoc(s, d, photo.bytes, { kind: "Driver's licence" }), 'read');
  assert.deepEqual(seen, ['drivers_licence-photo-blur']);
  assert.ok(busy.includes('Reading the photo...'));
  const fields = s.pipeline.fields.filter((f) => f.docId === d.id);
  assert.ok(fields.find((f) => f.name === 'licenceNumber' && f.value === 'B7571-17839-10523'));
  assert.ok(fields.every((f) => f.extractor.startsWith(photo.textlayer.extractor + '+')));
});

test('B6b: when no OCR engine works, the photo is still added and its values abstain', async () => {
  const a = app(); const s = screening(a);
  const photo = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.id === 'passport-photo-blur');
  a.LEASE_PIPELINE.ocr = { read: async () => null };
  const d = legacyDoc(s, photo, 'id');
  assert.equal(await a.pipelineReadDoc(s, d, photo.bytes, { kind: 'Passport' }), 'read');
  const fields = s.pipeline.fields.filter((f) => f.docId === d.id);
  assert.ok(fields.length && fields.every((f) => f.value === null && f.extractor.startsWith('abstain/')));
});

test('B6b: adding a photo runs OCR once; the legacy checks read the same text; no legacy OCR engine is needed', async () => {
  const a = app(); const s = screening(a);
  const photo = filesOf(path.join(FIX, 'personas', 'p01')).find((f) => f.id === 'drivers_licence-photo-tilt');
  let calls = 0;
  a.LEASE_PIPELINE.ocr = { read: async () => { calls++; return { ...photo.textlayer, ocrScore: 97 }; } };
  a.ensureOcr = async () => { throw new Error('Could not load the legacy OCR'); };
  a.setBusy = () => {};
  const file = { name: photo.name, type: 'image/jpeg', size: photo.bytes.length, arrayBuffer: async () => photo.bytes.buffer.slice(0) };
  a.__app.ui.docHint = null;
  await a.readOne(s, file);
  assert.equal(calls, 1, 'one OCR pass for both readers');
  const d = s.docs[0];
  assert.ok(d, 'the photo is added');
  assert.deepEqual(plain([d.method, d.ocrLabel, d.conf]), ['ocr', 'OCR-P5', 97]);
  // the legacy reader got the OCR text: it recognised the licence and found the applicant's name in it
  assert.deepEqual(plain([d.type, /driver/i.test(d.f.kind), d.nameHit]), ['id', true, true]);
  const fields = s.pipeline.fields.filter((f) => f.docId === d.id);
  assert.ok(fields.find((f) => f.name === 'licenceNumber' && f.value === 'B7571-17839-10523'));
});

test('stored evidence is slim; rehydrated it is the evidence file evaluate gives for the same documents', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--pdf_incremental_amount_edit');
  assert.ok(!('documents' in s.pipeline.evidence) && !('fields' in s.pipeline.evidence));
  const RUN = a.LEASE_PIPELINE.run;
  const expect = await RUN.evaluate(s.pipeline.documents, s.pipeline.fields, { refused: s.pipeline.refused, now: NOW, header: { ref: 'screening:' + s.id } });
  assert.deepEqual(plain(a.pipelineEvidence(s)), plain(expect));
});

test('the document check comes from the v2 evidence file: fired signal, its question, observe mode, rules line', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--pdf_incremental_amount_edit');
  const r = a.riskOf(s);
  const sig = r.signals.find((x) => x.id === 'D-PDF-01');
  assert.ok(sig && sig.observe === true && sig.points === 0);
  assert.match(sig.evidence, /employment_letter\.pdf/);
  assert.equal(r.band, 'low');
  const h = a.riskCardHtml(s);
  assert.match(h, /PDF was edited after it was created/);
  assert.match(h, /Can you send the file exactly as you downloaded it from the issuer\?/);
  assert.match(h, /observe mode/);
  assert.match(h, /rules ran, the same for every applicant/);
  assert.match(h, /Review attention: low/);
  assert.doesNotMatch(h, /Low risk/);
});

test('legacy signals the v2 rules do not cover stay as earlier checks with 0 points; covered ones go', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'personas/p01');
  const letter = s.docs.find((d) => d.type === 'letter');
  letter.auth = { tier: 'high', flags: [{ level: 'high', title: 'Saved by an editing tool' }] }; // v2 D-PDF-01 read it: covered
  const old = legacyDoc(s, { id: 'old-credit', name: 'credit.pdf', bytes: new Uint8Array(1), textlayer: {} }, 'credit');
  old.auth = { tier: 'high', flags: [{ level: 'high', title: 'Saved by an editing tool' }] }; // not read by v2: kept
  s.docs.find((d) => d.type === 'paystub').f.employee = 'Émilie Josée Bélanger'; // what the legacy reader read
  s.applicant.name = 'Someone Else Entirely';
  const r = a.riskOf(s);
  const edited = r.signals.filter((x) => x.id === 'file_edited');
  assert.equal(edited.length, 1);
  assert.deepEqual(plain(edited[0].docIds), ['old-credit']);
  assert.equal(edited[0].earlier, true); assert.equal(edited[0].points, 0);
  assert.ok(r.signals.some((x) => x.id === 'name_mismatch' && x.earlier), 'application name check has no v2 rule yet');
  assert.match(a.riskCardHtml(s), /earlier check/);
  assert.match(a.riskCardHtml(s), /credit\.pdf/); // read before the current rules: listed with how to re-check it
});

test('removing a document re-runs the evidence file', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--pdf_incremental_amount_edit');
  assert.ok(a.riskOf(s).signals.some((x) => x.id === 'D-PDF-01'));
  await a.removeDoc('employment_letter');
  assert.ok(!s.pipeline.documents.some((d) => d.id === 'employment_letter'));
  assert.ok(!s.pipeline.fields.some((f) => f.docId === 'employment_letter'));
  assert.ok(!a.riskOf(s).signals.some((x) => x.id === 'D-PDF-01'));
});

test('a corrected field keeps its original, re-runs the signals, and is audited by field name only', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'personas/p01');
  const net = s.pipeline.fields.find((f) => f.docId === 'payslip-1-2026-03-13' && f.name === 'net');
  await a.correctPipelineField('payslip-1-2026-03-13', 'net', '1959.13');
  const c = s.pipeline.fields.find((f) => f.docId === 'payslip-1-2026-03-13' && f.name === 'net');
  assert.deepEqual(plain([c.value, c.editedByUser, c.originalValue]), [1959.13, true, net.value]);
  assert.ok(a.riskOf(s).signals.some((x) => x.id === 'D-PAY-01'));
  const fc = a.__app.data.auditLog.filter((e) => e.type === 'field_corrected');
  assert.deepEqual(plain(fc.map((e) => [e.docType, e.field])), [['payslip', 'net']]);
  assert.doesNotMatch(JSON.stringify(a.__app.data.auditLog), /1959|1859/);
  const html = a.pipelineDocHtml(s, s.docs.find((d) => d.id === 'payslip-1-2026-03-13'));
  assert.match(html, /Edited by you \(was 1859\.13\)/);
  await a.correctPipelineField('payslip-1-2026-03-13', 'net', String(net.value));
  assert.equal(s.pipeline.fields.find((f) => f.docId === 'payslip-1-2026-03-13' && f.name === 'net').editedByUser, false);
  assert.ok(!a.riskOf(s).signals.some((x) => x.id === 'D-PAY-01'));
});

test('the evidence file export is the v2 file with the app header, completeness and decision; applicant copy has no points', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--pdf_incremental_amount_edit');
  s.decision = { text: 'Waiting for the original letter.', date: '' };
  const ef = a.evidenceModelFor(s, NOW);
  assert.equal(ef.version, 2);
  assert.equal(ef.header.ref, String(s.id).toUpperCase());
  assert.equal(ef.documents.length, s.pipeline.documents.length);
  assert.equal(ef.fields.length, s.pipeline.fields.length);
  assert.ok(ef.assessment && ef.bandBasis && ef.versions.stages.report);
  const e = a.evaluate(s);
  assert.deepEqual(plain([ef.completeness.complete, ef.completeness.total]), [e.complete, e.total]);
  assert.ok(ef.signals.some((x) => x.ruleId === 'D-PDF-01' && x.observe === true));
  assert.equal(ef.decision.text, 'Waiting for the original letter.');
  const copy = a.applicantCopyModel(ef, {});
  assert.ok(copy.items.includes('Can you send the file exactly as you downloaded it from the issuer?'));
  assert.doesNotMatch(JSON.stringify(copy.items), /D-PDF|observe|\bpoints?\b|\bband\b/i);
});

test('audit and retention record the v2 rule ids (no personal data)', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--pdf_incremental_amount_edit');
  a.auditSignalsRun(s);
  const sr = a.__app.data.auditLog.filter((e) => e.type === 'signals_run').pop();
  assert.equal(sr.ruleset, 'ON-2026.12');
  assert.ok(sr.fired.includes('D-PDF-01') && sr.passed.includes('D-MRZ-01'));
  assert.equal(sr.stages.report, a.LEASE_PIPELINE.report.STAGE_VERSION);
  assert.doesNotMatch(JSON.stringify(sr), /Bélanger|Bellwood|employment_letter\.pdf/);
  const ids = a.riskSignalIds(s);
  assert.ok(ids.fired.includes('D-PDF-01') && ids.passed.includes('D-PAY-01'));
});

test('a required document read only by the v2 pipeline counts as complete', async () => {
  const a = app(); const s = screening(a);
  s.requiredDocs = ['paystub'];
  await addFixture(a, s, 'personas/p01', (f) => f.id === 'payslip-1-2026-03-13');
  s.docs[0].type = 'other'; // the legacy reader did not recognise it (tests/extractors.test.js TODO)
  assert.ok(!a.evaluate(s).missing.includes('Document: Paystub'));
});

test('without WebCrypto (LEASE opened as a file) the pipeline is skipped and the legacy check runs', async () => {
  const a = loadApp(); a.render = () => {}; a.toast = () => {};
  a.__app.data = a.migrateV1(null);
  assert.equal(a.pipelineReady(), false);
  const s = screening(a);
  const f = filesOf(path.join(FIX, 'personas', 'p01')).find((x) => x.textlayer);
  assert.equal(await a.pipelineReadDoc(s, legacyDoc(s, f, 'paystub'), f.bytes, { textlayer: f.textlayer }), null);
  assert.equal(a.riskOf(s).v2, undefined);
});

test('stage 6 runs in the app: a cross-document signal reaches the Result card, in observe mode', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--deposit_payer_conflict');
  const r = a.riskOf(s); const x = r.signals.find((g) => g.id === 'X-PAY-02');
  assert.ok(x, 'X-PAY-02 fired');
  assert.deepEqual(plain([x.points, x.observe, r.band]), [0, true, 'low']);
  assert.ok(x.docIds.length >= 2, 'it names the payslip and the bank statement');
  const html = a.riskCardHtml(s);
  assert.match(html, /Deposit payer differs from the employer/);
  assert.match(html, /observe mode/);
});

test('the screening and report screens render a v2 screening: document cards, Result card, evidence file', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'variants/p01--pdf_incremental_amount_edit');
  const e = { innerHTML: '' }; a.__app.ui = { view: 'edit', id: s.id, step: 2, dim: 'all' }; a.renderEditor(e);
  assert.match(e.innerHTML, /Current rules: read as Employment letter/);
  assert.match(e.innerHTML, /Things to verify in the documents/);
  const r = { innerHTML: '' }; a.__app.ui = { view: 'report', id: s.id }; a.renderReport(r);
  assert.match(r.innerHTML, /PDF was edited after it was created/);
  assert.match(r.innerHTML, /observe mode/);
});

test('B13: the observe-mode hint says what an observed check still waits for (real documents)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'ui-pipeline.js'), 'utf8')
    + require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'ui-evidence.js'), 'utf8');
  assert.ok(!src.includes("passed LEASE's test documents"));
  assert.equal((src.match(/shown to be reliable on real documents/g) || []).length, 2);
});

// B14: the T4, Notice of Assessment and credit report screens read the v2 reader's fields (js/pipeline/extract.js), in
// the shape js/extract.js gave them (d.f); the legacy reader stays only for when the current rules cannot run.
test('B14: T4, NOA and credit report values on the screens come from the v2 reader', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'personas/p01', (f) => ['t4-2025', 'credit_report'].includes(f.id));
  await addFixture(a, s, 'personas/p04', (f) => f.id === 'notice_of_assessment-2025');
  const f = (id) => plain(a.pipelineLegacyFields(s, s.docs.find((d) => d.id === id)));
  assert.deepEqual(f('t4-2025'), { year: 2025, employer: 'Bellwood Analytics Inc.', employee: 'Émilie Josée Bélanger',
    employment: 62400, tax: 9184.32 });
  assert.deepEqual(f('credit_report'), { bureau: 'Equifax', score: 742, reportDate: '2026-04-10', collections: 0,
    latePayments: 1, inquiries: 2, publicRecords: 0, bankruptcy: false });
  assert.deepEqual(f('notice_of_assessment-2025'), { year: 2025, totalIncome: 71250, netIncome: 64980.5 });
  // a payslip keeps the legacy reader's fields: nothing to map
  const ps = legacyDoc(s, { id: 'ps', name: 'p.pdf', bytes: new Uint8Array(1) }, 'paystub');
  assert.equal(a.pipelineLegacyFields(s, ps), null);
});

test('B14: an ID card takes its name and expiry from the v2 fields, not the legacy OCR name guess', async () => {
  const a = app(); const s = screening(a);
  await addFixture(a, s, 'personas/p01', (f) => ['drivers_licence-photo-tilt', 'passport'].includes(f.id));
  const f = (id) => plain(a.pipelineLegacyFields(s, s.docs.find((d) => d.id === id)));
  assert.deepEqual(f('drivers_licence-photo-tilt'), { name: 'Émilie Josée Bélanger', expiry: '2027-06-23' });
  assert.deepEqual(f('passport'), { name: 'Émilie Josée Bélanger', expiry: '2029-05-01' });
});

test('B14: reading a file puts the v2 values on the document card (doc-reader)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'doc-reader.js'), 'utf8');
  assert.equal((src.match(/pipelineApplyFields\(s,d\)/g) || []).length, 2); // readOne and reclassifyDoc
  assert.ok(!/ex\.f\.score/.test(src), 'the credit score comes from d.f, after the v2 values are applied');
});
