// Run: node --test tests/*.test.js
// js/pipeline/cross-doc-signals.js (stage 6, ADR-004 cross-document catalogue). Mirror of selfhost/tests/
// test_rules_cross_doc.py and test_cross_doc_signals_fixtures.py; JS = Python, signal for signal, is
// selfhost/tests/test_cross_doc_signals_parity.py (fixtures and every edge case below).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require(path.join(__dirname, '..', 'js', 'pipeline', 'cross-doc-signals.js'));
const resolve = require(path.join(__dirname, '..', 'js', 'pipeline', 'resolve.js'));
const extract = require(path.join(__dirname, '..', 'js', 'pipeline', 'extract.js'));
const normalize = require(path.join(__dirname, '..', 'js', 'pipeline', 'normalize.js'));
const { validate } = require('./json-schema');

const REPO = path.join(__dirname, '..');
const FIX = path.join(REPO, 'fixtures');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const SIGNAL_SCHEMA = readJson(path.join(REPO, 'schema', 'Signal.json'));

/* ---------- builders (= test_rules_cross_doc.py) ---------- */
const META = { creator: 'Issuer portal', producer: 'Issuer engine 1.0', creationDate: '2026-03-13T06:00:00-04:00',
  modDate: '2026-03-13T06:00:00-04:00', revisions: 1, signed: false };
const doc = (type, id, source = 'pdf_text', meta = null) => ({ id, type, typeConfidence: 1, source, sha256: '0'.repeat(64),
  pages: 1, pdfMeta: source === 'image' ? null : { ...META, ...(meta || {}) }, typeCues: [], typeOverriddenByUser: false });
const fieldsOf = (id, values) => Object.entries(values).filter(([, v]) => v != null).map(([k, value]) => ({ docId: id,
  name: k.replace('__', '.'), value, page: 1, bbox: [10, 10, 50, 20], extractor: 'pdf_text@test', confidence: 1,
  editedByUser: false, originalValue: null }));
const NAME = 'Émilie Josée Bélanger';
const EMP = 'Bellwood Analytics Inc.';
const passport = (kw = {}, id = 'pp') => [doc('passport', id), fieldsOf(id, { surname: 'Bélanger', givenNames: 'Émilie Josée',
  dateOfBirth: '1991-06-23', ...kw })];
const licence = (kw = {}, id = 'dl') => [doc('drivers_licence', id), fieldsOf(id, { name: NAME, dateOfBirth: '1991-06-23',
  address: '57 Juniper Hollow Crescent, Ottawa, ON K1V 0Z9', ...kw })];
const SLIP_A = { employer: EMP, employee: NAME, payDate: '2026-03-13', payPeriodStart: '2026-02-22', payPeriodEnd: '2026-03-07',
  frequency: 'biweekly', regular: 2400.0, gross: 2400.0, ytdGross: 14400.0, cpp: 134.79, ytdCpp: 808.74, ei: 39.12,
  ytdEi: 234.72, tax: 366.96, totalDeductions: 540.87, net: 1859.13 };
const SLIP_B = { ...SLIP_A, payDate: '2026-03-27', payPeriodStart: '2026-03-08', payPeriodEnd: '2026-03-21', ytdGross: 16800.0,
  ytdCpp: 943.53, ytdEi: 273.84 };
