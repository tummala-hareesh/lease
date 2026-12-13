// Loads the browser app (every js/ file index.html lists, except main.js which starts it) into one Node vm
// context with a minimal DOM stub, so tests can call the page-rendering functions and check their HTML.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function stubEl() {
  return { style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, removeAttribute() {},
    appendChild() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], focus() {}, innerHTML: '' };
}

// opts.crypto: give the page WebCrypto (Node's webcrypto) for tests of hashing (audit log, document sha256).
function loadApp(opts) {
  const o = opts || {};
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1]).filter(s => s !== 'js/main.js');
  const store = {};
  const ctx = {
    console, setTimeout, clearTimeout, Date, Math, JSON, Intl, URL, Promise,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: stubEl,
      addEventListener() {}, body: stubEl(), documentElement: stubEl(), title: '' },
    location: { hash: '', pathname: '/', href: 'http://localhost/' },
    history: { replaceState() {}, pushState() {} },
    navigator: { userAgent: 'node' },
    addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.reject(new Error('no network in tests')),
  };
  if (o.crypto) { ctx.crypto = o.crypto; ctx.isSecureContext = true; ctx.TextEncoder = TextEncoder; ctx.TextDecoder = TextDecoder; }
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  // Classic scripts share one global scope: run them as one script so top-level let/const are visible to each other.
  const code = srcs.map(s => fs.readFileSync(path.join(ROOT, s), 'utf8')).join('\n;\n');
  vm.runInContext(code + '\n;globalThis.__app={get data(){return data},set data(v){data=v},get ui(){return ui},set ui(v){ui=v}};', ctx, { filename: 'app.js' });
  return ctx;
}

module.exports = { loadApp };
