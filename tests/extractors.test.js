// Run: node --test tests/*.test.js
// Guards the document readers in index.html (ID, payslip, bank statement) against regressions.
// Tests marked { todo } document known gaps from issue #1: they run, but don't fail the suite.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadExtractors } = require('./load-extractors');
const F = require('./fixtures/documents');

const X = loadExtractors();
const plain = (o) => JSON.parse(JSON.stringify(o)); // objects from the vm realm → plain objects
const classify = (lines, file) => X.classifyDoc(lines.join(' '), file, lines);
const csvLines = (text) => text.split('\n');

test('text helpers', async (t) => {
  await t.test('numbers with thousands separators and dollar signs', () => {
    assert.deepEqual(plain(X.numsIn('Gross $2,400.00 YTD 14,400.00')), [2400, 14400]);
    assert.equal(X.dnum('$1,916.14'), 1916.14);
    assert.equal(X.dnum(null), null);
  });
  await t.test('dates in ISO, text-month and unambiguous d/m/y forms', () => {
    assert.equal(X.firstDate('Pay Date: 2026-03-20'), '2026-03-20');
    assert.equal(X.firstDate('Jan 15, 2026'), '2026-01-15');
    assert.equal(X.firstDate('15 March 2026'), '2026-03-15');
    assert.equal(X.firstDate('25/03/2026'), '2026-03-25');
    assert.equal(X.firstDate('03/05/2026'), null, 'ambiguous d/m vs m/d is not guessed');
  });
  await t.test('name matching tolerates order, case and accents', () => {
    assert.equal(X.nameMatch('Marie Claire Tremblay', 'TREMBLAY MARIE-CLAIRE'), 'match');
    assert.equal(X.nameMatch('José Álvarez', 'Jose Alvarez'), 'match');
    assert.equal(X.nameMatch('Daniel Okafor', 'Daniel Smith'), 'partial');
    assert.equal(X.nameMatch('Daniel Okafor', 'Wei Chen'), 'mismatch');
  });
  await t.test('pdf.js text items become lines top-to-bottom, left-to-right', () => {
    const items = [
      { str: 'Net Pay', x: 10, y: 100 }, { str: '1,916.14', x: 200, y: 100.8 },
      { str: 'Gross Pay', x: 10, y: 120 }, { str: '2,400.00', x: 200, y: 120 },
    ];
    assert.deepEqual(plain(X.itemsToLines(items)), ['Gross Pay 2,400.00', 'Net Pay 1,916.14']);
  });
  await t.test('CSV parser handles quotes, embedded commas and CRLF', () => {
    const rows = X.parseCsv2('Date,Description,Amount\r\n2026-03-01,"Smith, J ""rent""",-10.00\r\n');
    assert.deepEqual(plain(rows), [['Date', 'Description', 'Amount'], ['2026-03-01', 'Smith, J "rent"', '-10.00']]);
  });
});

test('ID documents', async (t) => {
  await t.test('Ontario driver licence front: kind, name from SURNAME, GIVEN, expiry', () => {
    assert.equal(classify(F.licenceOn, 'licence.jpg'), 'id');
    const f = plain(X.xId(F.licenceOn));
    assert.equal(f.kind, 'Ontario driver licence');
    assert.equal(f.name, 'Marie Claire Tremblay');
    assert.equal(f.expiry, '2026-09-30');
    assert.equal(f.nameGuess, undefined);
  });
  await t.test('licence with a Name: label falls back to a flagged name guess', () => {
    const f = plain(X.xId(F.licenceLabelOnly));
    assert.equal(f.name, 'Priya Raman');
    assert.equal(f.nameGuess, true);
    assert.equal(f.expiry, '2027-01-15');
    const r = plain(X.extractDoc('id', F.licenceLabelOnly, 'id.jpg'));
    assert.deepEqual(r.guess, { name: true });
  });
  await t.test('passport MRZ (TD3) with valid check digits', () => {
    assert.equal(classify(F.passportMrz, 'passport.jpg'), 'id');
    assert.deepEqual(plain(X.xId(F.passportMrz)),
      { kind: 'Passport', name: 'Anna Maria Eriksson', expiry: '2012-04-15', mrzValid: true, country: 'UTO' });
  });
  await t.test('PR card MRZ (TD1)', () => {
    const f = plain(X.xId(F.prCardTd1));
    assert.equal(f.kind, 'Permanent resident card');
    assert.equal(f.name, 'Anna Maria Eriksson');
    assert.equal(f.mrzValid, true);
  });
  await t.test('a tampered MRZ digit fails the check-digit test', () => {
    const bad = [F.passportMrz[1], F.passportMrz[2].replace('7408122', '7408123')];
    assert.equal(plain(X.parseMrz(bad)).mrzValid, false);
  });
  await t.test('licence number, date of birth and address', { todo: 'issue #1 gap 2: not extracted yet' }, () => {
    const f = plain(X.xId(F.licenceOn));
    assert.ok(f.number && f.dob && f.address);
  });
});

