// Tiny JSON Schema (2020-12 subset) validator shared by the contract and stage tests (no npm).
// Supported: type, enum, const, properties, required, additionalProperties:false, items, prefixItems, minItems,
// maxItems, minimum, maximum, minLength, pattern, anyOf, not, if/then, $ref to #/$defs/*. Unknown keywords that
// constrain values make the validator throw, so a schema change cannot silently weaken these tests.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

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

const schema = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schema', name + '.json'), 'utf8'));

module.exports = { validate, schema };
