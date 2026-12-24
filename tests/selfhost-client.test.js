// B12 (ADR-001 item 6): the browser may send an application's files to the landlord's own self-host server, only when
// they opt in. js/selfhost-client.js is the client (pure apart from fetch, tested here with a mocked fetch);
// js/ui-selfhost.js is the Settings panel (off by default, stored in data.settings so backups carry it).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const C = require('../js/selfhost-client.js');
const { loadApp } = require('./load-app');
const { loadModule } = require('./load-extractors');

const EVIDENCE = { format: 'lease-evidence-file', header: { ref: 'x' }, documents: [], footer: { auditHead: 'ab' } };
const json = (status, body, type) => ({ ok: status >= 200 && status < 300, status,
  headers: { get: (k) => (k.toLowerCase() === 'content-type' ? (type || 'application/json') : null) },
  json: async () => (typeof body === 'string' ? JSON.parse(body) : body), text: async () => JSON.stringify(body) });
function mockFetch(respond) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return respond(url, init); };
  f.calls = calls;
  return f;
}

// ---------------------------------------------------------------- the address

test('checkUrl: http(s) addresses only, normalised without a trailing slash', () => {
  assert.deepEqual(C.checkUrl('http://localhost:8000/'), { ok: true, url: 'http://localhost:8000' });
  assert.deepEqual(C.checkUrl('  https://lease.example.ca/api/ '), { ok: true, url: 'https://lease.example.ca/api' });
  for (const bad of ['', '   ', 'localhost:8000', 'ftp://x.example', 'javascript:alert(1)', 'file:///etc/passwd', 'not a url']) {
    const r = C.checkUrl(bad);
    assert.equal(r.ok, false, bad);
    assert.ok(r.error.length > 10, bad);
  }
});

test('checkUrl: no user name or password, query or fragment in the address', () => {
  assert.equal(C.checkUrl('https://me:pw@lease.example.ca').ok, false);
  assert.equal(C.checkUrl('https://lease.example.ca/?a=1').ok, false);
  assert.equal(C.checkUrl('https://lease.example.ca/#x').ok, false);
});

test('checkUrl: an https page cannot call plain http except on this computer (mixed content)', () => {
  assert.equal(C.checkUrl('http://localhost:8000', 'https:').ok, true);
  assert.equal(C.checkUrl('http://127.0.0.1:8000', 'https:').ok, true);
  assert.equal(C.checkUrl('http://[::1]:8000', 'https:').ok, true);
  const lan = C.checkUrl('http://192.168.1.20:8000', 'https:');
  assert.equal(lan.ok, false);
  assert.match(lan.error, /https:\/\//);
  assert.equal(C.checkUrl('http://192.168.1.20:8000', 'http:').ok, true);
});

// ---------------------------------------------------------------- the request

test('runOnSelfHost posts multipart: the request JSON, then one files part per file in order', async () => {
  const f = mockFetch(() => json(200, EVIDENCE));
  const files = [{ id: 'pay1', name: 'stub.pdf', bytes: new Uint8Array([37, 80, 68, 70]) },
    { id: 'pp', name: 'passport.jpg', type: 'passport', bytes: new Uint8Array([255, 216, 255]).buffer }];
  const out = await C.runOnSelfHost('http://localhost:8000/', files, { fetch: f, consent: ['identity', 'income'],
    policy: { version: 2, requiredDocs: ['id'] }, header: { ref: 'S-1', unit: 'Unit 4' }, now: '2026-04-15T12:00:00.000Z',
    auditLog: [{ seq: 1, hash: 'h' }] });
  assert.deepEqual(out, EVIDENCE);
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, 'http://localhost:8000/v1/evidence-file');
  assert.equal(init.method, 'POST');
  assert.ok(init.body instanceof FormData);
  assert.equal(init.credentials, 'omit');
  const req = JSON.parse(init.body.get('request'));
  assert.deepEqual(req, { consent: ['identity', 'income'], documents: [{ id: 'pay1', name: 'stub.pdf' },
    { id: 'pp', name: 'passport.jpg', type: 'passport' }], policy: { version: 2, requiredDocs: ['id'] },
  header: { ref: 'S-1', unit: 'Unit 4' }, now: '2026-04-15T12:00:00.000Z', auditLog: [{ seq: 1, hash: 'h' }] });
  const parts = init.body.getAll('files');
  assert.deepEqual(parts.map((p) => p.name), ['stub.pdf', 'passport.jpg']);
  assert.deepEqual([...new Uint8Array(await parts[1].arrayBuffer())], [255, 216, 255]);
  assert.equal(init.headers.Authorization, undefined, 'no token, no header');
});