const payslip = (id, base = SLIP_A, kw = {}, meta = null) => [doc('payslip', id, 'pdf_text', meta), fieldsOf(id, { ...base, ...kw })];
function statement(id, start, end, rows, { opening = 1000.0, meta = null, holder = NAME, ...kw } = {}) {
  const v = { institution: 'Testland Savings Bank', accountHolder: holder, accountLast4: '4821', periodStart: start,
    periodEnd: end, openingBalance: opening };
  let bal = Math.round(opening * 100);
  rows.forEach((row, i) => {
    const [date, desc, amount] = row;
    bal += Math.round(amount * 100);
    v[`transactions[${i}]__date`] = date;
    v[`transactions[${i}]__description`] = desc;
    v[`transactions[${i}]__amount`] = amount;
    v[`transactions[${i}]__balance`] = row.length > 3 ? row[3] : bal / 100;
  });
  v.closingBalance = bal / 100;
  Object.assign(v, kw);
  return [doc('bank_statement', id, 'pdf_text', meta), fieldsOf(id, v)];
}
const MARCH = [['2026-03-01', 'E-TRANSFER SENT RENT', -1650.0], ['2026-03-04', 'POS PURCHASE BLUE HERON CAFE', -15.41],
  ['2026-03-13', 'PAYROLL DEP BELLWOOD ANALYTICS INC', 1859.13], ['2026-03-27', 'PAYROLL DEP BELLWOOD ANALYTICS INC', 1859.13],
  ['2026-03-31', 'MONTHLY ACCOUNT FEE', -4.95]];
const FEB = [['2026-02-01', 'E-TRANSFER SENT RENT', -1650.0], ['2026-02-13', 'PAYROLL DEP BELLWOOD ANALYTICS INC', 1859.13],
  ['2026-02-20', 'POS PURCHASE LANTERN BOOKS', -42.0], ['2026-02-27', 'PAYROLL DEP BELLWOOD ANALYTICS INC', 1859.13]];
const bsMarch = (rows = MARCH, kw = {}) => statement('bs', '2026-03-01', '2026-03-31', rows, kw);
const letter = (kw = {}, meta = null, id = 'lt') => [doc('employment_letter', id, 'pdf_text', meta), fieldsOf(id, {
  letterDate: '2026-04-10', employee: NAME, employer: EMP, annualSalary: 62400.0, hoursPerWeek: 37.5, ...kw })];
const photo = (type, id) => [doc(type, id, 'image'), []];
function kase(...parts) {
  const docs = parts.map((p) => p[0]);
  const fields = parts.flatMap((p) => p[1]);
  return [docs, fields, resolve.run(docs, fields)];
}
const rule = (id) => S.RULES.find((r) => r.ruleId === id);
const ev = (id, ...parts) => rule(id).evaluate(...kase(...parts));
function abstained(s) {
  assert.ok(s, 'a signal');
  assert.equal(s.status, 'abstained', JSON.stringify(s));
  assert.equal(s.points, 0);
  assert.equal(s.assessability, 'unassessable');
  assert.ok(s.evidence.length && s.evidence[0].text, 'an abstention carries its reason');
}
function fired(s, points) {
  assert.ok(s, 'a signal');
  assert.equal(s.status, 'fired', JSON.stringify(s));
  assert.equal(s.points, points);
  assert.ok(s.evidence.length && s.question.endsWith('?') && s.title && s.ruleVersion);
}
function passed(s) {
  assert.ok(s, 'a signal');
  assert.equal(s.status, 'passed', JSON.stringify(s));
  assert.equal(s.points, 0);
  assert.ok(s.evidence.length && s.evidence[0].text);
}
const CLEAN = () => [passport(), licence(), payslip('ps1'), payslip('ps2', SLIP_B), bsMarch(), letter()];

/* ---------- catalogue ---------- */
test('catalogue in ADR-004 order of precision; observe mode except B13 SCORING; info rules', () => {
  assert.deepEqual(S.RULES.map((r) => r.ruleId), ['X-ID-02', 'X-YTD-01', 'X-DATE-03', 'X-YTD-04', 'X-META-02', 'X-ID-01',
    'X-ID-04', 'X-PAY-01', 'X-PAY-02', 'X-INC-01', 'X-EMP-01', 'X-META-01', 'X-META-03', 'X-EMP-02']);
  assert.deepEqual([...S.SCORING].sort(), ['X-DATE-03', 'X-META-02', 'X-YTD-01', 'X-YTD-04']); // B13, 2026-12-15
  assert.deepEqual([...S.OBSERVE].sort(), S.RULES.map((r) => r.ruleId).filter((id) => !S.SCORING.has(id)).sort());
  assert.deepEqual([...S.INFO].sort(), ['X-EMP-02', 'X-META-03']);
  assert.deepEqual(S.RULES.filter((r) => r.precision === 'H').map((r) => r.ruleId).sort(),
    ['X-DATE-03', 'X-ID-02', 'X-META-02', 'X-YTD-01', 'X-YTD-04']);
  assert.notEqual(S.STAGE_VERSION, '0.0.1');
});

