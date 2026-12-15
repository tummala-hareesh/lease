// JS side of the end-to-end parity check (selfhost/tests/test_pipeline_parity.py) and the fixture helpers of
// tests/pipeline-run.test.js. `node tests/pipeline-run-cli.js` runs js/pipeline/run.js on every fixture folder listed in
// tests/parity/evidence/index.json (same policy, consent, clock and header as the Python goldens) and prints
// {"<golden file>": <evidence file>, ...}.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const RUN = require('../js/pipeline/run.js');

const FIX = path.join(__dirname, '..', 'fixtures');
const GOLDENS = path.join(__dirname, 'parity', 'evidence');
const INDEX = JSON.parse(fs.readFileSync(path.join(GOLDENS, 'index.json'), 'utf8'));
const textlayerPath = (p) => p.replace(/docs\/([^/]+)\.pdf$/, 'textlayer/$1.json');
const ocrPath = (p) => p.replace(/docs\/([^/]+)\.[a-z]+$/, 'ocr/$1.json');
const barcodePath = (p) => p.replace(/docs\/([^/]+)\.[a-z]+$/, 'barcode/$1.json');

// The files a landlord adds for one fixture folder, in manifest order (= lease_pipeline.goldens.fixture_files): a
// photo carries the type the landlord gives it and its committed OCR layer (fixtures/**/ocr/, B6b) and, for a licence
// back, its decoded barcode (fixtures/**/barcode/, B6d); a PDF brings the
// text layer pdf.js gives.
function filesOf(base) {
  const m = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
  return m.documents.map((d) => {
    const file = path.resolve(base, d.path);
    const f = { id: d.id, name: path.basename(file), bytes: new Uint8Array(fs.readFileSync(file)) };
    if (d.path.endsWith('.pdf')) f.textlayer = JSON.parse(fs.readFileSync(path.resolve(base, textlayerPath(d.path)), 'utf8'));
    else {
      f.type = d.type;
      f.textlayer = JSON.parse(fs.readFileSync(path.resolve(base, ocrPath(d.path)), 'utf8'));
      const code = path.resolve(base, barcodePath(d.path));
      if (fs.existsSync(code)) f.barcode = JSON.parse(fs.readFileSync(code, 'utf8')); // B6d: a licence back
    }
    return f;
  });
}

async function runAll() {
  const out = {};
  for (const r of INDEX.runs) {
    out[r.golden] = await RUN.run(filesOf(path.join(FIX, r.base)), { consent: INDEX.consent, policy: INDEX.policy, now: r.now, header: r.header });
  }
  return out;
}

// B11 split: p01 read file by file, the first payslip's net pay corrected up by $100, then evaluate
// (= correction_case() in selfhost/tests/test_pipeline_split.py).
async function correctionCase() {
  const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];
  const documents = [], refused = [];
  let fields = [];
  for (const f of filesOf(path.join(FIX, 'personas', 'p01'))) {
    const r = await RUN.readDocument(f, { consent: ALL });
    if (r.refused) refused.push(r.refused); else { documents.push(r.document); fields = fields.concat(r.fields); }
  }
  const net = fields.find((x) => x.docId === 'payslip-1-2026-03-13' && x.name === 'net');
  fields = RUN.correctField(fields, { docId: net.docId, name: 'net' }, net.value + 100);
  return RUN.evaluate(documents, fields, { refused, now: '2026-04-15T12:00:00.000Z', header: { ref: 'fixture:p01' } });
}

if (require.main === module) {
  const job = process.argv.includes('--correction') ? correctionCase() : runAll();
  job.then((out) => process.stdout.write(JSON.stringify(out)), (e) => { console.error(e); process.exit(1); });
}

module.exports = { FIX, GOLDENS, INDEX, filesOf, runAll, correctionCase };
