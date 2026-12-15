// Run: node --test tests/*.test.js
// B11: the v2 pipeline (js/pipeline/*.js) is loaded by index.html as classic scripts, after pdf.js and the files it
// leans on (js/extract.js for mrzOk, js/audit.js for the chain), every stage before run.js. In the app's own global
// scope (tests/load-app.js, as in the browser) the modules resolve through window.LEASE_PIPELINE and give the same
// evidence file as Node.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const { loadApp } = require('./load-app.js');
const { filesOf, INDEX, GOLDENS, FIX } = require('./pipeline-run-cli.js');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const at = (src) => scripts.indexOf(src);
const plain = (x) => JSON.parse(JSON.stringify(x)); // objects from the app's realm -> this realm

test('index.html loads every js/pipeline file, in dependency order, after pdf.js', () => {
  const files = fs.readdirSync(path.join(ROOT, 'js', 'pipeline')).filter((f) => f.endsWith('.js')).map((f) => 'js/pipeline/' + f);
  for (const f of files) assert.ok(at(f) >= 0, f + ' is not loaded by index.html');
  const pdfjs = scripts.findIndex((s) => /pdf\.js\/.*pdf\.min\.js$/.test(s));
  assert.ok(pdfjs >= 0);
  for (const f of files) assert.ok(at(f) > pdfjs, f + ' before pdf.js');
  const before = (a, b) => assert.ok(at(a) >= 0 && at(a) < at(b), `${a} must come before ${b}`);
  before('js/pipeline/constants.js', 'js/pipeline/admit.js');
  before('js/pipeline/classify-rules.js', 'js/pipeline/classify.js');
  before('js/pipeline/layout.js', 'js/pipeline/extract.js');
  before('js/extract.js', 'js/pipeline/extract.js');
  before('js/audit.js', 'js/pipeline/report.js');
  before('js/pipeline/resolve.js', 'js/pipeline/cross-doc-signals.js'); // B8b: stage 6 leans on both
  before('js/pipeline/per-doc-signals.js', 'js/pipeline/cross-doc-signals.js');
  before('js/pipeline/ocr-layer.js', 'js/pipeline/ocr.js'); // B6b
  before('js/pipeline/barcode.js', 'js/pipeline/run.js'); // B6d
  for (const f of files.filter((x) => !/\/(run|pdfjs-textlayer)\.js$/.test(x))) before(f, 'js/pipeline/run.js');
});

test('in the app scope every stage resolves, stage 6 included (not the stub)', () => {
  const app = loadApp({ crypto: webcrypto });
  const P = app.LEASE_PIPELINE;
  assert.equal(typeof P.run.readDocument, 'function');
  assert.equal(typeof P.run.evaluate, 'function');
  assert.equal(typeof P.pdfjsTextlayer.fromPdfjs, 'function');
  const v = plain(P.run.stageVersions());
  for (const [k, x] of Object.entries(v)) assert.match(String(x), /^\d+\.\d+\.\d+$/, k);
  assert.equal(typeof P.crossDocSignals.run, 'function');
  assert.equal(v.cross_doc_signals, P.crossDocSignals.STAGE_VERSION);
  assert.notEqual(v.cross_doc_signals, P.run.CROSS_DOC_STUB.STAGE_VERSION);
});

test('in the app scope, read each + evaluate gives the golden evidence file (p01, a per-doc and a cross-doc tamper)', async () => {
  const app = loadApp({ crypto: webcrypto });
  const RUN = app.LEASE_PIPELINE.run;
  for (const base of ['personas/p01', 'variants/p01--pdf_incremental_amount_edit', 'variants/p01--deposit_payer_conflict']) {
    const r = INDEX.runs.find((x) => x.base === base);
    const documents = [], fields = [], refused = [];
    for (const f of filesOf(path.join(FIX, base))) {
      const x = await RUN.readDocument(f, { consent: INDEX.consent });
      if (x.refused) refused.push(x.refused); else { documents.push(x.document); fields.push(...x.fields); }
    }
    const ev = await RUN.evaluate(documents, fields, { refused, policy: INDEX.policy, now: r.now, header: r.header });
    assert.deepEqual(plain(ev), JSON.parse(fs.readFileSync(path.join(GOLDENS, r.golden), 'utf8')), base);
    if (base.endsWith('deposit_payer_conflict')) assert.ok(ev.signals.some((x) => /^X-/.test(x.ruleId)), 'a stage 6 signal');
  }
});