test('runOnSelfHost: only set options are sent; the token goes in the Authorization header', async () => {
  const f = mockFetch(() => json(200, EVIDENCE));
  await C.runOnSelfHost('https://lease.example.ca', [{ id: 'a', bytes: new Uint8Array([1]) }],
    { fetch: f, consent: [], token: 's3cret', textlayerOf: () => null });
  const { init } = f.calls[0];
  assert.deepEqual(JSON.parse(init.body.get('request')), { consent: [], documents: [{ id: 'a', name: 'a' }] });
  assert.equal(init.headers.Authorization, 'Bearer s3cret');
});

test('runOnSelfHost needs consent, files with ids, and a valid address', async () => {
  const f = mockFetch(() => json(200, EVIDENCE));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [{ id: 'a', bytes: new Uint8Array(1) }], { fetch: f }),
    (e) => e.code === 'bad_input' && /consent/.test(e.message));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [{ bytes: new Uint8Array(1) }], { fetch: f, consent: [] }),
    (e) => e.code === 'bad_input');
  await assert.rejects(C.runOnSelfHost('ftp://x', [], { fetch: f, consent: [] }), (e) => e.code === 'url');
  assert.equal(f.calls.length, 0, 'nothing is sent when the input is wrong');
});

// ---------------------------------------------------------------- errors the landlord can act on

test('unreachable server (down, or this site not in LEASE_ALLOWED_ORIGINS): clear message', async () => {
  const f = mockFetch(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [], { fetch: f, consent: [] }), (e) => {
    assert.equal(e.code, 'unreachable');
    assert.match(e.message, /http:\/\/localhost:8000/);
    assert.match(e.message, /LEASE_ALLOWED_ORIGINS/);
    return true;
  });
});

test('timeout: the request is aborted and reported as such', async () => {
  const f = mockFetch((url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [], { fetch: f, consent: [], timeoutMs: 20 }),
    (e) => e.code === 'timeout' && /did not answer/.test(e.message));
});

test('401: ask for the access token', async () => {
  const f = mockFetch(() => json(401, { type: 'x/unauthorized', title: 'Missing or invalid access token', status: 401 },
    'application/problem+json'));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [], { fetch: f, consent: [] }),
    (e) => e.code === 'unauthorized' && e.status === 401 && /access token/i.test(e.message));
});

test('4xx problem details are shown, title and detail', async () => {
  const f = mockFetch(() => json(422, { type: 'x/documents-mismatch', title: '`documents` must describe each file',
    detail: '1 document(s) described, 2 file part(s) sent.', status: 422 }, 'application/problem+json'));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [], { fetch: f, consent: [] }), (e) => {
    assert.equal(e.code, 'http'); assert.equal(e.status, 422);
    assert.match(e.message, /422/); assert.match(e.message, /2 file part\(s\) sent/);
    return true;
  });
});

test('a 200 that is not an evidence file is refused', async () => {
  const f = mockFetch(() => json(200, { hello: 'world' }));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [], { fetch: f, consent: [] }),
    (e) => e.code === 'bad_response');
  const g = mockFetch(() => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, json: async () => { throw new SyntaxError('x'); } }));
  await assert.rejects(C.runOnSelfHost('http://localhost:8000', [], { fetch: g, consent: [] }),
    (e) => e.code === 'bad_response');
});

// ---------------------------------------------------------------- Test connection

