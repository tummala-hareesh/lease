// Run: node --test tests/*.test.js
// Self-host hook-up in the screening flow (B11 + B12, ADR-001 item 6). When the landlord turned on "Use my self-host
// server" (Settings), each document they add is read (stages 0-3) by their server (POST /v1/documents/read) instead
// of in this browser; the checks (stages 4-8) still run here, so the evidence file is the same. Off (the default):
// nothing is sent anywhere. Server unreachable or refusing the request: the document is read in this browser and the
// landlord is told. Here a fake server reads with the browser's own readDocument (JS = Python is tested elsewhere).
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
const LEGACY = { passport: 'id', drivers_licence: 'id', payslip: 'paystub', bank_statement: 'bank', employment_letter: 'letter' };
const plain = (x) => JSON.parse(JSON.stringify(x));
const BASE = 'variants/p01--payslip_net_change';
const FILES = filesOf(path.join(FIX, BASE));
const TYPES = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(FIX, BASE, 'manifest.json'), 'utf8')).documents.map((d) => [d.id, d.type]));

function app(opts) {
  const o = opts || {};
  const a = loadApp({ crypto: webcrypto });
  a.toasts = [];
  a.render = () => {}; a.toast = (m) => a.toasts.push(m); a.nowISO = () => NOW; a.todayISO = () => NOW.slice(0, 10);
  a.__app.data = a.migrateV1(null);
  if (o.selfhost) { a.setSelfHost('url', 'http://localhost:8000'); a.setSelfHost('token', 'tok'); a.setSelfHost('on', true); }
  a.calls = [];
  // The fake server: what POST /v1/documents/read answers (the pipeline reads PDFs from their bytes; here the
  // fixture's text layer stands in for that), or an error.
  a.selfHostReader = () => async (url, file, ro) => {
    a.calls.push({ url, file, opts: ro });
    if (o.fail) { const e = new Error(o.fail); e.code = 'unreachable'; throw e; }
    const tl = FILES.find((f) => f.id === file.id).textlayer || null;
    return plain(await a.pipelineRunner().readDocument({ ...file, textlayer: tl }, { consent: ro.consent }));
  };
  return a;
}
function screening(a, consent = ALL) {
  const s = a.blankScreening();
  s.applicant.name = 'Émilie Josée Bélanger';
  if (consent.length) a.recordConsent(a.__app.data, s, { purposes: consent, date: '2026-04-01', how: 'paper' }, NOW);
  a.__app.data.screenings.push(s); a.__app.ui = { view: 'edit', id: s.id, step: 4 };
  return s;
}
function legacyDoc(s, f, type) {
  const d = { id: f.id, fileName: f.name, size: f.bytes.length, sha256: '', type, typeAuto: type, method: f.textlayer ? 'text' : 'ocr',
    conf: null, readAt: NOW, f: {}, notes: [], guess: {}, over: {}, auth: { tier: f.textlayer ? 'clean' : 'unassessable', flags: [] }, nameHit: null };
  s.docs.push(d); return d;
}
async function addAll(a, s) {
  for (const f of FILES) {
    const d = legacyDoc(s, f, LEGACY[TYPES[f.id]] || 'other');
    await a.pipelineReadDoc(s, d, f.bytes, { textlayer: f.textlayer, kind: TYPES[f.id] === 'passport' ? 'Passport' : "Driver's licence" });
  }
  await a.pipelineEvaluate(s);
  return s;
}

test('off by default: nothing is sent; every document is read in this browser', async () => {
  const a = app(); const s = await addAll(a, screening(a));
  assert.equal(a.calls.length, 0);
  assert.ok(s.pipeline.documents.length > 3);
  assert.ok(s.docs.every((d) => d.pipeReader === 'browser'));
});

test('on: each document is read by the self-host server; the checks give the same evidence as a browser read', async () => {
  const a = app({ selfhost: true }); const s = await addAll(a, screening(a));
  assert.equal(a.calls.length, FILES.length);
  const c = a.calls[0];
  assert.equal(c.url, 'http://localhost:8000');
  assert.equal(c.opts.token, 'tok');
  assert.deepEqual(plain(c.opts.consent), ALL);
  assert.deepEqual(Object.keys(c.file).sort(), ['bytes', 'id', 'name', 'type']);
  assert.ok(s.docs.every((d) => d.pipeReader === 'selfhost'));
  const b = app(); const t = await addAll(b, screening(b));
  assert.deepEqual(plain(s.pipeline.documents), plain(t.pipeline.documents));
  assert.deepEqual(plain(s.pipeline.fields), plain(t.pipeline.fields));
  assert.deepEqual(plain(s.pipeline.evidence.assessment), plain(t.pipeline.evidence.assessment));
  assert.ok(s.pipeline.evidence.signals.some((x) => x.ruleId === 'D-PAY-01' && x.status === 'fired'));
  assert.match(a.pipelineDocHtml(s, s.docs[0]), /Read by your self-host server/);
  assert.doesNotMatch(b.pipelineDocHtml(t, t.docs[0]), /self-host/);
});

test('server unreachable: the document is read in this browser and the landlord is told', async () => {
  const a = app({ selfhost: true, fail: 'Could not reach http://localhost:8000.' }); const s = await addAll(a, screening(a));
  assert.equal(a.calls.length, FILES.length);
  assert.ok(s.pipeline.documents.length > 3, 'read anyway');
  assert.ok(s.docs.every((d) => d.pipeReader === 'browser'));
  assert.ok(a.toasts.some((m) => /self-host server/i.test(m) && /this browser/i.test(m) && /Could not reach/.test(m)), a.toasts.join(' | '));
  assert.match(a.pipelineDocHtml(s, s.docs[0]), /self-host server could not read it/i);
});

test('a refusal from the server is kept like a refusal in the browser', async () => {
  const a = app({ selfhost: true });
  const s = screening(a, []); // no consent recorded: stage 0 refuses every file unread
  const f = FILES[0];
  const d = legacyDoc(s, f, LEGACY[TYPES[f.id]] || 'other');
  assert.equal(await a.pipelineReadDoc(s, d, f.bytes, { textlayer: f.textlayer }), 'refused');
  assert.equal(a.calls.length, 1);
  assert.equal(s.pipeline.refused[0].id, f.id);
  assert.equal(d.pipeReader, 'selfhost');
});
