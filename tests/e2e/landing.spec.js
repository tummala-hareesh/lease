// Landing page (/landing) in Chromium: loads under an enforced CSP with no violations, fits a phone and a desktop
// without sideways scrolling, and its in-page and app links lead somewhere. Run from the repo root: make e2e.
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const CSP = "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
  "img-src 'self' data:; script-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

async function open(page, baseURL, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === baseURL + '/landing/' || url === baseURL + '/landing/index.html')
      return route.fulfill({ body: fs.readFileSync(path.join(ROOT, 'landing', 'index.html')),
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP } });
    if (url.startsWith(baseURL)) return route.continue();
    return route.abort('blockedbyclient'); // web fonts: the page falls back to system fonts
  });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.violatedDirective + ' ' + e.blockedURI));
  });
  await page.goto('/landing/');
  await expect(page.locator('h1')).toContainText('handles the rest.');
}

for (const width of [390, 1440]) {
  test(`landing at ${width}px: no CSP violations and no sideways scrolling`, async ({ page, baseURL }) => {
    await open(page, baseURL, width);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const css = await page.evaluate(() => getComputedStyle(document.querySelector('mark')).backgroundColor);
    expect(css, 'the stylesheet applied (LEASE is highlighted)').toBe('rgb(180, 71, 44)');
  });
}

test('landing: buttons are at least 44px tall and section links scroll to their section', async ({ page, baseURL }) => {
  await open(page, baseURL, 1440);
  for (const b of await page.locator('a.btn').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.click('nav a[href="#signing"]');
  await expect(page.locator('#signing')).toBeInViewport();
});

test('landing: "Start a screening" opens the app', async ({ page, baseURL }) => {
  await open(page, baseURL, 1440);
  await page.click('text=Start a screening, free');
  await expect(page).toHaveURL(/\/#\/applicants$/);
});
