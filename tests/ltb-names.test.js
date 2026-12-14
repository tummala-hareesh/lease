// Issue #23: LTB order search drops name suffixes (Jr, Sr, II, III, IV) and flags those matches for a closer look.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const rec = (t, extra) => Object.assign({ f: 'TNL-1', at: 'L1', ap: 'L1', d: '2026-01-01', t, ua: '1 Main St', u: '' }, extra || {});

test('applicant "John Smith Jr" is searched as John Smith, not surname "Jr"', () => {
  const a = loadApp();
  const r = a.searchLtb([rec('John Smith')], 'John Smith Jr', '');
  assert.equal(r.matches.length, 1);
});

test('order naming "John Smith Jr" matches applicant "John Smith"', () => {
  const a = loadApp();
  assert.equal(a.searchLtb([rec('John Smith Jr.')], 'John Smith', '').matches.length, 1);
});

test('a suffix difference is flagged as a possible relative', () => {
  const a = loadApp();
  const [m] = a.searchLtb([rec('John Smith Sr')], 'John Smith Jr', '').matches;
  assert.equal(m.suffixNote, 'Order says Sr, applicant Jr: could be a relative');
  const [same] = a.searchLtb([rec('John Smith Jr')], 'John Smith Jr', '').matches;
  assert.equal(same.suffixNote, '');
});

test('suffix flag shows in the match table', () => {
  const a = loadApp();
  const s = { id: 's1', applicant: { name: 'John Smith', address: '' }, checks: {}, ltbAuto: {
    ranAt: '2026-12-01T00:00:00Z', flagged: true, summary: 'x', total: 1,
    matches: [{ file: 'TNL-1', appType: 'L1', date: '2026-01-01', role: 'Tenant', address: '', addressMatch: false,
                kind: 'landlord', arrears: true, url: '', suffixNote: 'Order says Jr, applicant none: could be a relative' }] } };
  assert.match(a.ltbPanelHtml(s), /could be a relative/);
});

test('two-word names with no suffix still need both names', () => {
  const a = loadApp();
  assert.equal(a.searchLtb([rec('John Brown')], 'John Smith', '').matches.length, 0);
  assert.ok(a.searchLtb([], 'Smith Jr', '').error);
});

// Review fixes (B0): digits are stripped before matching, so "John Smith 2nd" was searched with surname "nd"
// (a false clear). Jnr/Snr are common spellings in Canada and the UK.
test('ordinal and Jnr/Snr spellings are suffixes too', () => {
  const a = loadApp();
  for (const n of ['John Smith 2nd', 'John Smith 3rd', 'John Smith 4th', 'John Smith Jnr', 'John Smith Snr.', 'John Smith, Jr.'])
    assert.equal(a.searchLtb([rec('John Smith')], n, '').matches.length, 1, n);
  const [m] = a.searchLtb([rec('John Smith Junior')], 'John Smith Jnr', '').matches;
  assert.equal(m.suffixNote, '', 'Jnr and Junior are the same suffix');
  const [m2] = a.searchLtb([rec('John Smith III')], 'John Smith 2nd', '').matches;
  assert.equal(m2.suffixNote, 'Order says III, applicant II: could be a relative');
});

// The suffix caveat was on screen only; the report and PDF a landlord keeps or shares said just "Name only".
function screeningWithSuffixMatch(a) {
  const s = a.blankScreening();
  s.applicant.name = 'John Smith';
  s.ltbAuto = { ranAt: '2026-12-01T00:00:00Z', flagged: true, summary: 'x', total: 1, status: 'concern',
    matches: [{ file: 'TNL-1', appType: 'L1', date: '2026-01-01', role: 'Tenant', address: '', addressMatch: false,
                kind: 'landlord', arrears: true, url: '', suffixNote: 'Order says Jr, applicant none: could be a relative' }] };
  a.__app.data.screenings = [s]; a.__app.ui.id = s.id;
  return s;
}

test('report shows the suffix caveat next to the match', () => {
  const a = loadApp();
  screeningWithSuffixMatch(a);
  const el = { innerHTML: '' };
  a.renderReport(el);
  assert.match(el.innerHTML, /Name only[^<]*could be a relative/);
});

test('PDF shows the suffix caveat next to the match', () => {
  const a = loadApp();
  const s = screeningWithSuffixMatch(a);
  const lines = [];
  const Fake = function () {
    return new Proxy({}, { get: (_, k) => k === 'text' ? (t) => { lines.push([].concat(t).join(' ')); }
      : k === 'splitTextToSize' ? (t) => [String(t)] : k === 'getTextWidth' ? () => 10
      : k === 'internal' ? { pageSize: { getWidth: () => 612, getHeight: () => 792 }, getNumberOfPages: () => 1 }
      : k === 'getNumberOfPages' ? () => 1 : () => {} });
  };
  a.buildPdf(a.reportModel(s), Fake);
  assert.ok(lines.some(l => /File TNL-1.*name only.*could be a relative/.test(l)), lines.filter(l => /TNL/.test(l)).join('\n'));
});
