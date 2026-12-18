// LEASE browser smoke test (B11): the real app in Chromium, served as static files, the CDN scripts it loads (pdf.js,
// its worker, jsPDF) served from the pinned copies in tests/e2e/node_modules, every other outside request blocked
// (nothing leaves the device). A landlord adds a rental, locks its policy, starts a screening, records consent and
// uploads the synthetic persona p01's PDFs; the browser reads them with pdf.js and the v2 pipeline (js/pipeline) and the
// Result step shows the evidence file: completeness and the document check. The tamper variant (an incremental PDF
// update to the employment letter) shows D-PDF-01 in observe mode. Data saved before B11 still loads and renders.
// Run from the repo root: make e2e.
'use strict';
const { test, expect } = require('@playwright/test');
const { watchCsp } = require('./csp.js');
const fs = require('node:fs');
const path = require('node:path');
const { preB11 } = require('../pre-b11-snapshot.js');

const ROOT = path.resolve(__dirname, '..', '..');
const MOD = path.join(__dirname, 'node_modules');
const LOCAL = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': path.join(MOD, 'pdfjs-dist/build/pdf.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': path.join(MOD, 'pdfjs-dist/build/pdf.worker.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js': path.join(MOD, 'jspdf/dist/jspdf.umd.min.js'),
};
const P01 = path.join(ROOT, 'fixtures', 'personas', 'p01', 'docs');
const TAMPER = path.join(ROOT, 'fixtures', 'variants', 'p01--pdf_incremental_amount_edit', 'docs');
const pdfs = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.pdf')).sort().map((f) => path.join(dir, f));

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

let errors;
test.beforeEach(async ({ page, baseURL }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await watchCsp(page, errors);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    const file = LOCAL[url];
    if (file) return route.fulfill({ path: file, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    return route.abort('blockedbyclient'); // fonts and anything else: the app works without them
  });
});
test.afterEach(() => expect(errors, 'no uncaught errors in the page').toEqual([]));

// Rentals ─▶ add a rental ─▶ lock its policy ─▶ screen an applicant ─▶ name + consent for every purpose.
async function startScreening(page) {
  await page.goto('/app#/rentals');
  await page.getByRole('button', { name: '+ Add a rental' }).click();
  await page.locator('#nr-addr').fill('45 Demo Ave, Toronto ON');
  await page.locator('#nr-label').fill('Unit 2');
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
  await expect(page.locator('#consent-panel')).not.toContainText('Not recorded');
}

async function upload(page, files) {
  await page.locator('ol.steps button', { hasText: 'Documents' }).click();
  // The redesign: one drop zone takes every file and sorts them by type.
  await page.locator('.dropzone input[type=file]').setInputFiles(files);
  await expect(page.getByText(new RegExp('^' + files.length + '/\\d+ documents$'))).toBeVisible();
  await expect(page.locator('#docBusy')).toHaveText('');
  await openRead(page);
}

// What was read from each file is folded under the document slots.
async function openRead(page) {
  const d = page.locator('details.doc-read');
  if (!(await d.evaluate((el) => el.open))) await d.locator(':scope > summary').click();
}

async function result(page) {
  await page.locator('ol.steps button', { hasText: 'Decision' }).click();
  return page.locator('#risk-card');
}

test('p01: the browser reads the PDFs with the current rules; the Result step shows the evidence file', async ({ page }) => {
  await startScreening(page);
  const files = pdfs(P01);
  await upload(page, files);
  // Each tab lists its document cards, each with what the current rules read (the v2 Document and its Fields).
  const tabs = { 'Photo ID': ['Passport', "Driver's licence"], Paystubs: ['Payslip', 'Payslip'], 'Bank stmt': ['Bank statement', 'Bank statement', 'Bank statement'],
    'Emp. letter': ['Employment letter'], Credit: ['Credit report'], T4: ['T4 slip'] }; // B14: + T4, credit report
  let n = 0;
  for (const [tab, read] of Object.entries(tabs)) {
    await page.getByRole('tab', { name: new RegExp('^' + tab.replace('.', '\\.')) }).click();
    const cards = page.getByText(/^Current rules: read as /);
    await expect(cards).toHaveCount(read.length);
    for (const t of new Set(read)) await expect(page.getByText('Current rules: read as ' + t).first()).toBeVisible();
    n += read.length;
  }
  expect(n).toBe(files.length);
  const card = await result(page);
  await expect(card).toContainText('Things to verify in the documents');
  await expect(card).toContainText('Review attention: low');
  await expect(card).toContainText(/\d+ rules ran, the same for every applicant: 0 fired/);
  await expect(card).not.toContainText('PDF was edited after it was created');
  const ev = page.locator('#evidence');
  await expect(ev).toContainText(/Evidence: \d+ of \d+ complete/);
  await expect(ev).toContainText('Previous lease'); // p01 has none: still to collect
  // B14: the T4 and credit report cards carry the v2 reader's values (js/pipeline/extract.js), not js/extract.js's
  const cards = await page.evaluate(() => cur().docs.filter((d) => ['t4', 'credit'].includes(d.type))
    .map((d) => [d.type, d.fieldsFrom, d.f]));
  expect(cards).toEqual([
    ['credit', 'pipeline', { bureau: 'Equifax', score: 742, reportDate: '2026-04-10', collections: 0, latePayments: 1,
      inquiries: 2, publicRecords: 0, bankruptcy: false }],
    ['t4', 'pipeline', { year: 2025, employer: 'Bellwood Analytics Inc.', employee: 'Émilie Josée Bélanger', employment: 62400,
      tax: 9184.32 }]]);
  expect(await page.evaluate(() => cur().credit.score)).toBe('742');
});

test('tamper: an employment letter edited after it was created shows D-PDF-01, in observe mode', async ({ page }) => {
  await startScreening(page);
  const letter = pdfs(TAMPER);
  const files = pdfs(P01).filter((f) => !letter.some((x) => path.basename(x) === path.basename(f))).concat(letter);
  await upload(page, files);
  const card = await result(page);
  await expect(card).toContainText('PDF was edited after it was created');
  await expect(card).toContainText('employment_letter.pdf');
  await expect(card).toContainText('observe mode');
  await expect(card).toContainText('Review attention: low');
  await expect(page.locator('#evidence')).toContainText(/\d+ points? to verify in the documents/);
});

test('data saved before B11 loads: the earlier document check, labelled, with how to re-check', async ({ page }) => {
  // Seeded before the app's first load, once (a reload keeps what the app saved since).
  await page.addInitScript((snap) => {
    if (!sessionStorage.getItem('lease-e2e-seeded')) { localStorage.setItem('lease:v2', snap); sessionStorage.setItem('lease-e2e-seeded', '1'); }
  }, JSON.stringify(preB11()));
  await page.goto('/app#/applicants/scr1/step/4');
  const card = page.locator('#risk-card');
  await expect(card).toContainText('the numbers on the payslip do not add up');
  await expect(card).toContainText('From the earlier document check');
  await expect(card).toContainText('Add the files again');
  await expect(page.locator('#evidence')).toContainText(/Evidence: \d+ of \d+ complete/);
  await page.locator('ol.steps button', { hasText: 'Documents' }).click();
  await openRead(page);
  await expect(page.getByText('stub-nov.pdf').first()).toBeVisible();
  await page.goto('/app#/applicants');
  await expect(page.getByText('Jordan Rivera').first()).toBeVisible();
});
