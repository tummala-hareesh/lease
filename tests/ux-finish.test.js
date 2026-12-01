// Issues #14 and #15, the parts left after the Nov 30 design review: every tap target 44px, no warning emoji.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
const src = f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
const all = files.map(f => [f, src(f)]);
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
// Each tag may contain template expressions with ">" in them, so match ${…} as a unit.
const tags = (s, name) => s.match(new RegExp('<' + name + '\\b(?:\\$\\{[^}]*\\}|[^>])*>', 'g')) || [];

test('no emoji in the app scripts or page, including the warning sign (#15)', () => {
  for (const [f, s] of all.concat([['index.html', html]])) assert.doesNotMatch(s, /\p{Emoji_Presentation}|️|⚠/u, f);
});

test('every upload label uses the 44px file-btn class (#14)', () => {
  let n = 0;
  for (const [f, s] of all) for (const m of s.matchAll(/(<label\b(?:\$\{[^}]*\}|[^>])*>)(?:\$\{[^}]*\}|[^<])*<input type="file"/g)) {
    n++; assert.match(m[1], /class="[^"]*\bfile-btn\b/, f + ': ' + m[1].slice(0, 90));
  }
  assert.ok(n >= 5, 'expected to find the upload labels, found ' + n);
});

test('every label wrapping a checkbox or radio is a 44px row (#14)', () => {
  let n = 0;
  for (const [f, s] of all) for (const m of s.matchAll(/(<label\b(?:\$\{[^}]*\}|[^>])*>)<input type="(?:checkbox|radio)"/g)) {
    n++; assert.match(m[1], /class="[^"]*\b(consent|check-row)\b/, f + ': ' + m[1].slice(0, 90));
  }
  assert.ok(n >= 5, 'found ' + n);
});

test('standalone links are 44px tall (#14)', () => {
  for (const t of tags(src('notices.js'), 'a').filter(t => /e-file/.test(t) && /style=/.test(t)))
    assert.match(t, /class="tap-link"/, t);
  assert.match(src('ui-editor.js'), /<a class="tap-link" href="#\/applicants">/);
  assert.match(src('ui-rentals.js'), /<a class="tap-link" href="#\/rentals">/);
  assert.match(src('doc-reader.js'), /<a class="tap-link" href="#" onclick="resetDocField/);
  for (const t of tags(html, 'a').filter(t => /\/guides\//.test(t))) assert.match(t, /class="tap-link"/, t);
});

test('CSS gives those controls a 44px minimum (#14)', () => {
  for (const sel of ['.file-btn', '.check-row', '.tap-link', 'summary:not(.panel-sum)']) {
    const i = html.indexOf(sel + '{'); assert.ok(i > -1, sel + ' missing');
    assert.match(html.slice(i, html.indexOf('}', i)), /min-height:44px/, sel);
  }
});

test('no text below 12px in page or scripts (#14)', () => {
  for (const [f, s] of all.concat([['index.html', html]]))
    for (const m of s.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(+m[1] >= 12, f + ': ' + m[0]);
});
