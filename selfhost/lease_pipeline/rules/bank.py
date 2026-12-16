"""Bank statement rules. Mirrored in js/pipeline/per-doc-signals.js. Money compares in integer cents.

D-BANK-01 running balance: opening + each amount = that row's balance, and the last balance = closing balance
(rows without a printed balance carry the running total forward). Tolerance: 1 cent. Evidence names the first rows
that do not add up. Not assessed: no transactions or no opening balance read.

D-BANK-02 institution / transit: institution number is 3 digits, transit 5 digits, and a known institution number
matches the bank name printed on the statement. Transit existence is NOT checked (it needs the Payments Canada list,
which changes weekly). Credit-union centrals (809, 815, 828) are shared by many institutions, and numbers not in the
list below are not assessed (abstain) rather than counted against the applicant.
"""
from __future__ import annotations

import re

from ..contract import Document, Evidence, Field, Signal
from .common import Rule, cents, ev, field, money, num, text, unread

PAYMENTS_CANADA = "https://www.payments.ca/sites/default/files/Institution_numbers_and_clearing_arrangements.pdf"

# Research 01 §3.3 (Payments Canada list): the six largest banks, and the credit-union centrals that are shared.
INSTITUTIONS: dict[str, tuple[str, tuple[str, ...]]] = {  # number -> (name, names it may be printed as)
    "001": ("Bank of Montreal", ("BANK OF MONTREAL", "BMO")),
    "002": ("Bank of Nova Scotia", ("BANK OF NOVA SCOTIA", "SCOTIABANK", "SCOTIA")),
    "003": ("Royal Bank of Canada", ("ROYAL BANK", "RBC")),
    "004": ("Toronto-Dominion Bank", ("TORONTO DOMINION", "TD")),
    "006": ("National Bank of Canada", ("NATIONAL BANK", "BANQUE NATIONALE")),
    "010": ("Canadian Imperial Bank of Commerce", ("CANADIAN IMPERIAL BANK OF COMMERCE", "CIBC")),
    # Fictional test institutions used by fixtures/ (95x is unassigned, so no real statement carries it).
    "951": ("Testland Savings Bank", ("TESTLAND SAVINGS BANK",)),
    "952": ("Fernhollow Credit Union", ("FERNHOLLOW CREDIT UNION",)),
}
SHARED = frozenset({"809", "815", "828"})

_TX = re.compile(r"^transactions\[(\d+)\]\.(amount|balance|date|description)$")


def _tokens(s: str) -> list[str]:
    return re.sub(r"[^A-Z0-9]+", " ", s.upper()).split()


def name_matches(name: str, aliases: tuple[str, ...]) -> bool:
    toks = _tokens(name)
    for a in aliases:
        at = _tokens(a)
        if any(toks[i:i + len(at)] == at for i in range(len(toks) - len(at) + 1)):
            return True
    return False


def transactions(fields: list[Field], doc_id: str) -> list[dict]:
    rows: dict[int, dict] = {}
    for f in fields:
        m = _TX.match(f.name) if f.doc_id == doc_id else None
        if m:
            rows.setdefault(int(m.group(1)), {})[m.group(2)] = f
    return [rows[i] for i in sorted(rows)]


class RunningBalanceRule(Rule):
    rule_id, rule_version, points = "D-BANK-01", "1", 4
    title = "Bank statement running balance adds up"
    question = "Can you download the statement again directly from your bank's website?"
    doc_types = ("bank_statement",)
    shown = 3  # rows quoted in the evidence

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        of = field(fields, doc.id, "openingBalance")
        rows = transactions(fields, doc.id)
        if num(of) is None or not rows:
            return self.abstain(doc, unread(fields, doc, "The opening balance or the transactions"))
        if any(num(r.get("amount")) is None for r in rows):
            return self.abstain(doc, "Some transaction amounts could not be read.")
        bal = cents(num(of))
        breaks: list[Evidence] = []
        checked = 0
        for i, r in enumerate(rows):
            bal += cents(num(r["amount"]))
            printed = num(r.get("balance"))
            if printed is None:
                continue
            checked += 1
            if cents(printed) != bal:
                if len(breaks) < self.shown:
                    d = text(r.get("date")) or f"row {i + 1}"
                    breaks.append(ev(doc.id, r["balance"], f"{d}: previous balance plus {money(cents(num(r['amount'])))}"
                                                           f" = {money(bal)}, the statement shows "
                                                           f"{money(cents(printed))}"))
                bal = cents(printed)  # carry on from the printed balance, so one edit is reported once
        cf = field(fields, doc.id, "closingBalance")
        if num(cf) is not None:
            checked += 1
            if cents(num(cf)) != bal and len(breaks) < self.shown + 1:
                breaks.append(ev(doc.id, cf, f"Closing balance {money(cents(num(cf)))}; the rows add up to "
                                             f"{money(bal)}"))
        if breaks:
            return self.fired(breaks)
        return self.passed([Evidence(doc_id=doc.id, text=f"{len(rows)} transactions add up from the opening to the "
                                                         f"closing balance ({checked} balances checked).")])


class InstitutionTransitRule(Rule):
    rule_id, rule_version, points = "D-BANK-02", "1", 2
    title = "Bank institution and transit numbers are valid"
    question = "Can you confirm the bank and branch this account is held at?"
    source_link = PAYMENTS_CANADA
    doc_types = ("bank_statement",)

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        inf, trf, namef = (field(fields, doc.id, n) for n in ("institutionNumber", "transit", "institution"))
        inst, transit = text(inf), text(trf)
        if inst is None or transit is None:
            return self.abstain(doc, unread(fields, doc, "The institution or transit number"))
        inst, transit = re.sub(r"\s", "", inst), re.sub(r"\s", "", transit)
        out = []
        if not re.fullmatch(r"\d{3}", inst):
            out.append(ev(doc.id, inf, f"Institution number {inst} is not 3 digits"))
        if not re.fullmatch(r"\d{5}", transit):
            out.append(ev(doc.id, trf, f"Transit number {transit} is not 5 digits"))
        if out:
            return self.fired(out)
        if inst in SHARED:
            return self.abstain(doc, f"Institution number {inst} is shared by many credit unions; the name cannot "
                                     "be checked against it.")
        known = INSTITUTIONS.get(inst)
        if known is None:
            return self.abstain(doc, f"Institution number {inst} is not in LEASE's list yet.")
        name = text(namef)
        if name is None:
            return self.abstain(doc, "The bank name could not be read, so the institution number cannot be "
                                     "compared with it.")
        bank, aliases = known
        if name_matches(name, aliases):
            return self.passed([ev(doc.id, inf, f"Institution {inst} is {bank}; transit {transit} "
                                                "has 5 digits")])
        return self.fired([ev(doc.id, inf, f"Institution number {inst} belongs to {bank}"),
                           ev(doc.id, namef, f"The statement names the bank as {name}")])
