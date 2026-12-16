// Required documents count in the evidence status (decision 2026-12-13, follows ADR-005 5d).
// A screening that snapshots a unit policy has s.requiredDocs; each required type is one evidence item, complete
// when a document of that type has been read. Screenings without requiredDocs (older or not linked to a unit)
// keep today's count. Never a verdict: a missing document is only listed as missing.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function app() { const a = loadApp(); a.render = () => {}; a.toast = () => {}; a.scrollTo = () => {}; return a; }
function scr(extra) {
  return Object.assign({
    id: 's1', applicant: { name: 'Test Person' }, rental: {}, criteria: { minCredit: 650, refRequired: true, lockedAt: '2026-12-01T10:00:00.000Z' },
    consents: {}, checks: {}, credit: { score: '' }, income: { monthly: '' }, docs: []
  }, extra || {});
}

test('without requiredDocs the evidence count is unchanged (older and unlinked screenings)', () => {
  const a = app();
  const base = a.evaluate(scr());
  const withEmpty = a.evaluate(scr({ docs: [{ id: 'd1', type: 'id', f: {} }] }));
  assert.equal(withEmpty.total, base.total);
  assert.ok(!base.missing.some(m => /^Document:/.test(m)));
});

test('each required document type adds one evidence item, listed as missing until read', () => {
  const a = app();
  const base = a.evaluate(scr());
  const e = a.evaluate(scr({ requiredDocs: ['id', 'paystub', 'bank'] }));
  assert.equal(e.total, base.total + 3);
  assert.equal(e.complete, base.complete);
  assert.equal(JSON.stringify(e.missing.filter(m => /^Document:/.test(m))), JSON.stringify(['Document: Photo ID', 'Document: Paystub', 'Document: Bank statement']));
});

test('a read document of a required type completes its item; extra or unrecognized documents do not', () => {
  const a = app();
  const docs = [{ id: 'd1', type: 'paystub', f: {} }, { id: 'd2', type: 'paystub', f: {} }, { id: 'd3', type: 'other', f: {} }, { id: 'd4', type: 'noa', f: {} }];
  const none = a.evaluate(scr({ requiredDocs: ['id', 'paystub'] }));
  const e = a.evaluate(scr({ requiredDocs: ['id', 'paystub'], docs }));
  assert.equal(e.total, none.total);
  assert.equal(e.complete, none.complete + 1, 'two paystubs still count once');
  assert.equal(JSON.stringify(e.missing.filter(m => /^Document:/.test(m))), JSON.stringify(['Document: Photo ID']));
});

test('evidence text and list chip reflect required documents; still no verdict words', () => {
  const a = app();
  const e = a.evaluate(scr({ requiredDocs: ['id'] }));
  const long = a.evidenceText(e), short = a.evidenceText(e, true);
  assert.match(long, new RegExp('Evidence: ' + e.complete + ' of ' + e.total + ' complete'));
  assert.match(short, new RegExp('^' + e.complete + ' of ' + e.total));
  assert.doesNotMatch(long + short, /approve|reject|declin|pass|fail|met\b/i);
  assert.equal(a.needsReview(scr({ requiredDocs: ['id'] })), true, 'a missing required document needs attention');
});
