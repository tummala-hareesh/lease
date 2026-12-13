// Walks fixtures/ (ADR-007 7a) for the stage tests: every persona and variant document with its expected Document
// and, for PDFs, the shared text-layer dump (fixtures/**/textlayer/<doc>.json) that stands in for pdf.js in Node.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const FIX = path.join(REPO, 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function bases() {
  const out = [];
  for (const kind of ['personas', 'variants']) {
    for (const d of fs.readdirSync(path.join(FIX, kind)).sort()) out.push(path.join(FIX, kind, d));
  }
  return out;
}

const textlayerPath = (docPath) => docPath.replace(/docs\/([^/]+)\.pdf$/, 'textlayer/$1.json');

// Every manifest entry of every persona/variant. `key` is the resolved file relative to fixtures/ (a variant's
// unchanged documents point into ../../personas/<id>/docs), so `unique` drops the repeats.
function fixtureDocs({ unique = false } = {}) {
  const out = [];
  const seen = new Set();
  for (const base of bases()) {
    const expected = Object.fromEntries(readJson(path.join(base, 'expected', 'documents.json')).map((d) => [d.id, d]));
    for (const m of readJson(path.join(base, 'manifest.json')).documents) {
      const file = path.resolve(base, m.path);
      const key = path.relative(FIX, file).split(path.sep).join('/');
      if (unique && seen.has(key)) continue;
      seen.add(key);
      const isPdf = m.path.endsWith('.pdf');
      out.push({ base: path.basename(base), key, manifest: m, expected: expected[m.id], file, isPdf,
        textlayer: isPdf ? readJson(path.resolve(base, textlayerPath(m.path))) : null });
    }
  }
  return out;
}

// What pdf.js gives the browser (numPages, getMetadata().info, page texts), taken from the dump.
const pdfInfoOf = (tl) => ({ numPages: tl.numPages, info: tl.info, pageTexts: tl.pages.map((p) => p.text) });
const textOf = (tl) => (tl ? tl.pages.map((p) => p.text).join('\n') : '');

module.exports = { REPO, FIX, readJson, bases, fixtureDocs, pdfInfoOf, textOf, textlayerPath };
