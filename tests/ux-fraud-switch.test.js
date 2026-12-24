// Local fraud check: an ON | OFF switch on the Documents step and in Settings (js/ui-selfhost.js). Off by default; ON
// without an address uses this computer and tests the connection. The app-wide setting applies to every applicant.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function setup(health) {
  const a = loadApp(); a.render = () => {}; a.renderList = () => {};
  a.testSelfHost = async () => { a.__app.ui.selfHostTest = health; };
  return a;
}

test('off by default, and it says where files are read', () => {
  const h = setup().fraudCheckSwitchHtml();
  assert.match(h, /aria-pressed="false" data-onclick="setFraudCheck\(true\)">On</);
  assert.match(h, /aria-pressed="true" data-onclick="setFraudCheck\(false\)">Off</);
  assert.match(h, /in this browser/);
});

test('on: this computer by default, connection tested, the photo reader named', async () => {
  const a = setup({ state: 'ok', ruleset: 'ON-2026.12', engine: 'ocria-nano@1.5.2' });
  await a.setFraudCheck(true);
  assert.equal(a.selfHostTarget().url, 'http://localhost:8000');
  assert.match(a.fraudCheckSwitchHtml(), /Connected · photos read by ocria-nano@1\.5\.2/);
  await a.setFraudCheck(false);
  assert.equal(a.selfHostTarget(), null);
});

test('on but unreachable: says so, and that files are still read in this browser', async () => {
  const a = setup({ state: 'error', message: 'Could not reach http://localhost:8000.' });
  await a.setFraudCheck(true);
  assert.match(a.fraudCheckSwitchHtml(), /Not connected.*Until then, files are read in this browser/s);
});

test('an address the landlord typed is kept', async () => {
  const a = setup(null); a.setSelfHost('url', 'https://lease.example.ca');
  await a.setFraudCheck(true);
  assert.equal(a.selfHostTarget().url, 'https://lease.example.ca');
});
