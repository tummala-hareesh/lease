// B6d: the browser licence-back reader (js/pipeline/barcode.js) in Chromium, with zxing-wasm 3.1.9 (its jsDelivr URLs
// served from the pinned copy in tests/e2e/node_modules). Acceptance (BUILD-ORDER B6d, JS = Python): the browser reads
// the same payload from each fixture licence back as the self-host (zxing-cpp, committed in fixtures/**/barcode/),
// the tilted one only with the rotation sweep; a licence front has no barcode; D-DL-02 then fires on the tamper
// variant's back and passes on p01's. Run from the repo root: make e2e.
'use strict';
const { test, expect } = require('@playwright/test');
const { watchCsp } = require('./csp.js');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const MOD = path.join(__dirname, 'node_modules');
const ZX_BASE = 'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/';
const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);
test.setTimeout(180_000);

let errors;
test.beforeEach(async ({ page, baseURL }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await watchCsp(page, errors);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    if (url.startsWith(ZX_BASE)) {
      const file = path.join(MOD, 'zxing-wasm', 'dist', url.slice(ZX_BASE.length).split('?')[0]);
      if (fs.existsSync(file)) {
        return route.fulfill({ path: file, contentType: file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
          headers: { 'access-control-allow-origin': '*' } });
      }
    }
    return route.abort('blockedbyclient'); // nothing else leaves the device
  });
});
test.afterEach(() => expect(errors, 'no uncaught errors in the page').toEqual([]));

const docsOf = (base) => path.join(ROOT, 'fixtures', base);
const bytesOf = (base, id) => {
  const m = JSON.parse(fs.readFileSync(path.join(docsOf(base), 'manifest.json'), 'utf8'));
  return [...fs.readFileSync(path.resolve(docsOf(base), m.documents.find((d) => d.id === id).path))];
};
const committed = (id) => JSON.parse(fs.readFileSync(path.join(docsOf('personas/p01'), 'barcode', id + '.json'), 'utf8'));

test('the browser reads each p01 licence back like the self-host (zxing-cpp); a front has none', async ({ page }) => {
  await page.goto('/app');
  for (const id of ['drivers_licence-back', 'drivers_licence-back-photo-tilt', 'drivers_licence-photo-blur']) {
    const code = await page.evaluate(async ({ id, bytes }) => globalThis.LEASE_PIPELINE.barcode.read(new Uint8Array(bytes), id),
      { id, bytes: bytesOf('personas/p01', id) });
    if (id.includes('back')) {
      expect(code, id).not.toBeNull();
      expect(code.engine).toBe('barcode/zxing-wasm@3.1.9');
      expect(code.text, id).toBe(committed(id).text);
      if (id.endsWith('tilt')) expect(code.angle, 'the sweep read it').not.toBe(0);
    } else expect(code, id).toBeNull();
  }
});

test('D-DL-02 on the browser read: fires on dl_number_day_edit, passes on p04', async ({ page }) => {
  await page.goto('/app');
  for (const [base, want] of [['personas/p04', 'passed'], ['variants/p04--dl_number_day_edit', 'fired']]) {
    const status = await page.evaluate(async ({ front, back, consent }) => {
      const P = globalThis.LEASE_PIPELINE;
      const files = [{ id: 'drivers_licence', name: 'front.pdf', bytes: new Uint8Array(front.bytes), textlayer: front.layer },
        { id: 'drivers_licence-back', name: 'back.jpg', bytes: new Uint8Array(back), type: 'drivers_licence' }];
      const docs = [], fields = [];
      for (const f of files) {
        const r = await P.run.readDocument(f, { consent, ocrOf: async () => null,
          barcodeOf: (b, id) => P.barcode.read(b, id) });
        docs.push(r.document); fields.push(...r.fields);
      }
      const s = P.perDocSignals.run(docs, fields).find((x) => x.ruleId === 'D-DL-02' && x.evidence.some((e) => e.docId === 'drivers_licence-back'));
      return s && s.status;
    }, { front: { bytes: [...fs.readFileSync(path.join(docsOf(base), 'docs', 'drivers_licence.pdf'))],
      layer: JSON.parse(fs.readFileSync(path.join(docsOf(base), 'textlayer', 'drivers_licence.json'), 'utf8')) },
    back: bytesOf(base, 'drivers_licence-back'), consent: ALL });
    expect(status, base).toBe(want);
  }
});
