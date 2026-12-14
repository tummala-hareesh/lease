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

// The files a landlord adds for one fixture folder, in manifest order (= lease_pipeline.goldens.fixture_files): a
// photo carries the type the landlord gives it (nothing to read before OCR); a PDF brings the text layer pdf.js gives.
function filesOf(base) {
  const m = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
  return m.documents.map((d) => {
    const file = path.resolve(base, d.path);
    const f = { id: d.id, name: path.basename(file), bytes: new Uint8Array(fs.readFileSync(file)) };
    if (d.path.endsWith('.pdf')) f.textlayer = JSON.parse(fs.readFileSync(path.resolve(base, textlayerPath(d.path)), 'utf8'));
    else f.type = d.type;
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

if (require.main === module) {
  runAll().then((out) => process.stdout.write(JSON.stringify(out)), (e) => { console.error(e); process.exit(1); });
}

module.exports = { FIX, GOLDENS, INDEX, filesOf, runAll };
