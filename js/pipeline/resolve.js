/* LEASE pipeline stage 4 Resolve (ADR-002): the applicant's names, date of birth, addresses, employers and deposit
   payers, compared across documents as Comparisons {field, docA, docB, level}.
   Mirror of selfhost/lease_pipeline/stages/resolve.py (JS = Python, exactly: selfhost/tests/test_resolve_parity.py).
   Levels (deterministic comparators, research 04 §2; no guessing):
     exact       same value once letter case and spacing are ignored
     equivalent  same after normalisation: accents, punctuation, hyphens, name order (MRZ SURNAME<<GIVEN, licence
                 SURNAME, GIVEN), Mac/Mc spacing, legal suffixes, address abbreviations, postal-code spacing
     compatible  consistent, one side says less or spells it differently: middle name/part of a multi-part name on
                 one document, initials, nickname, MRZ truncation, transliteration, joint holder, truncated bank
                 descriptor, unit/postal code/street type on one side
     partial     some agreement, some disagreement (possible name change, day/month swap, other unit, same postal
                 code only, one distinctive employer word shared)
     conflict    nothing agrees
     unknown     missing, unreadable, confidence < 0.8, or a payroll provider as deposit payer (abstain)
   Browser: LEASE_PIPELINE.resolve. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).resolve = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const STAGE_VERSION = '0.1.0';
  const LEVELS = ['exact', 'equivalent', 'compatible', 'partial', 'conflict', 'unknown'];
  const RANK = Object.fromEntries(LEVELS.map((l, i) => [l, i]));
  const MIN_CONF = 0.8;

  // Strict JSON (selfhost/tests/test_resolve_parity.py compares these with the Python tables).
  const NICKNAMES = {"abigail": ["abby", "abbie"], "alexander": ["alex", "xander"], "alexandra": ["alex"], "andrew": ["andy", "drew"], "anthony": ["tony"], "barbara": ["barb", "babs"], "benjamin": ["ben", "benji"], "catherine": ["cathy", "kate", "katie", "cat"], "charles": ["charlie", "chuck"], "christopher": ["chris", "kit"], "christine": ["chris", "chrissy", "tina"], "daniel": ["dan", "danny"], "david": ["dave", "davey"], "deborah": ["deb", "debbie"], "donald": ["don", "donnie"], "edward": ["ed", "eddie", "ted", "ned"], "elizabeth": ["liz", "beth", "betty", "eliza"], "frederick": ["fred", "freddie"], "gregory": ["greg"], "henry": ["hank", "harry"], "jacqueline": ["jackie"], "james": ["jim", "jimmy", "jamie"], "jennifer": ["jen", "jenny"], "john": ["jack", "johnny"], "joseph": ["joe", "joey"], "katherine": ["kate", "kathy", "katie"], "kenneth": ["ken", "kenny"], "lawrence": ["larry"], "margaret": ["maggie", "meg", "peggy"], "matthew": ["matt"], "michael": ["mike", "mikey"], "nicholas": ["nick", "nicky"], "patricia": ["pat", "patty", "trish"], "patrick": ["pat", "paddy"], "rebecca": ["becky", "becca"], "richard": ["rick", "rich", "dick"], "robert": ["bob", "bobby", "rob", "robbie"], "ronald": ["ron", "ronnie"], "samantha": ["sam"], "samuel": ["sam", "sammy"], "stephen": ["steve"], "steven": ["steve"], "susan": ["sue", "suzie"], "thomas": ["tom", "tommy"], "timothy": ["tim"], "victoria": ["vicky", "tori"], "william": ["will", "bill", "billy"]};
  const PAYROLL_PROVIDERS = ["adp", "ceridian", "dayforce", "humi", "nethris", "paychex", "payevo", "payworks", "powerpay", "rise", "wagepoint"];
  const PROVIDERS = new Set(PAYROLL_PROVIDERS);

  const GROUPS = new Map();
  Object.entries(NICKNAMES).forEach(([k, vs], i) => {
    for (const t of [k, ...vs]) {
      if (!GROUPS.has(t)) GROUPS.set(t, new Set());
      GROUPS.get(t).add(i);
    }
  });

  /* ---------------- text folding (identical in Python) ---------------- */
  const LETTER_MAP = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };
  const fold = (s) => [...s.normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase()]
    .map((c) => LETTER_MAP[c] || c).join('');
  const exactKey = (s) => s.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  const tokens = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
  const readable = (v) => typeof v === 'string' && v.trim() !== '';
  function best(levels) {
    const known = levels.filter((l) => l !== 'unknown');
    return known.length ? known.reduce((a, b) => (RANK[b] < RANK[a] ? b : a)) : 'unknown';
  }
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = (xs) => [...xs].sort(cmpStr);
  const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  /* ---------------- names ---------------- */
  const HOLDERS = /\s+(?:and|et)\s+|\s*[&/+]\s*/i;

  function merge(xs, other) {
    const targets = new Set(other);
    const out = [];
    let i = 0;
    while (i < xs.length) {
      let joined = false;
      for (const n of [3, 2]) {
        const j = xs.slice(i, i + n).join('');
        if (i + n <= xs.length && targets.has(j) && !xs.includes(j)) {
          out.push(j);
          i += n;
          joined = true;
          break;
        }
      }
      if (!joined) { out.push(xs[i]); i += 1; }
    }
    return out;
  }

  function skeleton(t) {
    const s = t.replaceAll('ph', 'f').replaceAll('ck', 'k').replaceAll('x', 'ks').replaceAll('c', 'k')
      .replaceAll('q', 'k').replaceAll('z', 's');
    const rest = [...s.slice(1)].filter((c) => !'aeiouyw'.includes(c));
    let out = s[0];
    for (const c of rest) if (c !== out[out.length - 1]) out += c;
    return out;
  }

  function nick(a, b) {
    const ga = GROUPS.get(a);
    const gb = GROUPS.get(b);
    return !!ga && !!gb && [...ga].some((g) => gb.has(g));
  }
  const prefix = (a, b) => Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a));
  function spelling(a, b) {
    if (Math.min(a.length, b.length) < 4) return false;
    const sa = skeleton(a);
    return sa.length >= 3 && sa === skeleton(b);
  }
  const initial = (a, b) => (a.length === 1 || b.length === 1) && a[0] === b[0];
  const NAME_RULES = [[(a, b) => a === b && a.length > 1, 1], [nick, 1], [prefix, 1], [spelling, 1],
    [(a, b) => a === b, 0], [initial, 0]];

  function compareOneName(a, b) {
    if (exactKey(a) === exactKey(b)) return 'exact';
    let ta = tokens(a);
    let tb = tokens(b);
    if (!ta.length || !tb.length) return 'unknown';
    ta = merge(ta, tb);
    tb = merge(tb, ta);
    if (sameList(sorted(ta), sorted(tb))) return 'equivalent';
    const [small, large] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
    const usedS = small.map(() => false);
    const usedL = large.map(() => false);
    let full = 0;
    let matched = 0;
    for (const [rule, isFull] of NAME_RULES) {
      small.forEach((s, i) => {
        if (usedS[i]) return;
        for (let j = 0; j < large.length; j++) {
          if (!usedL[j] && rule(s, large[j])) {
            usedS[i] = true;
            usedL[j] = true;
            matched += 1;
            full += isFull;
            break;
          }
        }
      });
    }
    if (full === 0) return 'conflict';
    if (matched === small.length && small.length >= 2) return 'compatible';
    return 'partial';
  }

  const holders = (s) => s.split(HOLDERS).filter((h) => h.trim());

  function compareNames(a, b) {
    if (!readable(a) || !readable(b)) return 'unknown';
    const levels = [];
    for (const x of holders(a)) for (const y of holders(b)) levels.push(compareOneName(x, y));
    return best(levels);
  }

  /* ---------------- dates of birth ---------------- */
  const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
  function date(v) {
    const m = typeof v === 'string' ? ISO.exec(v) : null;
    if (!m) return null;
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] ? [y, mo, d] : null;
  }

  function compareDob(a, b) {
    const da = date(a);
    const db = date(b);
    if (!da || !db) return 'unknown';
    if (sameList(da, db)) return 'exact';
    if (da[0] === db[0] && da[1] === db[2] && da[2] === db[1] && Math.max(da[1], da[2]) <= 12) return 'partial';
    return 'conflict';
  }

  /* ---------------- addresses (Canada Post conventions) ---------------- */
  const STREET_TYPES = {"street": "st", "st": "st", "road": "rd", "rd": "rd", "avenue": "ave", "ave": "ave", "av": "ave", "crescent": "cres", "cres": "cres", "cr": "cres", "court": "crt", "crt": "crt", "ct": "crt", "drive": "dr", "dr": "dr", "boulevard": "blvd", "blvd": "blvd", "boul": "blvd", "lane": "lane", "ln": "lane", "way": "way", "place": "pl", "pl": "pl", "gate": "gate", "terrace": "terr", "terr": "terr", "trail": "trail", "trl": "trail", "circle": "cir", "cir": "cir", "parkway": "pky", "pkwy": "pky", "pky": "pky", "square": "sq", "sq": "sq", "highway": "hwy", "hwy": "hwy", "line": "line", "close": "close", "grove": "grove", "heights": "hts", "hts": "hts", "park": "park", "path": "path", "row": "row", "walk": "walk", "rue": "rue", "chemin": "ch", "ch": "ch", "route": "rte", "rte": "rte", "rang": "rang", "montee": "mtee"};
  const LEADING_TYPES = new Set(["av", "avenue", "boul", "boulevard", "ch", "chemin", "montee", "place", "rang", "route", "rte", "rue"]);
  const DIRECTIONS = {"north": "n", "n": "n", "south": "s", "s": "s", "east": "e", "e": "e", "west": "w", "w": "w", "ne": "ne", "nw": "nw", "se": "se", "sw": "sw", "nord": "n", "sud": "s", "est": "e", "ouest": "w", "o": "w"};
  const UNIT_WORDS = new Set(["apartment", "app", "appartement", "appt", "apt", "bureau", "ste", "suite", "unit", "unite"]);
  const PROVINCE_WORDS = new Set(["ab", "alberta", "bc", "manitoba", "mb", "nb", "nl", "ns", "nt", "nu", "nunavut", "on", "ont", "ontario", "pe", "pei", "pq", "qc", "quebec", "saskatchewan", "sk", "yt", "yukon"]);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const POSTAL = /(?<![a-z0-9])([a-z]\d[a-z])[\s-]?(\d[a-z]\d)(?![a-z0-9])/g;
  const CIVIC = /^(?:([a-z0-9]+)-)?(\d+[a-z]?)$/;
  const SAINTS = { saint: 'st', sainte: 'ste' };

  const segTokens = (seg) => seg.replace(/[^a-z0-9#\- ]/g, ' ').split(/\s+/)
    .filter((t) => t.replace(/^-+|-+$/g, '') !== '');
  const unitOf = (u) => u.replace(/^0+/, '') || '0';
  const splitHyphens = (xs) => xs.flatMap((tok) => tok.split('-').filter(Boolean));

  function parseAddress(s) {
    let t = fold(s);
    let postal = null;
    const ms = [...t.matchAll(POSTAL)];
    if (ms.length) {
      const m = ms[ms.length - 1];
      postal = (m[1] + m[2]).toUpperCase();
      t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length);
    }
    let segs = t.split(/[,;\n]/).map(segTokens).filter((x) => x.length);
    if (segs.length && segs[segs.length - 1][segs[segs.length - 1].length - 1] === 'canada') segs[segs.length - 1].pop();
    segs = segs.filter((x) => x.length);
    if (segs.length && PROVINCE_WORDS.has(segs[segs.length - 1][segs[segs.length - 1].length - 1])) {
      segs[segs.length - 1].pop();
    }
    let unit = null;
    for (const seg of segs) {
      let i = 0;
      while (i < seg.length && unit === null) {
        const tok = seg[i];
        if (UNIT_WORDS.has(tok) && i + 1 < seg.length) {
          unit = seg[i + 1].replace(/^#+/, '');
          seg.splice(i, 2);
        } else if (tok.startsWith('#')) {
          if (tok.length > 1) {
            unit = tok.slice(1);
            seg.splice(i, 1);
          } else if (i + 1 < seg.length) {
            unit = seg[i + 1];
            seg.splice(i, 2);
          } else i += 1;
        } else i += 1;
      }
    }
    segs = segs.filter((x) => x.length);
    let civic = null;
    let street = [];
    let stype = null;
    let sdir = null;
    let city = [];
    const k = segs.findIndex((x) => CIVIC.test(x[0]));
    if (k >= 0) {
      let seg = [...segs[k]];
      let nxt = k + 1;
      if (seg.length === 1 && nxt < segs.length) { // "1234, rue Saint-Denis"
        seg = seg.concat(segs[nxt]);
        nxt += 1;
      }
      const m = CIVIC.exec(seg[0]);
      civic = m[2];
      if (m[1] && unit === null) unit = m[1];
      const rest = splitHyphens(seg.slice(1));
      if (rest.length && LEADING_TYPES.has(rest[0]) && rest.length > 1) {
        stype = has(STREET_TYPES, rest[0]) ? STREET_TYPES[rest[0]] : rest[0];
        street = rest.slice(1);
      } else {
        let ti = null;
        for (let i = rest.length - 1; i > 0; i--) if (has(STREET_TYPES, rest[i])) { ti = i; break; }
        if (ti === null) street = rest;
        else {
          street = rest.slice(0, ti);
          stype = STREET_TYPES[rest[ti]];
          let after = rest.slice(ti + 1);
          if (after.length && has(DIRECTIONS, after[0])) {
            sdir = DIRECTIONS[after[0]];
            after = after.slice(1);
          }
          city = after;
        }
      }
      if (!city.length && nxt < segs.length) city = splitHyphens(segs[nxt]);
    }
    if (civic === null && postal === null) return null;
    const canon = (xs) => xs.map((x) => (has(SAINTS, x) ? SAINTS[x] : x)).join(' ');
    return { civic, street: canon(street), stype, sdir, unit: unit ? unitOf(unit) : null, city: canon(city) || null,
      postal };
  }

  const state = (a, b) => (a === b ? 'same' : a === null || b === null ? 'missing' : 'diff');

  function compareAddresses(a, b) {
    if (!readable(a) || !readable(b)) return 'unknown';
    if (exactKey(a) === exactKey(b)) return 'exact';
    const pa = parseAddress(a);
    const pb = parseAddress(b);
    if (!pa || !pb) return 'unknown';
    if (pa.civic === pb.civic && pa.street === pb.street) {
      const states = ['stype', 'sdir', 'unit', 'city', 'postal'].map((k) => state(pa[k], pb[k]));
      if (states.every((s) => s === 'same')) return 'equivalent';
      return states.includes('diff') ? 'partial' : 'compatible';
    }
    if (pa.postal && pa.postal === pb.postal) return 'partial';
    return 'conflict';
  }

  /* ---------------- employers and deposit payers ---------------- */
  const LEGAL_SUFFIXES = new Set(["cie", "co", "company", "corp", "corporation", "inc", "incorporated", "incorporee", "limited", "llc", "llp", "lp", "ltd", "ltee", "pc", "plc", "senc", "sencrl", "ulc"]);
  const GENERIC = new Set(["and", "associates", "canada", "canadian", "companies", "cooperative", "de", "des", "du", "enterprises", "et", "group", "groupe", "holdings", "industries", "international", "la", "le", "les", "management", "of", "ontario", "partners", "service", "services", "solutions", "systems", "the", "toronto"]);
  const ALIAS = /\s+(?:o\/a|o\.a\.|operating as|doing business as|dba|s\/n|f\/a)\s+/;

  function orgFull(s) {
    const t = fold(s).replaceAll('&', ' and ').replaceAll("'", '').replace(/\bco-?op(?:erative)?\b/g, 'cooperative');
    return t.split(/[^a-z0-9]+/).filter(Boolean);
  }

  function orgCore(full) {
    const core = [...full];
    while (core.length && core[0] === 'the') core.shift();
    while (core.length && LEGAL_SUFFIXES.has(core[core.length - 1])) {
      core.pop();
      if (core.length && core[core.length - 1] === 'professional') core.pop();
    }
    return core;
  }

  function shareDistinctive(a, b) {
    const da = a.filter((x) => x.length >= 3 && !GENERIC.has(x));
    const db = b.filter((x) => x.length >= 3 && !GENERIC.has(x));
    return da.some((x) => db.some((y) => x === y
      || (Math.min(x.length, y.length) >= 5 && (x.startsWith(y) || y.startsWith(x)))));
  }

  function compareOneOrg(a, b) {
    const fa = orgFull(a);
    const fb = orgFull(b);
    const ca = orgCore(fa);
    const cb = orgCore(fb);
    if (!ca.length || !cb.length) return 'unknown';
    if (sameList(ca, cb)) return 'equivalent';
    const [[sc], [lc, lf]] = [[ca, fa], [cb, fb]].sort((x, y) => {
      const jx = x[0].join(' ');
      const jy = y[0].join(' ');
      return jx.length - jy.length || cmpStr(jx, jy);
    });
    const short = sc.join(' ');
    if (sc.length >= 2 && short.length >= 8 && (lf.join(' ').startsWith(short) || lc.join(' ').startsWith(short))) {
      return 'compatible';
    }
    const lset = new Set(lc);
    const sset = new Set(sc);
    if (sc.length >= 2 && [...sset].every((x) => lset.has(x)) && sset.size < lset.size) return 'compatible';
    return shareDistinctive(ca, cb) ? 'partial' : 'conflict';
  }

  const orgAlternatives = (s) => fold(s).split(ALIAS).filter((x) => x.trim());

  function compareEmployers(a, b) {
    if (!readable(a) || !readable(b)) return 'unknown';
    if (exactKey(a) === exactKey(b)) return 'exact';
    const levels = [];
    for (const x of orgAlternatives(a)) for (const y of orgAlternatives(b)) levels.push(compareOneOrg(x, y));
    return best(levels);
  }

  const PAY_START = new Set(['payroll', 'pay', 'pyrl', 'salary', 'sal', 'paie']);
  const PAY_PAIRS = new Set(['direct dep', 'direct deposit', 'dir dep', 'dep paie']);
  const PAY_PREFIX = new Set([...PAY_START, 'dep', 'deposit', 'direct', 'dir', 'dd', 'de']);

  function payrollPayer(description) {
    if (!readable(description)) return null;
    const toks = tokens(description);
    if (!toks.length || !(PAY_START.has(toks[0]) || PAY_PAIRS.has(toks.slice(0, 2).join(' ')))) return null;
    let i = 0;
    while (i < toks.length && PAY_PREFIX.has(toks[i])) i += 1;
    return toks.slice(i).join(' ') || null;
  }

  const isPayrollProvider = (payer) => tokens(payer).some((t) => PROVIDERS.has(t) || t === 'payroll');

  function comparePayer(employer, descriptors) {
    if (!readable(employer)) return 'unknown';
    const payers = (descriptors || []).map(payrollPayer).filter(Boolean);
    const direct = payers.filter((p) => !isPayrollProvider(p));
    const levels = direct.map((p) => compareEmployers(employer, p));
    const b = best(levels);
    if (RANK[b] <= RANK.partial) return b;
    if (direct.length < payers.length) return 'unknown'; // payroll provider: employer not named (abstain)
    return levels.includes('conflict') ? 'conflict' : 'unknown';
  }

  /* ---------------- run ---------------- */
  const EXPECTS = { passport: ['name', 'dateOfBirth'], pr_card: ['name', 'dateOfBirth'],
    drivers_licence: ['name', 'dateOfBirth', 'address'], credit_report: ['name', 'dateOfBirth', 'address'],
    payslip: ['name', 'employer'], employment_letter: ['name', 'employer'], t4: ['name', 'employer'],
    bank_statement: ['name'], notice_of_assessment: ['name', 'address'] };
  const NAME_FIELDS = ['name', 'fullName', 'employee', 'accountHolder', 'holderName', 'tenantName', 'taxpayerName'];
  const SOURCES = { dateOfBirth: ['dateOfBirth', 'mrzDateOfBirth'], address: ['address', 'homeAddress', 'mailingAddress'],
    employer: ['employer', 'employerName'] };
  const STREAM_TYPES = new Set(['payslip', 't4']);
  const TX = /^transactions\[(\d+)\]\.(description|amount)$/;

  const ok = (f) => !!f && f.confidence >= MIN_CONF && readable(f.value);

  function nameOf(by) {
    for (const n of NAME_FIELDS) if (has(by, n)) return ok(by[n]) ? by[n].value : null;
    for (const [g, s] of [['givenNames', 'surname'], ['mrzGivenNames', 'mrzSurname']]) {
      if (has(by, g) || has(by, s)) return ok(by[g]) && ok(by[s]) ? `${by[g].value} ${by[s].value}` : null;
    }
    return null;
  }

  function valueOf(by, names) {
    for (const n of names) if (has(by, n)) return ok(by[n]) ? by[n].value : null;
    return null;
  }

  function carries(doc, by, attr) {
    if ((EXPECTS[doc.type] || []).includes(attr)) return true;
    if (attr === 'name') return [...NAME_FIELDS, 'surname', 'mrzSurname'].some((n) => has(by, n));
    return SOURCES[attr].some((n) => has(by, n));
  }

  function credits(fields) {
    const rows = new Map();
    for (const f of fields) {
      const m = TX.exec(f.name);
      if (!m) continue;
      const i = +m[1];
      if (!rows.has(i)) rows.set(i, {});
      rows.get(i)[m[2]] = f;
    }
    const out = [];
    for (const i of [...rows.keys()].sort((a, b) => a - b)) {
      const { description: d, amount: a } = rows.get(i);
      if (!ok(d)) continue;
      if (a && typeof a.value === 'number' && a.value <= 0) continue;
      out.push(d.value);
    }
    return out;
  }

  // docs: contract Documents (in order); fields: normalized contract Fields. Returns contract Comparisons.
  function run(docs, fields) {
    const byDoc = Object.fromEntries(docs.map((d) => [d.id, {}]));
    for (const f of fields) if (has(byDoc, f.docId) && !has(byDoc[f.docId], f.name)) byDoc[f.docId][f.name] = f;
    const out = [];
    const cmp = (field, a, b, level) => out.push({ field, docA: a.id, docB: b.id, level });
    const pairs = (attr) => {
      const hv = docs.filter((d) => carries(d, byDoc[d.id], attr));
      const ps = [];
      for (let i = 0; i < hv.length; i++) for (let j = i + 1; j < hv.length; j++) ps.push([hv[i], hv[j]]);
      return ps;
    };

    for (const [a, b] of pairs('name')) cmp('name', a, b, compareNames(nameOf(byDoc[a.id]), nameOf(byDoc[b.id])));
    for (const [attr, fn] of [['dateOfBirth', compareDob], ['address', compareAddresses]]) {
      for (const [a, b] of pairs(attr)) {
        cmp(attr, a, b, fn(valueOf(byDoc[a.id], SOURCES[attr]), valueOf(byDoc[b.id], SOURCES[attr])));
      }
    }

    const emp = Object.fromEntries(docs.map((d) => [d.id, valueOf(byDoc[d.id], SOURCES.employer)]));
    const empPairs = pairs('employer').map(([a, b]) => [a, b, compareEmployers(emp[a.id], emp[b.id])]);
    const stream = (d) => STREAM_TYPES.has(d.type);
    const matchedClaims = new Set();
    for (const [a, b, lv] of empPairs) {
      for (const [c, o] of [[a, b], [b, a]]) {
        if (!stream(c) && stream(o) && RANK[lv] <= RANK.partial) matchedClaims.add(c.id);
      }
    }
    for (const [a, b, lv] of empPairs) {
      if (lv === 'conflict') {
        if (stream(a) === stream(b)) continue; // two jobs or two letters: different employers are no contradiction
        const claim = stream(a) ? b : a;
        if (matchedClaims.has(claim.id)) continue; // the letter matches its own employer's payslips
      }
      cmp('employer', a, b, lv);
    }

    const statements = docs.filter((d) => d.type === 'bank_statement');
    for (const p of docs.filter((d) => d.type === 'payslip')) {
      for (const s of statements) {
        cmp('depositPayer', p, s, comparePayer(emp[p.id], credits(fields.filter((f) => f.docId === s.id))));
      }
    }
    return out;
  }

  return { STAGE_VERSION, LEVELS, RANK, MIN_CONF, NAME_FIELDS, SOURCES, run, compareNames, compareDob, compareAddresses,
    compareEmployers, comparePayer, parseAddress, payrollPayer, skeleton, fold };
});
