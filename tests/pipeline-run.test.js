// Run: node --test tests/*.test.js
// B9 end-to-end runner, browser side: js/pipeline/run.js chains stages 0-8 (admit, classify, extract, normalize,
// resolve, per-document signals, cross-document signals, assess, report) and returns the evidence file. Golden
// evidence per fixture folder in tests/parity/evidence/ (written by `make goldens` from the Python runner): JS must
// give the same JSON. In Node the fixtures' text layers stand in for pdf.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { webcrypto } = crypto;

const RUN = require('../js/pipeline/run.js');
const AUDIT = require('../js/audit.js');
const E = require('../js/evidence.js');
const { filesOf, INDEX, GOLDENS, FIX } = require('./pipeline-run-cli.js');

const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];
const NOW = '2026-04-15T12:00:00.000Z';
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const P01 = path.join(FIX, 'personas', 'p01');

test('index: one run per fixture folder, the browser default unit policy, every purpose consented', () => {
  const dirs = ['personas', 'variants'].flatMap((k) => fs.readdirSync(path.join(FIX, k)).sort().map((d) => k + '/' + d));
  assert.deepEqual(INDEX.runs.map((r) => r.base), dirs);
  assert.deepEqual(INDEX.policy.requiredDocs, require('../js/policy.js').DEFAULT_REQUIRED_DOCS);
  assert.deepEqual(INDEX.consent, ALL);
});

for (const r of INDEX.runs) {
  test('golden evidence: ' + r.base, async () => {
    const ev = await RUN.run(filesOf(path.join(FIX, r.base)), { consent: INDEX.consent, policy: INDEX.policy, now: r.now, header: r.header });
    assert.deepEqual(ev, readJson(path.join(GOLDENS, r.golden)));
  });
}

test('every stage runs and is versioned; documents carry the sha256 of their bytes', async () => {
  const files = filesOf(P01);
  const ev = await RUN.run(files, { consent: ALL, now: NOW });
  assert.deepEqual(Object.keys(ev.versions.stages), ['admit', 'classify', 'extract', 'normalize', 'resolve', 'per_doc_signals',
    'cross_doc_signals', 'assess', 'report']);
  assert.deepEqual(Object.keys(RUN.stageVersions()), Object.keys(ev.versions.stages));
  ev.documents.forEach((d, i) => assert.equal(d.sha256, crypto.createHash('sha256').update(files[i].bytes).digest('hex')));
  assert.equal(ev.documents.filter((d) => d.source === 'image' && d.typeOverriddenByUser).length, 6); // 4 ID photos + 2 licence backs (B6d)
});

test('consent first: nothing is read without consent; consent is re-checked once the type is known', async () => {
  const files = filesOf(P01);
  const none = await RUN.run(files, { consent: [], now: NOW });
  assert.deepEqual([none.documents, none.fields], [[], []]);
  assert.deepEqual(none.refused.map((r) => r.id), files.map((f) => f.id));
  const idOnly = await RUN.run(files, { consent: ['identity'], now: NOW });
  assert.deepEqual([...new Set(idOnly.documents.map((d) => d.type))].sort(), ['drivers_licence', 'passport']);
  assert.equal(idOnly.refused.filter((r) => r.purpose === 'income').length, 7); // B14: + the T4
  assert.deepEqual(idOnly.refused.filter((r) => r.purpose === 'credit').map((r) => r.id), ['credit_report']);
});

test('a PDF without its text layer is a programming error, not a silent refusal', async () => {
  const f = filesOf(P01).find((x) => x.name.endsWith('.pdf'));
  await assert.rejects(RUN.run([{ ...f, textlayer: null }], { consent: ALL, now: NOW }), /text layer/);
  const viaHook = await RUN.run([{ ...f, textlayer: null }], { consent: ALL, now: NOW, textlayerOf: async () => f.textlayer });
  assert.equal(viaHook.documents.length, 1);
});

