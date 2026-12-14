// No browser, no failure: where Chromium cannot be installed or started (offline, no system libraries), the smoke
// test is skipped with a message saying so. CI sets LEASE_E2E_REQUIRE_BROWSER=1, so there a missing browser fails.
'use strict';
const { chromium } = require('@playwright/test');

module.exports = async () => {
  try {
    const b = await chromium.launch();
    await b.close();
  } catch (e) {
    const why = String((e && e.message) || e).split('\n')[0];
    if (process.env.LEASE_E2E_REQUIRE_BROWSER) throw new Error('LEASE e2e: Chromium could not start: ' + why);
    process.env.LEASE_E2E_NO_BROWSER = why;
    console.warn('\nLEASE e2e: SKIPPED. Chromium could not start (' + why + ').\n'
      + 'Install it with: cd tests/e2e && npx playwright install --with-deps chromium\n');
  }
};
