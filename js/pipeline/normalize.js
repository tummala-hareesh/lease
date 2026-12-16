/* LEASE pipeline stage 3 Normalize (ADR-002): typed values and SIN removal (ADR-005 5g).
   Mirror of selfhost/lease_pipeline/stages/normalize.py.
   - SIN: a field is dropped when its name says SIN/NAS/social insurance; when its value carries such a label next to
     a SIN-shaped number; or when its value is a SIN-shaped, Luhn-valid number on a T4, NOA or payslip. Bank
     statements are never filtered by value shape (account numbers pass Luhn ~10% of the time).
   - Typing: dates -> ISO; money -> number (<= 2 decimals, parsed from the decimal string); ALL-CAPS ID names
     title-cased, "SURNAME, GIVEN" -> "Given Surname"; pay frequency, nationality code, sex. A value that does not
     parse is kept as printed with confidence capped at 0.5. originalValue (user corrections) is never touched.
   Browser: LEASE_PIPELINE.normalize. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).normalize = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const STAGE_VERSION = '0.4.0'; // 0.4.0 (B14): T4, NOA and credit report fields

  /* ---------------- SIN (ADR-005 5g) ---------------- */
  const SIN_NAME = /(^|[^a-z])(sin|nas)([^a-z]|$)|social_?insurance|assurance_?sociale/i;
  const SIN_VALUE = /^\s*(\d{3})([ -]?)(\d{3})\2(\d{3})\s*$/;
  const SIN_IN_TEXT = /(?<!\d)(\d{3})([ -]?)(\d{3})\2(\d{3})(?!\d)/;
  const SIN_LABEL = /\b(?:s\.?\s?i\.?\s?n\.?|n\.?\s?a\.?\s?s\.?|social\s+insurance|assurance\s+sociale)\b/i;
  const SIN_DOC_TYPES = new Set(['t4', 'notice_of_assessment', 'payslip']);
  const snake = (name) => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '_');
  function luhn(digits) {
    let total = 0;
    [...digits].reverse().forEach((c, i) => {
      const d = +c;
      total += i % 2 === 0 ? d : (d > 4 ? d * 2 - 9 : d * 2);
    });
    return total % 10 === 0;
  }
  function sinShaped(v) {
    const m = typeof v === 'string' ? SIN_VALUE.exec(v) : null;
    return !!m && luhn(m[1] + m[3] + m[4]);
  }
  const labelledSin = (v) => typeof v === 'string' && SIN_LABEL.test(v) && SIN_IN_TEXT.test(v);
  function isSinLike(f, docType) {
    if (SIN_NAME.test(snake(f.name)) || labelledSin(f.value)) return true;
    return SIN_DOC_TYPES.has(docType) && sinShaped(f.value);
  }

  /* ---------------- typing ---------------- */
  const DATE_FIELDS = new Set(['payDate', 'payPeriodStart', 'payPeriodEnd', 'periodStart', 'periodEnd', 'dateOfBirth',
    'issueDate', 'expiryDate', 'letterDate', 'startDate', 'assessmentDate', 'reportDate']);
  const MRZ_DATE_FIELDS = new Set(['mrzDateOfBirth', 'mrzExpiryDate']);
  const MONEY_FIELDS = new Set(['regular', 'bonus', 'gross', 'cpp', 'ei', 'tax', 'totalDeductions', 'net', 'ytdRegular',
    'ytdBonus', 'ytdGross', 'ytdCpp', 'ytdEi', 'ytdTax', 'ytdTotalDeductions', 'ytdNet', 'rate', 'openingBalance',
    'closingBalance', 'deposit', 'annualSalary', 'hourlyRate', 'employmentIncome', 'incomeTaxDeducted', 'totalIncome',
    'netIncome']);
  const NUMBER_FIELDS = new Set(['hours', 'hoursPerWeek']);
  const INT_FIELDS = new Set(['taxYear', 'score', 'collections', 'latePayments', 'inquiries', 'publicRecords',
    'bankruptcies']); // B14
  const CAPS_NAME_FIELDS = new Set(['surname', 'givenNames', 'employee', 'accountHolder', 'signerName', 'contactName',
    'taxpayerName', 'fullName']);
  const FREQUENCY = { weekly: 'weekly', biweekly: 'biweekly', 'bi-weekly': 'biweekly', 'every two weeks': 'biweekly',
    semimonthly: 'semimonthly', 'semi-monthly': 'semimonthly', 'twice a month': 'semimonthly', monthly: 'monthly' };
  const NATIONALITY = { CANADIAN: 'CAN', CANADIENNE: 'CAN', UTOPIAN: 'UTO', AMERICAN: 'USA', BRITISH: 'GBR',
    INDIAN: 'IND', CHINESE: 'CHN', FILIPINO: 'PHL', FRENCH: 'FRA', MEXICAN: 'MEX' };
  const PROVINCES = new Set(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const YMD = /^(\d{4})[-/](\d{2})[-/](\d{2})$/;
  const DMY = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4})$/;
  const MDY = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/;
  const MONEY = /^(-?)\$?(\d{1,3}(?:,\d{3})*|\d+)(\.\d{1,2})?$/;
  const NUMBER = /^-?\d+(?:\.\d+)?$/;
  const squash = (s) => s.split(/\s+/).filter(Boolean).join(' ');

  function daysInMonth(y, m) {
    if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
    return [4, 6, 9, 11].includes(m) ? 30 : 31;
  }
  function iso(y, m, d) {
    if (!m || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
    return String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function toIsoDate(s) {
    s = s.trim();
    let m;
    if ((m = YMD.exec(s))) return iso(+m[1], +m[2], +m[3]);
    if ((m = DMY.exec(s))) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    if ((m = MDY.exec(s))) return iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    return null;
  }
  function toMoney(s) {
    const m = MONEY.exec(s.trim());
    if (!m) return null;
    return parseFloat(m[1] + m[2].replace(/,/g, '') + (m[3] || ''));
  }
  // ICAO YYMMDD. Expiry: 20YY. Birth: 20YY unless that is after the document's expiry year, else 19YY.
  function mrzDate(yymmdd, expiryYear, future) {
    if (!/^\d{6}$/.test(yymmdd)) return null;
    const yy = +yymmdd.slice(0, 2), mm = +yymmdd.slice(2, 4), dd = +yymmdd.slice(4, 6);
    let y = 2000 + yy;
    if (!future && (expiryYear == null || y > expiryYear)) y = 1900 + yy;
    return iso(y, mm, dd);
  }
  const isLetter = (ch) => /\p{L}/u.test(ch);
  function titleCase(s) {
    let out = '', prevLetter = false;
    for (const ch of s.toLowerCase()) {
      out += isLetter(ch) && !prevLetter ? ch.toUpperCase() : ch;
      prevLetter = isLetter(ch);
    }
    return out;
  }
  const allCaps = (s) => s.toUpperCase() === s && s.toLowerCase() !== s;
  function nameCase(s) { s = squash(s); return allCaps(s) ? titleCase(s) : s; }
  function licenceName(s) {
    const i = s.indexOf(',');
    if (i >= 0) s = s.slice(i + 1).trim() + ' ' + s.slice(0, i).trim();
    return nameCase(s);
  }
  function addressCase(s) {
    s = squash(s);
    if (!allCaps(s)) return s;
    return s.split(' ').map((tok) => {
      const core = tok.replace(/,+$/, '');
      return /\d/.test(core) || PROVINCES.has(core) ? tok : titleCase(tok);
    }).join(' ');
  }
  function nationality(s) {
    s = s.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(s)) return s;
    const m = /^([A-Z]+)/.exec(s);
    return m ? (NATIONALITY[m[1]] || null) : null;
  }
  function sibling(fields, f, name) {
    const g = fields.find((x) => x.docId === f.docId && x.name === name);
    return g ? g.value : null;
  }

  // [typed value, ok]. Values that are not strings are already typed.
  function convert(f, fields) {
    const v = f.value, name = f.name;
    if (typeof v !== 'string') return [v, true];
    const kind = name.startsWith('transactions[') ? name.slice(name.lastIndexOf('.') + 1) : name;
    const res = (x) => (x == null ? [v, false] : [x, true]);
    if (DATE_FIELDS.has(kind) || kind === 'date') return res(toIsoDate(v));
    if (MRZ_DATE_FIELDS.has(kind)) {
      const exp = sibling(fields, f, 'mrzExpiryDate');
      const ey = typeof exp === 'string' && /^\d{6}$/.test(exp) ? +exp.slice(0, 2) + 2000 : null;
      return res(mrzDate(v, ey, kind === 'mrzExpiryDate'));
    }
    if (MONEY_FIELDS.has(kind) || kind === 'amount' || kind === 'balance') return res(toMoney(v));
    if (INT_FIELDS.has(kind)) return res(/^\d{1,4}$/.test(v.trim()) ? parseInt(v.trim(), 10) : null);
    if (NUMBER_FIELDS.has(kind)) return res(NUMBER.test(v.trim()) ? Math.round(parseFloat(v) * 100) / 100 : null);
    if (kind === 'frequency') return res(FREQUENCY[squash(v.toLowerCase())]);
    if (kind === 'nationality') return res(nationality(v));
    if (kind === 'name') return [licenceName(v), true];
    if (CAPS_NAME_FIELDS.has(kind)) return [nameCase(v), true];
    if (kind === 'address') return [addressCase(v), true];
    if (kind === 'sex') return [v.trim().toUpperCase(), true];
    if (kind === 'mrz') return [v, true]; // two lines joined by a newline, kept verbatim
    return [squash(v), true];
  }

  function typed(f, fields) {
    const [value, ok] = convert(f, fields);
    const out = { ...f, value };
    if (!ok) out.confidence = Math.min(f.confidence, 0.5);
    return out;
  }

  // fields: contract Fields; documents: contract Documents (for the document type of each field).
  function run(fields, documents) {
    const types = Object.fromEntries((documents || []).map((d) => [d.id, d.type]));
    const kept = fields.filter((f) => !isSinLike(f, types[f.docId]));
    return kept.map((f) => typed(f, kept));
  }

  return { STAGE_VERSION, run, isSinLike, toIsoDate, toMoney, mrzDate, titleCase, licenceName, addressCase,
    nationality, luhn };
});
