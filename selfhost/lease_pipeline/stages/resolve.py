"""Stage 4 Resolve (ADR-002): the applicant's names, date of birth, addresses, employers and deposit payers, compared
across documents as Comparisons {field, docA, docB, level}. Mirror: js/pipeline/resolve.js (JS = Python, exactly).

Deterministic comparators with explicit agreement levels (research 04 §2), no probabilistic matching, no guessing:

  exact       the same value once letter case and spacing are ignored
  equivalent  the same after normalisation: accents, punctuation, hyphens, name order (MRZ SURNAME<<GIVEN,
              licence SURNAME, GIVEN), Mac/Mc spacing, legal suffixes (Inc, Ltd, Ltée), address abbreviations
              (Rd, Apt, #, unit-civic "6-1209"), postal-code spacing
  compatible  consistent, one side says less or spells it differently: middle name or part of a multi-part name on
              one document only, initials, nickname (table below), MRZ truncation, transliteration (consonant
              skeleton), joint account holder, truncated bank descriptor, unit/postal code/street type on one side
  partial     some agreement, some disagreement: surname or given name only (possible name change), day/month
              swapped in a date, same building different unit, same postal code only, one distinctive employer
              word shared
  conflict    nothing agrees
  unknown     cannot be compared: missing, unreadable (no Latin letters, not an ISO date), confidence < 0.8, or a
              payroll provider as the deposit payer (the employer is not named, so it abstains; ADR-004 X-PAY-02)

Pairs: every pair of documents that carry (or should carry) the attribute, in document order. A document type that
should carry an attribute but where it was not read yields `unknown` pairs, so the abstention is visible. Employers:
payslips of different employers are two jobs, not a conflict, so payslip<->payslip pairs that conflict are left out; a
letter is compared with the payslips of its employer when there are any, and conflicts with all of them otherwise.
Deposit payers: each payslip against each bank statement's payroll credits.
"""
from __future__ import annotations

import re
import unicodedata

from ..contract import Comparison, Document, Field

STAGE_VERSION = "0.1.0"
LEVELS = ("exact", "equivalent", "compatible", "partial", "conflict", "unknown")
RANK = {lv: i for i, lv in enumerate(LEVELS)}
MIN_CONF = 0.8

# Hand-curated given-name forms (research 04 §2.2 item 5): English and French-Canadian. Each key and its list form
# one group; two tokens agree when they share a group. No entry -> no penalty (the other rules still apply).
NICKNAMES = {
    "abigail": ["abby", "abbie"], "alexander": ["alex", "xander"], "alexandra": ["alex"],
    "andrew": ["andy", "drew"], "anthony": ["tony"], "barbara": ["barb", "babs"], "benjamin": ["ben", "benji"],
    "catherine": ["cathy", "kate", "katie", "cat"], "charles": ["charlie", "chuck"],
    "christopher": ["chris", "kit"], "christine": ["chris", "chrissy", "tina"], "daniel": ["dan", "danny"],
    "david": ["dave", "davey"], "deborah": ["deb", "debbie"], "donald": ["don", "donnie"],
    "edward": ["ed", "eddie", "ted", "ned"], "elizabeth": ["liz", "beth", "betty", "eliza"],
    "frederick": ["fred", "freddie"], "gregory": ["greg"], "henry": ["hank", "harry"],
    "jacqueline": ["jackie"], "james": ["jim", "jimmy", "jamie"],
    "jennifer": ["jen", "jenny"], "john": ["jack", "johnny"], "joseph": ["joe", "joey"],
    "katherine": ["kate", "kathy", "katie"], "kenneth": ["ken", "kenny"], "lawrence": ["larry"],
    "margaret": ["maggie", "meg", "peggy"], "matthew": ["matt"], "michael": ["mike", "mikey"],
    "nicholas": ["nick", "nicky"], "patricia": ["pat", "patty", "trish"], "patrick": ["pat", "paddy"],
    "rebecca": ["becky", "becca"], "richard": ["rick", "rich", "dick"], "robert": ["bob", "bobby", "rob", "robbie"],
    "ronald": ["ron", "ronnie"], "samantha": ["sam"], "samuel": ["sam", "sammy"], "stephen": ["steve"],
    "steven": ["steve"], "susan": ["sue", "suzie"], "thomas": ["tom", "tommy"], "timothy": ["tim"],
    "victoria": ["vicky", "tori"], "william": ["will", "bill", "billy"]
}
PAYROLL_PROVIDERS = frozenset({"adp", "ceridian", "dayforce", "payworks", "wagepoint", "rise", "nethris", "payevo",
                               "powerpay", "paychex", "humi"})