test('calendar helpers: days, iso, weekday, business days (= cross_common.py)', () => {
  const { days, iso, weekday, shiftBusinessDays } = S;
  assert.equal(days('1970-01-01'), 0);
  assert.equal(iso(days('2026-03-13')), '2026-03-13');
  assert.equal(days('2026-02-30'), null);
  assert.equal(days('13/03/2026'), null);
  assert.equal(days(null), null);
  assert.equal(weekday(days('2026-03-13')), 4);
  assert.equal(iso(shiftBusinessDays(days('2026-03-13'), 3)), '2026-03-18');
  assert.equal(iso(shiftBusinessDays(days('2026-03-13'), -3)), '2026-03-10');
  assert.equal(iso(shiftBusinessDays(days('2026-03-16'), -3)), '2026-03-11');
});

/* ---------- identity ---------- */
test('X-ID-02 date of birth between IDs: fires, day/month swap is 1 point, two people are X-ID-01', () => {
  passed(ev('X-ID-02', passport(), licence()));
  const s = ev('X-ID-02', passport(), licence({ dateOfBirth: '1991-06-24' }));
  fired(s, 5);
  assert.deepEqual(s.evidence.map((e) => e.text), ['Date of birth on the passport: 1991-06-23',
    "Date of birth on the driver's licence: 1991-06-24"]);
  const swap = ev('X-ID-02', passport({ dateOfBirth: '1991-03-04' }), licence({ dateOfBirth: '1991-04-03' }));
  fired(swap, 1);
  assert.match(swap.evidence[swap.evidence.length - 1].text, /swapped/);
  abstained(ev('X-ID-02', passport(), licence({ name: 'Chantal Marie Tremblay', dateOfBirth: '1980-01-01' })));
  abstained(ev('X-ID-02', passport()));
  assert.equal(ev('X-ID-02', payslip('ps1')), null);
});

test('X-ID-01 / X-ID-02 count only the ID documents that were read', () => {
  assert.equal(ev('X-ID-02', passport(), licence(), photo('drivers_licence', 'dl-photo')).evidence[0].text,
    'The date of birth agrees on 2 ID documents.');
  assert.equal(ev('X-ID-01', passport(), licence(), photo('drivers_licence', 'dl-photo')).evidence[0].text,
    'The name agrees on 2 ID documents.');
});

test('X-ID-01 names between IDs; X-ID-04 ID name vs financial documents', () => {
  passed(ev('X-ID-01', passport(), licence({ name: 'Emilie Belanger' })));
  passed(ev('X-ID-01', passport(), licence({ name: 'Émilie Josée Tremblay' })));
  const s = ev('X-ID-01', passport(), licence({ name: 'Chantal Marie Tremblay' }));
  fired(s, 4);
  assert.equal(s.evidence[1].text, "Name on the driver's licence: Chantal Marie Tremblay");
  abstained(ev('X-ID-01', passport(), photo('drivers_licence', 'dl')));
  passed(ev('X-ID-04', passport({ givenNames: 'Robert James', surname: 'MacPherson' }), bsMarch(MARCH, { holder: 'Bob MacPherson' })));
  const f = ev('X-ID-04', passport(), bsMarch(MARCH, { holder: 'Gerald Thornbury' }));
  fired(f, 3);
  assert.match(f.evidence[0].text, /matches none of the ID documents/);
  assert.equal(f.evidence[f.evidence.length - 1].text, 'Name on the passport: Émilie Josée Bélanger');
  fired(ev('X-ID-04', passport(), bsMarch(MARCH, { holder: 'Émilie Tremblay' })), 1);
  passed(ev('X-ID-04', passport(), bsMarch(MARCH, { holder: 'Émilie Bélanger and Daniel Okoro' })));
  assert.equal(ev('X-ID-04', passport()), null);
});

