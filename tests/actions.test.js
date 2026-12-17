// Issue #21: no inline event handlers. Views write data-onclick / data-onchange / data-oninput / data-ondrop /
// data-ondragover attributes holding a tiny call language (js/actions.js parses it, never eval), and one delegated
// listener per event runs them. This lets the Content Security Policy drop 'unsafe-inline' for scripts (#22).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp } = require('./load-app');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
const srcs = [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1]);
const code = srcs.map(s => fs.readFileSync(path.join(ROOT, s), 'utf8')).join('\n');
const pages = ['app.html', 'index.html', ...fs.readdirSync(path.join(ROOT, 'guides')).filter(f => f.endsWith('.html')).map(f => 'guides/' + f)];
const INLINE = /\son[a-z]+\s*=\s*["']/i;

test('no inline event handler attribute in any page or in the HTML the views write', () => {
  for (const p of pages) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, p), 'utf8'), INLINE, p);
  for (const s of srcs) {
    const src = fs.readFileSync(path.join(ROOT, s), 'utf8');
    const hit = src.split('\n').findIndex(l => /\son(click|change|input|submit|drop|dragover|dragleave|keydown|keyup|blur|focus|load|error)="/.test(l));
    assert.equal(hit, -1, `${s}:${hit + 1} has an inline handler`);
  }
});

test('parseAction reads calls, ui assignments, literals, this.value / this.checked / this.files, event and return false', () => {
  const a = loadApp();
  const p = a.parseAction("ui.unitForm='ledger:2026-01';render()");
  assert.deepEqual(JSON.parse(JSON.stringify(p)), [
    { kind: 'set', path: ['ui', 'unitForm'], value: { lit: 'ledger:2026-01' } },
    { kind: 'call', path: ['render'], args: [] }]);
  const q = a.parseAction(`go('settings',{ownerTab:'edit',n:-2.5,x:null,y:true});correctPipelineField('d1','net',"a \\"b\\"",this.value);return false`);
  assert.equal(q.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(q[0].args[1])), { obj: { ownerTab: { lit: 'edit' }, n: { lit: -2.5 }, x: { lit: null }, y: { lit: true } } });
  assert.deepEqual(JSON.parse(JSON.stringify(q[1].args[2])), { lit: 'a "b"' });
  assert.deepEqual(JSON.parse(JSON.stringify(q[1].args[3])), { ref: 'this.value' });
  assert.equal(q[2].kind, 'return');
});

test('parseAction refuses anything that is not the call language', () => {
  const a = loadApp();
  for (const bad of ['alert(1)+1', 'x=1', 'document.body.innerHTML="x"', 'fetch("//e")', "render('a' 'b')", 'render(', 'ui.view=this', '(()=>1)()', 'ui.__proto__.x=1', 'ui.constructor=1'])
    assert.throws(() => a.parseAction(bad), /action/i, bad);
});

test('runAction calls only functions on the list, sets only ui fields, and passes this.value', () => {
  const a = loadApp();
  const seen = [];
  a.render = () => seen.push('render');
  a.setOwner = (k, v) => seen.push([k, v]);
  const el = { value: 'Ana', checked: true, files: ['f'] };
  const ev = { prevented: false, preventDefault() { this.prevented = true; } };
  a.runAction("ui.view='rentals';setOwner('name',this.value);render();return false", el, ev);
  assert.equal(a.__app.ui.view, 'rentals');
  assert.deepEqual(seen, [['name', 'Ana'], 'render']);
  assert.equal(ev.prevented, true);
  a.secretThing = () => { throw new Error('must not run'); };
  assert.throws(() => a.runAction('secretThing()', el, ev), /not an action/i);
});

test('every function a handler calls is on the action list and defined', () => {
  const a = loadApp(); a.__TEST__ = true;
  require('node:vm').runInContext(fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8'), a); // render, toggleNewMenu
  const called = new Set();
  for (const m of (html + '\n' + code).matchAll(/data-on(?:click|change|input|drop|dragover)="([^"]*)"/g)) {
    const src = m[1].replace(/\$\{[^}]*\}/g, '0').replace(/&quot;/g, '"');
    if (/^0$/.test(src)) continue; // a handler built in JS (checked where it is built)
    for (const st of a.parseAction(src)) if (st.kind === 'call' && st.path.length === 1) called.add(st.path[0]);
  }
  assert.ok(called.size > 60, 'found ' + called.size);
  const list = new Set(require('node:vm').runInContext('[...ACTION_CALLS]', a));
  const missing = [...called].filter(n => !list.has(n));
  assert.deepEqual(missing, [], 'not on the action list');
  const undef = [...list].filter(n => typeof a[n] !== 'function');
  assert.deepEqual(undef, [], 'on the list but not defined');
});

test('the delegated listener is installed for each handled event', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8'), /installActions\(\)/);
  const a = loadApp();
  const on = [];
  a.document.addEventListener = (t) => on.push(t);
  a.installActions();
  for (const t of ['click', 'change', 'input', 'drop', 'dragover']) assert.ok(on.includes(t), t);
});
