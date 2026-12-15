/* LEASE pipeline stage 6 Cross-document signals (ADR-002, ADR-004). Mirror of selfhost/lease_pipeline/stages/
   cross_doc_signals.py and selfhost/lease_pipeline/rules/{cross_common,identity,ytd,statements,deposits,employment,
   meta}.py: same rules, same order, same Signal JSON (selfhost/tests/test_cross_doc_signals_parity.py runs both on
   every fixture and on the unit tests' edge cases).
   - One Signal per rule for the whole application (fired | passed | abstained), or none when the applicant sent none
     of the document types the rule compares. Passed and abstained results are stored as well (ADR-002).
   - Name, date-of-birth, employer and deposit-payer agreement come from stage 4's Comparisons (B7), never re-matched.
     A value read with confidence below 0.8 counts as not read (the same floor as stage 4).
   - Every rule starts in observe mode (ADR-004): a fired signal is stored with 0 points until the rule leaves OBSERVE
     (B13, 2026-12-15: SCORING, the dated decisions in tests/parity/rule-decisions.json).
     Info-only rules (X-META-03, X-EMP-02) always carry 0 points.
   - Money compares in integer cents; evidence text formats money as "$1,234.56"; dates are ISO strings.
     run(docs, fields, comparisons, observe = OBSERVE, rules = RULES) -> [Signal]
   Needs stage 4 (resolve.js) and stage 5 (per-doc-signals.js) loaded first in the browser.
   Browser: LEASE_PIPELINE.crossDocSignals. Node: module.exports. */
