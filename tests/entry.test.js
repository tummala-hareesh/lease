// The landing page is the entry to LEASE: / is the landing page (index.html), the app is /app (app.html),
// and old app links (/#/..., Rent Roll's #rr=...) are forwarded to /app with their hash.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('/ is the landing page and /app is the app', () => {
  assert.match(read('index.html'), /handles the rest\./);
  assert.doesNotMatch(read('index.html'), /js\/main\.js/);
  assert.match(read('app.html'), /<script src="js\/main\.js"><\/script>/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'landing', 'index.html')), 'no second copy of the landing page');
});

function forwardFor(hash, search = '') {
  let to = null;
  const location = { hash, search, replace: (u) => { to = u; } };
  vm.runInNewContext(read('landing/forward.js'), { location });
  return to;
}

test('old app links and Rent Roll hand-offs are forwarded to /app with their hash', () => {
  assert.equal(forwardFor('#/applicants'), '/app#/applicants');
  assert.equal(forwardFor('#/applicants/scr1/step/4'), '/app#/applicants/scr1/step/4');
  assert.equal(forwardFor('#rr=abc123'), '/app#rr=abc123');
  assert.equal(forwardFor('#/home', '?x=1'), '/app?x=1#/home');
});

test('the landing page itself is not forwarded (no hash, or one of its own sections)', () => {
  assert.equal(forwardFor(''), null);
  assert.equal(forwardFor('#journey'), null);
  assert.equal(forwardFor('#signing'), null);
});

test('vercel.json sends the old /landing address to /', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.ok((v.redirects || []).some(r => r.source === '/landing' && r.destination === '/'), JSON.stringify(v.redirects));
});

test('the app and the guides link back to the landing page and into /app, never to /#', () => {
  const app = read('app.html');
  assert.match(app, /<a class="tap-link" href="\/">About LEASE<\/a>/);
  for (const f of fs.readdirSync(path.join(ROOT, 'guides')).filter(f => f.endsWith('.html'))) {
    const g = read('guides/' + f);
    assert.doesNotMatch(g, /href="\/#/, f);
    assert.match(g, /<header><a href="\/">LEASE/, f + ': the wordmark goes to the landing page');
    assert.match(g, /href="\/app#\//, f + ': still links into the app');
  }
});