test('payslips', async (t) => {
  await t.test('bi-weekly earnings statement: every figure', () => {
    assert.equal(classify(F.paystubBiweekly, 'stub.pdf'), 'paystub');
    const { f, notes } = plain(X.xPaystub(F.paystubBiweekly));
    assert.equal(f.employer, 'Northwind Logistics Inc.');
    assert.equal(f.employee, 'Daniel Okafor');
    assert.equal(f.gross, 2400);
    assert.equal(f.ytd, 14400);
    assert.equal(f.net, 1916.14);
    assert.equal(f.deductions, 483.86);
    assert.equal(f.cpp, 134.74);
    assert.equal(f.ei, 39.12);
    assert.equal(f.tax, 310);
    assert.equal(f.rate, 30);
    assert.equal(f.hours, 80);
    assert.equal(f.periodStart, '2026-03-02');
    assert.equal(f.periodEnd, '2026-03-15');
    assert.equal(f.payDate, '2026-03-20');
    assert.equal(f.freq, 'biweekly');
    assert.equal(f.monthly, 5200);
    assert.deepEqual(notes, [], 'a consistent payslip raises no flags');
  });
  await t.test('semi-monthly stub with text dates', () => {
    assert.equal(classify(F.paystubSemiMonthly, 'stub.pdf'), 'paystub');
    const { f } = plain(X.xPaystub(F.paystubSemiMonthly));
    assert.equal(f.employee, 'Wei Chen');
    assert.equal(f.gross, 3125);
    assert.equal(f.net, 2410.55);
    assert.equal(f.periodStart, '2026-01-01');
    assert.equal(f.periodEnd, '2026-01-15');
    assert.equal(f.freq, 'semimonthly');
    assert.equal(f.monthly, 6250);
  });
  await t.test('net higher than gross is flagged', () => {
    const { f, notes } = plain(X.xPaystub(F.paystubMonthlyBad));
    assert.equal(f.employer, 'Lakeside Dental Group');
    assert.equal(f.employee, 'Sofia Marquez');
    assert.equal(f.freq, 'monthly');
    assert.ok(notes.some((n) => n.lvl === 'bad' && /Net pay is higher than gross/.test(n.txt)));
  });
  await t.test('gross minus deductions not equal to net is flagged', () => {
    const lines = F.paystubBiweekly.map((l) => (l.startsWith('Net Pay') ? 'Net Pay 1,990.00' : l));
    const { notes } = plain(X.xPaystub(lines));
    assert.ok(notes.some((n) => n.lvl === 'bad' && /does not equal net/.test(n.txt)));
  });
  await t.test('CPP far from the 2026 rate is flagged', () => {
    const lines = F.paystubBiweekly.map((l) => (l.startsWith('CPP') ? 'CPP 20.00' : l));
    const { notes } = plain(X.xPaystub(lines));
    assert.ok(notes.some((n) => /CPP deducted/.test(n.txt)));
  });
  await t.test('"Statement of Earnings" stub is recognised as a payslip',
    { todo: 'classifier scores this layout 2 (needs 3) and calls it "other"' }, () => {
      assert.equal(classify(F.paystubMonthlyBad, 'stub.pdf'), 'paystub');
    });
});

test('bank statements', async (t) => {
  await t.test('CSV export with separate withdrawal/deposit columns', () => {
    const rows = X.parseCsv2(F.bankCsv);
    assert.equal(X.classifyDoc(F.bankCsv, 'statement.csv', csvLines(F.bankCsv)), 'bank');
    const { f, notes } = plain(X.xBank(csvLines(F.bankCsv), 'statement.csv', rows));
    assert.equal(f.txCount, 4);
    assert.equal(f.periodStart, '2026-03-06');
    assert.equal(f.periodEnd, '2026-03-22');
    assert.equal(f.payrollCount, 2);
    assert.deepEqual(f.payroll, [{ d: '2026-03-06', amt: 1916.14 }, { d: '2026-03-20', amt: 1916.14 }]);
    assert.equal(f.payrollMonthly, 3832.28);
    assert.ok(f.nsf >= 1);
    assert.ok(notes.some((n) => /NSF/.test(n.txt)));
  });
  await t.test('PDF statement, ISO dates: payroll deposits found', () => {
    assert.equal(classify(F.bankPdf, 'statement.pdf'), 'bank');
    const { f } = plain(X.xBank(F.bankPdf, 'statement.pdf'));
    assert.equal(f.txCount, 3);
    assert.equal(f.payrollCount, 2);
    assert.equal(f.payrollMonthly, 3832.28);
    assert.equal(f.nsf, 0);
  });
  await t.test('PDF statement, text-month dates: salary deposit found', () => {
    const { f } = plain(X.xBank(F.bankPdfTextDates, 'statement.pdf'));
    assert.equal(f.txCount, 3);
    assert.equal(f.periodStart, '2026-03-03');
    assert.deepEqual(f.payroll, [{ d: '2026-03-15', amt: 3000 }]);
  });
  await t.test('NSF lines in a CSV are counted once',
    { todo: 'CSV lines are counted twice (raw line + parsed row): 1 NSF row reports 2' }, () => {
      const { f } = plain(X.xBank(csvLines(F.bankCsv), 'statement.csv', X.parseCsv2(F.bankCsv)));
      assert.equal(f.nsf, 1);
    });
  await t.test('"Transaction Date" header is not taken as the description column',
    { todo: 'description regex matches "transaction", so the date column is read as the description' }, () => {
      const rows = X.parseCsv2(F.bankCsvSignedAmount);
      const { f } = plain(X.xBank(csvLines(F.bankCsvSignedAmount), 'statement.csv', rows));
      assert.equal(f.payrollCount, 1);
    });
  await t.test('chequing statement with text-month dates is classified as bank',
    { todo: 'classifier scores this layout 2 (needs 3)' }, () => {
      assert.equal(classify(F.bankPdfTextDates, 'statement.pdf'), 'bank');
    });
  await t.test('full transaction list is returned for the doc card',
    { todo: 'issue #1 gap 3: only counts and the first 12 payroll deposits are kept' }, () => {
      const { f } = plain(X.xBank(F.bankPdf, 'statement.pdf'));
      assert.equal((f.transactions || []).length, 3);
    });
});