(function (root, factory) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? null : (root.LEASE_PIPELINE || {});
  const mod = isNode ? factory(require('./resolve.js'), require('./per-doc-signals.js')) : factory(P.resolve, P.perDocSignals);
  if (isNode) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).crossDocSignals = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (R, D) {
  'use strict';
  const STAGE_VERSION = '0.2.0'; // 0.1.0 (B8b): ADR-004 cross-document catalogue, all in observe mode; 0.2.0 (B13)

  /* ---------------- shared helpers (rules/cross_common.py) ---------------- */
  const { money, rnd, cents, transactions, epoch, RATES, CRA_CPP } = D;
  const { MIN_CONF, NAME_FIELDS, SOURCES, RANK } = R;
  const ID_TYPES = ['passport', 'drivers_licence', 'pr_card'];
  const FINANCIAL_TYPES = ['payslip', 'bank_statement', 'employment_letter', 't4', 'notice_of_assessment', 'credit_report'];
  const SAME = ['exact', 'equivalent', 'compatible']; // levels that count as the same name / employer
  const PERIODS = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };
  const LABELS = { passport: 'passport', drivers_licence: "driver's licence", pr_card: 'PR card',
    employment_letter: 'employment letter', credit_report: 'credit report', notice_of_assessment: 'notice of assessment',
    t4: 'T4', reference_letter: 'reference letter', previous_lease: 'previous lease' };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** doc id -> field name -> the first field of that name (as stage 4 reads them). */
  function byDoc(fields) {
    const out = Object.create(null);
    for (const f of fields) {
      const m = out[f.docId] || (out[f.docId] = Object.create(null));
      if (!(f.name in m)) m[f.name] = f;
    }
    return out;
  }
  const EMPTY = Object.freeze(Object.create(null));
  const fsOf = (fs, id) => fs[id] || EMPTY;
  const get = (m, name) => (name in m ? m[name] : null);
  const ok = (f) => f != null && f.confidence >= MIN_CONF;
  const num = (f) => (ok(f) && typeof f.value === 'number' ? f.value : null);
  const txt = (f) => (ok(f) && typeof f.value === 'string' && f.value.trim() ? f.value : null);
  const centsOf = (f) => { const v = num(f); return v == null ? null : cents(v); };

  const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
  /** ISO date -> days since 1970-01-01 (null if not a valid date). */
  function days(s) {
    const m = typeof s === 'string' ? ISO.exec(s) : null;
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > monthDays[mo - 1]) return null;
    const t = new Date(0);
    t.setUTCFullYear(y, mo - 1, d);
    return Math.round(t.getTime() / 86400000);
  }
  /** Days since 1970-01-01 -> ISO date (inverse of days()). */
  const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  /** Monday = 0 ... Sunday = 6 (1970-01-01 was a Thursday). */
  const weekday = (n) => (((n + 3) % 7) + 7) % 7;
  /** Move k business days (Monday-Friday; statutory holidays are not modelled) from day n; k may be negative. */
  function shiftBusinessDays(n, k) {
    const step = k > 0 ? 1 : -1;
    let left = Math.abs(k);
    while (left) {
      n += step;
      if (weekday(n) < 5) left -= 1;
    }
    return n;
  }
  function best(levels) {
    let out = null;
    for (const lv of levels) if (lv !== 'unknown' && (out == null || RANK[lv] < RANK[out])) out = lv;
    return out == null ? 'unknown' : out;
  }
  function level(comparisons, fld, a, b) {
    for (const c of comparisons) {
      if (c.field === fld && ((c.docA === a && c.docB === b) || (c.docA === b && c.docB === a))) return c.level;
    }
    return null;
  }
  /** The name stage 4 compares (same field order), and the field to point at. */
  function nameOf(m) {
    for (const n of NAME_FIELDS) if (n in m) return [txt(m[n]), m[n]];
    for (const [g, s] of [['givenNames', 'surname'], ['mrzGivenNames', 'mrzSurname']]) {
      if (g in m || s in m) {
        const gv = txt(get(m, g)), sv = txt(get(m, s));
        return [gv && sv ? `${gv} ${sv}` : null, get(m, s) || get(m, g)];
      }
    }
    return [null, null];
  }
  function valueOf(m, attr) {
    for (const n of SOURCES[attr]) if (n in m) return [txt(m[n]), m[n]];
    return [null, null];
  }
  function label(doc, m) {
    if (doc.type === 'payslip') {
      const d = txt(get(m, 'payDate'));
      return d ? `payslip of ${d}` : 'payslip';
    }
    if (doc.type === 'bank_statement') {
      const a = txt(get(m, 'periodStart')), b = txt(get(m, 'periodEnd'));
      return a && b ? `bank statement of ${a} to ${b}` : 'bank statement';
    }
    return has(LABELS, doc.type) ? LABELS[doc.type] : doc.type.replace(/_/g, ' ');
  }
  const ev = (docId, f, text) => ({ docId, page: f ? f.page : null, bbox: f ? f.bbox : null, text });
  const note = (docId, text) => ({ docId, page: null, bbox: null, text });
  const cap = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const pairsOf = (xs) => { const out = []; for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) out.push([xs[i], xs[j]]); return out; };
  /** The first element with the smallest key (keys are arrays of numbers, compared in order) = Python's min(key=). */
  function minBy(xs, key) {
    let best = null, bk = null;
    for (const x of xs) {
      const k = key(x);
      let less = false;
      if (bk == null) less = true;
      else for (let i = 0; i < k.length; i++) { if (k[i] !== bk[i]) { less = k[i] < bk[i]; break; } }
      if (less) { best = x; bk = k; }
    }
    return best;
  }

  function makeRule(spec) {
    const r = { ruleVersion: '1', sourceLink: null, precision: 'M', info: false, ...spec };
    const signal = (status, points, evidence, assessability) => ({ ruleId: r.ruleId, ruleVersion: r.ruleVersion, status,
      points, title: r.title, evidence, question: r.question, sourceLink: r.sourceLink, assessability });
    r.abstainAt = (docId, reason) => signal('abstained', 0, [note(docId, reason)], 'unassessable');
    r.passed = (e) => signal('passed', 0, e || [], 'assessable');
    r.fired = (e, points) => signal('fired', points == null ? r.points : points, e, 'assessable');
    return r;
  }

  /* ---------------- identity (rules/identity.py) ---------------- */
  const ids = (docs) => docs.filter((d) => ID_TYPES.includes(d.type));

  const idDateOfBirth = makeRule({
    ruleId: 'X-ID-02', points: 5, precision: 'H', pointsSwapped: 1,
    title: 'Date of birth differs between ID documents',
    question: 'Can you show us the original ID documents?',
    evaluate(docs, fields, comparisons) {
      const xs = ids(docs);
      if (!xs.length) return null;
      if (xs.length < 2) return this.abstainAt(xs[0].id, 'Only one ID document: there is no second date of birth to compare.');
      const fs = byDoc(fields);
      const flagged = [];
      const compared = new Set();
      for (const [a, b] of pairsOf(xs)) {
        const lv = level(comparisons, 'dateOfBirth', a.id, b.id) || 'unknown';
        if (lv === 'unknown' || level(comparisons, 'name', a.id, b.id) === 'conflict') continue;
        compared.add(a.id).add(b.id);
        if (lv === 'conflict' || lv === 'partial') flagged.push([a, b, lv]);
      }
      if (!compared.size) return this.abstainAt(xs[0].id, 'The dates of birth could not be read on two ID documents.');
      if (!flagged.length) { // counts the IDs whose date was read and compared (photos not read yet are not counted)
        return this.passed([note(xs[0].id, `The date of birth agrees on ${plural(compared.size, 'ID document')}.`)]);
      }
      const out = [], seen = new Set();
      for (const [a, b] of flagged) {
        for (const d of [a, b]) {
          if (seen.has(d.id)) continue;
          seen.add(d.id);
          const [v, f] = valueOf(fsOf(fs, d.id), 'dateOfBirth');
          out.push(ev(d.id, f, `Date of birth on the ${label(d, fsOf(fs, d.id))}: ${v}`));
        }
      }
      if (flagged.every(([, , lv]) => lv === 'partial')) {
        out.push(note(flagged[0][0].id, 'Day and month are swapped between the documents: this can be a different date ' +
          'format, worth a check.'));
        return this.fired(out, this.pointsSwapped);
      }
      return this.fired(out);
    },
  });

  const idName = makeRule({
    ruleId: 'X-ID-01', points: 4,
    title: 'Names differ between ID documents',
    question: 'Can you explain the difference in the name on your ID documents?',
    evaluate(docs, fields, comparisons) {
      const xs = ids(docs);
      if (!xs.length) return null;
      if (xs.length < 2) return this.abstainAt(xs[0].id, 'Only one ID document: there is no second name to compare.');
      const fs = byDoc(fields);
      const conflicts = [];
      const compared = new Set();
      for (const [a, b] of pairsOf(xs)) {
        const lv = level(comparisons, 'name', a.id, b.id) || 'unknown';
        if (lv === 'unknown') continue;
        compared.add(a.id).add(b.id);
        if (lv === 'conflict') conflicts.push([a, b]);
      }
      if (!compared.size) return this.abstainAt(xs[0].id, 'The names could not be read on two ID documents.');
      if (!conflicts.length) { // counts the IDs whose name was read and compared
        return this.passed([note(xs[0].id, `The name agrees on ${plural(compared.size, 'ID document')}.`)]);
      }
      const out = [], seen = new Set();
      for (const [a, b] of conflicts) {
        for (const d of [a, b]) {
          if (seen.has(d.id)) continue;
          seen.add(d.id);
          const [v, f] = nameOf(fsOf(fs, d.id));
          out.push(ev(d.id, f, `Name on the ${label(d, fsOf(fs, d.id))}: ${v}`));
        }
      }
      return this.fired(out);
    },
  });

  const idFinancialName = makeRule({
    ruleId: 'X-ID-04', points: 3, pointsPartial: 1,
    title: 'Name on ID differs from the name on financial documents',
    question: 'Can you explain the difference between the name on your ID and on these documents?',
    evaluate(docs, fields, comparisons) {
      const xs = ids(docs);
      const fin = docs.filter((d) => FINANCIAL_TYPES.includes(d.type));
      if (!xs.length || !fin.length) return null;
      const fs = byDoc(fields);
      const flagged = [];
      let compared = 0;
      for (const d of fin) {
        const lv = best(xs.map((i) => level(comparisons, 'name', d.id, i.id) || 'unknown'));
        if (lv === 'unknown') continue;
        compared += 1;
        if (lv === 'conflict' || lv === 'partial') flagged.push([d, lv]);
      }
      if (!compared) return this.abstainAt(fin[0].id, 'The names could not be read on the ID and financial documents.');
      if (!flagged.length) {
        return this.passed([note(fin[0].id, `The name on ${plural(compared, 'financial document')} matches the ID documents.`)]);
      }
      const out = [];
      for (const [d, lv] of flagged) {
        const [v, f] = nameOf(fsOf(fs, d.id));
        const what = lv === 'conflict' ? 'matches none of the ID documents'
          : 'only partly matches the ID documents (for example a previous or married name)';
        out.push(ev(d.id, f, `Name on the ${label(d, fsOf(fs, d.id))}: ${v}; it ${what}`));
      }
      for (const i of xs) {
        const [v, f] = nameOf(fsOf(fs, i.id));
        if (v) out.push(ev(i.id, f, `Name on the ${label(i, fsOf(fs, i.id))}: ${v}`));
      }
      return this.fired(out, flagged.some(([, lv]) => lv === 'conflict') ? this.points : this.pointsPartial);
    },
  });

  /* ---------------- year to date (rules/ytd.py) ---------------- */
  const SPACING = { weekly: [6, 8], biweekly: [12, 16], semimonthly: [13, 18], monthly: [28, 33] };
  const NEEDS_TWO = 'Needs two payslips from the same employer in the same year to follow the year-to-date amounts.';

  /** Payslips grouped by employer (stage 4 Comparisons), each group ordered by pay date; unreadable dates left out. */
  function streams(docs, fields, comparisons) {
    const fs = byDoc(fields);
    const groups = [];
    for (const d of docs.filter((x) => x.type === 'payslip')) {
      if (days(txt(get(fsOf(fs, d.id), 'payDate'))) == null) continue;
      const home = groups.find((g) => g.some((o) => SAME.includes(level(comparisons, 'employer', d.id, o.id))));
      if (home) home.push(d);
      else groups.push([d]);
    }
    const order = new Map(docs.map((d, i) => [d.id, i]));
    const key = (d) => days(txt(fs[d.id].payDate));
    return groups.map((g) => g.slice().sort((a, b) => key(a) - key(b) || order.get(a.id) - order.get(b.id)));
  }
  function consecutive(a, b) {
    const end = days(txt(get(a, 'payPeriodEnd'))), start = days(txt(get(b, 'payPeriodStart')));
    if (end != null && start != null) return start === end + 1;
    const fa = txt(get(a, 'frequency')), fb = txt(get(b, 'frequency'));
    if (fa != null && fa === fb && has(SPACING, fa)) {
      const [lo, hi] = SPACING[fa];
      const gap = days(txt(b.payDate)) - days(txt(a.payDate));
      return lo <= gap && gap <= hi;
    }
    return false;
  }
  /** [previous, payslip, consecutive] for each payslip after the first of its employer in a calendar year. */
  function ytdPairs(docs, fields, comparisons) {
    const fs = byDoc(fields);
    const out = [];
    for (const g of streams(docs, fields, comparisons)) {
      for (let i = 0; i + 1 < g.length; i++) {
        const a = g[i], b = g[i + 1];
        const da = txt(fs[a.id].payDate), db = txt(fs[b.id].payDate);
        if (da.slice(0, 4) === db.slice(0, 4) && da !== db) out.push([a, b, consecutive(fs[a.id], fs[b.id])]);
      }
    }
    return out;
  }
  /** null if not readable; else [off, evidence for when it is off]. */
  function progress(fs, a, b, cur, ytd, what, joined) {
    const c = centsOf(get(fs[b.id], cur)), ya = centsOf(get(fs[a.id], ytd)), yb = centsOf(get(fs[b.id], ytd));
    if (c == null || ya == null || yb == null) return null;
    const want = ya + c;
    const off = joined ? Math.abs(yb - want) > 100 : yb < want - 100;
    const pa = txt(fs[a.id].payDate), pb = txt(fs[b.id].payDate);
    const gap = joined ? '' : ' at least (the payslips are not consecutive)';
    const f = fs[b.id][ytd];
    return [off, { docId: b.id, page: f.page, bbox: f.bbox, text: `Year-to-date ${what} on the payslip of ${pb}: ` +
      `${money(yb)}. The payslip of ${pa} shows ${money(ya)}; plus this period's ${what} ${money(c)} that makes ` +
      `${money(want)}${gap}.` }];
  }

  const ytdGross = makeRule({
    ruleId: 'X-YTD-01', points: 4, precision: 'H',
    title: 'Year-to-date gross does not progress between payslips',
    question: 'Can you ask your payroll office for the payslips in between?',
    evaluate(docs, fields, comparisons) {
      const slips = docs.filter((d) => d.type === 'payslip');
      if (!slips.length) return null;
      const ps = ytdPairs(docs, fields, comparisons);
      if (!ps.length) return this.abstainAt(slips[0].id, NEEDS_TWO);
      const fs = byDoc(fields);
      const out = [];
      let checked = 0;
      for (const [a, b, joined] of ps) {
        const r = progress(fs, a, b, 'gross', 'ytdGross', 'gross', joined);
        if (r == null) continue;
        checked += 1;
        if (r[0]) out.push(r[1]);
      }
      if (!checked) return this.abstainAt(slips[0].id, 'The gross or year-to-date gross could not be read on the payslips.');
      if (out.length) return this.fired(out);
      return this.passed([note(slips[0].id, `Year-to-date gross progresses across ${plural(checked, 'pair')} of payslips.`)]);
    },
  });

  const ytdCppEi = makeRule({
    ruleId: 'X-YTD-04', points: 2, precision: 'H', sourceLink: CRA_CPP,
    title: 'Year-to-date CPP or EI over the annual maximum or not progressing',
    question: 'Can you ask your payroll office about the CPP and EI amounts?',
    evaluate(docs, fields, comparisons) {
      const slips = docs.filter((d) => d.type === 'payslip');
      if (!slips.length) return null;
      const fs = byDoc(fields);
      const out = [];
      let checked = 0;
      for (const d of slips) {
        const f = fsOf(fs, d.id);
        const pay = txt(get(f, 'payDate'));
        const r = pay && days(pay) != null ? (RATES[+pay.slice(0, 4)] || null) : null;
        if (r == null) continue;
        const ycpp = centsOf(get(f, 'ytdCpp')), yei = centsOf(get(f, 'ytdEi')), ygross = centsOf(get(f, 'ytdGross'));
        const maxCpp = rnd((r.ympe - r.exemption) * r.cpp * 100), maxEi = rnd(r.mie * r.ei * 100);
        for (const [part, ytd, max, name, use] of [['CPP', ycpp, maxCpp, 'ytdCpp', ygross != null && ygross <= r.ympe * 100],
          ['EI', yei, maxEi, 'ytdEi', true]]) {
          if (ytd == null || !use) continue;
          checked += 1;
          if (ytd > max + 100) {
            const g = f[name];
            out.push({ docId: d.id, page: g.page, bbox: g.bbox, text: `Year-to-date ${part} ${money(ytd)} on the payslip of ` +
              `${pay}: more than the ${pay.slice(0, 4)} annual maximum of ${money(max)}.` });
          }
        }
      }
      for (const [a, b, joined] of ytdPairs(docs, fields, comparisons)) {
        for (const [cur, ytd, what] of [['cpp', 'ytdCpp', 'CPP'], ['ei', 'ytdEi', 'EI']]) {
          const r = progress(fs, a, b, cur, ytd, what, joined);
          if (r == null) continue;
          checked += 1;
          if (r[0]) out.push(r[1]);
        }
      }
      if (!checked) return this.abstainAt(slips[0].id, 'The year-to-date CPP and EI could not be read and compared on the payslips.');
      if (out.length) return this.fired(out);
      return this.passed([note(slips[0].id, 'Year-to-date CPP and EI stay within the annual maximums and progress between ' +
        'payslips.')]);
    },
  });

  /* ---------------- overlapping statements (rules/statements.py) ---------------- */
  function statementOf(fields, st, m) {
    const start = days(txt(get(m, 'periodStart'))), end = days(txt(get(m, 'periodEnd')));
    const rows = transactions(fields, st.id);
    if (start == null || end == null || !rows.length) return null;
    const out = [];
    for (const r of rows) {
      const d = days(txt(r.date || null)), a = centsOf(r.amount || null);
      if (d == null || a == null) return null;
      const desc = (txt(r.description || null) || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
      out.push({ day: d, key: `${d}|${desc}|${a}`, balance: centsOf(r.balance || null), field: r.balance || null });
    }
    const account = txt(get(m, 'accountLast4')) || txt(get(m, 'accountMasked'));
    return { doc: st, start, end, rows: out, account };
  }
  function endOfDay(rows, day) {
    let last = null;
    for (const r of rows) if (r.day === day) last = r;
    return last != null && last.balance != null ? last : null;
  }
  function sameCounts(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (b.get(k) !== v) return false;
    return true;
  }

  const overlappingStatements = makeRule({
    ruleId: 'X-DATE-03', points: 5, precision: 'H',
    title: 'Overlapping bank statements show different balances',
    question: "Can you download both statements again directly from your bank's website?",
    evaluate(docs, fields) {
      const sts = docs.filter((d) => d.type === 'bank_statement');
      if (!sts.length) return null;
      if (sts.length < 2) return this.abstainAt(sts[0].id, 'Only one bank statement: there is no second statement to compare.');
      const fs = byDoc(fields);
      const read = sts.map((st) => statementOf(fields, st, fsOf(fs, st.id))).filter((s) => s != null);
      if (read.length < 2) return this.abstainAt(sts[0].id, 'The periods or transactions could not be read on two bank statements.');
      let overlapping = 0, compared = 0;
      const out = [];
      for (let i = 0; i < read.length; i++) {
        const a = read[i];
        for (const b of read.slice(i + 1)) {
          const lo = Math.max(a.start, b.start), hi = Math.min(a.end, b.end);
          if (lo > hi || (a.account && b.account && a.account !== b.account)) continue;
          overlapping += 1;
          const ra = a.rows.filter((r) => lo <= r.day && r.day <= hi);
          const rb = b.rows.filter((r) => lo <= r.day && r.day <= hi);
          const ca = new Map(), cb = new Map();
          const daysAll = [...new Set(ra.map((r) => r.day).concat(rb.map((r) => r.day)))].sort((x, y) => x - y);
          for (const day of daysAll) {
            for (const r of ra) if (r.day === day) ca.set(r.key, (ca.get(r.key) || 0) + 1);
            for (const r of rb) if (r.day === day) cb.set(r.key, (cb.get(r.key) || 0) + 1);
            if (!sameCounts(ca, cb)) break; // the two versions list different transactions from here on
            const ea = endOfDay(ra, day), eb = endOfDay(rb, day);
            if (ea == null || eb == null) continue;
            compared += 1;
            if (ea.balance !== eb.balance) {
              const la = label(a.doc, fsOf(fs, a.doc.id)), lb = label(b.doc, fsOf(fs, b.doc.id));
              out.push(ev(a.doc.id, ea.field, `${iso(day)}: the ${la} shows a balance of ${money(ea.balance)} at the end of the day`));
              out.push(ev(b.doc.id, eb.field, `${iso(day)}: the ${lb} shows ${money(eb.balance)} after the same transactions`));
              break; // one difference per pair of statements is enough
            }
          }
        }
      }
      if (out.length) return this.fired(out);
      if (!overlapping) return this.passed([note(sts[0].id, 'No two bank statements cover the same days.')]);
      if (!compared) {
        return this.abstainAt(sts[0].id, 'The statements that cover the same days list different transactions, so their ' +
          'balances could not be compared.');
      }
      return this.passed([note(sts[0].id, `Overlapping statements show the same balances (${plural(compared, 'day')} compared).`)]);
    },
  });

  /* ---------------- payslips vs bank statements (rules/deposits.py) ---------------- */
  const WINDOW = 3; // business days either side of the pay date
  /** Period and credit rows of a statement whose period, row dates and amounts were all read; else null. */
  function statementRows(fields, st, m) {
    const start = days(txt(get(m, 'periodStart'))), end = days(txt(get(m, 'periodEnd')));
    const rows = transactions(fields, st.id);
    if (start == null || end == null || !rows.length) return null;
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const d = days(txt(rows[i].date || null)), a = centsOf(rows[i].amount || null);
      if (d == null || a == null) return null;
      out.push({ day: d, cents: a, row: i, field: rows[i].amount || null });
    }
    return { doc: st, start, end, rows: out };
  }

  const netPayDeposit = makeRule({
    ruleId: 'X-PAY-01', points: 3,
    title: 'Payslip net pay not found in bank deposits',
    question: 'Can you show us the bank account your pay is deposited to?',
    evaluate(docs, fields) {
      const slips = docs.filter((d) => d.type === 'payslip');
      const sts = docs.filter((d) => d.type === 'bank_statement');
      if (!slips.length || !sts.length) return null;
      const fs = byDoc(fields);
      const read = sts.map((st) => statementRows(fields, st, fsOf(fs, st.id))).filter((s) => s != null);
      if (!read.length) return this.abstainAt(sts[0].id, 'The bank statement periods or transactions could not be read.');
      const order = new Map(docs.map((d, i) => [d.id, i]));
      const stubs = [];
      for (const d of slips) {
        const f = fsOf(fs, d.id);
        const net = centsOf(get(f, 'net')), pay = days(txt(get(f, 'payDate')));
        if (net != null && net > 0 && pay != null) stubs.push([pay, order.get(d.id), d, net]);
      }
      if (!stubs.length) return this.abstainAt(slips[0].id, 'The net pay or pay date could not be read on the payslips.');
      const credits = [];
      read.forEach((s, i) => s.rows.forEach((r, k) => { if (r.cents > 0) credits.push([r.day, r.cents, i, k]); }));
      const used = new Set();
      const missing = [];
      let found = 0, outside = 0;
      for (const [pay, , d, net] of stubs.slice().sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
        const cover = read.filter((s) => s.start <= pay && pay <= s.end);
        if (!cover.length) { outside += 1; continue; }
        const lo = shiftBusinessDays(pay, -WINDOW), hi = shiftBusinessDays(pay, WINDOW);
        const cands = credits.filter((c) => lo <= c[0] && c[0] <= hi && !used.has(c[2] + ':' + c[3]));
        const singles = cands.filter((c) => Math.abs(c[1] - net) <= 100);
        if (singles.length) {
          const c = minBy(singles, (x) => [Math.abs(x[1] - net), Math.abs(x[0] - pay), x[2], x[3]]);
          used.add(c[2] + ':' + c[3]);
          found += 1;
          continue;
        }
        const splits = [];
        cands.forEach((x, i) => cands.slice(i + 1).forEach((y) => {
          if (x[2] === y[2] && x[0] === y[0] && Math.abs(x[1] + y[1] - net) <= 100) splits.push([x, y]);
        }));
        if (splits.length) {
          const [x, y] = minBy(splits, (p) => [Math.abs(p[0][1] + p[1][1] - net), Math.abs(p[0][0] - pay), p[0][2], p[0][3], p[1][3]]);
          used.add(x[2] + ':' + x[3]);
          used.add(y[2] + ':' + y[3]);
          found += 1;
          continue;
        }
        missing.push([d, net, pay, lo, hi, cover]);
      }
      if (!missing.length && !found) return this.abstainAt(slips[0].id, "No payslip's pay date falls inside the bank statement periods.");
      if (!missing.length) {
        const skipped = outside ? ` (${outside} outside the statement periods, not compared)` : '';
        return this.passed([note(slips[0].id, `Net pay found among the bank credits for ${plural(found, 'payslip')}${skipped}.`)]);
      }
      const out = [], seen = new Set();
      for (const [d, net, pay, lo, hi, cover] of missing) {
        out.push(ev(d.id, get(fs[d.id], 'net'), `Net pay ${money(net)} on the payslip of ${iso(pay)}: no credit of that amount ` +
          `(within $1.00, or two same-day credits adding up to it) on the bank statements from ${iso(lo)} to ${iso(hi)}.`));
        for (const s of cover) {
          if (seen.has(s.doc.id)) continue;
          seen.add(s.doc.id);
          out.push(note(s.doc.id, `The ${label(s.doc, fsOf(fs, s.doc.id))} covers the pay date of ${iso(pay)}.`));
        }
      }
      return this.fired(out);
    },
  });

  const depositPayer = makeRule({
    ruleId: 'X-PAY-02', points: 2,
    title: 'Deposit payer differs from the employer',
    question: 'Who pays your salary into this account?',
    evaluate(docs, fields, comparisons) {
      const slips = docs.filter((d) => d.type === 'payslip');
      const sts = docs.filter((d) => d.type === 'bank_statement');
      if (!slips.length || !sts.length) return null;
      const fs = byDoc(fields);
      const conflicts = [];
      let assessed = 0;
      for (const d of slips) {
        const lv = best(comparisons.filter((c) => c.field === 'depositPayer' && c.docA === d.id).map((c) => c.level));
        if (lv === 'unknown') continue;
        assessed += 1;
        if (lv === 'conflict') conflicts.push(d);
      }
      if (!assessed) {
        return this.abstainAt(sts[0].id, 'Pay is deposited through a payroll provider, or no deposit names a payer: the ' +
          'employer cannot be compared with the payer.');
      }
      if (!conflicts.length) return this.passed([note(slips[0].id, `Payroll deposits name the employer for ${plural(assessed, 'payslip')}.`)]);
      const out = [];
      for (const d of conflicts) {
        const f = fsOf(fs, d.id);
        out.push(ev(d.id, get(f, 'employer'), `Employer on the ${label(d, f)}: ${txt(get(f, 'employer'))}`));
      }
      for (const st of sts) {
        const descs = [];
        for (const r of transactions(fields, st.id)) {
          const desc = txt(r.description || null), amt = centsOf(r.amount || null);
          if (desc && (amt == null || amt > 0) && R.payrollPayer(desc) && !descs.includes(desc)) descs.push(desc);
        }
        if (descs.length) out.push(note(st.id, `Payroll deposits on the ${label(st, fsOf(fs, st.id))}: ${descs.slice(0, 3).join('; ')}`));
      }
      return this.fired(out);
    },
  });

  /* ---------------- employment (rules/employment.py) ---------------- */
  const FREQ = { weekly: 'weekly', biweekly: 'bi-weekly', semimonthly: 'semi-monthly', monthly: 'monthly' };
  const EMPLOYER_TYPES = ['payslip', 'employment_letter', 't4'];
  // Personal mailbox domains: webmail providers and Canadian internet providers' customer mail.
  const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.ca', 'live.com', 'live.ca',
    'msn.com', 'yahoo.com', 'yahoo.ca', 'ymail.com', 'rocketmail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com',
    'protonmail.com', 'proton.me', 'pm.me', 'gmx.com', 'gmx.net', 'mail.com', 'yandex.com', 'zohomail.com', 'fastmail.com',
    'tutanota.com', 'hushmail.com', 'rogers.com', 'sympatico.ca', 'bell.net', 'shaw.ca', 'telus.net', 'videotron.ca',
    'cogeco.ca', 'eastlink.ca', 'sasktel.net', 'mts.net']);

  const letterSalary = makeRule({
    ruleId: 'X-INC-01', points: 2,
    title: 'Salary in the employment letter differs from the payslips by more than 20%',
    question: 'Can you explain the difference between your letter and your payslips?',
    evaluate(docs, fields, comparisons) {
      const letters = docs.filter((d) => d.type === 'employment_letter');
      const slips = docs.filter((d) => d.type === 'payslip');
      if (!letters.length || !slips.length) return null;
      const fs = byDoc(fields);
      let out = [];
      let compared = 0;
      for (const lt of letters) {
        const lf = fsOf(fs, lt.id);
        const salary = centsOf(get(lf, 'annualSalary')), rate = centsOf(get(lf, 'hourlyRate'));
        if (salary == null && rate == null) continue;
        const rows = [];
        for (const p of slips) {
          if (!SAME.includes(level(comparisons, 'employer', lt.id, p.id))) continue;
          const pf = fsOf(fs, p.id);
          if (salary != null) {
            const freq = txt(get(pf, 'frequency'));
            const kind = centsOf(get(pf, 'regular')) != null ? 'regular' : 'gross';
            const amt = centsOf(get(pf, kind));
            if (freq == null || !has(PERIODS, freq) || amt == null) continue;
            const annual = amt * PERIODS[freq];
            rows.push([5 * Math.abs(salary - annual) > annual, ev(p.id, get(pf, kind), `${cap(label(p, pf))}: ${FREQ[freq]} ` +
              `${kind} pay ${money(amt)}, about ${money(annual)} a year`)]);
          } else {
            const pr = centsOf(get(pf, 'rate'));
            if (pr == null) continue;
            rows.push([5 * Math.abs(rate - pr) > pr, ev(p.id, get(pf, 'rate'), `${cap(label(p, pf))}: hourly rate ${money(pr)}`)]);
          }
        }
        if (!rows.length) continue;
        compared += 1;
        if (rows.every(([off]) => off)) {
          const what = salary != null ? `${money(salary)} a year` : `${money(rate)} an hour`;
          out.push(ev(lt.id, get(lf, salary != null ? 'annualSalary' : 'hourlyRate'), `Employment letter: ${what}`));
          out = out.concat(rows.map(([, e]) => e));
        }
      }
      if (!compared) {
        return this.abstainAt(letters[0].id, "The letter's salary or hourly rate could not be compared with payslips from the " +
          'same employer.');
      }
      if (out.length) return this.fired(out);
      return this.passed([note(letters[0].id, "The letter's pay is within 20% of the payslips from the same employer.")]);
    },
  });

  const employerName = makeRule({
    ruleId: 'X-EMP-01', points: 3,
    title: 'Employer name differs between documents',
    question: 'Can you explain the different employer names on your documents?',
    evaluate(docs, fields, comparisons) {
      const emp = docs.filter((d) => EMPLOYER_TYPES.includes(d.type));
      if (!emp.length) return null;
      const comps = comparisons.filter((c) => c.field === 'employer');
      const involved = new Set(comps.filter((c) => c.level === 'conflict').flatMap((c) => [c.docA, c.docB]));
      if (involved.size) {
        const fs = byDoc(fields);
        const out = [];
        for (const d of emp) {
          if (!involved.has(d.id)) continue;
          const f = fsOf(fs, d.id);
          out.push(ev(d.id, get(f, 'employer'), `Employer on the ${label(d, f)}: ${txt(get(f, 'employer'))}`));
        }
        return this.fired(out);
      }
      if (emp.length < 2) return this.abstainAt(emp[0].id, 'Only one document names the employer.');
      const known = comps.filter((c) => c.level !== 'unknown');
      if (!known.length) return this.abstainAt(emp[0].id, 'The employer names could not be read.');
      return this.passed([note(emp[0].id, `Employer names agree (${plural(known.length, 'pair')} of documents compared; payslips ` +
        'from two jobs are not compared with each other).')]);
    },
  });

  const freeMailContact = makeRule({
    ruleId: 'X-EMP-02', points: 0, info: true,
    title: 'Employment letter gives a personal email address as the employer contact',
    question: 'Can you give us a contact for your employer that we can also find on their website or business listing?',
    evaluate(docs, fields) {
      const letters = docs.filter((d) => d.type === 'employment_letter');
      if (!letters.length) return null;
      const fs = byDoc(fields);
      const read = letters.filter((d) => Object.values(fsOf(fs, d.id)).some(ok));
      if (!read.length) return this.abstainAt(letters[0].id, 'The employment letter could not be read yet (photo or scan: needs OCR).');
      const out = [];
      for (const d of read) {
        const f = fs[d.id];
        const dom = txt(get(f, 'contactDomain'));
        if (dom && FREE_MAIL.has(dom.toLowerCase())) {
          const email = txt(get(f, 'contactEmail')) || dom;
          out.push(ev(d.id, get(f, 'contactEmail') || get(f, 'contactDomain'), `Contact email on the letter: ${email} (a personal ` +
            'mailbox; small employers often use one)'));
        }
      }
      if (out.length) return this.fired(out, 0);
      return this.passed([note(read[0].id, 'The letter gives no personal (free-mail) email address as the contact.')]);
    },
  });

  /* ---------------- PDF metadata across issuers (rules/meta.py) ---------------- */
  const META_TYPES = ['payslip', 'bank_statement', 'employment_letter', 't4', 'notice_of_assessment', 'credit_report'];
  const FAMILY = { payslip: 'employer', employment_letter: 'employer', t4: 'employer', bank_statement: 'bank',
    notice_of_assessment: 'cra', credit_report: 'bureau' };
  const EDIT_TOOLS = new RegExp('photoshop|illustrator|acrobat pro|acrobat\\s*(?:\\d|dc|x)|canva|sejda|ilovepdf|smallpdf|' +
    'pdfescape|pdf-?xchange|foxit|nitro|pdffiller|pdfelement|wondershare|master ?pdf|soda ?pdf|' +
    'gimp|inkscape|affinity|pdf24|pdfcandy|docfly|lightpdf|\\beditor\\b', 'i');
  const DESIGN_TOOLS = /microsoft.{0,12}word|libreoffice|openoffice|writer|apple pages|google docs/i;
  const PRINT_TOOLS = /skia\/pdf|quartz pdfcontext|microsoft: print to pdf|print to pdf|chrome|webkit/i;
  const DAY = 24 * 3600;
  const metaOf = (doc) => doc.pdfMeta || {};
  const truthyMeta = (doc) => !!doc.pdfMeta && Object.keys(doc.pdfMeta).length > 0;
  const issuerDocs = (docs) => docs.filter((d) => META_TYPES.includes(d.type));
  const pdfFiles = (docs) => issuerDocs(docs).filter((d) => d.source === 'pdf_text' && truthyMeta(d));
  const str = (v) => (v == null || v === '' || v === false || v === 0 ? '' : String(v));

  function differentIssuers(a, b, fs, comparisons) {
    const fa = FAMILY[a.type], fb = FAMILY[b.type];
    if (fa !== fb) return true;
    if (fa === 'employer') {
      const lv = level(comparisons, 'employer', a.id, b.id);
      return lv == null || lv === 'conflict'; // stage 4 leaves out conflicts between two jobs' payslips
    }
    if (fa === 'bank') {
      const ia = txt(get(fsOf(fs, a.id), 'institution')), ib = txt(get(fsOf(fs, b.id), 'institution'));
      return ia != null && ib != null && R.compareEmployers(ia, ib) === 'conflict';
    }
    return false;
  }
  /** [edit | design | print | null, the software's name as the file gives it: producer, else creator]. */
  function tool(doc) {
    const m = metaOf(doc);
    const creator = str(m.creator), producer = str(m.producer);
    const both = `${creator} ${producer}`;
    const kind = EDIT_TOOLS.test(both) ? 'edit' : DESIGN_TOOLS.test(both) ? 'design' : PRINT_TOOLS.test(both) ? 'print' : null;
    return [kind, (producer || creator).split(/\s+/).filter(Boolean).join(' ')];
  }
  function times(doc) {
    const m = metaOf(doc);
    return [epoch(m.creationDate), epoch(m.modDate)].filter((t) => t != null);
  }
  function subsets(doc) {
    const v = metaOf(doc).fontSubsets;
    return new Set(typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : []);
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  const sameTool = makeRule({
    ruleId: 'X-META-01', points: 3,
    title: 'Documents from different issuers made with the same editing tool within 24 hours',
    question: 'Can you send the files exactly as you downloaded them from each issuer?',
    evaluate(docs, fields, comparisons) {
      if (!issuerDocs(docs).length) return null;
      const fs = byDoc(fields);
      const files = pdfFiles(docs);
      const pairs = pairsOf(files).filter(([a, b]) => differentIssuers(a, b, fs, comparisons));
      if (!pairs.length) {
        const first = (files.length ? files : issuerDocs(docs))[0];
        return this.abstainAt(first.id, 'Needs PDF files from at least two different issuers to compare.');
      }
      const flagged = new Set();
      for (const [a, b] of pairs) {
        const [ka, ta] = tool(a), [kb, tb] = tool(b);
        const editing = (k) => k === 'edit' || k === 'design';
        if (!editing(ka) || !editing(kb) || !ta || ta.toLowerCase() !== tb.toLowerCase()) continue;
        if ((ka === 'design' || kb === 'design') && (a.type === 'employment_letter' || b.type === 'employment_letter')) continue;
        const near = times(a).flatMap((x) => times(b).map((y) => Math.abs(x - y)));
        if (near.length && Math.min(...near) <= DAY) { flagged.add(a.id); flagged.add(b.id); }
      }
      if (!flagged.size) {
        return this.passed([note(files[0].id, 'No editing tool is shared by documents from different issuers within 24 hours ' +
          `(${plural(pairs.length, 'pair')} of files compared).`)]);
      }
      const out = [];
      for (const d of docs.filter((x) => flagged.has(x.id))) {
        const m = metaOf(d);
        const mod = m.modDate && m.modDate !== m.creationDate ? `, modified ${m.modDate}` : '';
        out.push(note(d.id, `The ${label(d, fsOf(fs, d.id))} was made with ${tool(d)[1]}, created ` +
          `${m.creationDate || 'at an unknown time'}${mod}`));
      }
      return this.fired(out);
    },
  });

  const sharedFontSubsets = makeRule({
    ruleId: 'X-META-02', points: 3, precision: 'H',
    title: 'Documents from different issuers share identical font subsets',
    question: 'Can you send the files exactly as you downloaded them from each issuer?',
    evaluate(docs, fields, comparisons) {
      if (!issuerDocs(docs).length) return null;
      const fs = byDoc(fields);
      const files = pdfFiles(docs).filter((d) => subsets(d).size);
      const pairs = pairsOf(files).filter(([a, b]) => differentIssuers(a, b, fs, comparisons));
      if (!pairs.length) {
        return this.abstainAt((files.length ? files : issuerDocs(docs))[0].id, 'Fewer than two documents from different ' +
          'issuers embed font subsets: nothing to compare.');
      }
      const out = [];
      let compared = 0;
      for (const [a, b] of pairs) {
        const [ka, ta] = tool(a), [kb, tb] = tool(b);
        if ((ta && ta.toLowerCase() === tb.toLowerCase()) || (ka === 'print' && kb === 'print')) continue;
        compared += 1;
        const sb = subsets(b);
        const shared = [...subsets(a)].filter((x) => sb.has(x)).sort(cmp);
        if (shared.length) {
          const la = label(a, fsOf(fs, a.id)), lb = label(b, fsOf(fs, b.id));
          const names = shared.slice(0, 3).join(', ') + (shared.length > 3 ? ` and ${shared.length - 3} more` : '');
          const text = `The ${la} and the ${lb} embed the same font subsets (${names}), while their files name different ` +
            `software (${ta || 'not recorded'}; ${tb || 'not recorded'})`;
          out.push(note(a.id, text), note(b.id, text));
        }
      }
      if (out.length) return this.fired(out);
      if (!compared) {
        return this.abstainAt(files[0].id, 'The documents from different issuers that embed font subsets name the same ' +
          'software, so identical subset names are expected.');
      }
      return this.passed([note(files[0].id, 'No font subset is shared by documents from different issuers ' +
        `(${plural(compared, 'pair')} of files compared).`)]);
    },
  });

  const copiesOnly = makeRule({
    ruleId: 'X-META-03', points: 0, info: true,
    title: 'All financial documents are photos, scans or printed to PDF',
    question: 'Can you send the files as you downloaded them from each issuer (bank, employer, payroll portal)?',
    evaluate(docs) {
      const fin = issuerDocs(docs);
      if (!fin.length) return null;
      const counts = { photo: 0, scan: 0, print: 0 };
      let originals = 0;
      for (const d of fin) {
        if (d.source === 'image') counts.photo += 1;
        else if (d.source === 'pdf_scan') counts.scan += 1;
        else if (truthyMeta(d) && tool(d)[0] === 'print') counts.print += 1;
        else originals += 1;
      }
      if (originals) {
        return this.passed([note(fin[0].id, `PDF files that are not photos, scans or printouts: ${originals} of ` +
          `${plural(fin.length, 'financial document')}.`)]);
      }
      const parts = [['photo', counts.photo], ['scan', counts.scan], ['printout', counts.print]].filter(([, n]) => n)
        .map(([w, n]) => plural(n, w));
      return this.fired([note(fin[0].id, `All ${plural(fin.length, 'financial document')} are copies (${parts.join(', ')}): ` +
        'file checks are limited. You can ask for the files as downloaded from each issuer.')], 0);
    },
  });

  /* ---------------- stage ---------------- */
  // ADR-004 order of precision. Not here: X-ADDR-*, X-DUP-*, X-YTD-03, X-INC-02/04 (deferred), X-ID-05 and X-INC-03
  // (info, need the credit report / NOA extractors). Never: rent-to-income, income thresholds, income source.
  const RULES = [idDateOfBirth, ytdGross, overlappingStatements, ytdCppEi, sharedFontSubsets, idName, idFinancialName,
    netPayDeposit, depositPayer, letterSalary, employerName, sameTool,
    copiesOnly, freeMailContact]; // info only
  const INFO = new Set(RULES.filter((r) => r.info).map((r) => r.ruleId));
  // B13 (2026-12-15, tests/parity/rule-decisions.json): high-precision rules on text-layer PDFs score; ID rules
  // (photos, OCR) and medium-precision rules stay in observe mode until real documents are measured.
  const SCORING = new Set(['X-YTD-01', 'X-YTD-04', 'X-META-02', 'X-DATE-03']);
  const OBSERVE = new Set(RULES.map((r) => r.ruleId).filter((id) => !SCORING.has(id)));

  const observed = (s, obs) => ((obs.has(s.ruleId) || INFO.has(s.ruleId)) && s.points ? { ...s, points: 0 } : s);

  function run(docs, fields, comparisons, observe, rules) {
    const obs = observe || OBSERVE;
    const out = [];
    for (const rule of rules || RULES) {
      const s = rule.evaluate(docs, fields, comparisons || []);
      if (s) out.push(observed(s, obs));
    }
    return out;
  }

  return { STAGE_VERSION, RULES, SCORING, OBSERVE, INFO, run, days, iso, weekday, shiftBusinessDays, streams };
});
