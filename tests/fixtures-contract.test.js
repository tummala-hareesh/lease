// Run: node --test tests/*.test.js
// B4 (ADR-007 7a/7c): the generated fixtures in fixtures/ validate against the shared JSON Schema in schema/
// (generated from the Pydantic contract). No npm: a tiny validator for exactly the JSON Schema subset schema/ uses.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const FIX = path.join(REPO, 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const schema = (name) => readJson(path.join(REPO, 'schema', name + '.json'));

// ---------- tiny JSON Schema (2020-12 subset) validator ----------
// Supported: type, enum, const, properties, required, additionalProperties:false, items, prefixItems, minItems,
// maxItems, minimum, maximum, minLength, pattern, anyOf, not, if/then, $ref to #/$defs/*. Unknown keywords that
// constrain values make the validator throw, so a schema change cannot silently weaken these tests.
const ANNOTATIONS = new Set(['$id', '$schema', '$defs', 'title', 'description', 'default', 'examples']);
const KNOWN = new Set(['type', 'enum', 'const', 'properties', 'required', 'additionalProperties', 'items',
  'prefixItems', 'minItems', 'maxItems', 'minimum', 'maximum', 'minLength', 'pattern', 'anyOf', 'not', 'if', 'then',
  '$ref']);

function typeOk(v, t) {
  switch (t) {
    case 'object': return v !== null && typeof v === 'object' && !Array.isArray(v);
    case 'array': return Array.isArray(v);
    case 'string': return typeof v === 'string';
    case 'integer': return Number.isInteger(v);
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'boolean': return typeof v === 'boolean';
    case 'null': return v === null;
    default: throw new Error('unsupported type ' + t);
  }
}

function validate(v, s, root = s, at = '$') {
  const errs = [];
  for (const k of Object.keys(s)) if (!ANNOTATIONS.has(k) && !KNOWN.has(k)) throw new Error('unsupported keyword ' + k);
  if (s.$ref) {
    const m = /^#\/\$defs\/(\w+)$/.exec(s.$ref);
    if (!m) throw new Error('unsupported $ref ' + s.$ref);
    errs.push(...validate(v, root.$defs[m[1]], root, at));
  }
  if (s.type && !(Array.isArray(s.type) ? s.type : [s.type]).some((t) => typeOk(v, t))) {
    return errs.concat(`${at}: expected ${s.type}`);
  }
  if (s.enum && !s.enum.some((e) => e === v)) errs.push(`${at}: not in enum`);
  if ('const' in s && s.const !== v) errs.push(`${at}: expected const ${JSON.stringify(s.const)}`);
  if (typeof v === 'number') {
    if ('minimum' in s && v < s.minimum) errs.push(`${at}: below minimum`);
    if ('maximum' in s && v > s.maximum) errs.push(`${at}: above maximum`);
  }
  if (typeof v === 'string') {
    if ('minLength' in s && [...v].length < s.minLength) errs.push(`${at}: too short`);
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) errs.push(`${at}: pattern`);
  }
  if (Array.isArray(v)) {
    if ('minItems' in s && v.length < s.minItems) errs.push(`${at}: too few items`);
    if ('maxItems' in s && v.length > s.maxItems) errs.push(`${at}: too many items`);
    const pre = s.prefixItems || [];
    v.forEach((x, i) => {
      const sub = i < pre.length ? pre[i] : s.items;
      if (sub) errs.push(...validate(x, sub, root, `${at}[${i}]`));
    });
  }
  if (typeOk(v, 'object')) {
    for (const r of s.required || []) if (!(r in v)) errs.push(`${at}: missing ${r}`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && k in s.properties) errs.push(...validate(x, s.properties[k], root, `${at}.${k}`));
      else if (s.additionalProperties === false) errs.push(`${at}: unexpected property ${k}`);
    }
  }
  if (s.anyOf && !s.anyOf.some((sub) => validate(v, sub, root, at).length === 0)) errs.push(`${at}: no anyOf branch`);
  if (s.not && validate(v, s.not, root, at).length === 0) errs.push(`${at}: matches not`);
  if (s.if && validate(v, s.if, root, at).length === 0 && s.then) errs.push(...validate(v, s.then, root, at));
  return errs;
}

// ---------- fixture tree ----------
const bases = () => {
  const out = [];
  for (const kind of ['personas', 'variants']) {
    for (const d of fs.readdirSync(path.join(FIX, kind)).sort()) out.push(path.join(FIX, kind, d));
  }
  return out;
};

test('validator: accepts and rejects the shapes the contract cares about', () => {
  const S = schema('Signal');
  const ok = { ruleId: 'D-MRZ-01', ruleVersion: '1', status: 'passed', points: 0, title: 't', question: 'q',
    assessability: 'assessable', evidence: [] };
  assert.deepEqual(validate(ok, S), []);
  assert.ok(validate({ ...ok, points: 3 }, S).length, 'passed signals carry 0 points (if/then)');
  assert.ok(validate({ ...ok, outcome: 'approve' }, S).length, 'no outcome field (additionalProperties)');
  assert.ok(validate({ ...ok, status: 'approved' }, S).length, 'enum');
  assert.ok(validate({ ...ok, evidence: [{ text: 'x' }] }, S).length, '$ref Evidence requires docId');
  const F = schema('Field');
  const f = { docId: 'payslip-1', name: 'gross', value: 2400, extractor: 'pdf_text@1', confidence: 1 };
  assert.deepEqual(validate(f, F), []);
  assert.ok(validate({ ...f, bbox: [1, 2, 3] }, F).length, 'bbox has 4 numbers');
  assert.ok(validate({ ...f, value: { a: 1 } }, F).length, 'value is a scalar');
  assert.ok(validate({ ...f, editedByUser: true }, F).length, 'a correction keeps originalValue');
  assert.ok(validate({ ...f, confidence: 1.5 }, F).length, 'confidence <= 1');
  const D = schema('Document');
  assert.ok(validate({ id: 'a', type: 'passport', typeConfidence: 1, source: 'pdf_text', sha256: 'XYZ' }, D).length,
    'sha256 pattern');
  assert.throws(() => validate(1, { format: 'email' }), /unsupported keyword/);
});

test('every persona and variant has expected/*.json that validates against schema/', () => {
  const all = bases();
  assert.ok(all.length >= 6 + 8, 'six personas and the variants are generated');
  const S = { documents: schema('Document'), fields: schema('Field'), signals: schema('Signal') };
  for (const base of all) {
    const manifest = readJson(path.join(base, 'manifest.json')).documents;
    const docIds = new Set(manifest.map((d) => d.id));
    for (const [file, sch] of Object.entries(S)) {
      const items = readJson(path.join(base, 'expected', file + '.json'));
      assert.ok(Array.isArray(items) && items.length > 0, `${base} ${file}`);
      items.forEach((x, i) => assert.deepEqual(validate(x, sch), [], `${path.basename(base)}/${file}[${i}]`));
      if (file !== 'signals') items.forEach((x) => assert.ok(docIds.has(x.docId || x.id), `${file} doc id`));
    }
    for (const d of manifest) assert.ok(fs.existsSync(path.join(base, d.path)), `${base}: ${d.path}`);
  }
});

test('clean personas: nothing fires', () => {
  for (const base of bases().filter((b) => b.includes(`${path.sep}personas${path.sep}`))) {
    const fired = readJson(path.join(base, 'expected', 'signals.json')).filter((s) => s.status === 'fired');
    assert.deepEqual(fired, [], path.basename(base));
  }
});

module.exports = { validate };
