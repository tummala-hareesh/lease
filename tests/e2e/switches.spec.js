// The ON | OFF local fraud check and the Verified | Issue Found switches, clicked in the real app under the real CSP. The service is
// a stub answering GET /health (the server itself: selfhost/tests); everything else outside is blocked.
'use strict';
const { test, expect } = require('@playwright/test');
const { watchCsp } = require('./csp.js');

test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

let errors, up;
test.beforeEach(async ({ page, baseURL }) => {
  errors = []; up = true;
  page.on('pageerror', (e) => errors.push(e.message));
  await watchCsp(page, errors);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    if (url === 'http://localhost:8000/health' && up) return route.fulfill({ json: { status: 'ok', rulesetVersion: 'ON-2026.12', stageVersions: {}, ocrEngine: 'ocria-nano@1.5.2' }, headers: { 'access-control-allow-origin': '*' } });
    return route.abort('blockedbyclient');
  });
  await page.goto('/app');
  await page.evaluate(() => { newScreening(); ui.step = 2; render(); });
});
test.afterEach(() => expect(errors, 'no uncaught errors or CSP violations').toEqual([]));

test('local fraud check: off, on and connected, then on with the service down', async ({ page }) => {
  const sw = page.getByRole('group', { name: 'Local fraud check' });
  await expect(sw.getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true');
  await sw.getByRole('button', { name: 'On' }).click();
  await expect(page.locator('.fraud-sw')).toContainText('Connected · photos read by ocria-nano@1.5.2');
  if (process.env.LEASE_SHOTS) await page.screenshot({ path: process.env.LEASE_SHOTS + '/docs.png' });
  await sw.getByRole('button', { name: 'Off' }).click();
  await expect(page.locator('.fraud-sw')).toContainText('checked in this browser');
  up = false;
  await sw.getByRole('button', { name: 'On' }).click();
  await expect(page.locator('.fraud-sw')).toContainText('Not connected.');
});

test('Verified | Issue Found switches and Apply to all; the screen fits a phone', async ({ page }) => {
  await page.evaluate(() => { cur().criteria.lockedAt = nowISO(); ui.step = 3; render(); }); // checks wait for locked criteria
  const sw = (n) => page.getByRole('group', { name: n, exact: true });
  await sw('Employment').getByRole('button', { name: 'Verified', exact: true }).click();
  await expect(sw('Employment').getByRole('button', { name: 'Verified', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(sw('Credit report').getByRole('button', { name: 'Verified', exact: true })).toBeDisabled();
  await sw('Apply to all checks').getByRole('button', { name: 'Issue Found', exact: true }).click();
  await page.locator('#fail-all').fill('Documents withdrawn');
  await page.getByRole('button', { name: 'Mark all Issue Found' }).click();
  await expect(sw('Identity').getByRole('button', { name: 'Issue Found', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await sw('Apply to all checks').getByRole('button', { name: 'Verified', exact: true }).click();
  await expect(sw('Identity').getByRole('button', { name: 'Verified', exact: true })).toHaveAttribute('aria-pressed', 'true');
  if (process.env.LEASE_SHOTS) await page.screenshot({ path: process.env.LEASE_SHOTS + '/checks.png', fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  if (process.env.LEASE_SHOTS) await page.screenshot({ path: process.env.LEASE_SHOTS + '/phone.png', fullPage: true });
});
