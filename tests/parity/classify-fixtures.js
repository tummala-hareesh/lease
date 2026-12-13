// Prints the browser pipeline's admit + classify result for every unique fixture document as JSON, so the Python
// side (selfhost/tests/test_stage_classify.py) can compare with its own. Same shape as
// `selfhost/scripts/bench_report.py --classify-json`. Usage: node tests/parity/classify-fixtures.js
'use strict';
const fs = require('node:fs');
const { fixtureDocs, pdfInfoOf, textOf } = require('../fixture-docs.js');
const A = require('../../js/pipeline/admit.js');
const C = require('../../js/pipeline/classify.js');

const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];

async function classifyFixtures() {
  const rows = [];
  for (const f of fixtureDocs({ unique: true })) {
    const { document, refusal } = await A.admit(fs.readFileSync(f.file), { docId: f.manifest.id, consented: ALL,
      pdfInfo: f.isPdf ? pdfInfoOf(f.textlayer) : undefined });
    if (refusal) throw new Error(f.key + ': ' + refusal.code);
    const d = C.classify(document, textOf(f.textlayer));
    rows.push({ key: f.key, trueType: f.manifest.type, source: d.source, type: d.type,
      typeConfidence: d.typeConfidence, typeCues: d.typeCues });
  }
  return rows;
}

module.exports = { classifyFixtures };

if (require.main === module) {
  classifyFixtures().then((rows) => process.stdout.write(JSON.stringify(rows, null, 1) + '\n'))
    .catch((e) => { console.error(e); process.exit(1); });
}
