// Hash routes ⇄ screen state. Every screen has an address so Back, Forward and refresh work.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('./load-extractors');

const R = loadModule('router');

test('parses every route', () => {
  const cases = {
    '': { name: 'home' }, '#': { name: 'home' }, '#/': { name: 'home' }, '#/home': { name: 'home' },
    '#/rentals': { name: 'rentals' }, '#/rentals/u1': { name: 'unit', id: 'u1' },
    '#/applicants': { name: 'applicants' },
    '#/applicants/s1': { name: 'screening', id: 's1' },
    '#/applicants/s1/step/3': { name: 'screening', id: 's1', step: 3 },
    '#/applicants/s1/report': { name: 'report', id: 's1' },
    '#/applicants/s1/lease': { name: 'lease', id: 's1' },
    '#/notices': { name: 'notices' }, '#/notices/n4': { name: 'notices', form: 'n4' }, '#/notices/n8-late': { name: 'notices', form: 'n8-late' },
    '#/settings': { name: 'settings', tab: 'edit' }, '#/settings/backup': { name: 'settings', tab: 'backup' },
  };
  for (const [h, want] of Object.entries(cases)) assert.deepEqual(R.parseRoute(h), want, h);
});

test('bad or unknown routes fall back to home, marked unknown', () => {
  for (const h of ['#/nope', '#/applicants/s1/step/9', '#/applicants/s1/step/x', '#/settings/hack', '#/applicants/s1/zzz', '#/notices/<b>']) {
    assert.deepEqual(R.parseRoute(h), { name: 'home', unknown: true }, h);
  }
});

test('the Rent Roll link (#rr=…) is not treated as a route', () => {
  assert.deepEqual(R.parseRoute('#rr=abc'), { name: 'home', external: true });
});

test('format is the inverse of parse', () => {
  for (const h of ['#/home', '#/rentals', '#/rentals/u1', '#/applicants', '#/applicants/s1', '#/applicants/s1/step/2',
    '#/applicants/s1/report', '#/applicants/s1/lease', '#/notices', '#/notices/n12', '#/settings/edit', '#/settings/saved', '#/settings/backup']) {
    assert.equal(R.formatRoute(R.parseRoute(h)), h, h);
  }
});

test('screen state → route', () => {
  assert.deepEqual(R.routeFromUi({ view: 'home' }), { name: 'home' });
  assert.deepEqual(R.routeFromUi({ view: 'edit', id: 's1', step: 2 }), { name: 'screening', id: 's1', step: 2 });
  assert.deepEqual(R.routeFromUi({ view: 'edit', id: 's1' }), { name: 'screening', id: 's1' });
  assert.deepEqual(R.routeFromUi({ view: 'report', id: 's1' }), { name: 'report', id: 's1' });
  assert.deepEqual(R.routeFromUi({ view: 'agreement', id: 's1' }), { name: 'lease', id: 's1' });
  assert.deepEqual(R.routeFromUi({ view: 'notices', noticeForm: 'n4' }), { name: 'notices', form: 'n4' });
  assert.deepEqual(R.routeFromUi({ view: 'notices', noticeForm: null }), { name: 'notices' });
  assert.deepEqual(R.routeFromUi({ view: 'settings', ownerTab: 'backup' }), { name: 'settings', tab: 'backup' });
  assert.deepEqual(R.routeFromUi({ view: 'settings' }), { name: 'settings', tab: 'edit' });
  assert.deepEqual(R.routeFromUi({ view: 'rentals', unitId: 'u1' }), { name: 'unit', id: 'u1' });
  assert.deepEqual(R.routeFromUi({ view: 'applicants' }), { name: 'applicants' });
  assert.deepEqual(R.routeFromUi({ view: 'edit', id: null }), { name: 'home' });
});

test('route → screen state patch, checking that ids still exist', () => {
  const has = { screening: id => id === 's1', unit: id => id === 'u1', notice: f => ['n4', 'n12'].includes(f) };
  assert.deepEqual(R.uiFromRoute({ name: 'screening', id: 's1', step: 3 }, has), { view: 'edit', id: 's1', step: 3 });
  assert.deepEqual(R.uiFromRoute({ name: 'screening', id: 's1' }, has), { view: 'edit', id: 's1', step: undefined });
  assert.deepEqual(R.uiFromRoute({ name: 'report', id: 's1' }, has), { view: 'report', id: 's1' });
  assert.deepEqual(R.uiFromRoute({ name: 'lease', id: 's1' }, has), { view: 'agreement', id: 's1' });
  assert.deepEqual(R.uiFromRoute({ name: 'notices', form: 'n4' }, has), { view: 'notices', noticeForm: 'n4' });
  assert.deepEqual(R.uiFromRoute({ name: 'notices' }, has), { view: 'notices', noticeForm: null });
  assert.deepEqual(R.uiFromRoute({ name: 'settings', tab: 'saved' }, has), { view: 'settings', ownerTab: 'saved' });
  assert.deepEqual(R.uiFromRoute({ name: 'unit', id: 'u1' }, has), { view: 'rentals', unitId: 'u1' });
  assert.deepEqual(R.uiFromRoute({ name: 'rentals' }, has), { view: 'rentals', unitId: null });
  assert.deepEqual(R.uiFromRoute({ name: 'home' }, has), { view: 'home' });
});

test('a link to something deleted goes home and says so', () => {
  const has = { screening: () => false, unit: () => false, notice: () => false };
  assert.deepEqual(R.uiFromRoute({ name: 'screening', id: 'gone' }, has), { view: 'home', missing: 'screening' });
  assert.deepEqual(R.uiFromRoute({ name: 'report', id: 'gone' }, has), { view: 'home', missing: 'screening' });
  assert.deepEqual(R.uiFromRoute({ name: 'unit', id: 'gone' }, has), { view: 'rentals', unitId: null, missing: 'rental' });
  assert.deepEqual(R.uiFromRoute({ name: 'notices', form: 'n99' }, has), { view: 'notices', noticeForm: null });
});

test('which main tab is active for each screen', () => {
  assert.equal(R.navSection({ view: 'home' }), 'home');
  for (const v of ['edit', 'report', 'agreement', 'applicants']) assert.equal(R.navSection({ view: v }), 'applicants', v);
  assert.equal(R.navSection({ view: 'notices' }), 'notices');
  assert.equal(R.navSection({ view: 'rentals' }), 'rentals');
  assert.equal(R.navSection({ view: 'settings' }), 'settings');
});

test('page titles', () => {
  assert.equal(R.pageTitle({ view: 'home' }), 'Home · LEASE');
  assert.equal(R.pageTitle({ view: 'settings' }), 'Settings · LEASE');
  assert.equal(R.pageTitle({ view: 'edit' }, 'Jane Doe'), 'Jane Doe · Applicants · LEASE');
  assert.equal(R.pageTitle({ view: 'edit' }, ''), 'Screening · Applicants · LEASE');
});
