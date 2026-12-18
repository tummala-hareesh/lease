// #31: a landlord and a tenant sign the Standard Lease on one device, under the production CSP. The landlord draws,
// the tenant types their name; the signed PDF downloads, carries the signing record, and is found again on the
// tenancy (unit page), from this browser's storage.
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { watchCsp } = require('./csp.js');

const MOD = path.join(__dirname, 'node_modules');
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const LOCAL = { [CDN + 'jspdf/2.5.1/jspdf.umd.min.js']: 'jspdf/dist/jspdf.umd.min.js', [CDN + 'pdf.js/3.11.174/pdf.min.js']: 'pdfjs-dist/build/pdf.min.js', [CDN + 'pdf.js/3.11.174/pdf.worker.min.js']: 'pdfjs-dist/build/pdf.worker.min.js' };

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

let errors;
test.beforeEach(async ({ page, baseURL }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await watchCsp(page, errors);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    if (LOCAL[url]) return route.fulfill({ path: path.join(MOD, LOCAL[url]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    return route.abort('blockedbyclient');
  });
});
test.afterEach(() => expect(errors, 'no errors or CSP violations').toEqual([]));

test('landlord draws, tenant types, the signed lease is kept with the tenancy', async ({ page }) => {
  await page.goto('/app#/settings/edit');
  await page.locator('#own-name').fill('Pat Landlord');
  await page.locator('#own-addr').fill('1 Main St, Toronto ON');
  await page.goto('/app#/applicants');
  await page.locator('main [data-onclick="sampleScreening()"]').first().click();
  await expect(page).toHaveURL(/#\/applicants\/[A-Za-z0-9_-]+/);
  const id = page.url().split('#/applicants/')[1].split('/')[0];
  await page.goto('/app#/applicants/' + id + '/lease');

  await page.getByRole('button', { name: 'Sign on this device' }).click();
  await expect(page.locator('#esign')).toContainText('Not signed yet');

  // Without consent: refused, nothing recorded.
  await page.getByRole('button', { name: 'Sign as landlord' }).click();
  await expect(page.locator('#esign')).toContainText('Not signed yet');

  await page.locator('#es-consent-landlord').check();
  const pad = await page.locator('#es-pad-landlord').boundingBox();
  await page.mouse.move(pad.x + 20, pad.y + pad.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(pad.x + 20 + i * 20, pad.y + pad.height / 2 + (i % 2 ? 12 : -12));
  await page.mouse.up();
  await page.getByRole('button', { name: 'Sign as landlord' }).click();
  await expect(page.locator('#esign')).toContainText('1 of 2 signed');

  const tenant = await page.locator('#esign .es-party:not(.done) .t').innerText();
  const name = tenant.split(' · ')[1];
  await page.locator('#es-consent-tenant').check();
  await page.locator('#es-typed-tenant').fill(name);
  await page.getByRole('button', { name: 'Sign as tenant' }).click();
  await expect(page.locator('#esign')).toContainText('Signed by everyone');

  const both = async (act) => { const got = [], on = (d) => got.push(d); page.on('download', on); await act(); await expect.poll(() => got.length, { timeout: 30000 }).toBe(2); page.off('download', on); return got.sort((x, y) => x.suggestedFilename().length - y.suggestedFilename().length); };
  const [dl, record] = await both(() => page.getByRole('button', { name: /Finish: save and download/ }).click());
  expect(dl.suggestedFilename()).toMatch(/^no-start-date-45-Demo-Ave.*\.pdf$/);   // the sample has no start date
  expect(record.suggestedFilename()).toMatch(/-attachment\.pdf$/);
  const pdf = fs.readFileSync(await record.path()).toString('latin1');
  expect(pdf).toContain('Electronic signing record');
  expect(pdf).toContain('typed their name');
  expect(pdf).toContain('drew a signature');
  expect(pdf).toMatch(/\/Subtype \/Image/);
  await expect(page.locator('#esign')).toContainText('Signed lease');

  // Found again on the tenancy, from this browser's storage.
  await page.goto('/app#/rentals');
  await page.locator('main a[href^="#/rentals/"]').first().click();
  await expect(page.locator('main')).toContainText('Signed lease');
  const [again] = await both(() => page.getByRole('button', { name: 'Download signed lease' }).click());
  expect(fs.readFileSync(await again.path()).equals(fs.readFileSync(await dl.path()))).toBe(true);
});
