// Loads the pure document-reading functions out of index.html so they can be tested in Node
// without a browser. The app stays a single file; this reads the block between two markers.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const START = '/* ---------- text helpers ---------- */';
const END = '/* ---------- reading files (text, OCR) ---------- */';
const EXPORTS = ['dnum', 'numsIn', 'datesIn', 'firstDate', 'cleanName', 'titleCase', 'nameMatch', 'nameInText',
  'itemsToLines', 'parseMrz', 'mrzOk', 'classifyDoc', 'xId', 'xPaystub', 'payrollPlausibility', 'xNoa', 'xT4',
  'xLetter', 'xCredit', 'xLease', 'xBank', 'parseCsv2', 'xSearchResult', 'extractDoc'];

function loadExtractors(htmlPath = path.join(__dirname, '..', 'index.html')) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b < 0 || b <= a) throw new Error('extractor markers not found in ' + htmlPath);
  const src = html.slice(a, b) + '\n;({' + EXPORTS.join(',') + '});';
  return vm.runInNewContext(src, {}, { filename: 'index.html#extractors' });
}

// Same idea for any other pure block: returns the named functions/constants found between two marker comments.
function loadBlock(start, end, names, htmlPath = path.join(__dirname, '..', 'index.html')) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const a = html.indexOf(start), b = html.indexOf(end);
  if (a < 0 || b < 0 || b <= a) throw new Error('markers not found: ' + start);
  const src = html.slice(a, b) + '\n;({' + names.join(',') + '});';
  return vm.runInNewContext(src, {}, { filename: 'index.html#block' });
}

module.exports = { loadExtractors, loadBlock };
