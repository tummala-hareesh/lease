// Run: node --test tests/*.test.js
// B11: the runner split in two so the browser can read each document when the landlord adds it and re-run the
// application-level stages whenever something changes, keeping only Documents and Fields (never bytes or text):
//   readDocument(file, {consent})            stages 0-3 for one file -> {document, fields} | {refused}
//   evaluate(documents, fields, {refused,..}) stages 4-8 -> the sealed evidence file
//   correctField(fields, {docId, name, nth}, value) a landlord's correction (ADR-002: originalValue kept)
// run(files) is read-each + evaluate, so the goldens (tests/parity/evidence) hold for both paths.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const RUN = require('../js/pipeline/run.js');
const { filesOf, INDEX, GOLDENS, FIX } = require('./pipeline-run-cli.js');

const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];
const NOW = '2026-04-15T12:00:00.000Z';
const P01 = path.join(FIX, 'personas', 'p01');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

async function readAll(files, consent) {
  const documents = [], fields = [], refused = [];
  for (const f of files) {
    const r = await RUN.readDocument(f, { consent });
    if (r.refused) refused.push(r.refused);
    else { documents.push(r.document); fields.push(...r.fields); }
  }
  return { documents, fields, refused };
}

test('readDocument: one PDF -> its Document and Fields only (no bytes, no text layer, no page text)', async () => {
  const f = filesOf(P01).find((x) => x.id === 'payslip-1-2026-03-13');
  const r = await RUN.readDocument(f, { consent: ALL });
  assert.deepEqual(Object.keys(r).sort(), ['document', 'fields']);
  assert.equal(r.document.id, f.id);
  assert.equal(r.document.type, 'payslip');
  assert.ok(r.fields.length > 5 && r.fields.every((x) => x.docId === f.id));
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /"(?:words|bytes|text)"\s*:|"pages"\s*:\s*\[/);
  assert.ok(!json.includes(f.textlayer.pages[0].text.slice(0, 60)), 'page text is not kept');
});

test('readDocument: no consent -> a refusal, nothing read', async () => {
  const f = filesOf(P01).find((x) => x.id === 'payslip-1-2026-03-13');
  const r = await RUN.readDocument(f, { consent: [] });
  assert.deepEqual(Object.keys(r), ['refused']);
  assert.equal(r.refused.id, f.id);
  assert.equal(r.refused.code, 'consent_missing');
  const typed = await RUN.readDocument(f, { consent: ['identity'] }); // read as a payslip, then income is missing
  assert.equal(typed.refused.purpose, 'income');
});

test('readDocument: a photo needs the landlord type; an unknown type is an error', async () => {
  const photo = filesOf(P01).find((x) => !x.textlayer);
  const r = await RUN.readDocument(photo, { consent: ALL });
  assert.equal(r.document.source, 'image');
  assert.equal(r.document.typeOverriddenByUser, true);
  await assert.rejects(RUN.readDocument({ ...photo, type: 'selfie' }, { consent: ALL }), /unknown document type/);
});

for (const r of INDEX.runs) {
  test('evaluate(read each) = golden evidence: ' + r.base, async () => {
    const { documents, fields, refused } = await readAll(filesOf(path.join(FIX, r.base)), INDEX.consent);
    const ev = await RUN.evaluate(documents, fields, { refused, policy: INDEX.policy, now: r.now, header: r.header });
    assert.deepEqual(ev, readJson(path.join(GOLDENS, r.golden)));
  });
}

test('evaluate keeps refusals and needs no files', async () => {
  const files = filesOf(P01);
  const { documents, fields, refused } = await readAll(files, ['identity']);
  const ev = await RUN.evaluate(documents, fields, { refused, now: NOW });
  assert.deepEqual(ev, await RUN.run(files, { consent: ['identity'], now: NOW }));
  const empty = await RUN.evaluate([], [], { now: NOW });
  assert.deepEqual([empty.documents, empty.fields, empty.signals], [[], [], []]);
});

test('correctField: originalValue kept, input not changed, back to the original value undoes it', async () => {
  const f = filesOf(P01).find((x) => x.id === 'payslip-1-2026-03-13');
  const { fields } = await RUN.readDocument(f, { consent: ALL });
  const net = fields.find((x) => x.name === 'net');
  const before = JSON.stringify(fields);
  const once = RUN.correctField(fields, { docId: f.id, name: 'net' }, net.value + 100);
  assert.equal(JSON.stringify(fields), before);
  const c = once.find((x) => x.name === 'net');
  assert.deepEqual([c.value, c.editedByUser, c.originalValue], [net.value + 100, true, net.value]);
  const twice = RUN.correctField(once, { docId: f.id, name: 'net' }, net.value + 200);
  assert.equal(twice.find((x) => x.name === 'net').originalValue, net.value);
  const undone = RUN.correctField(twice, { docId: f.id, name: 'net' }, net.value);
  assert.deepEqual(undone.find((x) => x.name === 'net'), net);
  assert.throws(() => RUN.correctField(fields, { docId: f.id, name: 'nope' }, 1), /no field/);
});

test('a corrected field re-runs the signals and is audited by name only', async () => {
  const files = filesOf(P01);
  const { documents, fields } = await readAll(files, ALL);
  const net = fields.find((x) => x.docId === 'payslip-1-2026-03-13' && x.name === 'net');
  const fixed = RUN.correctField(fields, { docId: net.docId, name: 'net' }, net.value + 100);
  const ev = await RUN.evaluate(documents, fixed, { now: NOW });
  assert.ok(ev.signals.some((s) => s.ruleId === 'D-PAY-01' && s.evidence.some((e) => e.docId === net.docId)));
  const audit = ev.audit.events.filter((e) => e.type === 'field_corrected');
  assert.deepEqual(audit.map((e) => [e.docType, e.field]), [['payslip', 'net']]);
  assert.ok(!JSON.stringify(ev.audit.events).includes(String(net.value + 100)));
});
