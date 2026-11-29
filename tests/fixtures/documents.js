// Synthetic document text (as lines, the way pdf.js / OCR hand them to the extractors).
// All people, employers and numbers are made up.
'use strict';

module.exports = {
  licenceOn: [
    'ONTARIO',
    "DRIVER'S LICENCE / PERMIS DE CONDUIRE",
    'TREMBLAY, MARIE CLAIRE',
    '123 MAPLE AVE',
    'TORONTO, ON M4B 1B3',
    'DD/REF 1234567890',
    'CLASS G SEX F HT 165 cm',
    'ISS 2021/03/14 EXP 2026/09/30',
  ],
  licenceLabelOnly: [
    'Ontario Driver Licence',
    'Name: Priya Raman',
    'Expiry: 2027-01-15',
  ],
  passportMrz: [
    'PASSPORT',
    'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
    'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
  ],
  prCardTd1: [
    'PERMANENT RESIDENT CARD',
    'I<UTOD231458907<<<<<<<<<<<<<<<',
    '7408122F1204159UTO<<<<<<<<<<<6',
    'ERIKSSON<<ANNA<MARIA<<<<<<<<<<',
  ],

  // Payslip layout 1: label-per-line with current + YTD columns.
  paystubBiweekly: [
    'Northwind Logistics Inc.',
    'Earnings Statement',
    'Employee Name: Daniel Okafor',
    'Pay Period: 2026-03-02 to 2026-03-15',
    'Pay Date: 2026-03-20',
    'Pay frequency: Bi-weekly',
    'Rate 30.00 Hours 80.00',
    'Gross Pay 2,400.00 14,400.00',
    'CPP 134.74',
    'EI 39.12',
    'Income Tax 310.00',
    'Total Deductions 483.86',
    'Net Pay 1,916.14',
  ],
  // Payslip layout 2: monthly salary, "Employer:" label, net > gross (a tampering sign).
  paystubMonthlyBad: [
    'Employer: Lakeside Dental Group',
    'Statement of Earnings',
    'Employee: Sofia Marquez',
    'Period ending 2026-02-28',
    'Monthly',
    'Total Earnings 5,000.00',
    'Net Pay 5,400.00',
  ],
  // Payslip layout 3: semi-monthly, text dates.
  paystubSemiMonthly: [
    'City of Hamilton',
    'Pay Stub',
    'Employee Name: Wei Chen',
    'Pay period Jan 1, 2026 - Jan 15, 2026',
    'Semi-monthly',
    'Gross Earnings $3,125.00',
    'Net Pay $2,410.55',
  ],

  bankCsv: [
    'Date,Description,Withdrawals,Deposits,Balance',
    '2026-03-01,Opening balance,,,1000.00',
    '2026-03-06,PAYROLL NORTHWIND LOGISTICS,,1916.14,2916.14',
    '2026-03-08,RENT E-TRANSFER,1800.00,,1116.14',
    '2026-03-20,PAYROLL NORTHWIND LOGISTICS,,1916.14,3032.28',
    '2026-03-22,NSF FEE,48.00,,2984.28',
  ].join('\n'),
  bankCsvSignedAmount: [
    'Transaction Date,Details,Amount',
    '03/05/2026,DIRECT DEP ACME CORP,2100.00',
    '03/09/2026,GROCERY STORE,-120.45',
  ].join('\n'),
  // PDF statement layout 1: date description amount balance.
  bankPdf: [
    'Account Statement',
    'Statement period 2026-03-01 to 2026-03-31',
    '2026-03-06 PAYROLL DEPOSIT NORTHWIND 1,916.14 2,916.14',
    '2026-03-10 POS PURCHASE GROCERY 85.20 2,830.94',
    '2026-03-20 PAYROLL DEPOSIT NORTHWIND 1,916.14 4,747.08',
  ],
  // PDF statement layout 2: text-month dates.
  bankPdfTextDates: [
    'Chequing account statement',
    'Mar 3, 2026 E-TRANSFER RECEIVED 250.00 1,250.00',
    'Mar 15, 2026 SALARY DEPOSIT 3,000.00 4,250.00',
    'Mar 16, 2026 HYDRO ONE 120.00 4,130.00',
  ],
};
