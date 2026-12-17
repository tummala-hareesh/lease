// Issue #22: the Content Security Policy is enforced, and scripts may run only from files (no inline script, no
// inline handlers, no eval). The browser check that every route loads under it is tests/e2e/routes.spec.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
const headers = Object.fromEntries(vercel.headers.find(h => h.source === '/(.*)').headers.map(h => [h.key, h.value]));
const csp = headers['Content-Security-Policy'] || '';
const directive = name => (csp.split(';').map(s => s.trim()).find(s => s.startsWith(name + ' ')) || '').split(/\s+/).slice(1);

test('the policy is enforced, not report-only', () => {
  assert.ok(csp, 'Content-Security-Policy header');
  assert.equal(headers['Content-Security-Policy-Report-Only'], undefined);
});

test("script-src allows files only: no 'unsafe-inline', no 'unsafe-eval'", () => {
  const s = directive('script-src');
  assert.ok(s.includes("'self'"));
  assert.ok(!s.includes("'unsafe-inline'") && !s.includes("'unsafe-eval'"), s.join(' '));
  assert.ok(s.includes("'wasm-unsafe-eval'"), 'the OCR and barcode readers compile WebAssembly');
});

test('locks down the rest: objects, framing, base and form targets', () => {
  assert.deepEqual(directive('object-src'), ["'none'"]);
  assert.deepEqual(directive('frame-ancestors'), ["'none'"]);
  assert.deepEqual(directive('base-uri'), ["'self'"]);
  assert.deepEqual(directive('form-action'), ["'self'"]);
});

test('pdf.js may fetch its worker from the CDN it loads from', () => {
  assert.ok(directive('connect-src').includes('https://cdnjs.cloudflare.com'));
});

test('pdf.js is asked not to use eval', () => {
  for (const f of ['js/doc-authenticity.js', 'js/doc-reader.js', 'js/ui-pipeline.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    for (const m of src.matchAll(/getDocument\(\{([^}]*)\}/g)) assert.match(m[1], /isEvalSupported:false/, f);
  }
});