_GROUPS: dict[str, set[int]] = {}
for _i, (_k, _vs) in enumerate(NICKNAMES.items()):
    for _t in [_k, *_vs]:
        _GROUPS.setdefault(_t, set()).add(_i)

# ---------------------------------------------------------------- text folding (identical in JS)

_LETTER_MAP = {"ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i"}


def fold(s: str) -> str:
    """Lower case, accents removed (NFKD minus nonspacing marks), a few letters without a decomposition mapped."""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return "".join(_LETTER_MAP.get(c, c) for c in s)


def exact_key(s: str) -> str:
    return " ".join(unicodedata.normalize("NFC", s).lower().split())


def _tokens(s: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9]+", fold(s)) if t]


def _readable(v) -> bool:
    return isinstance(v, str) and v.strip() != ""


def _best(levels: list[str]) -> str:
    known = [lv for lv in levels if lv != "unknown"]
    return min(known, key=RANK.__getitem__) if known else "unknown"


# ---------------------------------------------------------------- names

_HOLDERS = re.compile(r"\s+(?:and|et)\s+|\s*[&/+]\s*", re.I)


def _merge(xs: list[str], other: list[str]) -> list[str]:
    """Join runs of 2-3 adjacent tokens whose concatenation is a token of the other name (Wei Lin ~ Weilin)."""
    targets, out, i = set(other), [], 0
    while i < len(xs):
        for n in (3, 2):
            if i + n <= len(xs) and "".join(xs[i:i + n]) in targets and "".join(xs[i:i + n]) not in xs:
                out.append("".join(xs[i:i + n]))
                i += n
                break
        else:
            out.append(xs[i])
            i += 1
    return out


def skeleton(t: str) -> str:
    """Consonant skeleton for transliteration variants (Mohammed ~ Muhammad, Youssef ~ Yusuf, McPherson ~ MacPherson)."""
    s = t.replace("ph", "f").replace("ck", "k").replace("x", "ks").replace("c", "k").replace("q", "k").replace("z", "s")
    rest = "".join(c for c in s[1:] if c not in "aeiouyw")
    out = s[0]
    for c in rest:
        if c != out[-1]:
            out += c
    return out


def _nick(a: str, b: str) -> bool:
    return bool(_GROUPS.get(a, set()) & _GROUPS.get(b, set()))


def _prefix(a: str, b: str) -> bool:
    return min(len(a), len(b)) >= 4 and (a.startswith(b) or b.startswith(a))


def _spelling(a: str, b: str) -> bool:
    if min(len(a), len(b)) < 4:
        return False
    sa, sb = skeleton(a), skeleton(b)
    return len(sa) >= 3 and sa == sb


def _initial(a: str, b: str) -> bool:
    return (len(a) == 1 or len(b) == 1) and a[0] == b[0]


# (rule, counts as a full-word agreement); tried in this order, each over every unused token, first match wins
_NAME_RULES = [(lambda a, b: a == b and len(a) > 1, True), (_nick, True), (_prefix, True), (_spelling, True),
               (lambda a, b: a == b, False), (_initial, False)]


def _compare_one_name(a: str, b: str) -> str:
    if exact_key(a) == exact_key(b):
        return "exact"
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return "unknown"
    ta, tb = _merge(ta, tb), _merge(tb, ta)
    if sorted(ta) == sorted(tb):
        return "equivalent"
    small, large = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    used_s, used_l = [False] * len(small), [False] * len(large)
    full = matched = 0
    for rule, is_full in _NAME_RULES:
        for i, s in enumerate(small):
            if used_s[i]:
                continue
            for j, t in enumerate(large):
                if not used_l[j] and rule(s, t):
                    used_s[i] = used_l[j] = True
                    matched += 1
                    full += is_full
                    break
    if full == 0:
        return "conflict"
    if matched == len(small) and len(small) >= 2:
        return "compatible"
    return "partial"