/* ---------- year to date ---------- */
test('X-YTD-01 progression: consecutive, gap, two jobs, new year', () => {
  passed(ev('X-YTD-01', payslip('ps1'), payslip('ps2', SLIP_B)));
  const s = ev('X-YTD-01', payslip('ps1'), payslip('ps2', SLIP_B, { ytdGross: 19200.0 }));
  fired(s, 4);
  assert.equal(s.evidence[0].docId, 'ps2');
  assert.equal(s.evidence[0].text, "Year-to-date gross on the payslip of 2026-03-27: $19,200.00. The payslip of 2026-03-13 " +
    "shows $14,400.00; plus this period's gross $2,400.00 that makes $16,800.00.");
  passed(ev('X-YTD-01', payslip('ps2', SLIP_B), payslip('ps1')));
  const gap = { ...SLIP_B, payDate: '2026-04-10', payPeriodStart: '2026-03-22', payPeriodEnd: '2026-04-04' };
  passed(ev('X-YTD-01', payslip('ps1'), payslip('ps3', gap, { ytdGross: 19200.0 })));
  assert.match(ev('X-YTD-01', payslip('ps1'), payslip('ps3', gap, { ytdGross: 15000.0 })).evidence[0].text, /at least/);
  abstained(ev('X-YTD-01', payslip('ps1'), payslip('ps9', { ...SLIP_B, employer: 'Copperkettle Bakery Co-operative Inc.',
    ytdGross: 5000.0 })));
  const jan = { ...SLIP_A, payDate: '2027-01-08', payPeriodStart: '2026-12-20', payPeriodEnd: '2027-01-02', ytdGross: 2400.0 };
  abstained(ev('X-YTD-01', payslip('ps0', { ...SLIP_A, payDate: '2026-12-25' }), payslip('ps1', jan)));
  fired(ev('X-YTD-01', payslip('ps1', { ...SLIP_A, payPeriodStart: null, payPeriodEnd: null }),
    payslip('ps2', { ...SLIP_B, payPeriodStart: null, payPeriodEnd: null, ytdGross: 16900.0 })), 4);
  abstained(ev('X-YTD-01', payslip('ps1', SLIP_A, { ytdGross: '1,4OO.00' }), payslip('ps2', SLIP_B)));
});

test('X-YTD-04 CPP / EI over the maximum or not progressing', () => {
  passed(ev('X-YTD-04', payslip('ps1'), payslip('ps2', SLIP_B)));
  const stall = ev('X-YTD-04', payslip('ps1'), payslip('ps2', SLIP_B, { ytdCpp: 808.74 }));
  fired(stall, 2);
  assert.ok(stall.evidence[0].text.startsWith('Year-to-date CPP on the payslip of 2026-03-27: $808.74.'));
  assert.match(ev('X-YTD-04', payslip('ps1', SLIP_A, { ytdEi: 1200.0 })).evidence[0].text,
    /more than the 2026 annual maximum of \$1,123\.07/);
  passed(ev('X-YTD-04', payslip('ps1', SLIP_A, { ytdGross: 80000.0, ytdCpp: 4500.0 })));
  abstained(ev('X-YTD-04', payslip('ps1', SLIP_A, { payDate: '2031-01-09' })));
});

