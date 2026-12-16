// ADR-007 7e: CI runs node tests, Python tests (make bench), the schema freshness check and a self-host Docker
// smoke test on every push and pull request. GitHub Actions cannot run locally, so this guards the workflow text.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', '.github', 'workflows', 'ci.yml');

test('CI workflow exists and triggers on push and pull_request', () => {
  assert.ok(fs.existsSync(file), '.github/workflows/ci.yml is missing');
  const y = fs.readFileSync(file, 'utf8');
  assert.match(y, /^on:/m);
  assert.match(y, /push:/); assert.match(y, /pull_request:/);
});

test('CI runs every check the build order requires', () => {
  const y = fs.readFileSync(file, 'utf8');
  assert.match(y, /node --test tests\/\*\.test\.js/, 'node tests');
  assert.match(y, /make bench/, 'Python tests');
  assert.match(y, /export_schema\.py --check/, 'schema freshness');
  assert.match(y, /make selfhost\b/, 'Docker smoke start');
  assert.match(y, /\/health/, 'health check');
  assert.match(y, /make selfhost-down/, 'Docker smoke stop');
});

test('CI posts one persona to the self-host end to end and compares it with its golden (B12)', () => {
  const y = fs.readFileSync(file, 'utf8');
  const mk = fs.readFileSync(path.join(__dirname, '..', 'Makefile'), 'utf8');
  const smoke = y.slice(y.indexOf('selfhost-smoke:'));
  assert.match(smoke, /make selfhost-smoke\b/, 'the Docker smoke job runs make selfhost-smoke');
  assert.ok(smoke.indexOf('make selfhost-smoke') < smoke.indexOf('make selfhost-down'), 'before the server stops');
  assert.match(mk, /^selfhost-smoke:/m, 'Makefile target');
  assert.match(mk, /scripts\/smoke_evidence\.py/, 'the target runs the stdlib smoke script');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'selfhost', 'scripts', 'smoke_evidence.py')));
});

test('CI never needs secrets or real documents', () => {
  const y = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(y, /secrets\./);
  assert.doesNotMatch(y, /private-corpus/);
});
