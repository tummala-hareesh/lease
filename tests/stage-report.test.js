// Run: node --test tests/*.test.js
// B9 stage 8 Report, browser side (js/pipeline/report.js; Python twin selfhost/lease_pipeline/stages/report.py).
// ADR-006 6b evidence file (JSON) + 6a audit entries, sealed with js/audit.js (the same hash chain the app keeps).
// Golden snapshot tests/parity/report-case.json is shared with pytest. B9a alignment: the stage 8 file keeps the
// sections of js/evidence.js evidenceFileModel, so the browser's applicant copy (6c) reads it unchanged.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const { validate } = require('./json-schema.js');

const A = require('../js/pipeline/assess.js');
const R = require('../js/pipeline/report.js');
const AUDIT = require('../js/audit.js');
const E = require('../js/evidence.js');

const REPO = path.join(__dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const CASE = readJson(path.join(__dirname, 'parity', 'report-case.json'));
const schema = (n) => readJson(path.join(REPO, 'schema', n + '.json'));
const OUTCOME_WORDS = /\bapprov|\breject|\bdeclin|pass\/fail|pass or fail|fraud|suspicious|verdict|rent-to-income|\beligib|\bqualif/i;

async function build(inp = CASE.input) {
  const ev = A.evaluate(inp.signals, { docs: inp.documents, fields: inp.fields, policy: inp.policy, asOf: inp.asOf, observe: inp.observe });
  const out = R.run(ev, { documents: inp.documents, fields: inp.fields, comparisons: inp.comparisons, refused: inp.refused,
    policy: inp.policy, header: inp.header, generatedAt: inp.at, versions: inp.versions });
  return R.seal(out, { at: inp.at });
}

test('golden snapshot: JS = Python, the same evidence file byte for byte (as JSON values)', async () => {
  assert.ok(CASE.expect, 'run `make goldens` to write the snapshot');
  assert.deepEqual(await build(), CASE.expect);
});

test('versions: stage and contract version equal the Python side; the input is not mutated', async () => {
  assert.notEqual(R.STAGE_VERSION, '0.0.1');
  const before = JSON.stringify(CASE.input);
  await build();
  assert.equal(JSON.stringify(CASE.input), before);
});

test('B9a alignment: same disclaimer, header, completeness, decision and footer shape as evidenceFileModel', async () => {
  const ev = await build();
  assert.equal(ev.disclaimer, E.EVIDENCE_DISCLAIMER);
  assert.equal(R.DISCLAIMER, E.EVIDENCE_DISCLAIMER);
  const b9a = E.evidenceFileModel({ ref: 'S1', applicant: 'x', unit: 'y', policyVersion: 1, generatedAt: 't',
    evaluation: { complete: 1, total: 2, missing: [] }, risk: { band: 'low', signals: [], completeness: [] } });
  for (const k of ['header', 'completeness', 'decision', 'footer']) assert.deepEqual(Object.keys(ev[k]).sort(), Object.keys(b9a[k]).sort(), k);
  for (const k of Object.keys(b9a)) assert.ok(k in ev, k);
  assert.equal(ev.format, b9a.format);
  assert.deepEqual([ev.decision.label, ev.decision.note], [b9a.decision.label, b9a.decision.note]);
  assert.equal(ev.footer.note, b9a.footer.note);
  assert.match(ev.rules.line, /^\d+ rules ran, the same for every applicant: \d+ fired, \d+ passed, \d+ abstained/);
});

test('B9a applicant copy (6c) reads the stage 8 file: neutral questions and missing documents, no points/bands/rule ids', async () => {
  const ev = await build();
  const m = E.applicantCopyModel(ev, { today: '2026-04-15' });
  assert.equal(m.unit, '14 Elm St, Unit 2, Oakville');
  assert.ok(m.items.includes('Can you ask your employer or payroll office for an original copy of this payslip?'));
  assert.ok(m.items.includes('Please show a current, unexpired government photo ID.'));
  assert.ok(m.items.includes('Please send: Bank statement.'));
  const all = JSON.stringify(m) + E.applicantCopyText(m);
  assert.doesNotMatch(all, /\d+\s*(?:pts?|points?)\b/i);
  assert.doesNotMatch(all, /\b(?:band|low|medium|high)\b/i);
  assert.doesNotMatch(all, /fraud|risk|D-PAY|D-PDF|D-MRZ/i);
});

test('contract parts validate against schema/ and every listed signal is fired with a question', async () => {
  const ev = await build();
  for (const d of ev.documents) assert.deepEqual(validate(d, schema('Document')), []);
  for (const f of ev.fields) assert.deepEqual(validate(f, schema('Field')), []);
  for (const c of ev.comparisons) assert.deepEqual(validate(c, schema('Comparison')), []);
  assert.deepEqual(validate(ev.assessment, schema('Assessment')), []);
  for (const s of ev.signals) { assert.equal(s.status, 'fired'); assert.match(s.question, /\?$/); }
  assert.deepEqual(ev.rules.notApplicable, ['D-DL-01']);
});

test('no outcome anywhere; neutral wording; the landlord\'s decision is left empty', async () => {
  const ev = await build();
  const { fields, documents, ...rest } = ev;
  assert.doesNotMatch(JSON.stringify(rest), OUTCOME_WORDS);
  assert.doesNotMatch(JSON.stringify(ev), /outcome/i);
  assert.deepEqual([ev.decision.text, ev.decision.date], ['', '']);
});

test('audit: sealed with js/audit.js, verifies, tampering breaks it, no personal data', async () => {
  const ev = await build();
  const events = ev.audit.events;
  assert.equal(events.length, 15);
  assert.deepEqual(await AUDIT.verifyAudit(events, webcrypto), { ok: true, brokenAt: null, sealed: 15, pending: 0, head: events.at(-1).hash });
  assert.equal(ev.footer.auditHead, events.at(-1).hash);
  const bad = JSON.parse(JSON.stringify(events)); bad[5].version = '9.9.9';
  assert.equal((await AUDIT.verifyAudit(bad, webcrypto)).brokenAt, 5);
  assert.doesNotMatch(JSON.stringify(events), /Jordan|Lee|Elm St|Acme|2610|2,61|Oakville|credit-report|payslip-1/);
});

test('seal continues an existing audit log (prev = its head, seq continues)', async () => {
  const prior = (await build()).audit.events;
  const next = await R.seal(R.run(A.evaluate([]), { documents: [], fields: [], comparisons: [], generatedAt: '2026-04-16T09:00:00.000Z' }),
    { at: '2026-04-16T09:00:00.000Z', auditLog: prior });
  assert.equal(next.audit.prev, prior.at(-1).hash);
  assert.equal(next.audit.events[0].seq, prior.length + 1);
  assert.equal(next.audit.events[0].ref, 'application');
  assert.equal((await AUDIT.verifyAudit(prior.concat(next.audit.events), webcrypto)).ok, true);
  assert.equal(next.footer.auditEvents, prior.length + next.audit.events.length);
  assert.equal(next.completeness.text, 'Evidence: no documents required by a unit policy');
  assert.equal(next.rules.line, '0 rules ran, the same for every applicant: 0 fired, 0 passed, 0 abstained.');
});
