// Issue #15: privacy copy once, line icons instead of emoji, Notices options name their forms, unit page layout.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const EMOJI = /\p{Emoji_Presentation}/u; // colour emoji; text arrows like ↗ are fine

test('Notices step 1: no emoji, line icons hidden from screen readers', () => {
  const a = loadApp(); a.__app.ui.view = 'notices';
  const h = a.noticeWizardHtml();
  assert.doesNotMatch(h, EMOJI);
  assert.ok((h.match(/<svg[^>]*aria-hidden="true"/g) || []).length >= 4);
});

test('Notices step 1: each situation names the forms it leads to', () => {
  const a = loadApp(); const h = a.noticeWizardHtml();
  for (const c of ['N4', 'N5 · N7', 'N12 · N13', 'N8']) assert.match(h, new RegExp('class="code"[^>]*>' + c + '<'));
});

test('Notices: official links are folded into one disclosure row', () => {
  const a = loadApp();
  assert.match(a.noticeResourceLinksHtml(), /^\s*<details/);
});

test('privacy banner has no emoji', () => {
  assert.doesNotMatch(loadApp().privacyBannerHtml(), EMOJI);
});

test('empty Home shows one privacy line, not the full banner', () => {
  const a = loadApp(); a.__app.ui.view = 'home';
  const h = a.homePageHtml();
  assert.doesNotMatch(h, /never transmitted/);
  assert.match(h, /Stored in this browser only/);
});

function unitApp() {
  const a = loadApp(); a.render = () => {};
  Object.assign(a.__app.data, { properties: [], units: [], tenancies: [], ledger: [], notices: [] });
  let n = 0; const u = a.addRental(a.__app.data, { address: '12 Maple St, Hamilton ON', label: 'Upper', exempt: '' }, () => 'id' + (n++));
  return { a, u };
}

test('unit page: rent-increase guideline sits in the Unit details section at the end (redesign)', () => {
  const { a, u } = unitApp();
  assert.match(a.unitPageHtml(u), /<details class="unit-more"[^>]*><summary>Unit details and what you ask every applicant for<\/summary>[\s\S]*Rent-increase guideline/);
});

test('unit page: "Add the tenant" is hidden while its form is open', () => {
  const { a, u } = unitApp();
  assert.match(a.unitPageHtml(u), />Add the tenant</);
  a.__app.ui.unitForm = 'tenancy';
  const h = a.unitPageHtml(u);
  assert.doesNotMatch(h, /<button[^>]*>Add the tenant</);
});
