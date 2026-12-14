// JS side of the stage-6 JS<->Python parity check (selfhost/tests/test_cross_doc_signals_parity.py).
// stdin: [{"key": "...", "docs": [<contract Document>], "fields": [<contract Field>],
//          "comparisons": [<contract Comparison>]}, ...]
// stdout: {"<key>": [<contract Signal>], ...}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const signals = require(path.join(__dirname, '..', 'js', 'pipeline', 'cross-doc-signals.js'));

const out = {};
for (const { key, docs, fields, comparisons } of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  out[key] = signals.run(docs, fields, comparisons);
}
process.stdout.write(JSON.stringify(out));
