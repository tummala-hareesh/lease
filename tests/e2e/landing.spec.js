// Landing page, the entry to LEASE at /, in Chromium: loads under an enforced CSP with no violations, fits a phone
// and a desktop without sideways scrolling, its links lead somewhere, and old app links are forwarded to /app. Run from the repo root: make e2e.
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const CSP = "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
  "img-src 'self' data:; script-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

async function open(page, baseURL, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).pathname === '/')
      return route.fulfill({ body: fs.readFileSync(path.join(ROOT, 'index.html')),
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP } });
    if (url.startsWith(baseURL)) return route.continue();
    return route.abort('blockedbyclient'); // web fonts: the page falls back to system fonts
  });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.violatedDirective + ' ' + e.blockedURI));
  });
  await page.goto('/');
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
  await expect(page).toHaveURL(/\/app#\/applicants$/);
  await expect(page.locator('#main')).toBeVisible();
});

test('an old app link (/#/applicants) opens the app at /app on the same screen', async ({ page }) => {
  await page.goto('/#/applicants');
  await expect(page).toHaveURL(/\/app#\/applicants$/);
  await expect(page.locator('#main')).toBeVisible();
});

test('the app links back to the landing page', async ({ page }) => {
  await page.goto('/app#/home');
  await page.click('footer >> text=About LEASE');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('h1')).toContainText('handles the rest.');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('mark')).backgroundColor)).toBe('rgb(180, 71, 44)');
});

// The closing pair: each pane's button is centred in its pane, and on a desktop both buttons sit on one line.
for (const width of [390, 1440]) {
  test(`landing at ${width}px: the webinar and Try it now buttons are centred${width > 900 ? ' and level' : ''}`, async ({ page, baseURL }) => {
    await open(page, baseURL, width);
    const boxes = await page.evaluate(() => [...document.querySelectorAll('#webinar .pane')].map((pane) => {
      const p = pane.getBoundingClientRect(), b = pane.querySelector('a.btn').getBoundingClientRect();
      return { paneMid: p.left + p.width / 2, btnMid: b.left + b.width / 2, top: b.top };
    }));
    expect(boxes).toHaveLength(2);
    for (const b of boxes) expect(Math.abs(b.btnMid - b.paneMid)).toBeLessThanOrEqual(1);
    if (width > 900) expect(Math.abs(boxes[0].top - boxes[1].top)).toBeLessThanOrEqual(1);
  });
}
