// Issue #25: on phones the usage question and toasts must sit above the bottom tab bar and inside the screen.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const tabsAt = css.indexOf('.tabs{display:flex;position:fixed');            // the phone block that adds the tab bar
const phone = css.slice(css.lastIndexOf('@media(max-width:820px){', tabsAt));
const block = phone.slice(0, phone.indexOf('\n}'));
const rule = (src, sel) => (src.match(new RegExp('(?:^|\\n)\\s*' + sel.replace('.', '\\.') + '\\{([^}]*)\\}')) || [])[1] || '';

test('phone: usage question sits above the tab bar and safe area', () => {
  assert.match(rule(block, '.pulse'), /bottom:calc\(\d+px \+ 57px \+ env\(safe-area-inset-bottom\)\)|bottom:calc\(57px \+ \d+px \+ env\(safe-area-inset-bottom\)\)/);
});

test('phone: toast sits above the tab bar and is drawn over it', () => {
  const t = rule(block, '.toast');
  assert.match(t, /bottom:calc\(57px \+ \d+px \+ env\(safe-area-inset-bottom\)\)/);
  assert.ok(Number((t.match(/z-index:(\d+)/) || [])[1]) > 30);
});

test('usage question never wider than the screen', () => {
  const p = rule(css, '.pulse');
  assert.match(p, /max-width:min\(340px,\s*calc\(100vw - 36px\)\)/);
  assert.match(p, /box-sizing:border-box/);
});

// Downloading a PDF shows the "PDF downloaded" toast and opens the usage question at the same moment.
// On a phone both sit at the same spot above the tab bar, so the toast must be drawn over the question.
test('toast is drawn over the usage question (phone and desktop)', () => {
  const z = s => Number((s.match(/z-index:(\d+)/) || [])[1] || 0);
  const pulseZ = z(rule(css, '.pulse'));
  const phoneToastZ = z(rule(block, '.toast')) || z(rule(css, '.toast'));
  assert.ok(phoneToastZ > pulseZ, 'phone toast z-index ' + phoneToastZ + ' must exceed ' + pulseZ);
  assert.ok(z(rule(css, '.toast')) > pulseZ, 'desktop toast must also be drawn over the usage question');
});
