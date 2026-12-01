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
