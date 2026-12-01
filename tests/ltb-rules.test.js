// Issue #18: notice screens reflect the LTB's Sept 21, 2026 changes and the Nov 30, 2026 form cutover.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function notice(formKey, extra) {
  const a = loadApp();
  Object.assign(a.__app.ui, { view: 'notices', noticeForm: formKey, noticeData: null });
  a.initNoticeData();
  Object.assign(a.__app.ui.noticeData, { noticeDate: '2026-12-01' }, extra || {});
  return a;
}

test('every notice warns that old form versions are refused from Nov 30, 2026', () => {
  for (const k of ['n4', 'n5', 'n7', 'n8-late', 'n12', 'n13']) {
    const h = notice(k).noticeCutoverHtml();
    assert.match(h, /Nov(\.|ember)? 30, 2026/, k);
    assert.match(h, /saved copy/i, k);
    assert.match(h, /checked/i, k);
  }
});

test('N8 late payment uses the LTB definition, not "generally 3 or more"', () => {
  const h = notice('n8-late').noticeFormBodyHtml('n8-late');
  assert.doesNotMatch(h, /generally 3 or more/);
  assert.match(h, /more than 7 days/);
  assert.match(h, /3 times within 6 months/);
});

test('N8 late payment from a unit: counts late payments from the rent ledger', () => {
  const a = notice('n8-late');
  const app = a.__app;
  app.data.tenancies = [{ id: 't1', unitId: 'u1', start: '2026-01-01', rentDueDay: 1, rentHistory: [{ from: '2026-01-01', amount: 2000 }], tenants: [{ name: 'A' }] }];
  app.data.ledger = [
    { id: 'l1', tenancyId: 't1', period: '2026-01', paid: 2000, paidOn: '2026-01-12' },
    { id: 'l2', tenancyId: 't1', period: '2026-02', paid: 2000, paidOn: '2026-02-15' },
    { id: 'l3', tenancyId: 't1', period: '2026-03', paid: 2000, paidOn: '2026-03-20' },
  ];
  app.ui.noticeTenancyId = 't1';
  const h = a.noticeFormBodyHtml('n8-late');
  assert.match(h, /3 late payments/);
  assert.match(h, /meets the LTB test/i);
});

test('N4 explains the half-the-arrears rule for tenants raising issues at an L1 hearing', () => {
  const h = notice('n4').noticeFormBodyHtml('n4');
  assert.match(h, /half of the rent arrears/);
});

test('N12 summary says the 120-day exemption is not for a purchaser', () => {
  const a = loadApp();
  Object.assign(a.__app.ui, { view: 'notices', noticeForm: null, noticeQ1: 'need-back', noticeQ2: 'family' });
  assert.match(a.noticeWizardHtml(), /not for a purchaser/i);
});

test('draft PDF next steps tell the user to download the form fresh', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'notices.js'), 'utf8');
  assert.match(src, /Download a fresh copy of the official/);
});
