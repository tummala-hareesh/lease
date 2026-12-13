// ADR-006 6a: append-only, hash-chained audit log. Tamper-evident, not tamper-proof (the landlord controls the browser).
//   appendAudit()  synchronous: {seq, at, type, ref, …, prev:null, hash:null}  (callers stay synchronous)
//   sealAudit()    async (WebCrypto SHA-256): fills prev/hash for every unsealed entry at the tail, in order;
//                  hash = sha256(prev + canonical JSON of the entry without its hash). Runs after save and before export.
//   verifyAudit()  async: {ok, brokenAt, sealed, pending, head}
// B10 entries ({at,type,ref[,counts]}, no seq/hash) are sealed once into the chain, never rewritten afterwards.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { webcrypto } = crypto;
const { loadModule } = require('./load-extractors');

const A = loadModule('audit');
const P = loadModule('policy');
const R = loadModule('retention');
const S = loadModule('store');
const B = loadModule('backup');
const T1 = '2026-12-01T10:00:00.000Z', T2 = '2026-12-02T10:00:00.000Z';
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

test('appendAudit is synchronous: seq, at, type, ref, extra fields, unsealed', () => {
  const d = {};
  const e1 = A.appendAudit(d, { type: 'consent_recorded', ref: 'screening:s1', purposes: ['credit'] }, T1);
  const e2 = A.appendAudit(d, { type: 'document_admitted', ref: 'screening:s1', docType: 'bank', sha256: 'ab'.repeat(32) }, T2);
  assert.deepEqual(e1, { seq: 1, at: T1, type: 'consent_recorded', ref: 'screening:s1', purposes: ['credit'], prev: null, hash: null });
  assert.equal(e2.seq, 2);
  assert.equal(d.auditLog.length, 2);
  assert.equal(A.auditPending(d.auditLog), 2);
});

test('sealAudit chains sha256(prev + canonical JSON without hash), from a fixed genesis', async () => {
  const d = {};
  A.appendAudit(d, { type: 'a', ref: 'x:1' }, T1);
  A.appendAudit(d, { ref: 'x:2', type: 'b', z: { b: 2, a: 1 } }, T2);
  const r = await A.sealAudit(d, webcrypto);
  assert.equal(r.sealed, 2); assert.equal(r.ok, true);
  const [e1, e2] = d.auditLog;
  assert.equal(e1.prev, A.AUDIT_GENESIS); assert.match(A.AUDIT_GENESIS, /^0{64}$/);
  const { hash: h1, ...rest1 } = e1;
  assert.equal(h1, sha(e1.prev + A.canonicalJSON(rest1)));
  assert.equal(A.canonicalJSON({ b: 1, a: [{ d: 1, c: 2 }] }), '{"a":[{"c":2,"d":1}],"b":1}');
  assert.equal(e2.prev, h1);
  const { hash: h2, ...rest2 } = e2;
  assert.equal(h2, sha(h1 + A.canonicalJSON(rest2)));
  assert.equal(A.auditHead(d.auditLog), h2);
  assert.equal((await A.sealAudit(d, webcrypto)).sealed, 0, 'sealing twice changes nothing');
});

test('verifyAudit: ok for an intact chain; reports where an edit, deletion or reorder breaks it', async () => {
  const mk = async () => { const d = {}; for (let i = 0; i < 4; i++) A.appendAudit(d, { type: 't' + i, ref: 'r:' + i }, T1); await A.sealAudit(d, webcrypto); return d; };
  let d = await mk();
  assert.deepEqual(await A.verifyAudit(d.auditLog, webcrypto), { ok: true, brokenAt: null, sealed: 4, pending: 0, head: d.auditLog[3].hash });
  d.auditLog[1].ref = 'r:edited';
  assert.equal((await A.verifyAudit(d.auditLog, webcrypto)).brokenAt, 1);
  d = await mk(); d.auditLog.splice(2, 1);
  assert.equal((await A.verifyAudit(d.auditLog, webcrypto)).brokenAt, 2);
  d = await mk(); [d.auditLog[0], d.auditLog[1]] = [d.auditLog[1], d.auditLog[0]];
  assert.equal((await A.verifyAudit(d.auditLog, webcrypto)).brokenAt, 0);
  d = await mk(); d.auditLog[3].hash = null; d.auditLog[3].prev = null;
  const v = await A.verifyAudit(d.auditLog, webcrypto);
  assert.equal(v.ok, true, 'an unsealed tail is pending, not broken'); assert.equal(v.pending, 1);
  d = await mk(); d.auditLog[1].hash = null;
  const v2 = await A.verifyAudit(d.auditLog, webcrypto);
  assert.equal(v2.ok, false); assert.equal(v2.brokenAt, 1, 'an unsealed entry before sealed ones is a break');
  assert.equal((await A.sealAudit(d, webcrypto)).ok, false, 'sealAudit never papers over a break');
});