/* ---------- statements and deposits ---------- */
test('X-DATE-03 overlapping statements with different balances', () => {
  const feb = statement('feb', '2026-02-01', '2026-02-28', FEB, { opening: 3000.0 });
  const mar = statement('mar', '2026-03-01', '2026-03-31', MARCH, { opening: 5026.26 });
  passed(ev('X-DATE-03', feb, mar));
  const mid = FEB.slice(1).concat(MARCH.slice(0, 3));
  passed(ev('X-DATE-03', feb, statement('mid', '2026-02-10', '2026-03-14', mid, { opening: 1350.0 })));
  const s = ev('X-DATE-03', feb, statement('mid', '2026-02-10', '2026-03-14', mid, { opening: 2850.0 }), mar);
  fired(s, 5);
  assert.deepEqual(s.evidence.map((e) => e.docId), ['feb', 'mid', 'mid', 'mar']);
  assert.equal(s.evidence[0].text, '2026-02-13: the bank statement of 2026-02-01 to 2026-02-28 shows a balance of $3,209.13 ' +
    'at the end of the day');
  const pending = statement('x', '2026-02-10', '2026-02-28', [['2026-02-11', 'POS PURCHASE PENDING', -10.0]].concat(FEB.slice(1)),
    { opening: 1360.0 });
  abstained(ev('X-DATE-03', feb, pending));
  passed(ev('X-DATE-03', feb, statement('sav', '2026-02-01', '2026-02-28', [['2026-02-13', 'TRANSFER IN', 100.0]],
    { opening: 9000.0, accountLast4: '9999' })));
  abstained(ev('X-DATE-03', feb));
});

test('X-PAY-01 net pay in bank credits: found, missing, split, window, tolerance, one credit per payslip', () => {
  passed(ev('X-PAY-01', payslip('ps1'), payslip('ps2', SLIP_B), bsMarch()));
  const s = ev('X-PAY-01', payslip('ps1'), payslip('ps2', SLIP_B, { net: 2009.13 }), bsMarch());
  fired(s, 3);
  assert.equal(s.evidence[0].text, 'Net pay $2,009.13 on the payslip of 2026-03-27: no credit of that amount (within $1.00, ' +
    'or two same-day credits adding up to it) on the bank statements from 2026-03-24 to 2026-04-01.');
  const split = MARCH.slice(0, 3).concat([['2026-03-27', 'PAYROLL DEP BELLWOOD ANALYTICS INC', 1459.13],
    ['2026-03-27', 'PAYROLL DEP BELLWOOD ANALYTICS INC', 400.0]], MARCH.slice(4));
  passed(ev('X-PAY-01', payslip('ps1'), payslip('ps2', SLIP_B), bsMarch(split)));
  const moved = (d) => MARCH.filter((r) => r[0] !== '2026-03-13').concat([[d, 'PAYROLL DEP BELLWOOD', 1859.13]])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  passed(ev('X-PAY-01', payslip('ps1'), bsMarch(moved('2026-03-18'))));
  fired(ev('X-PAY-01', payslip('ps1'), bsMarch(moved('2026-03-19'))), 3);
  passed(ev('X-PAY-01', payslip('ps1', SLIP_A, { net: 1860.0 }), bsMarch()));
  fired(ev('X-PAY-01', payslip('ps1'), payslip('ps2', { ...SLIP_B, payDate: '2026-03-13' }), bsMarch()), 3);
  abstained(ev('X-PAY-01', payslip('ps1'), statement('bs', '2026-02-01', '2026-02-28', FEB)));
  abstained(ev('X-PAY-01', payslip('ps1'), bsMarch(MARCH, { 'transactions[1]__amount': null })));
  assert.equal(ev('X-PAY-01', payslip('ps1')), null);
});

test('X-PAY-02 deposit payer vs employer; payroll providers abstain', () => {
  passed(ev('X-PAY-02', payslip('ps1'), bsMarch()));
  const other = MARCH.map(([d, desc, a]) => [d, desc.replace('BELLWOOD ANALYTICS INC', 'QUILLFEATHER HOLDINGS LTD'), a]);
  const s = ev('X-PAY-02', payslip('ps1'), bsMarch(other));
  fired(s, 2);
  assert.equal(s.evidence[0].text, 'Employer on the payslip of 2026-03-13: Bellwood Analytics Inc.');
  assert.match(s.evidence[1].text, /PAYROLL DEP QUILLFEATHER HOLDINGS LTD/);
  abstained(ev('X-PAY-02', payslip('ps1'), bsMarch(MARCH.map(([d, desc, a]) => [d, desc.replace('BELLWOOD ANALYTICS INC',
    'MAPLE PAYROLL CO'), a]))));
});

