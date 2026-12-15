/* LEASE pipeline stage 2 Extract (ADR-002/003): route by source; PDF text layer -> per-type extractor.
   Mirror of selfhost/lease_pipeline/stages/extract.py + extractors/*.py. Output: contract Fields with the printed
   strings; stage 3 (normalize.js) types them. A photo is read from its OCR layer (js/pipeline/ocr-layer.js, B6b) and
   every Field names the engine first ("ocr/<engine>+<extractor>"); a photo with no OCR layer and a PDF without a text
   layer abstain ("needs OCR").
   Browser: classic script after js/extract.js (for mrzOk) and layout.js; exposes LEASE_PIPELINE.extract.
   Node: module.exports. */
(function (root, factory) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const L = isNode ? require('./layout.js') : root.LEASE_PIPELINE.layout;
  const X = isNode ? require('../extract.js') : root; // today's extractors: pure helpers only (mrzOk)
  const mod = factory(L, X);
  if (isNode) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).extract = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (L, X) {
  'use strict';
  const STAGE_VERSION = '0.4.0'; // 0.2.0 (B6b): OCR layer; 0.3.0 (B6d): licence barcodes; 0.4.0 (B14): T4, NOA, credit
  const NEEDS_OCR = 'abstain/needs_ocr@' + STAGE_VERSION;
  const { buildLines, segHit, DATE, MONEY_RX } = L;

  // Collects Fields for one document (first value of a name wins unless `repeat`).
  function makeOut(docId, extractor) {
    const fields = [];
    const names = new Set();
    const put = (name, value, words, opts = {}) => {
      if (names.has(name) && !opts.repeat) return;
      names.add(name);
      fields.push({ docId, name, value, page: words && words.length ? words[0].page : null,
        bbox: words && words.length ? L.union(words) : null, extractor: opts.extractor || extractor,
        confidence: opts.confidence == null ? 1.0 : opts.confidence, editedByUser: false, originalValue: null });
    };
    return {
      fields, put, has: (n) => names.has(n),
      drop(n) { for (let i = fields.length - 1; i >= 0; i--) if (fields[i].name === n) fields.splice(i, 1); names.delete(n); },
      add(name, h, opts) { if (h) put(name, h.value, h.words, opts); },
      addSeg(name, seg, opts) { put(name, seg.text, seg.words, opts); },
    };
  }

  /* ---------------- B6b: pattern pass for OCR'd ID photos (= selfhost/lease_pipeline/extractors/ocr_patterns.py) ----
     A phone photo loses the tiny printed labels, so after the label pass the values are found by their shape and their
     order on the card. Only for OCR layers (extractor "ocr/..."), only for fields the label pass missed; extractor
     pattern/<type>@<v>, confidence 0.8. See the Python module for the rules. */
  const OCR = (function () {
    const STAGE = '0.1.0';
    const DL = 'pattern/drivers_licence@' + STAGE, PASSPORT_X = 'pattern/passport@' + STAGE;
    const PATTERN_CONFIDENCE = 0.8;
    const UP = 'A-ZÀ-ÖØ-Þ';
    const DL_NUMBER = /^([A-Z0-9])([0-9]{4}-[0-9]{5}-[0-9]{5})$/;
    const LOOKALIKE = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' };
    const DIGIT = { O: '0', I: '1', Z: '2', S: '5', G: '6', B: '8', L: '1', D: '0', Q: '0' };
    const POSTAL = /^(.*, ON) ([A-Z0-9]{3}) ([A-Z0-9]{3})$/;
    const NAME_LINE = new RegExp(`^[${UP}][${UP}'\\- ]*, [${UP}][${UP}'\\- ]*$`);
    const YMD = /^[0-9]{4}\/[0-9]{2}\/[0-9]{2}$/;
    const CLASS = /^[A-Z]{1,2}[0-9]?$/;
    const SEX = /^[MFX]$/;
    const LETTERS = new RegExp(`^[${UP}][${UP}'\\- ]*$`);
    const PASSPORT_NO = /^[A-Z]{1,2}[0-9]{6,7}$/;
    const STATE = /^[A-Z]{3}$/;
    const NATIONALITY = new RegExp(`^[${UP}]{4,} / [${UP}]{4,}$`);
    const DMY = /^([0-9]{2}) ([A-Z]{3}) ([0-9]{4})$/;
    const MONTHS = Object.fromEntries('JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').map((m, i) => [m, i + 1]));

    const isOcr = (layer) => String((layer && layer.extractor) || '').startsWith('ocr/');
    function licenceNumber(s) {
      const m = DL_NUMBER.exec(s);
      if (!m) return null;
      const first = LOOKALIKE[m[1]] || m[1];
      return /^[A-Z]$/.test(first) ? first + m[2] : null;
    }
    function postal(s) {
      const m = POSTAL.exec(s);
      if (!m) return null;
      const fixed = [...(m[2] + m[3])].map((c, k) => (k % 2 === 0 ? (LOOKALIKE[c] || c) : (DIGIT[c] || c))).join('');
      if (!/^[A-Z][0-9][A-Z][0-9][A-Z][0-9]$/.test(fixed)) return null;
      return `${m[1]} ${fixed.slice(0, 3)} ${fixed.slice(3)}`;
    }
    const ordered = (lines) => lines.slice().sort((a, b) => (a.page - b.page) || (a.y0 - b.y0));
    const segsOf = (lines) => lines.flatMap((ln, i) => ln.segments.map((s) => [i, s]));
    function put(out, name, value, seg, extractor) {
      if (!out.has(name)) out.put(name, value, Array.isArray(seg) ? seg : seg.words, { extractor, confidence: PATTERN_CONFIDENCE });
    }
    function nameOf(lines, after) {
      for (let i = after + 1; i < lines.length; i++) {
        const segs = lines[i].segments;
        for (let k = 0; k < segs.length; k++) {
          const s = segs[k];
          if (NAME_LINE.test(s.text)) return [i, [s]];
          if (s.text.endsWith(',') && k + 1 < segs.length) {
            const both = [s, segs[k + 1]];
            if (NAME_LINE.test(both.map((x) => x.text).join(' '))) return [i, both];
          }
        }
      }
      return null;
    }
    function repairAddress(out) { // an address the label pass read: its postal code repaired too (K1V read as KIV)
      for (const f of out.fields) {
        if (f.name === 'address' && typeof f.value === 'string') { const fixed = postal(f.value); if (fixed && fixed !== f.value) f.value = fixed; }
      }
    }
    function licence(out, linesIn) {
      repairAddress(out);
      const lines = ordered(linesIn), segs = segsOf(lines);
      let num = null;
      for (const [i, s] of segs) { const v = licenceNumber(s.text); if (v) { num = [i, s, v]; break; } }
      if (!num) return;
      put(out, 'licenceNumber', num[2], num[1], DL);
      if (out.fields.some((f) => f.name === 'name' && String(f.value).endsWith(','))) {
        for (const n of ['name', 'surname', 'givenNames']) out.drop(n);
      }
      const name = nameOf(lines, num[0]);
      const dates = segs.filter(([i, s]) => i > num[0] && YMD.test(s.text));
      if (name) {
        put(out, 'name', name[1].map((s) => s.text).join(' '), name[1].flatMap((s) => s.words), DL);
        const stop = dates.length ? dates[0][0] : lines.length;
        const addr = lines.slice(name[0] + 1, stop).flatMap((ln) => ln.segments.slice(0, 1)).filter((s) => !s.text.includes('/')).slice(0, 2);
        const last = addr.length ? postal(addr[addr.length - 1].text) : null;
        if (last && /^[0-9]/.test(addr[0].text)) {
          const text = addr.slice(0, -1).map((s) => s.text).concat([last]).join(', ');
          put(out, 'address', text, addr.flatMap((s) => s.words), DL);
        }
      }
      if (dates.length >= 3) {
        const [[, b], [, iss], [ei, exp]] = dates;
        if (b.text < iss.text && iss.text < exp.text) {
          put(out, 'dateOfBirth', b.text, b, DL);
          put(out, 'issueDate', iss.text, iss, DL);
          put(out, 'expiryDate', exp.text, exp, DL);
          const sex = segs.find(([i, s]) => i === ei && SEX.test(s.text));
          if (sex) put(out, 'sex', sex[1].text, sex[1], DL);
          const cls = segs.find(([i, s]) => i > ei && CLASS.test(s.text));
          if (cls) put(out, 'licenceClass', cls[1].text, cls[1], DL);
        }
      }
    }
    function dmyKey(s) {
      const m = DMY.exec(s);
      if (!m || !MONTHS[m[2]]) return null;
      return m[3] + String(MONTHS[m[2]]).padStart(2, '0') + m[1];
    }
    function passport(out, linesIn) {
      const lines = ordered(linesIn), segs = segsOf(lines);
      const num = segs.find(([, s]) => PASSPORT_NO.test(s.text));
      if (!num) return;
      put(out, 'documentNumber', num[1].text, num[1], PASSPORT_X);
      const state = segs.find(([i, s]) => i === num[0] && STATE.test(s.text));
      if (state) put(out, 'issuingState', state[1].text, state[1], PASSPORT_X);
      const dates = segs.filter(([i]) => i > num[0]).map(([i, s]) => [i, s, dmyKey(s.text)]).filter((d) => d[2]);
      const stop = dates.length ? dates[0][0] : lines.length;
      const names = lines.slice(num[0] + 1, stop)
        .filter((ln) => ln.segments.length === 1 && LETTERS.test(ln.segments[0].text) && ln.segments[0].text.length > 1)
        .map((ln) => ln.segments[0]);
      if (names.length >= 2) {
        put(out, 'surname', names[0].text, names[0], PASSPORT_X);
        put(out, 'givenNames', names[1].text, names[1], PASSPORT_X);
      }
      const nat = segs.find(([i, s]) => i > num[0] && NATIONALITY.test(s.text) && !s.text.startsWith('PASSPORT'));
      if (nat) {
        put(out, 'nationality', nat[1].text, nat[1], PASSPORT_X);
        const sex = segs.find(([i, s]) => i === nat[0] && SEX.test(s.text));
        if (sex) put(out, 'sex', sex[1].text, sex[1], PASSPORT_X);
      }
      if (dates.length === 3) {
        const [b, iss, exp] = dates.slice().sort((x, y) => (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0));
        put(out, 'dateOfBirth', b[1].text, b[1], PASSPORT_X);
        put(out, 'issueDate', iss[1].text, iss[1], PASSPORT_X);
        put(out, 'expiryDate', exp[1].text, exp[1], PASSPORT_X);
      }
    }
    return { STAGE, DL, PASSPORT: PASSPORT_X, PATTERN_CONFIDENCE, isOcr, licenceNumber, postal, licence, passport };
  })();

  /* ---------------- payslip ---------------- */
  const PAYSLIP = 'pdf_text/payslip@0.1.0';
  const P_HEADER = [
    ['employer', /^(?:Employer|Company|Employer name)\s*:\s*(.+)$/i],
    ['employee', /^(?:Employee Name|Employee|Name)\s*:\s*(.+)$/i],
    ['payDate', new RegExp(String.raw`^(?:Pay Date|Date Paid|Payment Date|Cheque Date)\s*:\s*(` + DATE + ')$', 'i')],
    ['frequency', /^(?:Pay frequency|Frequency|Pay schedule)\s*:\s*(.+)$/i],
    ['rate', /^(?:Hourly rate|Rate of pay|Pay rate)\s*:\s*(\$?\d[\d,]*\.\d{2})/i],
  ];
  const P_PERIOD = new RegExp(String.raw`^(?:Pay Period|Period)\s*:\s*(` + DATE + String.raw`)\s*(?:to|-|through)\s*(` +
    DATE + ')$', 'i');
  const P_ROWS = [
    [/^Regular(?: salary| hours| earnings| pay)?$/i, 'regular', 'ytdRegular'],
    [/^(?:Bonus|Bonus pay)$/i, 'bonus', 'ytdBonus'],
    [/^(?:Gross Pay|Gross earnings|Total earnings|Gross)$/i, 'gross', 'ytdGross'],
    [/^(?:CPP contributions|CPP|Canada Pension Plan|QPP)$/i, 'cpp', 'ytdCpp'],
    [/^(?:EI premiums|EI|Employment Insurance)$/i, 'ei', 'ytdEi'],
    [/^(?:Income tax|Federal tax|Tax|Income tax deducted)$/i, 'tax', 'ytdTax'],
    [/^Total Deductions$/i, 'totalDeductions', 'ytdTotalDeductions'],
    [/^(?:Net Pay|Net amount|Net)$/i, 'net', 'ytdNet'],
  ];
  const P_COLS = [['hours', /^Hours$/i], ['rate', /^Rate$/i], ['current', /^(?:Current|This period|Amount)$/i],
    ['ytd', /^(?:Year to date|YTD)$/i]];
  const NUM_RX = /^\d[\d,]*\.\d{2}$/;
  const COL_SLACK = 15.0;

  function columns(ln, defs) {
    const cols = {};
    for (const s of ln.segments.slice(1)) for (const [key, rx] of defs) if (rx.test(s.text)) cols[key] = s.x1;
    return cols;
  }
  function nearestColumn(cols, seg) {
    let best = null, dist = COL_SLACK;
    for (const [key, x1] of Object.entries(cols)) {
      const d = Math.abs(seg.x1 - x1);
      if (d <= dist) { best = key; dist = d; }
    }
    return best;
  }

  function payslip(docId, layer) {
    const out = makeOut(docId, PAYSLIP);
    const lines = buildLines(layer);
    let cols = null;
    for (const ln of lines) {
      const first = ln.segments[0];
      for (const [name, rx] of P_HEADER) out.add(name, segHit(first, rx));
      const ph = segHit(first, P_PERIOD, 1);
      if (ph) { out.add('payPeriodStart', ph); out.add('payPeriodEnd', segHit(first, P_PERIOD, 2)); }
      const c = columns(ln, P_COLS);
      if ('current' in c) { cols = c; continue; }
      if (cols === null || ln.segments.length < 2) continue;
      for (const [rx, curName, ytdName] of P_ROWS) {
        if (!rx.test(first.text)) continue;
        for (const s of ln.segments.slice(1)) {
          if (!(NUM_RX.test(s.text) || MONEY_RX.test(s.text))) continue;
          const key = nearestColumn(cols, s);
          if (key === 'current') out.addSeg(curName, s);
          else if (key === 'ytd') out.addSeg(ytdName, s);
          else if (key === 'hours' && curName === 'regular') out.addSeg('hours', s);
        }
        break;
      }
    }
    return out.fields;
  }

  /* ---------------- bank statement ----------------
     Never the full account number: accountMasked (all but the last 4 digits -> X) and accountLast4 only.
     Transactions flattened into transactions[i].date|description|amount|balance; `deposit` repeats per payroll or
     government-benefit credit. */
  const BANK = 'pdf_text/bank_statement@0.1.0';
  const B_INSTITUTION = /\b(?:Bank|Credit Union|Trust|Savings|Caisse|Financial)\b/i;
  const B_HOLDER = /^(?:Account holder|Account name|Customer)\s*:\s*(.+)$/i;
  const B_INSTITUTION_NO = /^Institution(?: number| no\.?| #)?\s*:\s*(\d{3})$/i;
  const B_TRANSIT = /^(?:Transit|Branch transit)(?: number| no\.?| #)?\s*:\s*(\d{5})$/i;
  const B_ACCOUNT = /^Account(?: number| no\.?| #)?\s*:\s*([X*\d][X*\d -]{3,})$/i;
  const B_PERIOD = new RegExp(String.raw`^Statement period\s*:\s*(` + DATE + String.raw`)\s*(?:to|-|through)\s*(` +
    DATE + ')$', 'i');
  const B_OPENING = /^(?:Opening balance|Balance forward|Previous balance)$/i;
  const B_CLOSING = /^(?:Closing balance|Ending balance|New balance)$/i;
  const B_COLS = [['amount', /^Amount$/i], ['withdrawals', /^(?:Withdrawals|Debits)$/i],
    ['deposits', /^(?:Deposits|Credits)$/i], ['balance', /^Balance$/i]];
  const B_INCOME = /\b(?:PAYROLL|PAY DEP|DIRECT DEP|SALARY|GOVT DEP|ODSP|ONTARIO WORKS)\b/i;

  function maskAccount(raw) {
    const digits = [...raw].filter((c) => c >= '0' && c <= '9');
    const last4 = digits.slice(-4).join('');
    let kept = 0;
    const out = [];
    for (const c of [...raw.replace(/ /g, '').replace(/-/g, '')].reverse()) {
      if (c >= '0' && c <= '9') { kept += 1; out.push(kept <= 4 ? c : 'X'); } else out.push(c === '*' ? 'X' : c);
    }
    return [out.reverse().join(''), last4];
  }

  function bankStatement(docId, layer) {
    const out = makeOut(docId, BANK);
    const lines = buildLines(layer);
    for (const ln of lines) {
      if (ln.page === 1 && B_INSTITUTION.test(ln.segments[0].text)) { out.addSeg('institution', ln.segments[0]); break; }
    }
    let cols = null, n = 0;
    for (const ln of lines) {
      const first = ln.segments[0];
      for (const s of ln.segments) {
        out.add('accountHolder', segHit(s, B_HOLDER));
        out.add('institutionNumber', segHit(s, B_INSTITUTION_NO));
        out.add('transit', segHit(s, B_TRANSIT));
        if (!out.has('accountMasked')) {
          const h = segHit(s, B_ACCOUNT);
          if (h) {
            const [masked, last4] = maskAccount(h.value);
            out.put('accountMasked', masked, h.words);
            out.put('accountLast4', last4, h.words);
          }
        }
      }
      const ph = segHit(first, B_PERIOD, 1);
      if (ph) { out.add('periodStart', ph); out.add('periodEnd', segHit(first, B_PERIOD, 2)); }
      const last = ln.segments[ln.segments.length - 1];
      if (ln.segments.length >= 2 && MONEY_RX.test(last.text)) {
        if (B_OPENING.test(first.text)) out.addSeg('openingBalance', last);
        else if (B_CLOSING.test(first.text)) out.addSeg('closingBalance', last);
      }
      const c = columns(ln, B_COLS);
      if ('balance' in c) { cols = c; continue; }
      if (cols === null || ln.segments.length < 3 || !L.DATE_RX.test(first.text)) continue;
      const desc = ln.segments[1];
      let amount = null, balance = null;
      for (const s of ln.segments.slice(2)) {
        if (!MONEY_RX.test(s.text)) continue;
        const key = nearestColumn(cols, s);
        if (key === 'amount') amount = [s.text, s];
        else if (key === 'withdrawals') amount = ['-' + s.text.replace(/^-+/, ''), s];
        else if (key === 'deposits') amount = [s.text, s];
        else if (key === 'balance') balance = [s.text, s];
      }
      if (amount === null) continue;
      const p = `transactions[${n}].`;
      out.put(p + 'date', first.text, first.words);
      out.put(p + 'description', desc.text, desc.words);
      out.put(p + 'amount', amount[0], amount[1].words);
      if (balance !== null) out.put(p + 'balance', balance[0], balance[1].words);
      if (!amount[0].startsWith('-') && B_INCOME.test(desc.text)) out.put('deposit', amount[0], ln.words, { repeat: true });
      n += 1;
    }
    return out.fields;
  }

  /* ---------------- B6c: MRZ repair for OCR'd passports (= selfhost/lease_pipeline/extractors/mrz_repair.py) -------
   * Look-alikes repaired by position class (letters in line 1 and the nationality, digits in dates and check digits),
   * filler runs one '<' short or long fixed. repaired: line-2 positions changed or inserted (the check digits cover
   * line 2 only); namesOk: line 1's names needed no repair (no check digit covers them). */
  const MRZ_REPAIR = (() => {
    const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B', '|': 'I', '!': 'I', '}': 'J', ']': 'J' };
    const TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', '!': '1', Z: '2', S: '5', G: '6', B: '8' };
    const isLetter = (c) => /^[A-Z]$/.test(c);
    const isDigit = (c) => /^[0-9]$/.test(c);
    const inAlphabet = (c) => /^[A-Z0-9<]$/.test(c);
    const LETTER2 = new Set([10, 11, 12]);
    const DIGIT2 = new Set([9, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 43]);
    const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
    const SPANS = {
      'document number': range(0, 10), 'date of birth': range(13, 20), 'expiry date': range(21, 28),
      'personal number': range(28, 43), composite: [...range(0, 10), ...range(13, 20), ...range(21, 44)],
    };
    const clean = (s) => s.replace(/\s/g, '').replace(/«/g, '<');
    const chars = (s) => Array.from(s);

    function line1(raw) {
      const s = chars(clean(raw));
      if (!s.length || !'Pp'.includes(s[0]) || s.length < 40 || s.length > 48) return null;
      let namesOk = true;
      const out = ['P'];
      for (let k = 1; k < s.length; k++) {
        const read = s[k];
        let c = read.toUpperCase();
        if (k >= 2 && c in TO_LETTER) c = TO_LETTER[c];
        if (!inAlphabet(c) || (k >= 2 && isDigit(c))) {
          if (k < 5) return null;
          c = '<';
        }
        if (k >= 5 && c !== read) namesOk = false;
        out.push(c);
      }
      let l = out.join('');
      if (l.length < 44) l += '<'.repeat(44 - l.length);
      else if (l.length > 44) {
        if (!/^<+$/.test(l.slice(44))) return null;
        l = l.slice(0, 44);
      }
      return [l, namesOk];
    }

    function fit(s) {
      const delta = 44 - s.length;
      if (delta === 0) return [s, []];
      let best = null;
      let i = 26;
      while (i < s.length - 2) {
        if (s[i] === '<') {
          let j = i;
          while (j < s.length - 2 && s[j] === '<') j++;
          if (j - i >= 3 && (!best || j - i > best[1] - best[0])) best = [i, j];
          i = j;
        } else i++;
      }
      if (!best || best[1] - best[0] + delta < 1) return null;
      const [a, b] = best;
      const run = b - a + delta;
      return [s.slice(0, a) + '<'.repeat(run) + s.slice(b), delta > 0 ? range(b, a + run) : []];
    }

    function line2(raw) {
      const u = chars(clean(raw).toUpperCase()).join('');
      if (u.length < 40 || u.length > 48) return null;
      const f = fit(u);
      if (!f) return null;
      const [s, inserted] = f;
      const out = [];
      const repaired = new Set(inserted);
      for (let k = 0; k < s.length; k++) {
        const c = s[k];
        let want = c;
        if (DIGIT2.has(k) || (k === 42 && c !== '<')) {
          want = TO_DIGIT[c] || c;
          if (!isDigit(want) && !(k === 42 && want === '<')) return null;
        } else if (LETTER2.has(k)) {
          want = TO_LETTER[c] || c;
          if (!isLetter(want) && want !== '<') return null;
        } else if (k === 20) {
          if (!'MFX<'.includes(c)) return null;
        } else if (!inAlphabet(c)) return null;
        if (want !== c) repaired.add(k);
        out.push(want);
      }
      return [out.join(''), [...repaired].sort((x, y) => x - y)];
    }

    function repairTd3(l1, l2) {
      const a = line1(l1), b = line2(l2);
      if (!a || !b) return null;
      return { lines: [a[0], b[0]], repaired: b[1], namesOk: a[1] };
    }
    return { repairTd3, SPANS };
  })();

  /* ---------------- passport: MRZ (ICAO 9303 TD3, every check digit incl. composite) + printed page ---------------- */
  const PASSPORT = 'pdf_text/passport@0.1.0';
  const MRZ = 'mrz/passport@0.1.0';
  const PP_LABELS = [
    ['issuingState', /^(?:Issuing state|Issuing country|Country code)/i],
    ['documentNumber', /^(?:Passport No|Passport number|Document No)/i],
    ['surname', /^(?:Surname|Last name)/i],
    ['givenNames', /^(?:Given names|Given name|First names)/i],
    ['nationality', /^Nationality/i],
    ['dateOfBirth', /^Date of birth/i],
    ['sex', /^Sex\b/i],
    ['issueDate', /^Date of issue/i],
    ['expiryDate', /^Date of expiry/i],
  ];
  const TD3_1 = /^P[A-Z<][A-Z<]{42}$/;
  const TD3_2 = /^[A-Z0-9<]{44}$/;

  function printedBelow(out, lines, labels) {
    for (const [name, rx] of labels) {
      for (const ln of lines) {
        const seg = ln.segments.find((s) => rx.test(s.text));
        if (!seg) continue;
        const val = L.below(lines, ln, seg);
        if (val) { out.addSeg(name, val); break; }
      }
    }
  }
  const compact = (ln) => ln.words.map((w) => w.text).join('').replace(/«/g, '<').toUpperCase();
  function findTd3(lines) {
    for (let i = 0; i + 1 < lines.length; i++) {
      const a = lines[i], b = lines[i + 1], l1 = compact(a), l2 = compact(b);
      if (a.page === b.page && TD3_1.test(l1) && TD3_2.test(l2)) return [l1, l2, a.words, b.words];
    }
    return null;
  }
  const namePart = (s) => s.replace(/</g, ' ').split(/\s+/).filter(Boolean).join(' ');

  function findTd3Ocr(lines) {
    const text = (ln) => ln.words.map((w) => w.text).join('');
    for (let i = 0; i + 1 < lines.length; i++) {
      const a = lines[i], b = lines[i + 1];
      if (a.page !== b.page) continue;
      const r = MRZ_REPAIR.repairTd3(text(a), text(b));
      if (r) return [r, a.words, b.words];
    }
    return null;
  }

  // B6c: on an OCR layer the MRZ lines are repaired first; mrzRepaired lists the line-2 positions the repair changed
  // (1-based, as ICAO numbers them); the MRZ names are only read when line 1 needed no repair.
  function mrzFields(out, lines, ocr) {
    let l1, l2, w1, w2, namesOk = true, repaired = [];
    if (ocr) {
      const found = findTd3Ocr(lines);
      if (!found) return;
      [{ lines: [l1, l2], namesOk, repaired }, w1, w2] = [found[0], found[1], found[2]];
    } else {
      const td3 = findTd3(lines);
      if (!td3) return;
      [l1, l2, w1, w2] = td3;
    }
    const put = (name, value, words) => out.put(name, value, words, { extractor: MRZ });
    const ok = X.mrzOk;
    put('mrz', l1 + '\n' + l2, w1.concat(w2));
    if (repaired.length) put('mrzRepaired', repaired.map((k) => String(k + 1)).join(','), w2);
    const rest = l1.slice(5), cut = rest.indexOf('<<');
    const sur = cut >= 0 ? rest.slice(0, cut) : rest, given = cut >= 0 ? rest.slice(cut + 2) : '';
    put('mrzIssuingState', l1.slice(2, 5).replace(/</g, ''), w1);
    if (namesOk) {
      put('mrzSurname', namePart(sur), w1);
      put('mrzGivenNames', namePart(given), w1);
    }
    put('mrzDocumentNumber', l2.slice(0, 9).replace(/</g, ''), w2);
    put('mrzNationality', l2.slice(10, 13).replace(/</g, ''), w2);
    put('mrzDateOfBirth', l2.slice(13, 19), w2);
    put('mrzSex', l2[20] === '<' ? 'X' : l2[20], w2);
    put('mrzExpiryDate', l2.slice(21, 27), w2);
    put('mrzPersonalNumber', l2.slice(28, 42).replace(/</g, ''), w2);
    put('mrzCheckDocumentNumber', ok(l2.slice(0, 9), l2[9]), w2);
    put('mrzCheckDateOfBirth', ok(l2.slice(13, 19), l2[19]), w2);
    put('mrzCheckExpiryDate', ok(l2.slice(21, 27), l2[27]), w2);
    put('mrzCheckPersonalNumber', ok(l2.slice(28, 42), l2[42]), w2);
    put('mrzCheckComposite', ok(l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43), l2[43]), w2);
  }

  function passport(docId, layer) {
    const out = makeOut(docId, PASSPORT);
    const lines = buildLines(layer);
    printedBelow(out, lines, PP_LABELS);
    const ocr = OCR.isOcr(layer);
    if (ocr) OCR.passport(out, lines); // B6b: a photo's labels are often unreadable
    mrzFields(out, lines, ocr);
    return out.fields;
  }

  /* ---------------- employment letter: sentence patterns over the running text, signer block by position --------- */
  const LETTER = 'pdf_text/employment_letter@0.1.0';
  const AMOUNT = String.raw`(\$\d[\d,]*(?:\.\d{2})?)`;
  const PHONE = String.raw`(\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4})`;
  const EMAIL = /([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/;
  const SENTENCES = [
    ['employee', /confirms? that (.+?) (?:is|has been|was) (?:employed|working)/i],
    ['employer', /(?:employed by|working for|works for) (.+?) as an? /i],
    ['jobTitle', /(?:employed by|working for|works for) .+? as an? (.+?)(?= on an? | since |, |\. |\.$)/i],
    ['employmentType', / on an? ([a-z][a-z ,-]*?) basis/i],
    ['startDate', new RegExp('(?:since|start date of|started on|starting) (' + DATE + ')', 'i')],
    ['annualSalary', new RegExp('annual salary[^$]{0,60}?' + AMOUNT, 'i')],
    ['annualSalary', new RegExp(AMOUNT + ' (?:per year|per annum|annually|a year)', 'i')],
    ['hourlyRate', new RegExp('hourly rate[^$]{0,60}?' + AMOUNT, 'i')],
    ['hourlyRate', new RegExp(AMOUNT + ' (?:per hour|an hour|/hour|/hr)', 'i')],
    ['hoursPerWeek', /(\d+(?:\.\d+)?) hours (?:per|a) week/i],
    ['contactName', /(?:please )?contact (.+?) at /i],
    ['contactPhone', new RegExp('contact .{0,60}?' + PHONE, 'i')],
    ['contactPhone', new RegExp(PHONE)],
    ['contactEmail', EMAIL],
  ];
  const CLOSING = /^(?:Sincerely|Regards|Best regards|Kind regards|Yours truly|Yours sincerely),?$/i;

  function employmentLetter(docId, layer) {
    const out = makeOut(docId, LETTER);
    const lines = buildLines(layer);
    for (const ln of lines) if (L.DATE_RX.test(ln.text)) { out.put('letterDate', ln.text, ln.words); break; }
    const text = L.makeText(lines);
    for (const [name, rx] of SENTENCES) if (!out.has(name)) out.add(name, text.search(rx));
    const h = text.search(EMAIL);
    if (h) out.put('contactDomain', h.value.slice(h.value.indexOf('@') + 1).toLowerCase(), h.words);
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (!CLOSING.test(ln.text)) continue;
      const sign = lines.slice(i + 1, i + 3).filter((x) => x.page === ln.page);
      if (sign.length) out.put('signerName', sign[0].text, sign[0].words);
      if (sign.length > 1 && sign[1].y0 - sign[0].y1 < 12) out.put('signerTitle', sign[1].text, sign[1].words);
      break;
    }
    return out.fields;
  }

  /* ---------------- Ontario driver's licence, printed front only (PDF417 is the zxing spike's job) ---------------- */
  const LICENCE = 'pdf_text/drivers_licence@0.1.0';
  const DL_LABELS = [
    ['licenceNumber', /^(?:4d DL\/NO|DL\/NO|Licence No|Licence number|Driver's licence number)/i],
    ['name', /^(?:1,2 NAME|Name)\b/i],
    ['dateOfBirth', /^(?:3 DOB|DOB|Date of birth)/i],
    ['issueDate', /^(?:4a ISS|ISS|Issue date|Date of issue)/i],
    ['expiryDate', /^(?:4b EXP|EXP|Expiry date|Date of expiry)/i],
    ['sex', /^(?:15 SEX|Sex)\b/i],
  ];
  const DL_ADDRESS = /^(?:8 ADDRESS|Address)/i;
  const DL_CLASS = /^(?:9 CLASS|Class)\b/i;
  const DL_ANY = DL_LABELS.map((x) => x[1]).concat([DL_ADDRESS, DL_CLASS, /^16 HGT/i]);
  const isLabel = (text) => DL_ANY.some((rx) => rx.test(text));

  function splitName(out, lines) {
    const name = out.fields.find((f) => f.name === 'name');
    if (name && String(name.value).includes(',') && !out.has('surname')) {
      const v = String(name.value), i = v.indexOf(',');
      const words = [];
      for (const ln of lines) for (const s of ln.segments) if (s.text === name.value) words.push(...s.words);
      const opts = { extractor: name.extractor, confidence: name.confidence };
      out.put('surname', v.slice(0, i).trim(), words, opts);
      out.put('givenNames', v.slice(i + 1).trim(), words, opts);
    }
  }

  function driversLicence(docId, layer) {
    const out = makeOut(docId, LICENCE);
    const lines = buildLines(layer);
    printedBelow(out, lines, DL_LABELS);
    splitName(out, lines);
    for (const ln of lines) {
      const seg = ln.segments.find((s) => DL_ADDRESS.test(s.text));
      if (!seg) continue;
      const first = L.below(lines, ln, seg);
      if (first) {
        const firstLine = lines.find((x) => x.segments.includes(first));
        const second = L.below(lines, firstLine, first);
        const parts = [first].concat(second && !isLabel(second.text) ? [second] : []);
        out.put('address', parts.map((p) => p.text).join(', '), parts.flatMap((p) => p.words));
      }
      break;
    }
    for (const ln of lines) {
      const i = ln.segments.findIndex((s) => DL_CLASS.test(s.text));
      if (i < 0) continue;
      if (i + 1 < ln.segments.length) out.addSeg('licenceClass', ln.segments[i + 1]);
      else {
        const val = L.below(lines, ln, ln.segments[i]);
        if (val) out.addSeg('licenceClass', val);
      }
      break;
    }
    if (OCR.isOcr(layer)) { OCR.licence(out, lines); splitName(out, lines); } // B6b: a photo's labels are often unreadable
    return out.fields;
  }

  /* ---------------- B6d: AAMVA DL/ID barcode payload (= selfhost/lease_pipeline/extractors/aamva.py) ----------------
   * The PDF417 on the back of a licence, decoded (js/pipeline/barcode.js). parse(text) -> {iin, elements} | null;
   * fields(docId, text) -> barcode* Fields (licence number, names, dates as ISO, sex, issuer). */
  const AAMVA = (() => {
    const EXTRACTOR = 'aamva/drivers_licence@0.1.0';
    const SEX = { 1: 'M', 2: 'F', 9: 'X', M: 'M', F: 'F', X: 'X' };
    const EMPTY = new Set(['', 'NONE', 'UNAVL', 'UNK']);
    const digits = (x) => /^[0-9]+$/.test(x);
    function parse(text) {
      const i = text.indexOf('ANSI ');
      if (!text.startsWith('@') || i < 0 || text.length < i + 27) return null;
      const iin = text.slice(i + 5, i + 11), typ = text.slice(i + 17, i + 19);
      const off = text.slice(i + 19, i + 23), ln = text.slice(i + 23, i + 27);
      if (!digits(iin) || !digits(off) || !digits(ln)) return null;
      let start = Number(off);
      if (!text.startsWith(typ, start)) {
        start = text.indexOf(typ, i + 27);
        if (start < 0) return null;
      }
      const sub = text.slice(start + 2, start + Number(ln));
      const el = {};
      for (const line of sub.split(/[\n\r]/)) {
        if (/^D[A-Z]{2}/.test(line) && !(line.slice(0, 3) in el)) el[line.slice(0, 3)] = line.slice(3).trim();
      }
      return el.DAQ ? { iin, elements: el } : null;
    }
    function iso(y, m, d) {
      if (m < 1 || m > 12) return null;
      const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      return d >= 1 && d <= days[m - 1] ? `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
    }
    function date(s) { // CCYYMMDD (Canada) or MMDDCCYY (United States)
      if (!/^[0-9]{8}$/.test(s || '')) return null;
      const y = Number(s.slice(0, 4));
      if (y >= 1900 && y <= 2100) return iso(y, Number(s.slice(4, 6)), Number(s.slice(6)));
      return iso(Number(s.slice(4)), Number(s.slice(0, 2)), Number(s.slice(2, 4)));
    }
    const licenceNumber = (s) => (/^[A-Z][0-9]{14}$/.test(s) ? `${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10)}` : s);
    function fields(docId, text) {
      const a = parse(text);
      if (!a) return [];
      const el = a.elements;
      const given = [el.DAC || el.DCT || '', el.DAD || ''].filter((v) => !EMPTY.has(v)).join(' ');
      const values = [
        ['barcodeLicenceNumber', licenceNumber(el.DAQ)], ['barcodeSurname', el.DCS],
        ['barcodeGivenNames', given || null], ['barcodeDateOfBirth', date(el.DBB || '')],
        ['barcodeIssueDate', date(el.DBD || '')], ['barcodeExpiryDate', date(el.DBA || '')],
        ['barcodeSex', SEX[el.DBC || ''] || null], ['barcodeIssuer', a.iin],
      ];
      return values.filter(([, v]) => v != null && v !== '').map(([name, value]) => ({ docId, name, value, page: 1,
        bbox: null, extractor: EXTRACTOR, confidence: 1.0, editedByUser: false, originalValue: null }));
    }
    return { EXTRACTOR, parse, date, licenceNumber, fields };
  })();

  /* ---------------- B14: T4, Notice of Assessment, credit report (= extractors/taxcredit.py) ----------------
     Ports js/extract.js xT4 / xNoa / xCredit: each pattern line by line, top to bottom, first match wins; box and line
     rows take the amount printed last. The SIN is never read. */
  const TAXCREDIT = (() => {
    const LAST_AMOUNT = '.*? (' + L.MONEY + ')$';
    const YEAR = /\b(?:tax year|year)\s*:?\s*(20\d\d)\b/i;
    const ADDRESS = /^(?:address|current address|mailing address)\s*:\s*(.+)$/i;
    const T4 = ['pdf_text/t4@0.1.0', [
      ['taxYear', YEAR],
      ['employer', /^employer'?s name\s*:?\s*(.+)$/i],
      ['employee', /^employee'?s name\s*:?\s*(.+)$/i],
      ['employmentIncome', new RegExp('^(?:box 14\\b|employment income\\b)' + LAST_AMOUNT, 'i')],
      ['incomeTaxDeducted', new RegExp('^(?:box 22\\b|income tax deducted\\b)' + LAST_AMOUNT, 'i')],
    ]];
    const NOA = ['pdf_text/notice_of_assessment@0.1.0', [
      ['taxYear', YEAR],
      ['assessmentDate', new RegExp('^(?:date issued|date of notice|notice date)\\s*:?\\s*(' + DATE + ')', 'i')],
      ['taxpayerName', /^(?:taxpayer|name)\s*:\s*(.+)$/i],
      ['address', ADDRESS],
      ['totalIncome', new RegExp('^(?:line 15000\\b|total income\\b)' + LAST_AMOUNT, 'i')],
      ['netIncome', new RegExp('^(?:line 23600\\b|net income\\b)' + LAST_AMOUNT, 'i')],
    ]];
    const CREDIT = ['pdf_text/credit_report@0.1.0', [
      ['bureau', /\b(Equifax|TransUnion|Trans Union)\b/i],
      ['fullName', /^(?:consumer|consumer name|name)\s*:\s*(.+)$/i],
      ['dateOfBirth', new RegExp('^(?:date of birth|birth date|dob)\\s*:?\\s*(' + DATE + ')', 'i')],
      ['address', ADDRESS],
      ['reportDate', new RegExp('^(?:report date|date of report|date issued|file date)\\s*:?\\s*(' + DATE + ')', 'i')],
      ['score', /\b(?:credit score|beacon score|score)\s*:?\s*([3-9]\d\d)\b/i],
      ['collections', /^collections?\s*:?\s*(\d+)$/i],
      ['latePayments', /^(?:late payments?|past due)\b.*? (\d+)$/i],
      ['inquiries', /^inquiries\b.*? (\d+)$/i],
      ['publicRecords', /^public records?\s*:?\s*(\d+)$/i],
      ['bankruptcies', /^(?:bankruptc(?:y|ies)|consumer proposals?)\b.*? (\d+)$/i],
    ]];
    const BUREAU = { equifax: 'Equifax', transunion: 'TransUnion', 'trans union': 'TransUnion' };
    const read = ([extractor, patterns]) => (docId, layer) => {
      const out = makeOut(docId, extractor);
      const lines = buildLines(layer);
      for (const [name, rx] of patterns) {
        for (const ln of lines) {
          const hit = L.makeText([ln]).search(rx);
          if (hit) {
            out.put(name, name === 'bureau' ? (BUREAU[hit.value.toLowerCase()] || hit.value) : hit.value, hit.words);
            break;
          }
        }
      }
      return out.fields;
    };
    return { t4: read(T4), noticeOfAssessment: read(NOA), creditReport: read(CREDIT) };
  })();

  const EXTRACTORS = { payslip, bank_statement: bankStatement, passport, employment_letter: employmentLetter,
    drivers_licence: driversLicence, t4: TAXCREDIT.t4, notice_of_assessment: TAXCREDIT.noticeOfAssessment,
    credit_report: TAXCREDIT.creditReport };

  function abstain(doc, name) {
    return [{ docId: doc.id, name, value: null, page: null, bbox: null, extractor: NEEDS_OCR, confidence: 0.0,
      editedByUser: false, originalValue: null }];
  }
  const hasWords = (layer) => !!layer && (layer.pages || []).some((p) => p.words && p.words.length);

  // doc: contract Document; layer: text-layer JSON (from pdfjs-textlayer.js in the browser); code: a licence photo's
  // decoded PDF417 ({engine, text}, js/pipeline/barcode.js; B6d).
  const prefixed = (engine, fields) => fields.map((f) => ({ ...f, extractor: engine + '+' + f.extractor }));
  function run(doc, layer, code) {
    const fn = EXTRACTORS[doc.type];
    if (!fn) return [];
    if (doc.source === 'image') { // B6b: read from the OCR layer; every Field names the engine first
      const coded = code && doc.type === 'drivers_licence' ? prefixed(code.engine, AAMVA.fields(doc.id, code.text)) : [];
      if (!hasWords(layer)) return coded.length ? coded : abstain(doc, doc.type === 'passport' ? 'mrz' : 'text');
      return prefixed(layer.extractor, fn(doc.id, layer)).concat(coded);
    }
    if (!hasWords(layer)) return abstain(doc, doc.type === 'passport' ? 'mrz' : 'text');
    return fn(doc.id, layer);
  }

  return { STAGE_VERSION, NEEDS_OCR, run, EXTRACTORS, OCR, MRZ_REPAIR, AAMVA, makeOut, columns, nearestColumn, maskAccount };
});
