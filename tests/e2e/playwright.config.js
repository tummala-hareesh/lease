// LEASE browser smoke test (B11). Run from the repo root: make e2e. Not part of `node --test tests/*.test.js`.
'use strict';
const { defineConfig, devices } = require('@playwright/test');

const PORT = Number(process.env.LEASE_E2E_PORT || 4173);

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.js',
  globalSetup: require.resolve('./global-setup.js'),
  timeout: 180_000,
  expect: { timeout: 60_000 },
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: { command: `node server.js ${PORT}`, cwd: __dirname, url: `http://127.0.0.1:${PORT}/index.html`, reuseExistingServer: !process.env.CI },
});
