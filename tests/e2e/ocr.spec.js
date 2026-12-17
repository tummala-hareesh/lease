// B6b: the browser photo reader (js/pipeline/ocr.js) in Chromium, with the real models (served by the site, as in
// production) and onnxruntime-web 1.31.1 (its CDN URLs served from the pinned copy in tests/e2e/node_modules).
// Acceptance (BUILD-ORDER B6b): the browser reads the fixture photos like the self-host's RapidOCR, within a tolerance:
// the words agree with the committed OCR layer (fixtures/**/ocr/, made by RapidOCR), and the Fields the browser reads
// from each photo agree with the golden evidence file's (Python) Fields. Byte equality is not the goal (research 08:
// detector resize and float rounding differ). Then a landlord adds a licence photo and its card shows what was read.
// Run from the repo root: make e2e.
'use strict';
const { test, expect } = require('@playwright/test');
const { watchCsp } = require('./csp.js');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const MOD = path.join(__dirname, 'node_modules');
const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const P01 = path.join(ROOT, 'fixtures', 'personas', 'p01');
const PHOTOS = ['passport-photo-tilt', 'passport-photo-blur', 'drivers_licence-photo-tilt', 'drivers_licence-photo-blur'];
const GOLDEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'parity', 'evidence', 'p01.json'), 'utf8'));
const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);
test.setTimeout(300_000);

let errors;
test.beforeEach(async ({ page, baseURL }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await watchCsp(page, errors);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    if (url.startsWith(ORT_BASE)) {
      const file = path.join(MOD, 'onnxruntime-web', 'dist', url.slice(ORT_BASE.length).split('?')[0]);
      if (fs.existsSync(file)) {
        return route.fulfill({ path: file, contentType: file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
          headers: { 'access-control-allow-origin': '*' } });
      }
    }
    const pdf = { 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': 'pdfjs-dist/build/pdf.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': 'pdfjs-dist/build/pdf.worker.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js' }[url];
    if (pdf) return route.fulfill({ path: path.join(MOD, pdf), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    return route.abort('blockedbyclient'); // tesseract, fonts, anything else: nothing leaves the device
  });
});
test.afterEach(() => expect(errors, 'no uncaught errors in the page').toEqual([]));

const bytesOf = (id) => [...fs.readFileSync(path.join(P01, 'docs', id + '.jpg'))];
const layerOf = (id) => JSON.parse(fs.readFileSync(path.join(P01, 'ocr', id + '.json'), 'utf8'));

test('the browser reads each p01 photo like the self-host (RapidOCR), within a tolerance', async ({ page }) => {
  await page.goto('/app');
  for (const id of PHOTOS) {
    const out = await page.evaluate(async ({ id, bytes, consent, type }) => {
      const P = globalThis.LEASE_PIPELINE;
      const u8 = new Uint8Array(bytes);
      const layer = await P.ocr.read(u8, id);
      const r = await P.run.readDocument({ id, name: id + '.jpg', bytes: u8, type }, { consent, ocrOf: async () => layer });
      return { layer, fields: r.fields };
    }, { id, bytes: bytesOf(id), consent: ALL, type: id.startsWith('passport') ? 'passport' : 'drivers_licence' });
    expect(out.layer, id).not.toBeNull();
    expect(out.layer.extractor).toMatch(/^ocr\/ppocr-web@/);
    // words: Jaccard with RapidOCR's (spike 08: 0.90 identical lines on average)
    const a = new Set(out.layer.pages[0].words.map((w) => w.text));
    const b = new Set(layerOf(id).pages[0].words.map((w) => w.text));
    const inter = [...a].filter((x) => b.has(x)).length;
    expect(inter / new Set([...a, ...b]).size, id + ' words').toBeGreaterThanOrEqual(0.8);
    // fields: the same (name, value) as the golden's Python fields for this photo, MRZ aside (B6c)
    const py = GOLDEN.fields.filter((f) => f.docId === id && f.value != null && !f.name.startsWith('mrz'));
    const js = new Map(out.fields.filter((f) => f.value != null).map((f) => [f.name, f.value]));
    const same = py.filter((f) => JSON.stringify(js.get(f.name)) === JSON.stringify(f.value)).length;
    expect(py.length, id + ' python read something').toBeGreaterThan(0);
    expect(same / py.length, `${id} fields ${same}/${py.length}`).toBeGreaterThanOrEqual(0.8);
    expect(out.fields.every((f) => f.extractor.startsWith(out.layer.extractor + '+'))).toBe(true);
  }
});

test('a landlord adds a licence photo: the card shows what the photo reader read', async ({ page }) => {
  await page.goto('/app#/rentals');
  await page.getByRole('button', { name: '+ Add a rental' }).click();
  await page.locator('#nr-addr').fill('45 Demo Ave, Toronto ON');
  await page.getByRole('button', { name: 'Add rental', exact: true }).click();
  await page.locator('#pol-min').fill('650');
  await page.getByRole('button', { name: 'Lock policy (version 1)' }).click();
  await page.getByRole('button', { name: 'Screen an applicant' }).click();
  const name = page.locator('.field', { hasText: 'Full name' }).locator('input');
  await name.fill('Émilie Josée Bélanger');
  await name.press('Tab');
  const boxes = page.locator('#consent-panel input[type=checkbox][id^="cp-"]');
  for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check();
  await page.getByRole('button', { name: 'Record consent received for the ticked purposes' }).click();
  await page.locator('ol.steps button', { hasText: 'Documents' }).click();
  await page.locator('.doclist li', { hasText: 'Photo ID' }).locator('input[type=file]')
    .setInputFiles(path.join(P01, 'docs', 'drivers_licence-photo-tilt.jpg'));
  await expect(page.locator('#docBusy')).toHaveText('', { timeout: 240_000 });
  await expect(page.getByText(/read by OCR-P5/).first()).toBeVisible(); // one OCR pass, the v2 reader's
  const card = page.getByText(/^Current rules: read as Driver's licence/).first();
  await expect(card).toBeVisible();
  await card.click(); // open the values the current rules read
  await expect(page.getByRole('textbox', { name: /^Licence number/ })).toHaveValue('B7571-17839-10523');
  await expect(page.getByRole('textbox', { name: /^Date of birth/ })).toHaveValue('1991-06-23');
  await expect(page.getByRole('textbox', { name: /^Address/ })).toHaveValue(/ON K1V 0Z9$/);
});