/* ---------- employment ---------- */
test('X-INC-01 letter salary vs payslips (20%), X-EMP-01 employer conflict, X-EMP-02 free mail (info)', () => {
  passed(ev('X-INC-01', letter(), payslip('ps1'), payslip('ps2', SLIP_B)));
  const s = ev('X-INC-01', letter({ annualSalary: 81120.0 }), payslip('ps1'), payslip('ps2', SLIP_B));
  fired(s, 2);
  assert.equal(s.evidence[0].text, 'Employment letter: $81,120.00 a year');
  assert.equal(s.evidence[1].text, 'Payslip of 2026-03-13: bi-weekly regular pay $2,400.00, about $62,400.00 a year');
  passed(ev('X-INC-01', letter({ annualSalary: 74880.0 }), payslip('ps1')));
  fired(ev('X-INC-01', letter({ annualSalary: 74881.0 }), payslip('ps1')), 2);
  abstained(ev('X-INC-01', letter({ employer: 'Ashgrove Distribution Ltd.' }), payslip('ps1')));
  const e = ev('X-EMP-01', letter({ employer: 'Ashgrove Distribution Ltd.' }), payslip('ps1'), payslip('ps2', SLIP_B));
  fired(e, 3);
  assert.deepEqual(e.evidence.map((x) => x.docId), ['lt', 'ps1', 'ps2']);
  passed(ev('X-EMP-01', letter(), payslip('ps1'), payslip('ps9', { ...SLIP_B, employer: 'Copperkettle Bakery Co-operative Inc.' })));
  abstained(ev('X-EMP-01', payslip('ps1')));
  const m = ev('X-EMP-02', letter({ contactEmail: 'hr.bellwood@gmail.com', contactDomain: 'gmail.com' }));
  assert.equal(m.status, 'fired');
  assert.equal(m.points, 0);
  passed(ev('X-EMP-02', letter({ contactEmail: 'hr@bellwood.example', contactDomain: 'bellwood.example' })));
});

/* ---------- file metadata ---------- */
const EDITOR = { creator: 'PageSmith Editor 3.1', producer: 'PageSmith Editor 3.1 (synthetic)',
  creationDate: '2026-04-14T21:00:00-04:00', modDate: '2026-04-14T21:00:00-04:00' };
