// Run: node --test tests/*.test.js
// B6 (ADR-002 stages 2-3, BUILD-ORDER B6): js/pipeline extract + normalize against the fixtures' ground truth
// (expected/fields.json), one document type at a time, reading the same fixtures/**/textlayer/*.json as Python.
// JS = Python on every Field is checked by selfhost/tests/test_extract_parity.py (it runs tests/pipeline-cli.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const bench = require('./pipeline-bench.js');

test('every extracted + normalized Field validates against schema/Field.json (one contract, ADR-001)', () => {
  const { validate, schema } = require('./json-schema.js');
  const S = schema('Field');
  for (const t of ['payslip', 'bank_statement', 'passport', 'employment_letter', 'drivers_licence']) {
    for (const c of bench.cases(t)) {
      for (const f of bench.runCase(c)) assert.deepEqual(validate(f, S), [], `${c.id} ${f.name}`);
    }
  }
});

function typeSuite(docType, extractorIds) {
  const cs = bench.cases(docType);
  test(`${docType}: fixtures exist and every case has a text layer`, () => {
    assert.ok(cs.length > 0);
    for (const c of cs) assert.ok(fs.existsSync(c.layerPath), c.id);
  });
  for (const c of cs) {
    test(`${docType}: ${c.id} matches expected/fields.json`, () => {
      const got = bench.runCase(c);
      assert.deepEqual(bench.misses(c, got), []);
      assert.deepEqual([...new Set(got.map((f) => f.extractor))].sort(), extractorIds);
    });
  }
}

typeSuite('payslip', ['pdf_text/payslip@0.1.0']);
typeSuite('bank_statement', ['pdf_text/bank_statement@0.1.0']);

test('bank_statement: the full account number is never kept (masked + last 4 only)', () => {
  const { maskAccount } = require('../js/pipeline/extract.js');
  assert.deepEqual(maskAccount('1234567890'), ['XXXXXX7890', '7890']);
  assert.deepEqual(maskAccount('12-345 6789'), ['XXXXX6789', '6789']);
  assert.deepEqual(maskAccount('XXXXXX4821'), ['XXXXXX4821', '4821']);
  for (const c of bench.cases('bank_statement')) {
    const acct = bench.runCase(c).filter((f) => /^account(Masked|Last4|Number)?$/.test(f.name));
    assert.deepEqual(acct.map((f) => f.name), ['accountMasked', 'accountLast4'], c.id);
    assert.equal([...acct[0].value].filter((ch) => /\d/.test(ch)).length, 4, c.id);
  }
});

typeSuite('passport', ['mrz/passport@0.1.0', 'pdf_text/passport@0.1.0']);

test('passport: MRZ fields and check digits (incl. composite) next to the printed page', () => {
  const checks = ['mrzCheckDocumentNumber', 'mrzCheckDateOfBirth', 'mrzCheckExpiryDate', 'mrzCheckPersonalNumber',
    'mrzCheckComposite'];
  for (const c of bench.cases('passport')) {
    const v = Object.fromEntries(bench.runCase(c).map((f) => [f.name, f.value]));
    const pp = JSON.parse(fs.readFileSync(require('node:path').join(c.base, 'persona.json'), 'utf8')).passport;
    assert.equal(v.mrzDocumentNumber, pp.number, c.id);
    assert.equal(v.mrzExpiryDate, v.expiryDate, c.id);
    assert.equal(v.mrzDateOfBirth, v.dateOfBirth, c.id);
    const broken = c.id === 'p02--mrz_digit_break/passport';
    for (const k of checks) assert.equal(v[k], !(broken && k === 'mrzCheckDocumentNumber'), `${c.id} ${k}`);
  }
});

test('photos abstain until OCR lands (needs OCR, confidence 0)', () => {
  const extract = require('../js/pipeline/extract.js');
  const photo = { id: 'passport-photo-tilt', type: 'passport', typeConfidence: 1, source: 'image', sha256: '0'.repeat(64) };
  const [f] = extract.run(photo, null);
  assert.deepEqual([f.name, f.value, f.confidence, f.extractor], ['mrz', null, 0, 'abstain/needs_ocr@0.4.0']);
});

typeSuite('employment_letter', ['pdf_text/employment_letter@0.1.0']);

