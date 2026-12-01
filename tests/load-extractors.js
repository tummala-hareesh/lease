// Loads the pure document-reading functions so they can be tested in Node without a browser.
// They live in js/extract.js, which exports them through a guard that does nothing in the browser.
'use strict';
const path = require('node:path');

function loadExtractors() {
  return require(path.join(__dirname, '..', 'js', 'extract.js'));
}

// Any other pure module in js/ (e.g. 'notice-rules', 'pulse-rules').
function loadModule(name) {
  return require(path.join(__dirname, '..', 'js', name + '.js'));
}

module.exports = { loadExtractors, loadModule };
