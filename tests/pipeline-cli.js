// JS side of the JS<->Python parity check (selfhost/tests/test_extract_parity.py, make bench-report).
// stdin: [{"doc": <contract Document>, "layerPath": "<abs path to text-layer JSON>"}, ...]
// stdout: {"<doc id>": [<normalized contract Fields>], ...}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const extract = require(path.join(__dirname, '..', 'js', 'pipeline', 'extract.js'));
const normalize = require(path.join(__dirname, '..', 'js', 'pipeline', 'normalize.js'));

const jobs = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = {};
for (const { key, doc, layerPath } of jobs) {
  const layer = JSON.parse(fs.readFileSync(layerPath, 'utf8'));
  out[key || doc.id] = normalize.run(extract.run(doc, layer), [doc]);
}
process.stdout.write(JSON.stringify(out));
