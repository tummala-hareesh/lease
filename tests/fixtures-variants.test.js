// Run: node --test tests/*.test.js
// B4 (ADR-007 7b): every variant names only rules from the ADR-004 catalogue; tamper variants fire their signal and
// nothing else; tricky variants fire nothing. Also checks the browser's MRZ parser agrees with the fixtures.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadExtractors } = require('./load-extractors');

const FIX = path.join(__dirname, '..', 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const X = loadExtractors();

// ADR-004 "Signals catalogue v1" (docs/pipeline.md, Signals and scoring), hardcoded on purpose: a renamed or new rule
// must be added here deliberately.
const ADR_004 = [
  'D-MRZ-01', 'D-MRZ-02', 'D-DL-01', 'D-DL-02', 'D-PAY-01', 'D-PAY-02', 'D-BANK-01', 'D-BANK-02', 'D-PDF-01',
  'D-PDF-02',
  'X-ID-01', 'X-ID-02', 'X-ID-04', 'X-PAY-01', 'X-PAY-02', 'X-YTD-01', 'X-YTD-04', 'X-INC-01', 'X-EMP-01',
  'X-META-01', 'X-META-02', 'X-DATE-03',
];

const TAMPER = {
  pdf_incremental_amount_edit: ['D-PDF-01'], mrz_digit_break: ['D-MRZ-01'], second_id_dob_change: ['X-ID-02'],
  payslip_net_change: ['D-PAY-01', 'X-PAY-01'], ytd_break: ['X-YTD-01'], same_session_issuers: ['X-META-01'],
  overlapping_statements_balance: ['X-DATE-03'], remove_deposit: ['X-PAY-01'],
  passport_printed_number_edit: ['D-MRZ-02'], dl_number_day_edit: ['D-DL-01', 'D-DL-02'], payslip_cpp_shift: ['D-PAY-02'],
  bank_row_amount_edit: ['D-BANK-01'], institution_number_mismatch: ['D-BANK-02'],
  pdf_created_before_content: ['D-PDF-02'],
  second_id_name_change: ['X-ID-01'], financial_name_change: ['X-ID-04'], ytd_cpp_stall: ['X-YTD-04'],
  letter_salary_inflated: ['X-INC-01'], letter_employer_change: ['X-EMP-01'], deposit_payer_conflict: ['X-PAY-02'],
  shared_font_subsets: ['X-META-02'],
};
const TRICKY = ['signed_pdf', 'word_print_letter', 'adp_payer', 'split_deposit', 'bonus_stub', 'odsp_income',
  'nickname_transliteration', 'two_employers_cpp', 'dl_reissued_back'];

const variants = () => fs.readdirSync(path.join(FIX, 'variants')).sort()
  .map((d) => ({ dir: path.join(FIX, 'variants', d), meta: readJson(path.join(FIX, 'variants', d, 'variant.json')) }));

test('ADR-004 list in this test matches the rule table in docs/pipeline.md', () => {
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'pipeline.md'), 'utf8');
  // Only the rule table: from the section heading to the bands paragraph.
  const sec = doc.slice(doc.indexOf('Signals and scoring (ADR-004)'), doc.indexOf('**Bands:**'));
  assert.ok(sec.length > 100, 'rule table found');
  const ids = [...new Set(sec.match(/\b[DX]-[A-Z]+-\d\d\b/g))];
  assert.deepEqual([...ids].sort(), [...ADR_004].sort());
});

test('every variant uses only ADR-004 rule ids', () => {
  const vs = variants();
  assert.ok(vs.length >= 8);
  for (const { dir, meta } of vs) {
    for (const key of ['expectedSignals', 'mustNotFire', 'expectedAbstain']) {
      for (const id of meta[key] || []) assert.ok(ADR_004.includes(id), `${path.basename(dir)} ${key}: ${id}`);
    }
    for (const s of readJson(path.join(dir, 'expected', 'signals.json'))) {
      assert.ok(ADR_004.includes(s.ruleId), `${path.basename(dir)} signals: ${s.ruleId}`);
    }
  }
});

test('tamper variants fire their signal and nothing else; tricky variants fire nothing', () => {
  for (const { dir, meta } of variants()) {
    const name = path.basename(dir);
    assert.equal(name, `${meta.persona}--${meta.operator}`);
    const fired = readJson(path.join(dir, 'expected', 'signals.json')).filter((s) => s.status === 'fired')
      .map((s) => s.ruleId).sort();
    if (meta.kind === 'tamper') {
      assert.deepEqual([...meta.expectedSignals].sort(), [...TAMPER[meta.operator]].sort(), name);
      assert.deepEqual([...meta.mustNotFire].sort(), ADR_004.filter((r) => !meta.expectedSignals.includes(r)).sort());
    } else {
      assert.equal(meta.kind, 'tricky');
      assert.ok(TRICKY.includes(meta.operator), name);
      assert.deepEqual(meta.expectedSignals, []);
      assert.deepEqual([...meta.mustNotFire].sort(), [...ADR_004].sort());
    }
    assert.deepEqual(fired, [...meta.expectedSignals].sort(), name);
  }
});

const mrzOf = (dir) => {
  const f = readJson(path.join(dir, 'expected', 'fields.json')).find((x) => x.docId === 'passport' && x.name === 'mrz');
  return f.value.split('\n');
};

test('browser MRZ parser agrees: clean personas valid, mrz_digit_break invalid', () => {
  for (const d of fs.readdirSync(path.join(FIX, 'personas'))) {
    const r = X.parseMrz(mrzOf(path.join(FIX, 'personas', d)));
    assert.ok(r && r.mrzValid, d);
  }
  const v = variants().find((x) => x.meta.operator === 'mrz_digit_break');
  assert.ok(v, 'mrz_digit_break variant exists');
  assert.equal(X.parseMrz(mrzOf(v.dir)).mrzValid, false);
});