def _holders(s: str) -> list[str]:
    return [h for h in _HOLDERS.split(s) if h.strip()]


def compare_names(a, b) -> str:
    if not _readable(a) or not _readable(b):
        return "unknown"
    return _best([_compare_one_name(x, y) for x in _holders(a) for y in _holders(b)])


# ---------------------------------------------------------------- dates of birth

_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def _date(v):
    m = _ISO.match(v) if isinstance(v, str) else None
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    days = [31, 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return (y, mo, d) if 1 <= mo <= 12 and 1 <= d <= days[mo - 1] else None


def compare_dob(a, b) -> str:
    da, db = _date(a), _date(b)
    if da is None or db is None:
        return "unknown"
    if da == db:
        return "exact"
    if da[0] == db[0] and da[1] == db[2] and da[2] == db[1] and max(da[1], da[2]) <= 12:
        return "partial"  # day/month swapped: an ambiguous printed format, not a different date
    return "conflict"


# ---------------------------------------------------------------- addresses (Canada Post conventions)

STREET_TYPES = {
    "street": "st", "st": "st", "road": "rd", "rd": "rd", "avenue": "ave", "ave": "ave", "av": "ave",
    "crescent": "cres", "cres": "cres", "cr": "cres", "court": "crt", "crt": "crt", "ct": "crt", "drive": "dr",
    "dr": "dr", "boulevard": "blvd", "blvd": "blvd", "boul": "blvd", "lane": "lane", "ln": "lane", "way": "way",
    "place": "pl", "pl": "pl", "gate": "gate", "terrace": "terr", "terr": "terr", "trail": "trail", "trl": "trail",
    "circle": "cir", "cir": "cir", "parkway": "pky", "pkwy": "pky", "pky": "pky", "square": "sq", "sq": "sq",
    "highway": "hwy", "hwy": "hwy", "line": "line", "close": "close", "grove": "grove", "heights": "hts",
    "hts": "hts", "park": "park", "path": "path", "row": "row", "walk": "walk", "rue": "rue", "chemin": "ch",
    "ch": "ch", "route": "rte", "rte": "rte", "rang": "rang", "montee": "mtee",
}
LEADING_TYPES = frozenset({"rue", "chemin", "ch", "boulevard", "boul", "avenue", "av", "route", "rte", "rang",
                           "montee", "place"})
DIRECTIONS = {"north": "n", "n": "n", "south": "s", "s": "s", "east": "e", "e": "e", "west": "w", "w": "w",
              "ne": "ne", "nw": "nw", "se": "se", "sw": "sw", "nord": "n", "sud": "s", "est": "e", "ouest": "w",
              "o": "w"}
UNIT_WORDS = frozenset({"apt", "apartment", "unit", "suite", "ste", "app", "appt", "appartement", "bureau", "unite"})
PROVINCE_WORDS = frozenset({"on", "ont", "ontario", "qc", "pq", "quebec", "bc", "ab", "alberta", "mb", "manitoba",
                            "sk", "saskatchewan", "ns", "nb", "nl", "pe", "pei", "yt", "yukon", "nt", "nu", "nunavut"})
_POSTAL = re.compile(r"(?<![a-z0-9])([a-z]\d[a-z])[\s-]?(\d[a-z]\d)(?![a-z0-9])")
_CIVIC = re.compile(r"^(?:([a-z0-9]+)-)?(\d+[a-z]?)$")
_SAINTS = {"saint": "st", "sainte": "ste"}


def _seg_tokens(seg: str) -> list[str]:
    return [t for t in re.sub(r"[^a-z0-9#\- ]", " ", seg).split() if t.strip("-")]


def _unit(u: str) -> str:
    return u.lstrip("0") or "0"


def parse_address(s: str) -> dict | None:
    t = fold(s)
    postal = None
    ms = list(_POSTAL.finditer(t))
    if ms:
        m = ms[-1]
        postal = (m.group(1) + m.group(2)).upper()
        t = t[:m.start()] + " " + t[m.end():]
    segs = [_seg_tokens(x) for x in re.split(r"[,;\n]", t)]
    segs = [x for x in segs if x]
    if segs and segs[-1][-1] == "canada":
        segs[-1].pop()
    segs = [x for x in segs if x]
    if segs and segs[-1][-1] in PROVINCE_WORDS:
        segs[-1].pop()
    unit = None
    for seg in segs:
        i = 0
        while i < len(seg) and unit is None:
            tok = seg[i]
            if tok in UNIT_WORDS and i + 1 < len(seg):
                unit = seg[i + 1].lstrip("#")
                del seg[i:i + 2]
            elif tok.startswith("#"):
                if len(tok) > 1:
                    unit = tok[1:]
                    del seg[i]
                elif i + 1 < len(seg):
                    unit = seg[i + 1]
                    del seg[i:i + 2]
                else:
                    i += 1
            else:
                i += 1
    segs = [x for x in segs if x]
    civic, street, stype, sdir, city = None, [], None, None, []
    k = next((i for i, x in enumerate(segs) if _CIVIC.match(x[0])), None)
    if k is not None:
        seg = list(segs[k])
        nxt = k + 1
        if len(seg) == 1 and nxt < len(segs):  # "1234, rue Saint-Denis"
            seg += segs[nxt]
            nxt += 1
        m = _CIVIC.match(seg[0])
        civic = m.group(2)
        if m.group(1) and unit is None:
            unit = m.group(1)
        rest = [p for tok in seg[1:] for p in tok.split("-") if p]
        if rest and rest[0] in LEADING_TYPES and len(rest) > 1:
            stype, street = STREET_TYPES.get(rest[0], rest[0]), rest[1:]
        else:
            ti = next((i for i in range(len(rest) - 1, 0, -1) if rest[i] in STREET_TYPES), None)
            if ti is None:
                street = rest
            else:
                street, stype, after = rest[:ti], STREET_TYPES[rest[ti]], rest[ti + 1:]
                if after and after[0] in DIRECTIONS:
                    sdir, after = DIRECTIONS[after[0]], after[1:]
                city = after
        if not city and nxt < len(segs):
            city = [p for tok in segs[nxt] for p in tok.split("-") if p]
    if civic is None and postal is None:
        return None
    canon = lambda xs: " ".join(_SAINTS.get(x, x) for x in xs)  # noqa: E731
    return {"civic": civic, "street": canon(street), "stype": stype, "sdir": sdir,
            "unit": _unit(unit) if unit else None, "city": canon(city) or None, "postal": postal}


def _state(a, b) -> str:
    if a == b:
        return "same"
    return "missing" if a is None or b is None else "diff"


def compare_addresses(a, b) -> str:
    if not _readable(a) or not _readable(b):
        return "unknown"
    if exact_key(a) == exact_key(b):
        return "exact"
    pa, pb = parse_address(a), parse_address(b)
    if pa is None or pb is None:
        return "unknown"
    if pa["civic"] == pb["civic"] and pa["street"] == pb["street"]:
        states = [_state(pa[k], pb[k]) for k in ("stype", "sdir", "unit", "city", "postal")]
        if all(s == "same" for s in states):
            return "equivalent"
        return "partial" if "diff" in states else "compatible"
    if pa["postal"] and pa["postal"] == pb["postal"]:
        return "partial"
    return "conflict"


# ---------------------------------------------------------------- employers and deposit payers

LEGAL_SUFFIXES = frozenset({"inc", "incorporated", "incorporee", "ltd", "limited", "ltee", "corp", "corporation",
                            "co", "company", "llc", "lp", "llp", "plc", "ulc", "senc", "sencrl", "pc", "cie"})
GENERIC = frozenset({"the", "and", "of", "et", "de", "du", "des", "la", "le", "les", "canada", "canadian", "ontario",
                     "toronto", "group", "groupe", "services", "service", "solutions", "systems", "international",
                     "holdings", "enterprises", "management", "companies", "industries", "associates", "partners",
                     "cooperative"})
_ALIAS = re.compile(r"\s+(?:o/a|o\.a\.|operating as|doing business as|dba|s/n|f/a)\s+")


def _org_full(s: str) -> list[str]:
    t = fold(s).replace("&", " and ").replace("'", "")
    t = re.sub(r"\bco-?op(?:erative)?\b", "cooperative", t)
    return [x for x in re.split(r"[^a-z0-9]+", t) if x]


def _org_core(full: list[str]) -> list[str]:
    core = list(full)
    while core and core[0] == "the":
        core.pop(0)
    while core and core[-1] in LEGAL_SUFFIXES:
        core.pop()
        if core and core[-1] == "professional":
            core.pop()
    return core


def _share_distinctive(a: list[str], b: list[str]) -> bool:
    da = [x for x in a if len(x) >= 3 and x not in GENERIC]
    db = [x for x in b if len(x) >= 3 and x not in GENERIC]
    return any(x == y or (min(len(x), len(y)) >= 5 and (x.startswith(y) or y.startswith(x))) for x in da for y in db)


def _compare_one_org(a: str, b: str) -> str:
    fa, fb = _org_full(a), _org_full(b)
    ca, cb = _org_core(fa), _org_core(fb)
    if not ca or not cb:
        return "unknown"
    if ca == cb:
        return "equivalent"
    (sc, sf), (lc, lf) = sorted([(ca, fa), (cb, fb)], key=lambda x: (len(" ".join(x[0])), " ".join(x[0])))
    short = " ".join(sc)
    if len(sc) >= 2 and len(short) >= 8 and (" ".join(lf).startswith(short) or " ".join(lc).startswith(short)):
        return "compatible"  # truncated (bank descriptors) or one name extends the other
    if len(sc) >= 2 and set(sc) < set(lc):
        return "compatible"
    return "partial" if _share_distinctive(ca, cb) else "conflict"


def _org_alternatives(s: str) -> list[str]:
    return [x for x in _ALIAS.split(fold(s)) if x.strip()]


def compare_employers(a, b) -> str:
    if not _readable(a) or not _readable(b):
        return "unknown"
    if exact_key(a) == exact_key(b):
        return "exact"
    return _best([_compare_one_org(x, y) for x in _org_alternatives(a) for y in _org_alternatives(b)])


_PAY_START = frozenset({"payroll", "pay", "pyrl", "salary", "sal", "paie"})
_PAY_PAIRS = frozenset({("direct", "dep"), ("direct", "deposit"), ("dir", "dep"), ("dep", "paie")})
_PAY_PREFIX = _PAY_START | {"dep", "deposit", "direct", "dir", "dd", "de"}


def payroll_payer(description) -> str | None:
    """The payer named by a payroll-like credit descriptor ("PAYROLL DEP X" -> "x"), else None."""
    if not _readable(description):
        return None
    toks = _tokens(description)
    if not toks or not (toks[0] in _PAY_START or tuple(toks[:2]) in _PAY_PAIRS):
        return None
    i = 0
    while i < len(toks) and toks[i] in _PAY_PREFIX:
        i += 1
    return " ".join(toks[i:]) or None


def is_payroll_provider(payer: str) -> bool:
    toks = _tokens(payer)
    return any(t in PAYROLL_PROVIDERS or t == "payroll" for t in toks)


def compare_payer(employer, descriptors) -> str:
    """Payslip employer vs the payroll credits (descriptors) on one bank statement."""
    if not _readable(employer):
        return "unknown"
    payers = [p for p in (payroll_payer(d) for d in descriptors or []) if p]
    direct = [p for p in payers if not is_payroll_provider(p)]
    levels = [compare_employers(employer, p) for p in direct]
    best = _best(levels)
    if RANK[best] <= RANK["partial"]:
        return best
    if len(direct) < len(payers):
        return "unknown"  # paid through a payroll provider: the employer is not named (ADR-004 X-PAY-02 abstains)
    return "conflict" if "conflict" in levels else "unknown"


# ---------------------------------------------------------------- run

EXPECTS = {
    "passport": ("name", "dateOfBirth"), "pr_card": ("name", "dateOfBirth"),
    "drivers_licence": ("name", "dateOfBirth", "address"), "credit_report": ("name", "dateOfBirth", "address"),
    "payslip": ("name", "employer"), "employment_letter": ("name", "employer"), "t4": ("name", "employer"),
    "bank_statement": ("name",), "notice_of_assessment": ("name", "address"),
}
NAME_FIELDS = ("name", "fullName", "employee", "accountHolder", "holderName", "tenantName", "taxpayerName")
SOURCES = {"dateOfBirth": ("dateOfBirth", "mrzDateOfBirth"), "address": ("address", "homeAddress", "mailingAddress"),
           "employer": ("employer", "employerName")}
STREAM_TYPES = frozenset({"payslip", "t4"})  # issued by payroll: one per job
_TX = re.compile(r"^transactions\[(\d+)\]\.(description|amount)$")


def _ok(f: Field | None) -> bool:
    return f is not None and f.confidence >= MIN_CONF and _readable(f.value)


def _name(by: dict[str, Field]):
    for n in NAME_FIELDS:
        if n in by:
            return by[n].value if _ok(by[n]) else None
    for g, s in (("givenNames", "surname"), ("mrzGivenNames", "mrzSurname")):
        if g in by or s in by:
            if _ok(by.get(g)) and _ok(by.get(s)):
                return f"{by[g].value} {by[s].value}"
            return None
    return None


def _value(by: dict[str, Field], names: tuple[str, ...]):
    for n in names:
        if n in by:
            return by[n].value if _ok(by[n]) else None
    return None


def _carries(doc: Document, by: dict[str, Field], attr: str) -> bool:
    if attr in EXPECTS.get(doc.type, ()):
        return True
    if attr == "name":
        return any(n in by for n in (*NAME_FIELDS, "surname", "mrzSurname"))
    return any(n in by for n in SOURCES[attr])


def _credits(fields: list[Field]) -> list[str]:
    rows: dict[int, dict[str, Field]] = {}
    for f in fields:
        if m := _TX.match(f.name):
            rows.setdefault(int(m.group(1)), {})[m.group(2)] = f
    out = []
    for i in sorted(rows):
        d, a = rows[i].get("description"), rows[i].get("amount")
        if not _ok(d):
            continue
        if a is not None and isinstance(a.value, (int, float)) and not isinstance(a.value, bool) and a.value <= 0:
            continue
        out.append(d.value)
    return out


def _cmp(field: str, a: Document, b: Document, level: str) -> Comparison:
    return Comparison(field=field, doc_a=a.id, doc_b=b.id, level=level)


def run(docs: list[Document], fields: list[Field]) -> list[Comparison]:
    by_doc: dict[str, dict[str, Field]] = {d.id: {} for d in docs}
    for f in fields:
        if f.doc_id in by_doc and f.name not in by_doc[f.doc_id]:
            by_doc[f.doc_id][f.name] = f
    out: list[Comparison] = []

    def pairs(attr: str):
        have = [d for d in docs if _carries(d, by_doc[d.id], attr)]
        return [(have[i], have[j]) for i in range(len(have)) for j in range(i + 1, len(have))]

    for a, b in pairs("name"):
        out.append(_cmp("name", a, b, compare_names(_name(by_doc[a.id]), _name(by_doc[b.id]))))
    for attr, fn in (("dateOfBirth", compare_dob), ("address", compare_addresses)):
        for a, b in pairs(attr):
            out.append(_cmp(attr, a, b, fn(_value(by_doc[a.id], SOURCES[attr]), _value(by_doc[b.id], SOURCES[attr]))))

    emp = {d.id: _value(by_doc[d.id], SOURCES["employer"]) for d in docs}
    emp_pairs = [(a, b, compare_employers(emp[a.id], emp[b.id])) for a, b in pairs("employer")]
    stream = lambda d: d.type in STREAM_TYPES  # noqa: E731
    matched_claims = {c.id for a, b, lv in emp_pairs for c, o in ((a, b), (b, a))
                      if not stream(c) and stream(o) and RANK[lv] <= RANK["partial"]}
    for a, b, lv in emp_pairs:
        if lv == "conflict":
            if stream(a) == stream(b):
                continue  # two jobs (payslips) or two letters: different employers are not a contradiction
            claim = b if stream(a) else a
            if claim.id in matched_claims:
                continue  # the letter matches the payslips of its own employer; the other job is not compared
        out.append(_cmp("employer", a, b, lv))

    statements = [d for d in docs if d.type == "bank_statement"]
    for p in (d for d in docs if d.type == "payslip"):
        for s in statements:
            out.append(_cmp("depositPayer", p, s, compare_payer(emp[p.id], _credits(fields_of(fields, s.id)))))
    return out


def fields_of(fields: list[Field], doc_id: str) -> list[Field]:
    return [f for f in fields if f.doc_id == doc_id]
