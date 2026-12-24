// Every route, every button (#21, #22). Views use data-onclick / data-onchange handlers run by js/actions.js, and the
// server sends the same headers as vercel.json, including the Content Security Policy. On each route this opens the
// page fresh, then clicks each visible button and link with a handler, one at a time (reopening the page between
// clicks). It fails on an uncaught error, a handler that is not an action, or any CSP violation.
// Skipped on purpose: buttons that delete, download, print, open mail, copy to the clipboard or import files (they work
// through browser dialogs a headless run can't answer, and other specs cover the downloads).
'use strict';
const { test, expect } = require('@playwright/test');
const { watchCsp } = require('./csp.js');
const path = require('node:path');

const MOD = path.join(__dirname, 'node_modules');
const LOCAL = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': path.join(MOD, 'pdfjs-dist/build/pdf.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': path.join(MOD, 'pdfjs-dist/build/pdf.worker.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js': path.join(MOD, 'jspdf/dist/jspdf.umd.min.js'),
};
const SKIP = /delete|remove|download|print|export|import|copy|mail|withdraw|reset|undo|send to|rent ?roll|backup|test connection|check again|look up|run (the )?check|search/i;

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

let problems;
test.beforeEach(async ({ page, baseURL }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push('error: ' + e.message));
  page.on('console', (m) => { if (/Not an action/i.test(m.text())) problems.push('console: ' + m.text()); });
  await watchCsp(page, problems);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    const file = LOCAL[url];
    if (file) return route.fulfill({ path: file, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    return route.abort('blockedbyclient');
  });
});
test.afterEach(() => expect(problems, 'no errors, dead handlers or CSP violations').toEqual([]));

async function open(page, url) {
  await page.goto('about:blank');
  await page.goto(url);
  await page.waitForLoadState('domcontentloaded');
}

async function clickEach(page, url) {
  await open(page, url);
  const n = await page.locator('main [data-onclick]:visible').count();
  let clicked = 0;
  for (let i = 0; i < n; i++) {
    await open(page, url);
    const el = page.locator('main [data-onclick]:visible').nth(i);
    if (!(await el.count())) continue;
    const label = ((await el.innerText().catch(() => '')) + ' ' + ((await el.getAttribute('data-onclick')) || '')).trim();
    if (SKIP.test(label) || (await el.isDisabled().catch(() => false))) continue;
    await el.click({ timeout: 5000 });
    clicked++;
    await page.waitForTimeout(30);
  }
  return clicked;
}

// One test per route, each with its own time limit: every button is clicked on a freshly loaded page.
// UNIT and ID stand for the rental and the sample applicant (every step filled in) that each test creates.
const ROUTES = ['/home', '/applicants', '/rentals', 'UNIT', '/applicants/ID', '/applicants/ID/step/1', '/applicants/ID/step/2',
  '/applicants/ID/step/3', '/applicants/ID/step/4', '/applicants/ID/report', '/applicants/ID/lease', '/notices', '/notices/n4',
  '/notices/n12', '/settings/edit', '/settings/saved', '/settings/backup'];
for (const route of ROUTES) {
  test(`${route} opens and its buttons run`, async ({ page }) => {
    await open(page, '/app#/rentals');
    await page.getByRole('button', { name: '+ Add a rental' }).click();
    await page.locator('#nr-addr').fill('45 Demo Ave, Toronto ON');
    await page.locator('#nr-label').fill('Unit 2');
    await page.getByRole('button', { name: 'Add rental', exact: true }).click();
    await expect(page).toHaveURL(/#\/rentals\/[A-Za-z0-9_-]+$/);
    const unit = page.url().split('#')[1];
    await open(page, '/app#/applicants');
    await page.locator('main [data-onclick="sampleScreening()"]').first().click();
    await expect(page).toHaveURL(/#\/applicants\/[A-Za-z0-9_-]+/);
    const id = page.url().split('#/applicants/')[1].split('/')[0];
    expect(await clickEach(page, '/app#' + route.replace('UNIT', unit).replace('/ID', '/' + id)), 'buttons clicked').toBeGreaterThan(0);
  });
}

test('the landing page and guides load with no CSP violation', async ({ page }) => {
  for (const u of ['/', '/guides/n4-7-day-rule', '/guides/spot-fake-documents']) await open(page, u);
});

test('PDFs (jsPDF) download under the policy: the evidence file and the Standard Lease', async ({ page }) => {
  await open(page, '/app#/applicants');
  await page.locator('main [data-onclick="sampleScreening()"]').first().click();
  await expect(page).toHaveURL(/#\/applicants\/[A-Za-z0-9_-]+/);
  const id = page.url().split('#/applicants/')[1].split('/')[0];
  const get = async (url, sel) => {
    await open(page, '/app#' + url);
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.locator(sel).first().click()]);
    expect(d && d.suggestedFilename(), url).toMatch(/\.pdf$/);
  };
  await get(`/applicants/${id}/report`, 'main [data-onclick="downloadPdf()"]');
  await get(`/applicants/${id}/lease`, 'main [data-onclick="downloadLeasePdf()"]');
});