test('employment_letter: contact email and domain (free-mail info item, ADR-004)', () => {
  const extract = require('../js/pipeline/extract.js');
  const words = [];
  ['March 2, 2026', 'This letter confirms that Ana Lima is employed by Corvid Labs Inc.',
    'as a Analyst on a part-time basis since May 1, 2024.',
    'Please contact hr@corvid-labs.example if you need to verify this information.'].forEach((line, i) => {
    let x = 54.0;
    for (const t of line.split(' ')) {
      words.push({ text: t, x0: x, y0: 100.0 + 20 * i, x1: x + 5 * t.length, y1: 110.0 + 20 * i });
      x += 5 * t.length + 2.5;
    }
  });
  const fields = extract.EXTRACTORS.employment_letter('l', { pages: [{ page: 1, width: 612, height: 792, words }] });
  const v = Object.fromEntries(fields.map((f) => [f.name, f.value]));
  assert.equal(v.contactEmail, 'hr@corvid-labs.example');
  assert.equal(v.contactDomain, 'corvid-labs.example');
  assert.deepEqual([v.employee, v.employer, v.employmentType], ['Ana Lima', 'Corvid Labs Inc.', 'part-time']);
});

test('employment_letter: signer, contact phone and hours per week', () => {
  for (const c of bench.cases('employment_letter')) {
    const v = Object.fromEntries(bench.runCase(c).map((f) => [f.name, f.value]));
    const emp = JSON.parse(fs.readFileSync(require('node:path').join(c.base, 'persona.json'), 'utf8')).employers[0];
    const i = emp.hrContact.indexOf(', ');
    assert.deepEqual([v.signerName, v.signerTitle], [emp.hrContact.slice(0, i), emp.hrContact.slice(i + 2)], c.id);
    assert.equal(v.contactPhone, emp.phone, c.id);
    assert.equal(v.hoursPerWeek, emp.hoursPerWeek, c.id);
  }
});

typeSuite('drivers_licence', ['pdf_text/drivers_licence@0.1.0']);

test('drivers_licence: surname split out of "SURNAME, GIVEN" (D-DL-01 surname initial)', () => {
  for (const c of bench.cases('drivers_licence')) {
    const v = Object.fromEntries(bench.runCase(c).map((f) => [f.name, f.value]));
    const persona = JSON.parse(fs.readFileSync(require('node:path').join(c.base, 'persona.json'), 'utf8'));
    // the card's own surname when a variant prints another one (p01--second_id_name_change), else the identity's
    const printed = (persona.driversLicence && persona.driversLicence.surname) || persona.identity.familyName;
    assert.equal(v.surname.toUpperCase(), printed.toUpperCase(), c.id);
    assert.equal(v.licenceNumber[0], v.surname[0].toUpperCase(), c.id);
  }
});

// B6c: MRZ repair, JS = Python on the shared cases (written by selfhost/tests/test_mrz_repair.py).
test('MRZ repair (B6c): JS = Python on tests/parity/mrz-repair-cases.json', () => {
  const { MRZ_REPAIR } = require('../js/pipeline/extract.js');
  const C = JSON.parse(fs.readFileSync(require('node:path').join(__dirname, 'parity', 'mrz-repair-cases.json'), 'utf8'));
  assert.deepEqual(MRZ_REPAIR.SPANS, C.spans);
  for (const c of C.cases) assert.deepEqual(MRZ_REPAIR.repairTd3(c.line1, c.line2), c.expect, `${c.line1} / ${c.line2}`);
});

test('MRZ repair (B6c): every fixture passport photo gives the PDF\'s MRZ line 2', () => {
  const path = require('node:path');
  const { EXTRACTORS } = require('../js/pipeline/extract.js');
  const FIX = path.join(__dirname, '..', 'fixtures');
  const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  let n = 0;
  for (const kind of ['personas', 'variants']) {
    for (const name of fs.readdirSync(path.join(FIX, kind))) {
      const base = path.join(FIX, kind, name);
      for (const d of read(path.join(base, 'manifest.json')).documents) {
        if (d.type !== 'passport' || d.role !== 'photo_variant') continue;
        const by = (fsx) => Object.fromEntries(fsx.map((f) => [f.name, f.value]));
        const img = path.join(base, d.path);
        const layer = path.join(path.dirname(path.dirname(img)), 'ocr', path.basename(img).replace(/\.[^.]+$/, '.json'));
        const photo = by(EXTRACTORS.passport(d.id, read(layer)));
        const pdfDoc = read(path.join(base, 'manifest.json')).documents.find((x) => x.id === d.of);
        const pdfPath = path.join(base, pdfDoc.path);
        const pdf = by(EXTRACTORS.passport(d.of, read(path.join(path.dirname(path.dirname(pdfPath)), 'textlayer',
          path.basename(pdfPath).replace(/\.pdf$/, '.json')))));
        assert.equal(photo.mrz.split('\n')[1], pdf.mrz.split('\n')[1], `${name} ${d.id}`);
        n += 1;
      }
    }
  }
  assert.ok(n >= 12);
});
