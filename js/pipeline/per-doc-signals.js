/* LEASE pipeline stage 5 Per-document signals (ADR-002, ADR-004). Mirror of selfhost/lease_pipeline/stages/
   per_doc_signals.py and selfhost/lease_pipeline/rules/{mrz,licence,payslip,bank,pdf}.py: same rules, same order,
   same Signal JSON (selfhost/tests/test_per_doc_signals_parity.py runs both on every fixture).
   - A rule returns a contract Signal (fired | passed | abstained) or null when it does not apply to the document type.
   - Unreadable fields: abstained, 0 points, the reason in the evidence text.
   - Every rule starts in observe mode (ADR-004): fired signals are stored with 0 points until the rule leaves OBSERVE.
   - Money compares in integer cents; evidence text formats money as "$1,234.56".
   Browser: LEASE_PIPELINE.perDocSignals. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).perDocSignals = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const STAGE_VERSION = '0.3.0'; // 0.2.0 (B6d): D-DL-02; 0.3.0 (B13): SCORING

  /* ---------------- shared helpers (rules/common.py) ---------------- */
  const field = (fields, docId, name) => fields.find((f) => f.docId === docId && f.name === name) || null;
  const num = (f) => (f && typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : null);
  const text = (f) => (f && typeof f.value === 'string' && f.value.trim() ? f.value : null);
  const rnd = (x) => Math.floor(x + 0.5);
  const cents = (x) => rnd(x * 100);
  function money(c) {
    const sign = c < 0 ? '-' : '';
    const a = Math.abs(c);
    const whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${sign}$${whole}.${String(a % 100).padStart(2, '0')}`;
  }
  function unread(fields, doc, what) {
    if (fields.some((f) => f.docId === doc.id && String(f.extractor).startsWith('abstain/'))) {
      return `${what} could not be read yet (photo or scan: needs OCR).`;
    }
    return `${what} could not be read on this document.`;
  }
  const evidence = (docId, f, t) => ({ docId, page: f ? f.page : null, bbox: f ? f.bbox : null, text: t });
  const note = (docId, t) => ({ docId, page: null, bbox: null, text: t });

  function makeRule(spec) {
    const r = { ruleVersion: '1', sourceLink: null, docTypes: [], ...spec };
    const signal = (status, points, ev, assessability) => ({ ruleId: r.ruleId, ruleVersion: r.ruleVersion, status,
      points, title: r.title, evidence: ev, question: r.question, sourceLink: r.sourceLink, assessability });
    r.applies = (doc) => !r.docTypes.length || r.docTypes.includes(doc.type);
    r.abstain = (doc, reason) => signal('abstained', 0, [note(doc.id, reason)], 'unassessable');
    r.passed = (ev) => signal('passed', 0, ev || [], 'assessable');
    r.fired = (ev, points) => signal('fired', points == null ? r.points : points, ev, 'assessable');
    return r;
  }

  /* ---------------- passport (rules/mrz.py) ---------------- */
  const ICAO_9303 = 'https://www.icao.int/publications/pages/publication.aspx?docnum=9303';
  const mrzVal = (c) => (c === '<' ? 0 : /[0-9]/.test(c) ? +c : c.charCodeAt(0) - 55);
  function mrzCheckOk(data, check) {
    if (!check || !/^[0-9<]$/.test(check)) return false;
    let total = 0;
    for (let i = 0; i < data.length; i++) total += mrzVal(data[i]) * [7, 3, 1][i % 3];
    return total % 10 === (check === '<' ? 0 : +check);
  }
  const fixNum = (s) => s.replace(/[OILBSZ]/g, (c) => ({ O: '0', I: '1', L: '1', B: '8', S: '5', Z: '2' })[c]);
  function td3FailedDigits(lines) {
    const rows = lines.map((ln) => ln.replace(/\s/g, '').replace(/«/g, '<').toUpperCase()).filter((r) => r.length >= 26);
    for (let k = 0; k + 1 < rows.length; k++) {
      const a = rows[k];
      const b = rows[k + 1];
      if (/^P[<A-Z]/.test(a) && a.length >= 40 && a.length <= 46 && b.length >= 40 && b.length <= 46) {
        const dob = fixNum(b.slice(13, 19));
        const exp = fixNum(b.slice(21, 27));
        const full = b.length === 44;
        const checks = [['document number', mrzCheckOk(b.slice(0, 9), b[9])], ['date of birth', mrzCheckOk(dob, b[19])],
          ['expiry date', mrzCheckOk(exp, b[27])], ['personal number', full && mrzCheckOk(b.slice(28, 42), b[42])],
          ['composite', full && mrzCheckOk(b.slice(0, 10) + b.slice(13, 20) + b.slice(21, 43), b[43])]];
        return checks.filter(([, ok]) => !ok).map(([label]) => label);
      }
    }
    return null;
  }
  function mrzUnreadReason(mrz) {
    if (!mrz) return 'No machine-readable zone was read on this document.';
    if (mrz.value == null) return 'The machine-readable zone could not be read yet (photo or scan: needs OCR).';
    return 'The machine-readable zone is not in the passport (TD3) format.';
  }
  // B11 + spike 08: OCR reads only about half of MRZ lines exactly. B6c repairs the lines first (extract.js MRZ_REPAIR)
  // and the rules then trust an OCR'd MRZ only as far as it can be checked (= selfhost rules/mrz.py): D-MRZ-01 fires on
  // a check digit only when the characters it covers needed no repair and its data matches the printed page; D-MRZ-02
  // compares only MRZ fields whose check digit adds up, and a document number up to look-alikes.
  const MRZ_OCR_REASON = 'Could not read the machine-readable zone reliably: it was read from a photo or scan (OCR). ' +
    'Ask to see the original ID.';
  const OCR_NOTE = 'Read from a photo or scan (OCR): the characters these check digits cover were read as printed (no ' +
    'repair) and match the printed page.';
  const ocrMrz = (doc, mrz) => !!mrz && typeof mrz.value === 'string' &&
    (doc.source === 'image' || doc.source === 'pdf_scan' || String(mrz.extractor || '').startsWith('ocr'));
  function repairedPositions(fields, docId) {
    const f = field(fields, docId, 'mrzRepaired');
    const v = f && typeof f.value === 'string' ? f.value : '';
    return new Set(v.split(',').filter((k) => /^\s*[0-9]+\s*$/.test(k)).map((k) => +k - 1));
  }
  const span = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  const MRZ_SPANS = { 'document number': span(0, 10), 'date of birth': span(13, 20), 'expiry date': span(21, 28),
    'personal number': span(28, 43), composite: [...span(0, 10), ...span(13, 20), ...span(21, 44)] };
  const MRZ_BACKED = { 'document number': ['documentNumber'], 'date of birth': ['dateOfBirth'],
    'expiry date': ['expiryDate'], 'personal number': null, composite: ['documentNumber', 'dateOfBirth', 'expiryDate'] };
  const FOLD = { O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' };
  const fold = (s) => s.replace(/[OQDILSBZG]/g, (c) => FOLD[c]);
  const MRZ_VERIFIED_BY = { documentNumber: 'document number', dateOfBirth: 'date of birth', expiryDate: 'expiry date' };

  const mrzCheckDigits = makeRule({
    ruleId: 'D-MRZ-01', ruleVersion: '3', points: 5, // 3 (B6c): judges a repaired OCR MRZ
    sourceLink: ICAO_9303, docTypes: ['passport'],
    title: 'Passport: machine-readable zone check digits',
    question: 'Can you show us the original passport, or a clearer photo of the photo page?',
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const mrz = field(fields, doc.id, 'mrz');
      const failed = mrz && typeof mrz.value === 'string' ? td3FailedDigits(mrz.value.split(/\r?\n/)) : null;
      if (failed == null) return this.abstain(doc, mrzUnreadReason(mrz));
      if (!failed.length) return this.passed([evidence(doc.id, mrz, mrz.value)]);
      let text_ = mrz.value + '\nCheck digits that do not add up: ' + failed.join(', ');
      if (ocrMrz(doc, mrz)) {
        if (!failed.every((label) => mrzTrusted(label, doc, fields))) return this.abstain(doc, MRZ_OCR_REASON);
        text_ += '\n' + OCR_NOTE;
      }
      return this.fired([evidence(doc.id, mrz, text_)]);
    },
  });

  const DIGRAPHS = { Ä: 'AE', ä: 'AE', Ö: 'OE', ö: 'OE', Ü: 'UE', ü: 'UE', ß: 'SS', ẞ: 'SS', Å: 'AA', å: 'AA', Æ: 'AE',
    æ: 'AE', Ø: 'OE', ø: 'OE', Œ: 'OE', œ: 'OE' };
  function mrzForm(s, digraphs = false) {
    if (digraphs) s = [...s].map((c) => DIGRAPHS[c] || c).join('');
    s = s.normalize('NFKD').replace(/\p{M}/gu, '');
    if ([...s].some((c) => c.charCodeAt(0) > 0x7f && /\p{L}/u.test(c))) return null;
    s = s.toUpperCase().replace(/['’]/g, '');
    return s.replace(/[^A-Z]+/g, ' ').split(' ').filter(Boolean).join(' ');
  }
  function nameOk(printed, mrz, truncated) {
    const forms = [mrzForm(printed), mrzForm(printed, true)].filter((f) => f != null);
    if (!forms.length) return null;
    return forms.some((f) => f === mrz || (truncated && !!mrz && f.startsWith(mrz)));
  }
  const compact = (s) => s.replace(/[\s<]/g, '').toUpperCase();
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const MRZ_PAIRS = [['documentNumber', 'mrzDocumentNumber', 'document number'], ['surname', 'mrzSurname', 'surname'],
    ['givenNames', 'mrzGivenNames', 'given names'], ['dateOfBirth', 'mrzDateOfBirth', 'date of birth'],
    ['expiryDate', 'mrzExpiryDate', 'expiry date'], ['sex', 'mrzSex', 'sex'],
    ['nationality', 'mrzNationality', 'nationality']];
  function mrzSame(kind, pf, mf, truncated, ocr = false) {
    const p = text(pf);
    const m = typeof mf.value === 'string' ? mf.value : null;
    if (p == null || m == null) return null;
    if (kind === 'dateOfBirth' || kind === 'expiryDate') return ISO.test(p) && ISO.test(m) ? p.slice(2) === m.slice(2) : null;
    if (kind === 'surname' || kind === 'givenNames') return nameOk(p, m, truncated);
    if (kind === 'sex') return p.toUpperCase() === m.toUpperCase() || (p.toUpperCase() === 'X' && ['X', '<', ''].includes(m));
    if (kind === 'nationality') return /^[A-Z]{3}$/.test(p) ? p === m : null;
    if (ocr) return fold(compact(p)) === fold(compact(m));
    return compact(p) === compact(m);
  }
  // A failing digit on an OCR'd MRZ: nothing it covers was repaired and its data matches the printed page.
  function mrzTrusted(label, doc, fields) {
    const backed = MRZ_BACKED[label];
    if (!backed) return false;
    const rep = repairedPositions(fields, doc.id);
    if (MRZ_SPANS[label].some((k) => rep.has(k))) return false;
    const pairs = Object.fromEntries(MRZ_PAIRS.map(([kind, mrzName]) => [kind, mrzName]));
    return backed.every((kind) => {
      const pf = field(fields, doc.id, kind), mf = field(fields, doc.id, pairs[kind]);
      return !!pf && !!mf && mrzSame(kind, pf, mf, false, true) === true;
    });
  }

  const mrzPrintedPage = makeRule({
    ruleId: 'D-MRZ-02', ruleVersion: '2', points: 4, // 2 (B6c): judges a repaired OCR MRZ
    sourceLink: ICAO_9303, docTypes: ['passport'],
    title: 'Passport: machine-readable zone matches the printed page',
    question: 'Can you show us the original passport so we can compare the printed details?',
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const mrz = field(fields, doc.id, 'mrz');
      if (!mrz || typeof mrz.value !== 'string' || !field(fields, doc.id, 'mrzDocumentNumber')) {
        return this.abstain(doc, mrzUnreadReason(mrz));
      }
      const ocr = ocrMrz(doc, mrz);
      const failed = ocr ? (td3FailedDigits(mrz.value.split(/\r?\n/)) || []) : [];
      const truncated = !mrz.value.split('\n')[0].endsWith('<');
      let compared = 0;
      const differ = [];
      for (const [kind, mrzName, label] of MRZ_PAIRS) {
        if (failed.includes(MRZ_VERIFIED_BY[kind])) continue;
        const pf = field(fields, doc.id, kind);
        const mf = field(fields, doc.id, mrzName);
        const same = !pf || !mf ? null : mrzSame(kind, pf, mf, truncated, ocr);
        if (same == null) continue;
        compared += 1;
        if (!same) {
          differ.push(evidence(doc.id, pf, `Printed ${label}: ${pf.value}`));
          differ.push(evidence(doc.id, mf, `Machine-readable zone ${label}: ${mf.value}`));
        }
      }
      if (!compared) {
        return this.abstain(doc, 'The printed data page was not read, so it cannot be compared with the ' +
          'machine-readable zone.');
      }
      if (differ.length) return this.fired(differ);
      return this.passed([note(doc.id, `${compared} printed fields match the machine-readable zone.`)]);
    },
  });

  /* ---------------- Ontario licence (rules/licence.py) ---------------- */
  const BARCODE_NUMBER = 'barcodeLicenceNumber';
  const ontarioLicenceNumber = makeRule({
    ruleId: 'D-DL-01', points: 4, docTypes: ['drivers_licence'],
    title: 'Ontario licence number matches surname initial and birth date (year, day)',
    question: "Can you show us the original driver's licence?",
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const nf = field(fields, doc.id, 'licenceNumber');
      if (text(nf) == null && field(fields, doc.id, BARCODE_NUMBER)) return null; // the back: D-DL-02 judges it
      const raw = text(nf);
      if (raw == null) return this.abstain(doc, unread(fields, doc, 'The licence number'));
      const number = raw.replace(/[\s-]/g, '').toUpperCase();
      if (!/^[A-Z]\d{14}$/.test(number)) {
        return this.abstain(doc, `The licence number ${raw} is not in the Ontario format (A####-#####-#####).`);
      }
      const dobf = field(fields, doc.id, 'dateOfBirth');
      const surf = field(fields, doc.id, 'surname');
      const dob = text(dobf) && ISO.test(text(dobf)) ? text(dobf) : null;
      const form = text(surf) ? mrzForm(text(surf)) : null;
      const initial = form ? form[0] : null;
      const checks = [];
      if (initial) checks.push(['surname initial', number[0], initial, surf]);
      if (dob) {
        checks.push(['birth year (YY)', number.slice(9, 11), dob.slice(2, 4), dobf]);
        checks.push(['day of birth (DD)', number.slice(13, 15), dob.slice(8, 10), dobf]);
      }
      if (!checks.length) return this.abstain(doc, 'The surname and date of birth on the licence could not be read.');
      const differ = checks.filter(([, got, want]) => got !== want);
      if (!differ.length) {
        return this.passed([note(doc.id, `Licence number ${raw} matches ${checks.map((c) => c[0]).join(', ')}.`)]);
      }
      return this.fired([evidence(doc.id, nf, `Licence number ${raw}`),
        ...differ.map(([label, got, want, f]) => evidence(doc.id, f, `${label}: the number has ${got}, the card shows ${want}`))]);
    },
  });

  /* ---------------- payslips (rules/payslip.py) ---------------- */
  const CRA_CPP = 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/' +
    'payroll-deductions-contributions/canada-pension-plan-cpp/cpp-contribution-rates-maximums-exemptions.html';
  const PERIODS = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };
  // CRA tables, read 2026-12-14 (2027 checked against the CRA CPP and EI pages; = research 01 finding 10).
  const RATES = {
    2024: { cpp: 0.0595, ympe: 68500, exemption: 3500, ei: 0.0166, mie: 63200 },
    2025: { cpp: 0.0595, ympe: 71300, exemption: 3500, ei: 0.0164, mie: 65700 },
    2026: { cpp: 0.0595, ympe: 74600, exemption: 3500, ei: 0.0163, mie: 68900 },
    2027: { cpp: 0.0575, ympe: 76700, exemption: 3500, ei: 0.0164, mie: 70800 },
  };
  const LABEL = { gross: 'gross', cpp: 'CPP', ei: 'EI', tax: 'income tax', net: 'net' };
  const PAY_NAMES = ['regular', 'bonus', 'gross', 'cpp', 'ei', 'tax', 'totalDeductions', 'net', 'ytdGross', 'ytdCpp',
    'ytdEi', 'ytdTax', 'ytdNet', 'ytdTotalDeductions', 'rate', 'hours'];
  const centsOf = (fields, docId, name) => {
    const f = field(fields, docId, name);
    const v = num(f);
    return [v == null ? null : cents(v), f];
  };

  const payslipArithmetic = makeRule({
    ruleId: 'D-PAY-01', points: 3, cap: 6, docTypes: ['payslip'],
    title: 'Payslip arithmetic (gross, deductions, net, year to date)',
    question: 'Can you ask your employer or payroll office for an original copy of this payslip?',
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const v = {};
      const f = {};
      for (const n of PAY_NAMES) [v[n], f[n]] = centsOf(fields, doc.id, n);
      if (v.gross == null || v.net == null) return this.abstain(doc, unread(fields, doc, 'Gross or net pay'));
      const lines = [];
      let checked = 0;
      if (v.regular != null) {
        checked += 1;
        const parts = v.regular + (v.bonus || 0);
        if (parts > v.gross + 100) {
          lines.push([evidence(doc.id, f.gross, `Earnings lines add up to ${money(parts)}, more than gross pay ${money(v.gross)}`)]);
        } else if (v.rate != null && num(f.hours) != null) {
          const expect = rnd(v.rate * num(f.hours));
          if (Math.abs(expect - v.regular) > 100) {
            lines.push([evidence(doc.id, f.regular, `Rate ${money(v.rate)} x ${String(num(f.hours))} hours = ` +
              `${money(expect)}, regular pay shows ${money(v.regular)}`)]);
          }
        }
      }
      const known = ['cpp', 'ei', 'tax'].filter((n) => v[n] != null).map((n) => v[n]);
      const knownSum = known.reduce((a, b) => a + b, 0);
      if (v.totalDeductions != null && known.length) {
        checked += 1;
        if (knownSum > v.totalDeductions + 100) {
          lines.push([evidence(doc.id, f.totalDeductions, `CPP, EI and income tax add up to ${money(knownSum)}, more ` +
            `than total deductions ${money(v.totalDeductions)}`)]);
        }
      }
      if (v.totalDeductions != null) {
        checked += 1;
        const expect = v.gross - v.totalDeductions;
        if (Math.abs(expect - v.net) > 100) {
          lines.push([evidence(doc.id, f.net, `Gross ${money(v.gross)} - deductions ${money(v.totalDeductions)} = ` +
            `${money(expect)}, net pay shows ${money(v.net)}`)]);
        }
      }
      const pairs = ['gross', 'cpp', 'ei', 'tax', 'net'].map((n) => [n, 'ytd' + n[0].toUpperCase() + n.slice(1)])
        .filter(([a, b]) => v[a] != null && v[b] != null);
      if (pairs.length) {
        checked += 1;
        const low = pairs.filter(([a, b]) => v[b] < v[a] - 1);
        if (low.length) {
          lines.push(low.map(([a, b]) => evidence(doc.id, f[b], `Year-to-date ${LABEL[a]} ${money(v[b])} is less than ` +
            `this period's ${money(v[a])}`)));
        }
      }
      if (v.ytdGross != null && v.ytdNet != null) {
        if (v.ytdTotalDeductions != null) {
          checked += 1;
          const expect = v.ytdGross - v.ytdTotalDeductions;
          if (Math.abs(expect - v.ytdNet) > 100) {
            lines.push([evidence(doc.id, f.ytdNet, `Year-to-date gross ${money(v.ytdGross)} - deductions ` +
              `${money(v.ytdTotalDeductions)} = ${money(expect)}, year-to-date net shows ${money(v.ytdNet)}`)]);
          }
        } else if (v.ytdCpp != null && v.ytdEi != null && v.ytdTax != null) {
          checked += 1;
          const expect = v.ytdGross - v.ytdCpp - v.ytdEi - v.ytdTax;
          if (v.ytdNet > expect + 100) {
            lines.push([evidence(doc.id, f.ytdNet, `Year-to-date net ${money(v.ytdNet)} is more than year-to-date ` +
              `gross less CPP, EI and tax (${money(expect)})`)]);
          }
        }
      }
      if (!lines.length) return this.passed([note(doc.id, `${checked} arithmetic lines add up.`)]);
      return this.fired(lines.flat(), Math.min(this.points * lines.length, this.cap));
    },
  });

  const payslipRates = makeRule({
    ruleId: 'D-PAY-02', points: 1, sourceLink: CRA_CPP, docTypes: ['payslip'],
    title: 'Payslip CPP and EI match the rates for the pay year',
    question: 'Can you ask your payroll office how CPP and EI were calculated on this payslip?',
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const [gross] = centsOf(fields, doc.id, 'gross');
      const payDate = text(field(fields, doc.id, 'payDate'));
      const freq = text(field(fields, doc.id, 'frequency'));
      if (gross == null || payDate == null || !Object.prototype.hasOwnProperty.call(PERIODS, freq)) {
        return this.abstain(doc, unread(fields, doc, 'Gross pay, pay date or pay frequency'));
      }
      const year = /^\d{4}/.test(payDate) ? +payDate.slice(0, 4) : 0;
      const r = RATES[year];
      if (!r) return this.abstain(doc, `LEASE has no CPP and EI rates for ${year} yet.`);
      const n = PERIODS[freq];
      const [ytdGross] = centsOf(fields, doc.id, 'ytdGross');
      const prior = ytdGross != null && ytdGross >= gross ? ytdGross - gross : null;
      const out = [];
      let assessed = 0;
      let off = 0;
      const parts = [['CPP', r.cpp, r.ympe, rnd((r.ympe - r.exemption) * r.cpp * 100),
        rnd(Math.max(0, gross - r.exemption * 100 / n) * r.cpp)],
      ['EI', r.ei, r.mie, rnd(r.mie * r.ei * 100), rnd(gross * r.ei)]];
      for (const [part, rate, ceiling, maxC, formula] of parts) {
        const [act, af] = centsOf(fields, doc.id, part.toLowerCase());
        if (act == null) continue;
        const over = prior != null && prior >= ceiling * 100;
        if (over && part === 'CPP' && act > 0) continue; // above YMPE: may be CPP2, which is not modelled
        let expect = over ? 0 : formula;
        const [ytd] = centsOf(fields, doc.id, 'ytd' + part[0] + part.slice(1).toLowerCase());
        if (ytd != null && ytd >= act) expect = Math.max(0, Math.min(expect, maxC - (ytd - act)));
        assessed += 1;
        if (Math.abs(act - expect) > Math.max(rnd(expect * 0.12), 250)) {
          off += 1;
          out.push(evidence(doc.id, af, `${part} ${money(act)}; ${year} rate ${(rate * 100).toFixed(2)}% gives about ` +
            `${money(expect)}`));
        }
      }
      if (!assessed) return this.abstain(doc, 'No CPP or EI amount could be assessed on this payslip.');
      if (!off) return this.passed([note(doc.id, `CPP and EI follow the ${year} rates.`)]);
      return this.fired(out, this.points * off);
    },
  });

  /* ---------------- bank statements (rules/bank.py) ---------------- */
  const PAYMENTS_CANADA = 'https://www.payments.ca/sites/default/files/Institution_numbers_and_clearing_arrangements.pdf';
  const INSTITUTIONS = {
    '001': ['Bank of Montreal', ['BANK OF MONTREAL', 'BMO']],
    '002': ['Bank of Nova Scotia', ['BANK OF NOVA SCOTIA', 'SCOTIABANK', 'SCOTIA']],
    '003': ['Royal Bank of Canada', ['ROYAL BANK', 'RBC']],
    '004': ['Toronto-Dominion Bank', ['TORONTO DOMINION', 'TD']],
    '006': ['National Bank of Canada', ['NATIONAL BANK', 'BANQUE NATIONALE']],
    '010': ['Canadian Imperial Bank of Commerce', ['CANADIAN IMPERIAL BANK OF COMMERCE', 'CIBC']],
    // Fictional test institutions used by fixtures/ (95x is unassigned, so no real statement carries it).
    '951': ['Testland Savings Bank', ['TESTLAND SAVINGS BANK']],
    '952': ['Fernhollow Credit Union', ['FERNHOLLOW CREDIT UNION']],
  };
  const SHARED = new Set(['809', '815', '828']);
  const tokens = (s) => s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').split(' ').filter(Boolean);
  function nameMatches(name, aliases) {
    const toks = tokens(name);
    return aliases.some((a) => {
      const at = tokens(a);
      for (let i = 0; i + at.length <= toks.length; i++) if (at.every((t, k) => toks[i + k] === t)) return true;
      return false;
    });
  }
  const TX = /^transactions\[(\d+)\]\.(amount|balance|date|description)$/;
  function transactions(fields, docId) {
    const rows = new Map();
    for (const f of fields) {
      const m = f.docId === docId ? TX.exec(f.name) : null;
      if (!m) continue;
      const i = +m[1];
      if (!rows.has(i)) rows.set(i, {});
      rows.get(i)[m[2]] = f;
    }
    return [...rows.keys()].sort((a, b) => a - b).map((i) => rows.get(i));
  }

  const runningBalance = makeRule({
    ruleId: 'D-BANK-01', points: 4, shown: 3, docTypes: ['bank_statement'],
    title: 'Bank statement running balance adds up',
    question: "Can you download the statement again directly from your bank's website?",
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const of = field(fields, doc.id, 'openingBalance');
      const rows = transactions(fields, doc.id);
      if (num(of) == null || !rows.length) {
        return this.abstain(doc, unread(fields, doc, 'The opening balance or the transactions'));
      }
      if (rows.some((r) => num(r.amount || null) == null)) return this.abstain(doc, 'Some transaction amounts could not be read.');
      let bal = cents(num(of));
      const breaks = [];
      let checked = 0;
      rows.forEach((r, i) => {
        bal += cents(num(r.amount));
        const printed = num(r.balance || null);
        if (printed == null) return;
        checked += 1;
        if (cents(printed) !== bal) {
          if (breaks.length < this.shown) {
            const d = text(r.date || null) || `row ${i + 1}`;
            breaks.push(evidence(doc.id, r.balance, `${d}: previous balance plus ${money(cents(num(r.amount)))} = ` +
              `${money(bal)}, the statement shows ${money(cents(printed))}`));
          }
          bal = cents(printed);
        }
      });
      const cf = field(fields, doc.id, 'closingBalance');
      if (num(cf) != null) {
        checked += 1;
        if (cents(num(cf)) !== bal && breaks.length < this.shown + 1) {
          breaks.push(evidence(doc.id, cf, `Closing balance ${money(cents(num(cf)))}; the rows add up to ${money(bal)}`));
        }
      }
      if (breaks.length) return this.fired(breaks);
      return this.passed([note(doc.id, `${rows.length} transactions add up from the opening to the closing balance ` +
        `(${checked} balances checked).`)]);
    },
  });

  const institutionTransit = makeRule({
    ruleId: 'D-BANK-02', points: 2, sourceLink: PAYMENTS_CANADA, docTypes: ['bank_statement'],
    title: 'Bank institution and transit numbers are valid',
    question: 'Can you confirm the bank and branch this account is held at?',
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const inf = field(fields, doc.id, 'institutionNumber');
      const trf = field(fields, doc.id, 'transit');
      const namef = field(fields, doc.id, 'institution');
      let inst = text(inf);
      let transit = text(trf);
      if (inst == null || transit == null) return this.abstain(doc, unread(fields, doc, 'The institution or transit number'));
      inst = inst.replace(/\s/g, '');
      transit = transit.replace(/\s/g, '');
      const out = [];
      if (!/^\d{3}$/.test(inst)) out.push(evidence(doc.id, inf, `Institution number ${inst} is not 3 digits`));
      if (!/^\d{5}$/.test(transit)) out.push(evidence(doc.id, trf, `Transit number ${transit} is not 5 digits`));
      if (out.length) return this.fired(out);
      if (SHARED.has(inst)) {
        return this.abstain(doc, `Institution number ${inst} is shared by many credit unions; the name cannot be ` +
          'checked against it.');
      }
      const known = INSTITUTIONS[inst];
      if (!known) return this.abstain(doc, `Institution number ${inst} is not in LEASE's list yet.`);
      const name = text(namef);
      if (name == null) {
        return this.abstain(doc, 'The bank name could not be read, so the institution number cannot be compared with it.');
      }
      const [bank, aliases] = known;
      if (nameMatches(name, aliases)) {
        return this.passed([evidence(doc.id, inf, `Institution ${inst} is ${bank}; transit ${transit} has 5 digits`)]);
      }
      return this.fired([evidence(doc.id, inf, `Institution number ${inst} belongs to ${bank}`),
        evidence(doc.id, namef, `The statement names the bank as ${name}`)]);
    },
  });

  /* ---------------- PDF file (rules/pdf.py) ---------------- */
  const DT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:([+-])(\d{2}):(\d{2}))?$/;
  const NOT_A_PDF = 'Photo or image: there is no PDF file to check. Ask for the original PDF.';
  function validYmd(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function epoch(s) {
    const m = typeof s === 'string' ? DT.exec(s) : null;
    if (!m) return null;
    const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(Number);
    if (!validYmd(y, mo, d) || h > 23 || mi > 59 || sec > 59) return null;
    const off = m[7] == null ? 0 : (m[7] === '+' ? 1 : -1) * (+m[8] * 3600 + +m[9] * 60);
    return Date.UTC(y, mo - 1, d, h, mi, sec) / 1000 - off;
  }
  function day(s) {
    const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.slice(0, 10)) : null;
    if (!m || !validYmd(+m[1], +m[2], +m[3])) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000;
  }
  const pdfMetaOf = (doc) => (doc.source !== 'image' && doc.pdfMeta ? doc.pdfMeta : null);
  const isInt = (x) => typeof x === 'number' && Number.isInteger(x);

  const editedAfterCreation = makeRule({
    ruleId: 'D-PDF-01', points: 5, pointsModDate: 2,
    title: 'PDF was edited after it was created',
    question: 'Can you send the file exactly as you downloaded it from the issuer?',
    evaluate(doc) {
      const m = pdfMetaOf(doc);
      if (!m) return this.abstain(doc, NOT_A_PDF);
      if (m.signed === true) {
        return this.passed([note(doc.id, 'Digitally signed: a signature adds a revision, so revisions are expected.')]);
      }
      const revisions = m.revisions;
      const created = epoch(m.creationDate);
      const modified = epoch(m.modDate);
      if (isInt(revisions) && revisions >= 2) {
        return this.fired([note(doc.id, `${revisions} revisions: content was added after the file was first saved ` +
          `(producer: ${m.producer || 'not recorded'}; modified ${m.modDate || 'not recorded'})`)]);
      }
      if (created != null && modified != null && modified - created > 24 * 3600) {
        return this.fired([note(doc.id, `Created ${m.creationDate}, modified ${m.modDate}`)], this.pointsModDate);
      }
      if (!isInt(revisions) && (created == null || modified == null)) {
        return this.abstain(doc, "The PDF's revision count and dates could not be read.");
      }
      return this.passed([note(doc.id, 'One revision; not modified after it was created.')]);
    },
  });

  const CONTENT_DATE = {
    payslip: ['payDate', 'pay date', 7], bank_statement: ['periodEnd', 'statement period end', 1],
    employment_letter: ['letterDate', 'letter date', 1], passport: ['issueDate', 'issue date', 1],
    drivers_licence: ['issueDate', 'issue date', 1],
  };
  const contentAfterCreation = makeRule({
    ruleId: 'D-PDF-02', points: 3,
    title: 'Document content is dated after the PDF was created',
    question: 'Can you send the file exactly as you downloaded it from the issuer?',
    evaluate(doc, fields) {
      const spec = CONTENT_DATE[doc.type];
      if (!spec) return null;
      const [name, label, slack] = spec;
      const m = pdfMetaOf(doc);
      if (!m) return this.abstain(doc, NOT_A_PDF);
      const created = day(m.creationDate);
      if (created == null) return this.abstain(doc, 'The PDF has no creation date.');
      const cf = field(fields, doc.id, name);
      const content = text(cf) && ISO.test(text(cf)) ? day(text(cf)) : null;
      if (content == null) return this.abstain(doc, `The ${label} could not be read.`);
      const Label = label[0].toUpperCase() + label.slice(1);
      if (content - created > slack) {
        return this.fired([evidence(doc.id, cf, `${Label} ${text(cf)}; the PDF was created ${m.creationDate}`)]);
      }
      return this.passed([note(doc.id, `${Label} ${text(cf)}; PDF created ${m.creationDate.slice(0, 10)}.`)]);
    },
  });

  /* ---------------- D-DL-02 (B6d): licence barcode <-> front (= selfhost rules/licence.py) ---------------- */
  const NO_BACK = 'The back of the licence (its barcode) was not provided or could not be read.';
  const NO_FRONT = 'The front of the licence was not read, so the barcode cannot be compared with it.';
  const DL_FOLD = { O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' };
  function edits(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cur = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] !== b[j - 1] ? 1 : 0));
        prev = cur;
      }
    }
    return row[b.length];
  }
  const close = (a, b, ocr) => edits(a, b) <= (ocr ? Math.floor(Math.max(a.length, b.length) / 8) : 0);
  function barcodeSame(kind, front, code, ocr) {
    if (kind === 'licenceNumber') {
      const a = front.replace(/[\s-]/g, '').toUpperCase(), b = code.replace(/[\s-]/g, '').toUpperCase();
      const fold = (x) => x.replace(/[OQDILSBZG]/g, (c) => DL_FOLD[c]);
      return ocr ? fold(a) === fold(b) : a === b;
    }
    if (kind === 'dateOfBirth') return front === code;
    let a = mrzForm(front);
    const b = mrzForm(code);
    if (a == null || b == null || !b) return null;
    if (kind === 'givenNames') a = a.split(' ').slice(0, b.split(' ').length).join(' ');
    return close(a, b, ocr);
  }
  const DL_PAIRS = [['licenceNumber', BARCODE_NUMBER, 'licence number'], ['dateOfBirth', 'barcodeDateOfBirth', 'date of birth'],
    ['surname', 'barcodeSurname', 'surname'], ['givenNames', 'barcodeGivenNames', 'given names']];
  const licenceBarcode = makeRule({
    ruleId: 'D-DL-02', points: 5, docTypes: ['drivers_licence'],
    title: 'Ontario licence barcode matches the front',
    question: "Can you show us the back of the driver's licence?",
    evaluate(doc, fields) {
      if (!this.applies(doc)) return null;
      const backs = new Set(fields.filter((f) => f.name === BARCODE_NUMBER).map((f) => f.docId));
      if (!backs.has(doc.id)) return backs.size ? null : this.abstain(doc, NO_BACK);
      const fronts = [...new Set(fields.filter((f) => f.name === 'licenceNumber' && text(f) != null).map((f) => f.docId))];
      let compared = 0;
      const differ = [];
      for (const fid of fronts) {
        for (const [kind, codeName, label] of DL_PAIRS) {
          const pf = field(fields, fid, kind), bf = field(fields, doc.id, codeName);
          if (text(pf) == null || text(bf) == null) continue;
          const same = barcodeSame(kind, text(pf), text(bf), String(pf.extractor || '').startsWith('ocr'));
          if (same == null) continue;
          compared += 1;
          if (!same) {
            differ.push(evidence(fid, pf, `Front (${fid}) ${label}: ${pf.value}`));
            differ.push(evidence(doc.id, bf, `Barcode ${label}: ${bf.value}`));
          }
        }
      }
      if (!compared) return this.abstain(doc, NO_FRONT);
      if (differ.length) return this.fired(differ);
      const n = fronts.length;
      return this.passed([note(doc.id, `The barcode matches the front (${compared} fields on ${n} licence front${n > 1 ? 's' : ''}).`)]);
    },
  });

  /* ---------------- stage ---------------- */
  // ADR-004 order of precision; D-DL-02 (licence barcode, B6d) last: new, and it runs on the back of a licence.
  const RULES = [mrzCheckDigits, mrzPrintedPage, ontarioLicenceNumber, payslipArithmetic, runningBalance,
    contentAfterCreation, payslipRates, institutionTransit, editedAfterCreation, licenceBarcode];
  // B13 (2026-12-15, tests/parity/rule-decisions.json): high-precision rules on text-layer PDFs score; ID rules
  // (photos, OCR) and medium-precision rules stay in observe mode until real documents are measured.
  const SCORING = new Set(['D-PAY-01', 'D-BANK-01', 'D-PDF-02']);
  const OBSERVE = new Set(RULES.map((r) => r.ruleId).filter((id) => !SCORING.has(id)));

  function run(docs, fields, rules, observe) {
    const obs = observe || OBSERVE;
    const out = [];
    for (const rule of rules || RULES) {
      for (const doc of docs) {
        const s = rule.evaluate(doc, fields);
        if (s) out.push(obs.has(s.ruleId) && s.points ? { ...s, points: 0 } : s);
      }
    }
    return out;
  }

  return { STAGE_VERSION, RULES, SCORING, OBSERVE, RATES, INSTITUTIONS, CRA_CPP, run, money, rnd, cents, mrzCheckOk, td3FailedDigits,
    mrzForm, nameMatches, epoch, transactions };
});
