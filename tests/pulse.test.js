// Run: node --test tests/*.test.js
// Guards the anonymous usage counter (api/pulse.js) and the app's payload builder (issue #3).
// The counter must only ever INCR a fixed set of aggregate keys: no ids, IPs, names or free text.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const pulse = require('../api/pulse');

const KEY_RE = /^pulse:\d{4}-\d{2}:(report_downloaded|lease_downloaded|notice_downloaded|answer:(replaced_paid|alongside_paid|no_paid_planned))$/;
const NOW = () => new Date('2026-12-15T10:00:00Z');

function fakeStore() {
  const counts = new Map(), calls = [];
  return {
    counts, calls,
    async incr(keys) { calls.push(['INCR', ...keys]); keys.forEach(k => counts.set(k, (counts.get(k) || 0) + 1)); },
    async mget(keys) { calls.push(['MGET', ...keys]); return keys.map(k => counts.get(k) || null); },
  };
}
function req({ method = 'POST', body, headers = {}, query = {} } = {}) {
  return { method, body, query, headers: Object.assign({ host: 'lease.example', origin: 'https://lease.example', 'x-forwarded-for': '1.2.3.4' }, headers) };
}
function res() {
  const r = { code: null, payload: undefined, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (o) => { r.payload = o; return r; };
  r.end = () => r;
  return r;
}
async function call(handler, opts) { const r = res(); await handler(req(opts), r); return r; }

test('POST counts a download', async () => {
  const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
  const r = await call(h, { body: { event: 'report_downloaded' } });
  assert.equal(r.code, 204);
  assert.equal(store.counts.get('pulse:2026-12:report_downloaded'), 1);
  assert.equal(store.counts.size, 1);
});

test('POST accepts a JSON string body (no Content-Type parsing)', async () => {
  const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
  const r = await call(h, { body: JSON.stringify({ event: 'lease_downloaded' }) });
  assert.equal(r.code, 204);
  assert.equal(store.counts.get('pulse:2026-12:lease_downloaded'), 1);
});

test('an answer counts only the answer (the download was already counted)', async () => {
  const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
  const r = await call(h, { body: { event: 'report_downloaded', answer: 'replaced_paid' } });
  assert.equal(r.code, 204);
  assert.deepEqual([...store.counts.keys()], ['pulse:2026-12:answer:replaced_paid']);
});

test('bad bodies are refused and write nothing', async () => {
  const bad = [
    { event: 'page_view' },
    { event: 'lease_downloaded', answer: 'replaced_paid' },
    { event: 'report_downloaded', answer: 'maybe' },
    { event: 'report_downloaded', name: 'Jane Doe' },
    { event: 'report_downloaded', answer: 'replaced_paid', pad: 'x'.repeat(300) },
    {},
    'not json',
    null,
  ];
  for (const body of bad) {
    const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
    const r = await call(h, { body });
    assert.equal(r.code, 400, 'body ' + JSON.stringify(body));
    assert.equal(store.calls.length, 0);
  }
});

test('not configured: POST is a silent no-op with no network call', async () => {
  const h = pulse.makeHandler({ store: null, now: NOW });
  const r = await call(h, { body: { event: 'report_downloaded' } });
  assert.equal(r.code, 204);
  assert.equal(pulse.storeFromEnv({}), null, 'no KV env, no store');
});

test('cross-origin POST is refused', async () => {
  const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
  const r = await call(h, { body: { event: 'report_downloaded' }, headers: { origin: 'https://evil.example' } });
  assert.equal(r.code, 403);
  assert.equal(store.calls.length, 0);
});

test('31st POST from one IP in an hour is rate limited', async () => {
  const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
  for (let i = 0; i < 30; i++) assert.equal((await call(h, { body: { event: 'notice_downloaded' } })).code, 204);
  assert.equal((await call(h, { body: { event: 'notice_downloaded' } })).code, 429);
  assert.equal(store.counts.get('pulse:2026-12:notice_downloaded'), 30);
});

test('other methods get 405', async () => {
  const h = pulse.makeHandler({ store: fakeStore(), now: NOW });
  assert.equal((await call(h, { method: 'PUT', body: {} })).code, 405);
});

test('GET summary needs the read key', async () => {
  const store = fakeStore();
  const h = pulse.makeHandler({ store, now: NOW, readKey: 's3cret-read-key' });
  await call(h, { body: { event: 'report_downloaded' } });
  await call(h, { body: { event: 'report_downloaded', answer: 'alongside_paid' } });
  assert.equal((await call(h, { method: 'GET', query: {} })).code, 404);
  assert.equal((await call(h, { method: 'GET', query: { key: 'wrong' } })).code, 404);
  const r = await call(h, { method: 'GET', query: { key: 's3cret-read-key' } });
  assert.equal(r.code, 200);
  assert.deepEqual(Object.keys(r.payload.months), ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07']);
  assert.equal(r.payload.months['2026-12'].report_downloaded, 1);
  assert.equal(r.payload.months['2026-12'].answers.alongside_paid, 1);
  assert.equal(r.payload.months['2026-11'].report_downloaded, 0);
  const noKey = pulse.makeHandler({ store, now: NOW, readKey: '' });
  assert.equal((await call(noKey, { method: 'GET', query: { key: '' } })).code, 404, 'unset read key never opens');
});

test('only INCR on allowed keys ever reaches the store', async () => {
  const store = fakeStore(), h = pulse.makeHandler({ store, now: NOW });
  for (const e of pulse.EVENTS) await call(h, { body: { event: e } });
  for (const a of pulse.ANSWERS) await call(h, { body: { event: 'report_downloaded', answer: a } });
  const incrs = store.calls.filter(c => c[0] === 'INCR');
  assert.equal(incrs.length, 6);
  incrs.forEach(c => c.slice(1).forEach(k => assert.match(k, KEY_RE)));
  assert.ok(store.calls.every(c => c[0] === 'INCR'));
});

// The app side: the payload builder lives between two markers in index.html.
function loadPulseClient() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const a = html.indexOf('/* ---------- usage pulse ---------- */'), b = html.indexOf('/* ---------- end usage pulse ---------- */');
  if (a < 0 || b <= a) throw new Error('usage pulse markers not found in index.html');
  return vm.runInNewContext(html.slice(a, b) + '\n;({pulsePayload});', {}, { filename: 'index.html#pulse' });
}

test('app payload carries only event and answer', () => {
  const { pulsePayload } = loadPulseClient();
  assert.deepEqual(JSON.parse(JSON.stringify(pulsePayload(true, 'report_downloaded'))), { event: 'report_downloaded' });
  assert.deepEqual(JSON.parse(JSON.stringify(pulsePayload(true, 'report_downloaded', 'no_paid_planned'))), { event: 'report_downloaded', answer: 'no_paid_planned' });
  assert.equal(pulsePayload(true, 'lease_downloaded', 'replaced_paid'), null);
  assert.equal(pulsePayload(true, 'screening_started'), null);
});

test('app sends nothing when the setting is off', () => {
  const { pulsePayload } = loadPulseClient();
  assert.equal(pulsePayload(false, 'report_downloaded'), null);
  assert.equal(pulsePayload(false, 'report_downloaded', 'replaced_paid'), null);
});
