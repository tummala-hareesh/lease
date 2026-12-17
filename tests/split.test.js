// Guards the split of the app into plain <script src> files (no bundler, shared global scope).
// Classic scripts share one global scope, so the risks are: a file that doesn't parse, a name declared twice
// (a duplicate let/const kills every later script; a duplicate function silently replaces the earlier one),
// and a data-onclick/-onchange/-oninput handler (#21, js/actions.js) that calls a function no file defines (a dead button).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
const srcs = [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1]);
const files = srcs.map(s => ({ name: s, code: fs.readFileSync(path.join(ROOT, s), 'utf8') }));

// Top-level declarations: lines that start at column 0 (the app's own style for top-level code).
function topLevel(code) {
  const out = [];
  for (const m of code.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) out.push(['function', m[1]]);
  for (const m of code.matchAll(/^(?:let|const|var)\s+([^=;]+?)\s*=/gm)) {
    m[1].split(',').map(x => x.trim()).filter(x => /^[A-Za-z_$][\w$]*$/.test(x)).forEach(n => out.push(['binding', n]));
  }
  for (const m of code.matchAll(/^let\s+([A-Za-z_$][\w$]*)\s*=[^;]*;\s*let\s+([A-Za-z_$][\w$]*)/gm)) out.push(['binding', m[2]]);
  return out;
}

test('app.html loads the app from js/ files and has no inline app script left', () => {
  assert.ok(srcs.length >= 10, 'expected the app split into js/*.js files, found ' + srcs.length);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(inline.length, 0, 'inline <script> blocks remain');
  assert.equal(srcs[srcs.length - 1], 'js/main.js', 'main.js (which starts the app) must load last');
});

test('every js file parses on its own', () => {
  for (const f of files) assert.doesNotThrow(() => new vm.Script(f.code, { filename: f.name }), f.name);
});

test('all files together parse as one script (no duplicate let/const across files)', () => {
  assert.doesNotThrow(() => new vm.Script(files.map(f => f.code).join('\n;\n'), { filename: 'all.js' }));
});

test('no top-level name is declared in two files', () => {
  const seen = new Map(), dups = [];
  for (const f of files) for (const [, n] of topLevel(f.code)) {
    if (seen.has(n) && seen.get(n) !== f.name) dups.push(`${n}: ${seen.get(n)} and ${f.name}`);
    else seen.set(n, f.name);
  }
  assert.deepEqual(dups, []);
});

test('every data-on* event handler calls a function some file defines', () => {
  const defined = new Set(files.flatMap(f => topLevel(f.code).map(x => x[1])));
  ['render', 'toast', 'confirm', 'alert', 'event'].forEach(n => defined.add(n));
  const all = html + '\n' + files.map(f => f.code).join('\n');
  const called = new Set();
  for (const m of all.matchAll(/\bdata-on(?:click|change|input|drop|dragover)="([^"]*)"/g)) {
    // each statement in the handler; take the first identifier called as a function, ignoring property calls
    for (const m2 of m[1].matchAll(/(?:^|[;{(\s!])([A-Za-z_$][\w$]*)\s*\(/g)) called.add(m2[1]);
  }
  const ignore = new Set(['if', 'Math', 'String', 'Number', 'parseInt', 'parseFloat', 'encodeURIComponent', 'setTimeout', 'scrollTo', 'getElementById', 'stopPropagation', 'preventDefault', 'click', 'scrollIntoView', 'focus', 'remove', 'print', 'open']);
  const missing = [...called].filter(n => !defined.has(n) && !ignore.has(n));
  assert.deepEqual(missing, [], 'handlers call undefined functions');
});

test('pure modules load in Node through the export guard', () => {
  for (const [file, names] of [
    ['js/extract.js', ['classifyDoc', 'xPaystub', 'xBank', 'extractDoc']],
    ['js/notice-rules.js', ['n4TermDate', 'n12Compensation']],
    ['js/pulse-rules.js', ['pulsePayload']],
  ]) {
    const mod = require(path.join(ROOT, file));
    names.forEach(n => assert.equal(typeof mod[n], 'function', `${file} exports ${n}`));
  }
});
