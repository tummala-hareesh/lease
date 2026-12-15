// Run: node --test tests/*.test.js
// B13: the dated decision per rule (tests/parity/rule-decisions.json) is what the browser stages do
// (= selfhost/tests/test_rule_decisions.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const D = require(path.join(__dirname, 'parity', 'rule-decisions.json'));
const PER = require('../js/pipeline/per-doc-signals.js');
const CROSS = require('../js/pipeline/cross-doc-signals.js');

test('every rule has a dated decision; the observe sets follow it', () => {
  const ids = [...PER.RULES, ...CROSS.RULES].map((r) => r.ruleId).sort();
  assert.deepEqual(ids, Object.keys(D.rules).sort());
  const observe = Object.keys(D.rules).filter((k) => D.rules[k].decision !== 'score').sort();
  assert.deepEqual([...PER.OBSERVE, ...CROSS.OBSERVE].sort(), observe);
  assert.deepEqual([PER.STAGE_VERSION, CROSS.STAGE_VERSION], ['0.3.0', '0.2.0']);
});
