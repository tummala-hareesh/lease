// Landing page, the entry to LEASE at / (index.html): honest copy, real links, and ready for an enforced CSP
// (no inline style or script; one external script forwards old app links to /app).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule } = require('./load-extractors');
const R = loadModule('router');
const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'landing');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('landing: title, description, viewport, language and a not-legal-advice line', () => {
  assert.match(html, /<html lang="en-CA">/);
  assert.match(html, /<title>[^<]{10,}<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]{50,}"/);
  assert.match(html, /<meta name="viewport"/);
  assert.match(text, /not legal advice/i);
});

test('landing: headline highlights LEASE', () => {
  assert.match(html, /<h1[^>]*>Collect the documents\.(<br>)?\s*<mark>LEASE<\/mark> handles the rest\.<\/h1>/);
});

test('landing: no inline style or script (works under an enforced CSP); only the forwarding script', () => {
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /\son[a-z]+="/);
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(m => m[0]);
  assert.deepEqual(scripts, ['<script src="/landing/forward.js"></script>'.replace('</script>', '')]);
  assert.doesNotMatch(html, /<script src="\/landing\/forward\.js"><\/script>[\s\S]*<script/);
});

test('landing: its stylesheet and script use absolute paths, so they load at any URL depth, and exist', () => {
  const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]).filter(h => !h.startsWith('http'));
  assert.deepEqual(css, ['/landing/_style.css']);
  for (const f of ['_style.css', 'forward.js']) assert.ok(fs.existsSync(path.join(dir, f)), f);
});

test('landing: every link into the app goes to /app and is a real route', () => {
  assert.doesNotMatch(html, /href="\/#/, 'the app lives at /app now');
  const links = [...html.matchAll(/href="\/app(#\/[^"]*)"/g)].map(m => m[1]);
  assert.ok(links.length >= 3);
  for (const h of links) assert.ok(!R.parseRoute(h).unknown, h);
});

test('landing: every guide link points at a guide that exists', () => {
  const guides = [...html.matchAll(/href="\/guides\/([^"]+)"/g)].map(m => m[1]);
  assert.equal(guides.length, 2);
  for (const g of guides) assert.ok(fs.existsSync(path.join(ROOT, 'guides', g + '.html')), g);
});

test('landing: every in-page link has a target', () => {
  for (const [, id] of html.matchAll(/href="#([a-z-]+)"/g)) assert.match(html, new RegExp(`id="${id}"`), id);
});

test('landing: none of the words LEASE avoids', () => {
  for (const w of [/fraud score/i, /risk score/i, /\bapprove/i, /\breject/i, /recommended action/i, /verified income/i,
    /\bfake\b/i, /guarantee/i, /criteria/i, /rent-to-income/i])
    assert.doesNotMatch(text, w, String(w));
});

test('landing: e-signing is shown as working on this device (#31), with no "planned" label left', () => {
  const card = text.match(/Signatures (.{0,40})/);
  assert.ok(card && /E-sign on this device/.test(card[1]), 'the lease card shows on-device signing');
  assert.match(text, /Sign and keep track\. Everyone signs on your phone or laptop/);
  assert.doesNotMatch(text, /planned/i);
  assert.doesNotMatch(text, /open-source e-signature tool/i, 'no outside signing service is used');
});

test('landing: the house picture has a text alternative', () => {
  assert.match(html, /<svg[^>]*role="img"[^>]*aria-label="[^"]{10,}"/);
});

// Webinar sign-up: the button opens the Tally form (Tally counts and keeps sign-ups, then hands over to Calendly
// for a 30-minute slot). LEASE itself stores nothing: a plain link, no form, no script.
const TALLY = /href="(https:\/\/tally\.so\/r\/[A-Za-z0-9]+)"/g;

test('landing: "I\'d like to learn more about LEASE" opens the Tally sign-up form', () => {
  const buttons = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>I'd like to learn more about LEASE/g)].map(m => m[1]);
  assert.equal(buttons.length, 1, 'one sign-up button, in the webinar pane');
  assert.match(buttons[0], /^https:\/\/tally\.so\/r\/[A-Za-z0-9]+$/);
  for (const [a] of html.matchAll(/<a [^>]*href="https:\/\/tally\.so[^>]*>/g)) assert.match(a, /rel="noopener"/);
});

test('landing: the webinar band says what it is and where sign-up happens', () => {
  assert.match(html, /<section id="webinar"/);
  assert.match(text, /free 30-minute webinar/i);
  assert.match(text, /Tally/); assert.match(text, /Calendly/);
  assert.doesNotMatch(html, /<form\b/i, 'LEASE collects nothing itself');
});

test('landing: no link is repeated in the page body (the header nav is chrome, outside <main>)', () => {
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const seen = new Map();
  for (const [, h] of main.matchAll(/href="([^"]+)"/g)) seen.set(h, (seen.get(h) || 0) + 1);
  const dupes = [...seen].filter(([, n]) => n > 1).map(([h]) => h);
  assert.deepEqual(dupes, []);
});

test('landing: webinar and "Free for every Ontario landlord." sit side by side, each with one button', () => {
  const sec = html.match(/<section id="webinar"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(sec, 'webinar section');
  const panes = [...sec[1].matchAll(/<div class="pane pane-(dark|light)">/g)];
  assert.equal(panes.length, 2);
  assert.match(sec[1], /Free for every Ontario landlord\./);
  assert.match(sec[1], /<a [^>]*href="\/app#\/home"[^>]*>Explore LEASE yourself/);
  assert.equal([...sec[1].matchAll(/<a /g)].length, 2);
  assert.doesNotMatch(html, /class="closing/, 'the old closing row is merged in');
  assert.doesNotMatch(html, /Open LEASE/, 'Explore, not Open');
});