test('health: GET /health, no credentials, returns the versions', async () => {
  const f = mockFetch(() => json(200, { status: 'ok', rulesetVersion: 'ON-2026.12', stageVersions: { admit: '1' } }));
  const h = await C.health('http://localhost:8000/', { fetch: f });
  assert.equal(h.rulesetVersion, 'ON-2026.12');
  assert.equal(f.calls[0].url, 'http://localhost:8000/health');
  assert.equal(f.calls[0].init.method, 'GET');
  const bad = mockFetch(() => json(200, { nope: 1 }));
  await assert.rejects(C.health('http://localhost:8000', { fetch: bad }), (e) => e.code === 'bad_response');
});

// ---------------------------------------------------------------- Settings: opt-in, saved with the other settings

const settingsHtml = (prep) => { const a = loadApp(); a.__app.ui.view = 'settings'; if (prep) prep(a); return [a, a.settingsPageHtml()]; };

test('Settings has a self-host panel, off and collapsed by default', () => {
  const [a, h] = settingsHtml();
  assert.match(h, /Local fraud check/);
  assert.match(h, /aria-pressed="false" data-onclick="setFraudCheck\(true\)"/, 'switch is off');
  assert.doesNotMatch(h, /<details class="panel" id="selfhost"[^>]*open/);
  assert.deepEqual(JSON.parse(JSON.stringify(a.selfHostSettings())), { on: false, url: '', token: '' });
  assert.equal(a.selfHostTarget(), null, 'nothing is sent anywhere by default');
});

test('old saved data with no self-host setting loads as off', () => {
  const [a] = settingsHtml((x) => { x.__app.data.settings = { agent: { name: 'Pat' }, pulse: false }; });
  assert.equal(a.selfHostSettings().on, false);
  assert.equal(a.selfHostTarget(), null);
});

// Setters run with the app on another view (they re-render only the Settings page, and the test DOM has none).
test('setSelfHost stores the choice in data.settings; the target needs on + a valid address', () => {
  const a = loadApp();
  a.setSelfHost('url', '  http://localhost:8000/ ');
  assert.equal(a.__app.data.settings.selfhost.url, 'http://localhost:8000/');
  assert.equal(a.selfHostTarget(), null, 'still off');
  a.setSelfHost('on', true);
  a.setSelfHost('token', 'tok');
  assert.deepEqual(JSON.parse(JSON.stringify(a.selfHostTarget())), { url: 'http://localhost:8000', token: 'tok' });
  const h = a.settingsPageHtml();
  assert.match(h, /<details class="panel" id="selfhost"[^>]*open/);
  assert.match(h, /aria-pressed="true" data-onclick="setFraudCheck\(true\)"/);
  assert.match(h, /testSelfHost\(\)/, 'Test connection button');
  a.setSelfHost('url', 'ftp://nope');
  assert.equal(a.selfHostTarget(), null, 'an invalid address is never used');
  assert.match(a.settingsPageHtml(), /role="alert"[^>]*>[^<]*http/i, 'the address problem is shown');
  a.setSelfHost('on', false);
  assert.equal(a.selfHostTarget(), null);
});

test('values are escaped in the panel', () => {
  const [, h] = settingsHtml((x) => { x.__app.data.settings = { selfhost: { on: true, url: '"><img src=x onerror=alert(1)>', token: '' } }; });
  assert.doesNotMatch(h, /<img src=x/);
});

test('the setting is part of the encrypted backup', async () => {
  const B = loadModule('backup');
  const env = { crypto: webcrypto, isSecureContext: true };
  const a = loadApp();
  a.setSelfHost('url', 'http://localhost:8000');
  a.setSelfHost('on', true);
  const file = await B.encryptBackup(a.__app.data, 'pass phrase here', env, { iterations: 1000 });
  const back = await B.decryptBackup(file, 'pass phrase here', env);
  assert.deepEqual(back.settings.selfhost, { on: true, url: 'http://localhost:8000', token: '' });
});

