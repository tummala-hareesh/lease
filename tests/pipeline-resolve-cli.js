// JS side of the stage 4 parity check (selfhost/tests/test_resolve_parity.py).
// stdin: [{"key", "docs": [<Document>], "fields": [<Field>]} | {"key", "kind": "name|dateOfBirth|address|employer|
//         depositPayer", "a", "b"}, ...]
// stdout: {"<key>": [<Comparison>] | "<level>", ...}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const R = require(path.join(__dirname, '..', 'js', 'pipeline', 'resolve.js'));

const COMPARATORS = { name: R.compareNames, dateOfBirth: R.compareDob, address: R.compareAddresses,
  employer: R.compareEmployers, depositPayer: R.comparePayer };
const out = {};
for (const job of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  out[job.key] = job.kind ? COMPARATORS[job.kind](job.a, job.b) : R.run(job.docs, job.fields);
}
process.stdout.write(JSON.stringify(out));
