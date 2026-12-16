// Static guide pages: dated, sourced, and their links into the app point at real routes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule } = require('./load-extractors');
const R = loadModule('router');
const dir = path.join(__dirname, '..', 'guides');
const pages = fs.readdirSync(dir).filter(f => f.endsWith('.html'));

test('two guides exist', () => assert.deepEqual(pages.sort(), ['n4-7-day-rule.html', 'spot-fake-documents.html']));

for (const p of pages) {
  const html = fs.readFileSync(path.join(dir, p), 'utf8');
  test(p + ': has title, description, last-checked date, sources and a not-legal-advice line', () => {
    assert.match(html, /<title>[^<]{10,}<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}"/);
    assert.match(html, /Last checked [A-Z][a-z]+ \d{1,2}, 20\d\d/);
    assert.match(html, /<h2>Sources<\/h2>/);
    assert.match(html, /not legal advice/i);
    assert.match(html, /<meta name="viewport"/);
  });
  test(p + ': every link into the app is a real route', () => {
    const links = [...html.matchAll(/href="\/app(#\/[^"]*)"/g)].map(m => m[1]);
    assert.ok(links.length >= 1);
    for (const h of links) assert.ok(!R.parseRoute(h).unknown, h);
  });
}

test('N4 guide states the Bill 60 dates the app uses', () => {
  const html = fs.readFileSync(path.join(dir, 'n4-7-day-rule.html'), 'utf8');
  const { BILL60_DATE } = loadModule('notice-rules');
  assert.equal(BILL60_DATE, '2026-09-21'); assert.match(html, /September 21, 2026/);
  assert.match(html, /fifth day after mailing/);
});
