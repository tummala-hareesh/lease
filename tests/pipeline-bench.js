// Field-accuracy bench over the shared fixtures, JS side. Mirror of selfhost/lease_pipeline/bench.py (same cases,
// same matching): the i-th expected value of a name is compared with the i-th extracted value of that name; numbers
// compare to the cent; a bbox matches when either box contains the other (2 pt slack).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const FIX = path.join(REPO, 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const extract = require(path.join(REPO, 'js', 'pipeline', 'extract.js'));
const normalize = require(path.join(REPO, 'js', 'pipeline', 'normalize.js'));

function layerPathFor(docPath) {
  const i = docPath.lastIndexOf('docs/');
  return docPath.slice(0, i) + 'textlayer/' + docPath.slice(i + 5).replace(/\.[^.]+$/, '') + '.json';
}

function bases() {
  const out = [];
  for (const kind of ['personas', 'variants']) {
    for (const d of fs.readdirSync(path.join(FIX, kind)).sort()) out.push(path.join(FIX, kind, d));
  }
  return out;
}

function cases(docType) {
  const out = [];
  for (const base of bases()) {
    const docs = Object.fromEntries(readJson(path.join(base, 'expected', 'documents.json')).map((d) => [d.id, d]));
    const fields = readJson(path.join(base, 'expected', 'fields.json'));
    for (const m of readJson(path.join(base, 'manifest.json')).documents) {
      if (!m.path.endsWith('.pdf') || (docType && m.type !== docType)) continue;
      const layerPath = path.resolve(base, layerPathFor(m.path));
      out.push({ id: path.basename(base) + '/' + m.id, base, doc: docs[m.id], manifest: m, layerPath,
        expected: fields.filter((f) => f.docId === m.id), layer: () => readJson(layerPath) });
    }
  }
  return out;
}

const runCase = (c) => normalize.run(extract.run(c.doc, c.layer()), [c.doc]);

function valuesEqual(a, b) {
  if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
  if (typeof a === 'number' && typeof b === 'number') return Math.round(a * 100) === Math.round(b * 100);
  return a === b;
}

function bboxOk(exp, got, slack = 2.0) {
  if (exp == null) return true;
  if (got == null) return false;
  const inside = (a, b) => a[0] >= b[0] - slack && a[1] >= b[1] - slack && a[2] <= b[2] + slack && a[3] <= b[3] + slack;
  return inside(exp, got) || inside(got, exp);
}

function compare(expected, got) {
  const byName = {};
  for (const g of got) (byName[g.name] = byName[g.name] || []).push(g);
  const seen = {};
  return expected.map((e) => {
    const i = seen[e.name] || 0;
    seen[e.name] = i + 1;
    const g = (byName[e.name] || [])[i] || null;
    return { name: e.name, index: i, expected: e.value, got: g ? g.value : null,
      valueOk: !!g && valuesEqual(e.value, g.value),
      bboxOk: !!g && (e.page == null || e.page === g.page) && bboxOk(e.bbox, g.bbox) };
  });
}

// Same documented limits as KNOWN_LIMITS in selfhost/lease_pipeline/bench.py (ground truth not on the document).
const KNOWN_LIMITS = {
  'p04/passport surname': "printed in capitals (MACPHERSON): the 'MacPherson' casing is not on the document",
  'p04/drivers_licence name': 'printed in capitals (MACPHERSON, ROBERT JAMES): casing not on the document',
};
function knownLimit(caseId, name) {
  const personaDoc = caseId.includes('--') ? caseId.split('--')[0] + '/' + caseId.split('/')[1] : caseId;
  return KNOWN_LIMITS[caseId + ' ' + name] || KNOWN_LIMITS[personaDoc + ' ' + name] || null;
}

// Same as BBOX_LIMITS in bench_extract.py: the shared text layer ignores Tz on scanned IDs' invisible text.
const BBOX_LIMITS = {
  'passport mrz': 'MRZ is horizontally scaled invisible text; the text layer ignores Tz',
  'drivers_licence address': 'two scaled invisible lines (Tz ignored) vs a ground-truth box of the first line only',
};

function misses(c, got = runCase(c)) {
  return compare(c.expected, got)
    .filter((r) => !((r.valueOk || knownLimit(c.id, r.name)) && (r.bboxOk || BBOX_LIMITS[c.doc.type + ' ' + r.name])))
    .map((r) => `${r.name}[${r.index}]: expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.got)}` +
      (r.bboxOk ? '' : ' (bbox)'));
}

module.exports = { cases, runCase, compare, misses, valuesEqual, bboxOk, layerPathFor, REPO, FIX };