test('Test connection reports the server ruleset and a mismatch with this app', async () => {
  const a = loadApp();
  a.setSelfHost('url', 'http://localhost:8000');
  a.fetch = async () => json(200, { status: 'ok', rulesetVersion: 'ON-2027.01', stageVersions: {} });
  await a.testSelfHost();
  const h = a.settingsPageHtml();
  assert.match(h, /role="status"[^>]*>[^<]*Connected/);
  assert.match(h, /ON-2027\.01/);
  const ours = vm.runInContext('RULESET_VERSION', a);
  assert.ok(h.includes('this app: ' + ours), 'names this app\'s ruleset too');
  a.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await a.testSelfHost();
  assert.match(a.settingsPageHtml(), /Could not reach/);
});

test('the plain (unencrypted) export leaves the self-host access token out; the live data keeps it', () => {
  const a = loadApp();
  a.setSelfHost('url', 'http://localhost:8000');
  a.setSelfHost('on', true);
  a.setSelfHost('token', 'secret-token-123');
  const text = a.plainBackupText();
  assert.doesNotMatch(text, /secret-token-123/);
  const out = JSON.parse(text);
  assert.equal(out.version, 1);
  assert.deepEqual(out.data.settings.selfhost, { on: true, url: 'http://localhost:8000' });
  assert.equal(a.__app.data.settings.selfhost.token, 'secret-token-123', 'only the export is stripped');
});

// ---------------------------------------------------------------- one document (the screening flow, B11 + B12)

test('readOnSelfHost posts one document: the request JSON and a single file part; the token as a bearer', async () => {
  const READ = { document: { id: 'pay1', type: 'payslip' }, fields: [{ docId: 'pay1', name: 'net', value: 1 }] };
  const f = mockFetch(() => json(200, READ));
  const out = await C.readOnSelfHost('http://localhost:8000/', { id: 'pay1', name: 'stub.pdf', bytes: new Uint8Array([37, 80, 68, 70]) },
    { fetch: f, consent: ['income'], token: 'tok' });
  assert.deepEqual(out, READ);
  const { url, init } = f.calls[0];
  assert.equal(url, 'http://localhost:8000/v1/documents/read');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(init.body.get('request')), { consent: ['income'], document: { id: 'pay1', name: 'stub.pdf' } });
  const parts = init.body.getAll('file');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].name, 'stub.pdf');
  assert.deepEqual([...new Uint8Array(await parts[0].arrayBuffer())], [37, 80, 68, 70]);
  const typed = mockFetch(() => json(200, { refused: { id: 'pp', code: 'no_consent', message: 'x' } }));
  const r = await C.readOnSelfHost('http://localhost:8000', { id: 'pp', name: 'p.jpg', type: 'passport', bytes: new Uint8Array([255]) },
    { fetch: typed, consent: [] });
  assert.equal(r.refused.id, 'pp');
  assert.deepEqual(JSON.parse(typed.calls[0].init.body.get('request')).document, { id: 'pp', name: 'p.jpg', type: 'passport' });
});

test('readOnSelfHost: consent and an id are required; an answer that is not a read document is an error', async () => {
  const f = mockFetch(() => json(200, EVIDENCE));
  await assert.rejects(C.readOnSelfHost('http://localhost:8000', { id: 'a', bytes: new Uint8Array([1]) }, { fetch: f }), { code: 'bad_input' });
  await assert.rejects(C.readOnSelfHost('http://localhost:8000', { bytes: new Uint8Array([1]) }, { fetch: f, consent: [] }), { code: 'bad_input' });
  await assert.rejects(C.readOnSelfHost('http://localhost:8000', { id: 'a', bytes: new Uint8Array([1]) }, { fetch: f, consent: [] }), { code: 'bad_response' });
  const down = mockFetch(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(C.readOnSelfHost('http://localhost:8000', { id: 'a', bytes: new Uint8Array([1]) }, { fetch: down, consent: [] }), { code: 'unreachable' });
  const no = mockFetch(() => json(401, { title: 'Missing or invalid access token' }, 'application/problem+json'));
  await assert.rejects(C.readOnSelfHost('http://localhost:8000', { id: 'a', bytes: new Uint8Array([1]) }, { fetch: no, consent: [] }), { code: 'unauthorized' });
});
