// Run: node --test tests/*.test.js
// B11 must not break data saved before it. A screening read by the earlier document reader (s.docs with the legacy
// fields, file flags and paystub notes; no s.pipeline) loads from localStorage and renders on every screen. Its
// document check is the legacy one, labelled as the earlier check with how to re-check the files; its evidence file
// export stays the B9a format (version 1).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadApp } = require('./load-app.js');

const { preB11, T } = require('./pre-b11-snapshot.js');
const plain = (x) => JSON.parse(JSON.stringify(x));

function loaded() {
  const a = loadApp({ crypto: webcrypto });
  a.render = () => {}; a.toast = () => {};
  a.localStorage.setItem('lease:v2', JSON.stringify(preB11()));
  a.load();
  const s = a.__app.data.screenings[0];
  a.__app.ui = { view: 'edit', id: s.id, step: 4, dim: 'all' };
  return { a, s };
}
const el = () => ({ innerHTML: '' });

test('pre-B11 saved data loads unchanged: legacy documents kept, no pipeline record invented', () => {
  const { a, s } = loaded();
  assert.equal(a.__app.data.screenings.length, 1);
  assert.equal(s.docs.length, 3);
  assert.equal(s.pipeline, undefined);
});

test('every screen renders a pre-B11 screening without errors', () => {
  const { a, s } = loaded();
  const e = el(); a.renderEditor(e); assert.match(e.innerHTML, /Jordan Rivera/);
  assert.match(e.innerHTML, /stub-nov\.pdf/);
  a.__app.ui = { view: 'report', id: s.id }; const r = el(); a.renderReport(r); assert.match(r.innerHTML, /Evidence file/);
  assert.ok(a.applicantsPageHtml().includes('Jordan Rivera'));
  assert.match(a.unitPageHtml(a.__app.data.units[0]), /Applicants for this unit/);
  assert.ok(a.homePageHtml().length > 0);
});

test('its document check is the legacy one, labelled as the earlier check, with how to re-check', () => {
  const { a, s } = loaded();
  const r = a.riskOf(s);
  assert.equal(r.v2, undefined);
  assert.deepEqual(plain(r.signals.map((x) => x.id).sort()), ['file_edited', 'net_not_deposited', 'payslip_math']);
  const h = a.riskCardHtml(s);
  assert.match(h, /the numbers on the payslip do not add up/);
  assert.match(h, /earlier document check/);
  assert.match(h, /Add the files again/);
});

test('its evidence file export stays version 1 and the applicant copy still works', () => {
  const { a, s } = loaded();
  const ef = a.evidenceModelFor(s, T);
  assert.equal(ef.version, 1);
  assert.ok(!('documents' in ef) && !('assessment' in ef));
  assert.ok(ef.signals.some((x) => x.ruleId === 'payslip_math'));
  assert.ok(a.applicantCopyModel(ef, {}).items.length > 0);
});