test('X-META-01 same editing tool within 24 h across issuers; X-META-02 shared font subsets; X-META-03 copies (info)', () => {
  passed(ev('X-META-01', payslip('ps1'), bsMarch()));
  const s = ev('X-META-01', payslip('ps1', SLIP_A, {}, EDITOR), bsMarch(MARCH, { meta: { ...EDITOR,
    creationDate: '2026-04-14T21:42:00-04:00', modDate: '2026-04-14T21:42:00-04:00' } }));
  fired(s, 3);
  assert.equal(s.evidence[0].text, 'The payslip of 2026-03-13 was made with PageSmith Editor 3.1 (synthetic), created ' +
    '2026-04-14T21:00:00-04:00');
  abstained(ev('X-META-01', payslip('ps1', SLIP_A, {}, EDITOR), letter({}, EDITOR)));
  const word = { creator: 'Microsoft Word', producer: 'Microsoft: Print To PDF', creationDate: '2026-04-14T21:00:00-04:00',
    modDate: '2026-04-14T21:00:00-04:00' };
  passed(ev('X-META-01', payslip('ps1', SLIP_A, {}, word), letter({ employer: 'Ashgrove Distribution Ltd.' }, word)));
  fired(ev('X-META-01', payslip('ps1', SLIP_A, {}, word), bsMarch(MARCH, { meta: word })), 3);
  const vera = 'AAAAAA+BitstreamVeraSans-Roman AAAAAB+BitstreamVeraSans-Bold';
  const f = ev('X-META-02', payslip('ps1', SLIP_A, {}, { fontSubsets: vera }), bsMarch(MARCH, { meta: { producer: 'Bank engine 7',
    fontSubsets: vera } }));
  fired(f, 3);
  assert.equal(f.evidence[0].text, 'The payslip of 2026-03-13 and the bank statement of 2026-03-01 to 2026-03-31 embed the same ' +
    'font subsets (AAAAAA+BitstreamVeraSans-Roman, AAAAAB+BitstreamVeraSans-Bold), while their files name different ' +
    'software (Issuer engine 1.0; Bank engine 7)');
  abstained(ev('X-META-02', payslip('ps1', SLIP_A, {}, { fontSubsets: vera }), bsMarch(MARCH, { meta: { fontSubsets: vera } })));
  abstained(ev('X-META-02', payslip('ps1'), bsMarch()));
  const chrome = { creator: 'Mozilla/5.0 Chrome/131.0', producer: 'Skia/PDF m131' };
  const c = ev('X-META-03', payslip('ps1', SLIP_A, {}, chrome), photo('bank_statement', 'bs'));
  assert.equal(c.status, 'fired');
  assert.equal(c.points, 0);
  assert.match(c.evidence[0].text, /1 photo, 1 printout/);
});

/* ---------- stage ---------- */
test('stage: observe mode stores fired signals at 0 points; observe off counts them; info rules always 0', () => {
  const [docs, fields, comps] = kase(passport(), licence({ dateOfBirth: '1991-06-24' }));
  assert.equal(S.run(docs, fields, comps).find((s) => s.ruleId === 'X-ID-02').points, 0);
  assert.equal(S.run(docs, fields, comps, new Set()).find((s) => s.ruleId === 'X-ID-02').points, 5);
  const [d2, f2, c2] = kase(letter({ contactEmail: 'a@gmail.com', contactDomain: 'gmail.com' }), payslip('ps1'));
  assert.equal(S.run(d2, f2, c2, new Set()).find((s) => s.ruleId === 'X-EMP-02').points, 0);
});

test('stage: a clean application stores every rule, fires nothing, is pure and contract-valid', () => {
  const [docs, fields, comps] = kase(...CLEAN());
  const before = JSON.stringify(fields);
  const out = S.run(docs, fields, comps);
  assert.deepEqual(out.map((s) => s.ruleId), S.RULES.map((r) => r.ruleId));
  assert.deepEqual(out.filter((s) => s.status === 'fired'), []);
  assert.deepEqual(S.run(docs, fields, comps), out);
  assert.equal(JSON.stringify(fields), before);
  for (const s of out) assert.deepEqual(validate(s, SIGNAL_SCHEMA), [], s.ruleId);
  // the agreement levels come from stage 4: a Comparison says conflict, the rule follows it
  const forced = comps.map((c) => (c.field === 'name' && [c.docA, c.docB].sort().join() === 'dl,pp' ? { ...c, level: 'conflict' } : c));
  assert.equal(S.run(docs, fields, forced).find((s) => s.ruleId === 'X-ID-01').status, 'fired');
});