test('the audit chain verifies with js/audit.js and holds no personal data', async () => {
  const ev = await RUN.run(filesOf(P01), { consent: ALL, now: NOW });
  const v = await AUDIT.verifyAudit(ev.audit.events, webcrypto);
  assert.equal(v.ok, true);
  assert.equal(v.head, ev.footer.auditHead);
  const persona = readJson(path.join(P01, 'persona.json'));
  const log = JSON.stringify(ev.audit.events);
  for (const s of [persona.identity.familyName, persona.identity.givenNames, persona.identity.dateOfBirth,
    persona.employers[0].legalName, persona.address.line1, persona.passport.number]) assert.ok(!log.includes(s), s);
});

test('B9a applicant copy reads a fixture evidence file: questions only, nothing about points or bands', async () => {
  const r = INDEX.runs.find((x) => x.base === 'variants/p01--pdf_incremental_amount_edit');
  const ev = await RUN.run(filesOf(path.join(FIX, r.base)), { consent: ALL, policy: INDEX.policy, now: r.now, header: r.header });
  const m = E.applicantCopyModel(ev, {});
  assert.ok(m.items.includes('Can you send the file exactly as you downloaded it from the issuer?'));
  assert.ok(m.items.includes('Please send: Previous lease.')); // B14: p01 now sends a credit report
  const all = JSON.stringify(m);
  assert.doesNotMatch(all, /\d+\s*(?:pts?|points?)\b/i);
  assert.doesNotMatch(all, /\b(?:band|low|medium|high)\b|D-PDF/i);
});

test('stage 6 plugs in through run(docs, fields, comparisons, observe)', async () => {
  const seen = [];
  const stage6 = { STAGE_VERSION: '0.0.1', run: (docs, fields, comparisons, observe) => {
    seen.push([docs.length, comparisons.length, observe instanceof Set]);
    return [{ ruleId: 'X-DATE-03', ruleVersion: '1', status: 'fired', points: 5, title: 't', evidence: [], question: 'q?',
      sourceLink: null, assessability: 'assessable' }]; } };
  const ev = await RUN.run(filesOf(P01), { consent: ALL, now: NOW, crossDocSignals: stage6 });
  assert.equal(seen[0][0], 16); // B14: + T4, credit report assert.ok(seen[0][1] > 0); assert.equal(seen[0][2], true);
  assert.deepEqual(ev.signals.map((s) => s.ruleId), ['X-DATE-03']);
  assert.equal(ev.assessment.band, 'medium');
});

test('B8b: the runner loads the real stage 6; its rules are versioned; B13: scoring rules count, observed ones do not', async () => {
  const X = require('../js/pipeline/cross-doc-signals.js');
  const ev = await RUN.run(filesOf(P01), { consent: ALL, now: NOW });
  assert.equal(ev.versions.stages.cross_doc_signals, X.STAGE_VERSION);
  assert.notEqual(X.STAGE_VERSION, RUN.CROSS_DOC_STUB.STAGE_VERSION);
  for (const r of X.RULES) assert.equal(ev.versions.rules[r.ruleId], r.ruleVersion, r.ruleId);
  const r = INDEX.runs.find((x) => x.base === 'variants/p02--ytd_break');
  const t = await RUN.run(filesOf(path.join(FIX, r.base)), { consent: ALL, policy: INDEX.policy, now: r.now, header: r.header });
  assert.deepEqual(t.bandBasis.observed, []);
  assert.equal(t.assessment.band, 'medium'); // X-YTD-01 scores (B13)
  const o = INDEX.runs.find((x) => x.base === 'variants/p01--second_id_name_change');
  const id = await RUN.run(filesOf(path.join(FIX, o.base)), { consent: ALL, policy: INDEX.policy, now: o.now, header: o.header });
  assert.deepEqual(id.bandBasis.observed, ['X-ID-01']); // still observed: fired, counted 0
  assert.equal(id.assessment.band, 'low');
  const live = await RUN.run(filesOf(path.join(FIX, o.base)), { consent: ALL, policy: INDEX.policy, now: o.now, header: o.header,
    observe: [] });
  assert.equal(live.assessment.band, 'medium');
});