test('pending entries appended after a seal chain onto the head; earlier entries are never rewritten', async () => {
  const d = {};
  A.appendAudit(d, { type: 'a', ref: 'x' }, T1); await A.sealAudit(d, webcrypto);
  const before = JSON.stringify(d.auditLog[0]);
  A.appendAudit(d, { type: 'b', ref: 'y' }, T2);
  P.lockUnitPolicy(Object.assign(d, { units: [{ id: 'u1' }] }), 'u1', { minCredit: 650 }, T2); // policy.js appends B10-style
  await A.sealAudit(d, webcrypto);
  assert.equal(JSON.stringify(d.auditLog[0]), before);
  assert.deepEqual(d.auditLog.map(e => e.seq), [1, 2, 3]);
  assert.equal(d.auditLog[2].prev, d.auditLog[1].hash);
  assert.equal((await A.verifyAudit(d.auditLog, webcrypto)).ok, true);
});

test('migration: B10 entries without seq/hash (policy events, retention receipts) are sealed once and then left alone', async () => {
  const b10 = { schema: 2, rev: 7, screenings: [], units: [], auditLog: [
    { at: T1, type: 'policy_created', ref: 'unit:u1@v1' },
    { at: '2027-04-01', type: 'retention_reduced', ref: 'screening:s1', counts: { documents: 3, checks: 1, consents: 1 } }] };
  const d = S.migrateV1(JSON.parse(JSON.stringify(b10)));
  assert.deepEqual(d.auditLog, b10.auditLog, 'loading alone does not rewrite the stored entries');
  assert.equal((await A.verifyAudit(d.auditLog, webcrypto)).pending, 2);
  await A.sealAudit(d, webcrypto);
  assert.deepEqual(d.auditLog.map(e => [e.seq, e.type, e.ref]), [[1, 'policy_created', 'unit:u1@v1'], [2, 'retention_reduced', 'screening:s1']]);
  assert.deepEqual(d.auditLog[1].counts, b10.auditLog[1].counts, 'original fields kept');
  const sealed = JSON.stringify(d.auditLog);
  const again = S.migrateV1(JSON.parse(JSON.stringify(d)));
  await A.sealAudit(again, webcrypto);
  assert.equal(JSON.stringify(again.auditLog), sealed, 'sealed once; a reload never rewrites them');
  assert.equal((await A.verifyAudit(again.auditLog, webcrypto)).ok, true);
});

test('retention receipts appended after sealing join the chain', async () => {
  const d = { schema: 2, screenings: [{ id: 's1', unitId: 'u1', decision: { text: 'x', date: '2027-01-01' }, docs: [], checks: {}, consents: {} }], tenancies: [], auditLog: [], retainedRecords: [] };
  A.appendAudit(d, { type: 'decision_recorded', ref: 'screening:s1', reasonRecorded: true }, T1); await A.sealAudit(d, webcrypto);
  const r = R.applyRetention(d, '2027-04-01');
  assert.equal(r.data.auditLog.length, 2);
  await A.sealAudit(r.data, webcrypto);
  assert.equal((await A.verifyAudit(r.data.auditLog, webcrypto)).ok, true);
});

test('the encrypted backup carries the log; after import it still verifies', async () => {
  const d = S.migrateV1(null);
  A.appendAudit(d, { type: 'consent_recorded', ref: 'screening:s1', purposes: ['identity'], how: 'paper' }, T1);
  A.appendAudit(d, { type: 'evidence_exported', ref: 'screening:s1', format: 'pdf' }, T2);
  await A.sealAudit(d, webcrypto);
  const text = await B.encryptBackup(d, 'correct horse battery', { crypto: webcrypto, isSecureContext: true }, { iterations: 1000 });
  const back = S.migrateV1(await B.decryptBackup(text, 'correct horse battery', { crypto: webcrypto, isSecureContext: true }));
  assert.deepEqual(back.auditLog, d.auditLog);
  const v = await A.verifyAudit(back.auditLog, webcrypto);
  assert.equal(v.ok, true); assert.equal(v.head, d.auditLog[1].hash);
});

test('the audit export is labelled tamper-evident, not tamper-proof, and carries the head', async () => {
  const d = {}; A.appendAudit(d, { type: 'a', ref: 'x' }, T1); await A.sealAudit(d, webcrypto);
  const j = JSON.parse(A.auditExportJSON(d.auditLog, T2));
  assert.equal(j.format, 'lease-audit-log'); assert.equal(j.head, d.auditLog[0].hash);
  assert.match(j.note, /tamper-evident, not tamper-proof/);
  assert.equal(j.events.length, 1); assert.equal(j.exportedAt, T2);
});

test('auditStatusText: "N events · chain verified", the break position, or events waiting to be sealed', () => {
  assert.equal(A.auditStatusText({ ok: true, brokenAt: null, sealed: 3, pending: 0 }, 3), 'Audit log: 3 events · chain verified ✓');
  assert.equal(A.auditStatusText({ ok: true, brokenAt: null, sealed: 0, pending: 0 }, 0), 'Audit log: 0 events');
  assert.match(A.auditStatusText({ ok: false, brokenAt: 4, sealed: 9, pending: 0 }, 9), /chain broken at event 5/);
  assert.match(A.auditStatusText({ ok: true, brokenAt: null, sealed: 2, pending: 1 }, 3), /1 event waiting to be sealed/);
});
