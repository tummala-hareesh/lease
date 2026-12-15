// Run: node --test tests/*.test.js
// js/pipeline/per-doc-signals.js (stage 5, ADR-004 per-document catalogue). Mirror of selfhost/tests/
// test_rules_per_doc.py and test_per_doc_signals_fixtures.py; JS = Python is selfhost/tests/test_per_doc_signals_parity.py.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require(path.join(__dirname, '..', 'js', 'pipeline', 'per-doc-signals.js'));
const extract = require(path.join(__dirname, '..', 'js', 'pipeline', 'extract.js'));
const normalize = require(path.join(__dirname, '..', 'js', 'pipeline', 'normalize.js'));
const { validate } = require('./json-schema');

const REPO = path.join(__dirname, '..');
const FIX = path.join(REPO, 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const SIGNAL_SCHEMA = readJson(path.join(REPO, 'schema', 'Signal.json'));

const META = { creator: 'Issuer portal', producer: 'Issuer engine 1.0', creationDate: '2026-03-13T06:00:00-04:00',
  modDate: '2026-03-13T06:00:00-04:00', revisions: 1, signed: false };
const doc = (type, { id = 'd1', source = 'pdf_text', meta = META } = {}) => ({ id, type, typeConfidence: 1, source,
  sha256: '0'.repeat(64), pages: 1, pdfMeta: source === 'image' ? null : meta, typeCues: [],
  typeOverriddenByUser: false });
const fields = (values, docId = 'd1') => Object.entries(values).map(([name, value]) => ({ docId, name, value, page: 1,
  bbox: [10, 10, 50, 20], extractor: 'pdf_text@test', confidence: 1, editedByUser: false, originalValue: null }));
const OCR = [{ docId: 'd1', name: 'text', value: null, page: null, bbox: null, extractor: 'abstain/needs_ocr@0.1.0',
  confidence: 0, editedByUser: false, originalValue: null }];
const rule = (id) => S.RULES.find((r) => r.ruleId === id);
const evalRule = (id, d, f) => rule(id).evaluate(d, f);
function abstained(s) {
  assert.equal(s.status, 'abstained');
  assert.equal(s.points, 0);
  assert.equal(s.assessability, 'unassessable');
  assert.ok(s.evidence.length && s.evidence[0].text, 'an abstention carries its reason');
}

test('catalogue order, versions, observe mode', () => {
  assert.deepEqual(S.RULES.map((r) => r.ruleId), ['D-MRZ-01', 'D-MRZ-02', 'D-DL-01', 'D-PAY-01', 'D-BANK-01',
    'D-PDF-02', 'D-PAY-02', 'D-BANK-02', 'D-PDF-01', 'D-DL-02']);
  assert.deepEqual([...S.SCORING].sort(), ['D-BANK-01', 'D-PAY-01', 'D-PDF-02']); // B13, 2026-12-15
  assert.deepEqual([...S.OBSERVE].sort(), S.RULES.map((r) => r.ruleId).filter((id) => !S.SCORING.has(id)).sort());
  assert.equal(rule('D-MRZ-01').ruleVersion, '3');
  assert.equal(rule('D-MRZ-02').ruleVersion, '2'); // B6c: both judge an OCR'd MRZ
  assert.equal(S.STAGE_VERSION, '0.3.0'); // B6d: D-DL-02 joined; B13: SCORING
});

const ICAO = ['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10'];
const PRINTED = { documentNumber: 'L898902C3', surname: 'Eriksson', givenNames: 'Anna María', dateOfBirth: '1974-08-12',
  expiryDate: '2012-04-15', sex: 'F', nationality: 'UTO' };
const MRZ = { mrz: ICAO.join('\n'), mrzDocumentNumber: 'L898902C3', mrzSurname: 'ERIKSSON',
  mrzGivenNames: 'ANNA MARIA', mrzDateOfBirth: '1974-08-12', mrzExpiryDate: '2012-04-15', mrzSex: 'F',
  mrzNationality: 'UTO' };

test('D-MRZ-01: check digits incl. personal number and composite', () => {
  assert.equal(evalRule('D-MRZ-01', doc('passport'), fields({ mrz: ICAO.join('\n') })).status, 'passed');
  const bad = ICAO[1].slice(0, 42) + '7' + ICAO[1][43];
  const s = evalRule('D-MRZ-01', doc('passport'), fields({ mrz: ICAO[0] + '\n' + bad }));
  assert.equal(s.status, 'fired');
  assert.equal(s.points, 5);
  assert.match(s.evidence[0].text, /personal number, composite$/);
  abstained(evalRule('D-MRZ-01', doc('passport', { source: 'image' }), [{ ...OCR[0], name: 'mrz' }]));
  assert.equal(evalRule('D-MRZ-01', doc('payslip'), []), null);
});

test('D-MRZ-02: printed page vs MRZ', () => {
  assert.equal(evalRule('D-MRZ-02', doc('passport'), fields({ ...PRINTED, ...MRZ })).status, 'passed');
  for (const [p, m] of [['Müller', 'MUELLER'], ['Müller', 'MULLER'], ["O'Brien", 'OBRIEN'], ['Smith-Jones', 'SMITH JONES']]) {
    assert.equal(evalRule('D-MRZ-02', doc('passport'), fields({ ...PRINTED, surname: p, ...MRZ, mrzSurname: m })).status,
      'passed', p);
  }
  assert.equal(evalRule('D-MRZ-02', doc('passport'), fields({ ...PRINTED, surname: '张', ...MRZ })).status, 'passed');
  for (const [k, v] of [['documentNumber', 'L898902C4'], ['dateOfBirth', '1974-08-13'], ['sex', 'M'], ['surname', 'Eriksen']]) {
    const s = evalRule('D-MRZ-02', doc('passport'), fields({ ...PRINTED, [k]: v, ...MRZ }));
    assert.equal(s.status, 'fired', k);
    assert.equal(s.evidence.length, 2);
  }
  abstained(evalRule('D-MRZ-02', doc('passport'), fields(PRINTED)));
});

// B6c: an OCR'd MRZ (repaired by the extractor) fires D-MRZ-01 only when the failing digit's characters needed no repair
// and match the printed page; D-MRZ-02 compares only MRZ fields whose check digit adds up. Shared cases with
// selfhost/tests/test_rules_mrz.py (JS = Python).
test('D-MRZ-01/02 trust an OCR-read MRZ only as far as it can be checked; a text-PDF MRZ as before', () => {
  const C = readJson(path.join(REPO, 'tests', 'parity', 'mrz-ocr-cases.json'));
  for (const c of C.cases) {
    const d = doc('passport', { source: c.source });
    const values = { ...C.printed, ...(c.printed || {}), ...C.mrzFields, ...(c.mrzFields || {}),
      mrz: C.line1 + '\n' + (c.line2 || C.line2) };
    const fs_ = fields(Object.fromEntries(Object.entries(values).filter(([, v]) => v != null)))
      .map((f) => (f.name.startsWith('mrz') ? { ...f, extractor: c.extractor } : f));
    for (const [ruleId, status] of Object.entries(c.expect)) {
      const s = evalRule(ruleId, d, fs_);
      assert.equal(s.status, status, `${c.name}: ${ruleId}`);
      if (status === 'abstained') {
        abstained(s);
        assert.equal(s.evidence[0].text, C.reason);
      } else if (status === 'fired') assert.ok(s.points > 0, `${c.name}: ${ruleId} points`);
    }
  }
});

const DL = { licenceNumber: 'B7571-17839-10523', surname: 'Bélanger', dateOfBirth: '1991-06-23' };
test('D-DL-01: surname initial, YY, DD; month never read', () => {
  assert.equal(evalRule('D-DL-01', doc('drivers_licence'), fields(DL)).status, 'passed');
  assert.equal(evalRule('D-DL-01', doc('drivers_licence'), fields({ ...DL, licenceNumber: 'B7571-17839-15523' })).status,
    'passed');
  for (const n of ['C7571-17839-10523', 'B7571-17838-10523', 'B7571-17839-10524']) {
    assert.equal(evalRule('D-DL-01', doc('drivers_licence'), fields({ ...DL, licenceNumber: n })).status, 'fired', n);
  }
  abstained(evalRule('D-DL-01', doc('drivers_licence', { source: 'image' }), OCR));
  abstained(evalRule('D-DL-01', doc('drivers_licence'), fields({ licenceNumber: 'X12' })));
});

const PAY = { payDate: '2026-03-13', frequency: 'biweekly', regular: 2400, gross: 2400, ytdGross: 14400, cpp: 134.79,
  ytdCpp: 808.74, ei: 39.12, ytdEi: 234.72, tax: 366.96, ytdTax: 2201.76, totalDeductions: 540.87, net: 1859.13,
  ytdNet: 11154.78 };
test('D-PAY-01: 3 points per line, cap 6; unread extra lines do not count', () => {
  assert.equal(evalRule('D-PAY-01', doc('payslip'), fields(PAY)).status, 'passed');
  assert.equal(evalRule('D-PAY-01', doc('payslip'), fields({ ...PAY, gross: 2600, totalDeductions: 740.87,
    ytdGross: 14600 })).status, 'passed');
  const one = evalRule('D-PAY-01', doc('payslip'), fields({ ...PAY, net: 2009.13 }));
  assert.equal(one.points, 3);
  assert.match(one.evidence[0].text, /\$1,859\.13.*\$2,009\.13/);
  assert.equal(evalRule('D-PAY-01', doc('payslip'), fields({ ...PAY, net: 2009.13, ytdGross: 100, regular: 2600 })).points, 6);
  abstained(evalRule('D-PAY-01', doc('payslip', { source: 'image' }), OCR));
});

test('D-PAY-02: CRA rates by year incl. 2027', () => {
  assert.deepEqual(S.RATES[2027], { cpp: 0.0575, ympe: 76700, exemption: 3500, ei: 0.0164, mie: 70800 });
  assert.equal(evalRule('D-PAY-02', doc('payslip'), fields(PAY)).status, 'passed');
  assert.equal(evalRule('D-PAY-02', doc('payslip'), fields({ ...PAY, payDate: '2027-01-08', cpp: 130.26, ei: 39.36,
    ytdGross: 2400, ytdCpp: 130.26, ytdEi: 39.36 })).status, 'passed');
  const s = evalRule('D-PAY-02', doc('payslip'), fields({ ...PAY, cpp: 94.35, ytdCpp: 768.3 }));
  assert.equal(s.status, 'fired');
  assert.equal(s.points, 1);
  assert.equal(evalRule('D-PAY-02', doc('payslip'), fields({ ...PAY, payDate: '2026-11-20', gross: 6000, ytdGross: 73000,
    cpp: 30.45, ytdCpp: 4230.45, ei: 97.8, ytdEi: 1123.07 })).status, 'passed');
  abstained(evalRule('D-PAY-02', doc('payslip'), fields({ ...PAY, payDate: '2031-01-09' })));
});

function statement(rows, opening = 1000, closing = null) {
  const v = { institution: 'Testland Savings Bank', institutionNumber: '951', transit: '10482', openingBalance: opening };
  let bal = opening;
  rows.forEach(([amount, printed], i) => {
    bal = Math.round((bal + amount) * 100) / 100;
    v[`transactions[${i}].date`] = `2026-01-${String(i + 2).padStart(2, '0')}`;
    v[`transactions[${i}].amount`] = amount;
    v[`transactions[${i}].balance`] = printed == null ? bal : printed;
  });
  v.closingBalance = closing == null ? bal : closing;
  return fields(v);
}

test('D-BANK-01 running balance and D-BANK-02 institution/transit', () => {
  assert.equal(evalRule('D-BANK-01', doc('bank_statement'), statement([[-50, null], [200, null]])).status, 'passed');
  const s = evalRule('D-BANK-01', doc('bank_statement'), statement([[-50, 960], [200, 1160]], 1000, 1160));
  assert.equal(s.status, 'fired');
  assert.equal(s.evidence.length, 1);
  assert.match(s.evidence[0].text, /^2026-01-02: .*\$950\.00/);
  abstained(evalRule('D-BANK-01', doc('bank_statement'), fields({ openingBalance: 10 })));
  assert.equal(evalRule('D-BANK-02', doc('bank_statement'), statement([])).status, 'passed');
  const b = evalRule('D-BANK-02', doc('bank_statement'), fields({ institution: 'Testland Savings Bank',
    institutionNumber: '003', transit: '10482' }));
  assert.equal(b.status, 'fired');
  assert.match(b.evidence[0].text, /Royal Bank of Canada/);
  abstained(evalRule('D-BANK-02', doc('bank_statement'), fields({ institution: 'X', institutionNumber: '828',
    transit: '10482' })));
  assert.equal(S.nameMatches('Acme Holdings Ltd', ['TD']), false);
});

test('D-PDF-01 edited after creation (signed exempt) and D-PDF-02 content after creation', () => {
  assert.equal(evalRule('D-PDF-01', doc('employment_letter'), []).status, 'passed');
  assert.equal(evalRule('D-PDF-01', doc('employment_letter', { meta: { ...META, revisions: 2 } }), []).points, 5);
  assert.equal(evalRule('D-PDF-01', doc('employment_letter', { meta: { ...META,
    modDate: '2026-03-15T06:00:01-04:00' } }), []).points, 2);
  assert.equal(evalRule('D-PDF-01', doc('employment_letter', { meta: { ...META, revisions: 2, signed: true } }), [])
    .status, 'passed');
  abstained(evalRule('D-PDF-01', doc('passport', { source: 'image' }), []));
  const mid = { ...META, creationDate: '2026-03-20T03:00:00-04:00' };
  assert.equal(evalRule('D-PDF-02', doc('bank_statement', { meta: mid }), fields({ periodEnd: '2026-03-31' })).status,
    'fired');
  assert.equal(evalRule('D-PDF-02', doc('payslip', { meta: { ...META, creationDate: '2026-03-10T06:00:00-04:00' } }),
    fields({ payDate: '2026-03-13' })).status, 'passed');
  assert.equal(evalRule('D-PDF-02', doc('credit_report'), []), null);
  assert.equal(S.epoch('2026-03-13T06:00:00-04:00'), S.epoch('2026-03-13T10:00:00+00:00'));
});

test('stage run: a scoring rule carries its points; observe mode stores a fired signal at 0 points', () => {
  const out = S.run([doc('payslip')], fields({ ...PAY, net: 2009.13 }));
  const pay = out.find((s) => s.ruleId === 'D-PAY-01');
  assert.equal(pay.status, 'fired');
  assert.equal(pay.points, 3); // B13: D-PAY-01 scores
  assert.equal(S.run([doc('payslip')], fields({ ...PAY, net: 2009.13 }), null, new Set(['D-PAY-01']))
    .find((s) => s.ruleId === 'D-PAY-01').points, 0);
});

test('ADR-005: titles, questions, evidence and reasons use neutral wording', () => {
  const BANNED = /fraud|fake|forg|suspic|reject|declin|approv|\bfail|threshold|rent-to-income|eligib/i;
  const cases = [[doc('payslip'), fields({ ...PAY, net: 2009.13, cpp: 1 })], [doc('payslip', { source: 'image' }), OCR],
    [doc('bank_statement'), statement([[-50, 960]])], [doc('passport'), fields({ ...PRINTED, sex: 'M', ...MRZ })]];
  const texts = S.RULES.flatMap((r) => [r.title, r.question]);
  for (const [d, f] of cases) for (const s of S.run([d], f)) texts.push(s.title, s.question, ...s.evidence.map((e) => e.text));
  assert.deepEqual(texts.filter((t) => BANNED.test(t)), []);
});

/* ---------- golden fixtures: B8 done-when, JS side ---------- */
const TAMPER_FOR = {
  'D-MRZ-01': 'p02--mrz_digit_break', 'D-MRZ-02': 'p06--passport_printed_number_edit', 'D-DL-01': 'p04--dl_number_day_edit',
  'D-PAY-01': 'p01--payslip_net_change', 'D-BANK-01': 'p04--bank_row_amount_edit',
  'D-PDF-02': 'p02--pdf_created_before_content', 'D-PAY-02': 'p06--payslip_cpp_shift',
  'D-BANK-02': 'p03--institution_number_mismatch', 'D-PDF-01': 'p01--pdf_incremental_amount_edit',
};
const layerPathFor = (p) => { const i = p.lastIndexOf('docs/'); return p.slice(0, i) + 'textlayer/' + p.slice(i + 5).replace(/\.[^.]+$/, '') + '.json'; };
function fixtureSignals(base) {
  const docs = readJson(path.join(base, 'expected', 'documents.json'));
  const paths = Object.fromEntries(readJson(path.join(base, 'manifest.json')).documents.map((m) => [m.id, m.path]));
  const fs2 = [];
  for (const d of docs) {
    const layer = paths[d.id].endsWith('.pdf') ? readJson(path.resolve(base, layerPathFor(paths[d.id]))) : null;
    fs2.push(...normalize.run(extract.run(d, layer), [d]));
  }
  return S.run(docs, fs2);
}

test('golden fixtures: each rule fires on its tamper variant only; silent on clean and tricky; contract-valid', () => {
  const bases = ['personas', 'variants'].flatMap((k) => fs.readdirSync(path.join(FIX, k)).sort().map((d) => path.join(FIX, k, d)));
  for (const base of bases) {
    const name = path.basename(base);
    const sigs = fixtureSignals(base);
    const fired = [...new Set(sigs.filter((s) => s.status === 'fired').map((s) => s.ruleId))].sort();
    const want = Object.entries(TAMPER_FOR).filter(([, v]) => v === name).map(([k]) => k).sort();
    assert.deepEqual(fired, want, name);
    for (const s of sigs) {
      assert.deepEqual(validate(s, SIGNAL_SCHEMA), [], `${name} ${s.ruleId}`);
      assert.equal(s.points > 0, s.status === 'fired' && S.SCORING.has(s.ruleId), `${name} ${s.ruleId} points`); // B13
    }
  }
});

// B6d: D-DL-02, shared cases with selfhost/tests/test_rules_licence_barcode.py (JS = Python).
test('D-DL-02: the licence barcode against every front (tests/parity/dl-barcode-cases.json)', () => {
  const C = readJson(path.join(REPO, 'tests', 'parity', 'dl-barcode-cases.json'));
  assert.deepEqual([rule('D-DL-02').ruleVersion, rule('D-DL-02').points], ['1', 5]);
  for (const c of C.cases) {
    const docs = [];
    const fs_ = [];
    for (const d of c.docs) {
      const back = !('front' in d) && d.id.startsWith('b');
      const source = d.source || 'image';
      docs.push(doc('drivers_licence', { id: d.id, source }));
      const values = back ? { ...C.back, ...(d.back || {}) } : { ...C.front, ...(d.front || {}) };
      const ext = back ? 'barcode/zxing@test+aamva/drivers_licence@0.1.0'
        : (source === 'image' ? 'ocr/rapidocr@test+pdf_text/drivers_licence@0.1.0' : 'pdf_text/drivers_licence@0.1.0');
      fs_.push(...fields(values, d.id).map((f) => ({ ...f, extractor: ext })));
    }
    for (const d of docs) {
      const s = evalRule('D-DL-02', d, fs_);
      const want = c.expect[d.id];
      assert.equal(s ? s.status : null, want, `${c.name}: ${d.id}`);
      if (want === 'abstained') assert.equal(s.evidence[0].text, C.reasons[c.reason]);
      if (want === 'fired' && c.evidence) assert.deepEqual(s.evidence.map((e) => e.text), c.evidence, c.name);
    }
    if (c.name === 'front PDF and back agree') {
      assert.equal(evalRule('D-DL-01', docs[1], fs_), null); // the back: D-DL-01 leaves it alone
      assert.equal(evalRule('D-DL-01', docs[0], fs_).status, 'passed');
    }
  }
});