const BANNED = /fraud|fake|forg|suspic|reject|declin|approv|\bfail|threshold|rent-to-income|eligib/i;
test('user-facing text is neutral (ADR-005) and never about income amounts or sources (ADR-004 "Never")', () => {
  const texts = S.RULES.flatMap((r) => [r.title, r.question]);
  const broken = [passport(), licence({ name: 'Chantal Tremblay', dateOfBirth: '1991-06-24' }), payslip('ps1', SLIP_A, {}, EDITOR),
    payslip('ps2', SLIP_B, { ytdGross: 1.0, ytdCpp: 1.0, net: 1.0 }),
    bsMarch(MARCH, { meta: { ...EDITOR, fontSubsets: 'AAAAAA+X' }, holder: 'Gerald Thornbury' }),
    letter({ annualSalary: 99999.0, employer: 'Ashgrove Ltd', contactDomain: 'gmail.com' })];
  for (const parts of [broken, CLEAN(), [passport()]]) {
    for (const s of S.run(...kase(...parts))) texts.push(s.title, s.question, ...s.evidence.map((e) => e.text));
  }
  assert.deepEqual(texts.filter((t) => BANNED.test(t)), []);
  const odsp = [['2026-03-01', 'E-TRANSFER SENT RENT', -985.0], ['2026-03-31', 'GOVT DEP ONT ODSP', 1408.0]];
  const out = S.run(...kase(passport(), licence(), statement('bs', '2026-03-01', '2026-03-31', odsp)));
  assert.deepEqual(out.filter((s) => s.status === 'fired'), []);
});

/* ---------- golden fixtures: B8 done-when, JS side ---------- */
const TAMPER_FOR = {
  'X-ID-02': 'p05--second_id_dob_change', 'X-YTD-01': 'p02--ytd_break', 'X-DATE-03': 'p01--overlapping_statements_balance',
  'X-YTD-04': 'p05--ytd_cpp_stall', 'X-META-02': 'p06--shared_font_subsets', 'X-ID-01': 'p01--second_id_name_change',
  'X-ID-04': 'p04--financial_name_change', 'X-PAY-01': 'p02--remove_deposit', 'X-PAY-02': 'p01--deposit_payer_conflict',
  'X-INC-01': 'p06--letter_salary_inflated', 'X-EMP-01': 'p02--letter_employer_change', 'X-META-01': 'p01--same_session_issuers',
};
const ALSO = { 'p01--payslip_net_change': ['X-PAY-01'] }; // net pay edited: not in the bank credits either
const layerPathFor = (p) => { const i = p.lastIndexOf('docs/'); return p.slice(0, i) + 'textlayer/' + p.slice(i + 5).replace(/\.[^.]+$/, '') + '.json'; };
function fixtureSignals(base) {
  const manifest = readJson(path.join(base, 'manifest.json')).documents;
  const paths = Object.fromEntries(manifest.map((m) => [m.id, m.path]));
  const primary = new Set(manifest.filter((m) => (m.role || 'primary') === 'primary').map((m) => m.id));
  const docs = readJson(path.join(base, 'expected', 'documents.json')).filter((d) => primary.has(d.id));
  const fields = [];
  for (const d of docs) {
    const layer = paths[d.id].endsWith('.pdf') ? readJson(path.resolve(base, layerPathFor(paths[d.id]))) : null;
    fields.push(...normalize.run(extract.run(d, layer), [d]));
  }
  return S.run(docs, fields, resolve.run(docs, fields));
}

test('golden fixtures: each rule fires on its tamper variant only; silent on clean and tricky; contract-valid', () => {
  const bases = ['personas', 'variants'].flatMap((k) => fs.readdirSync(path.join(FIX, k)).sort().map((d) => path.join(FIX, k, d)));
  assert.ok(bases.length >= 35);
  for (const base of bases) {
    const name = path.basename(base);
    const sigs = fixtureSignals(base);
    const got = [...new Set(sigs.filter((s) => s.status === 'fired').map((s) => s.ruleId))].sort();
    const want = Object.entries(TAMPER_FOR).filter(([, v]) => v === name).map(([k]) => k).concat(ALSO[name] || []).sort();
    assert.deepEqual(got, want, name);
    for (const s of sigs) {
      assert.deepEqual(validate(s, SIGNAL_SCHEMA), [], `${name} ${s.ruleId}`);
      assert.equal(s.points > 0, s.status === 'fired' && S.SCORING.has(s.ruleId), `${name} ${s.ruleId} points`); // B13
    }
  }
});
