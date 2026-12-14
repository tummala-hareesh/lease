// JS side of the stage-5 JS<->Python parity check (selfhost/tests/test_per_doc_signals_parity.py).
// stdin: [{"key": "...", "docs": [<contract Document>], "fields": [<contract Field>]}, ...]
// stdout: {"<key>": [<contract Signal>], ...}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const signals = require(path.join(__dirname, '..', 'js', 'pipeline', 'per-doc-signals.js'));

const out = {};
for (const { key, docs, fields } of JSON.parse(fs.readFileSync(0, 'utf8'))) out[key] = signals.run(docs, fields);
process.stdout.write(JSON.stringify(out));
