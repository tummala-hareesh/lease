"""X-DATE-03 overlapping bank statements with different balances (5 points, H; research 04 §3.9). Mirrored in
js/pipeline/cross-doc-signals.js. Money compares in integer cents.

Two statements whose periods share days (and whose account numbers, when both were read, are the same) are two
versions of the same account history. Over the shared days, walk day by day while both statements list the same
transactions (date, description, amount); on each such day the end-of-day balance (the balance printed on that day's
last row) must be the same on both. A different balance after the same transactions means one of the two versions was
changed. Once the transaction lists differ (pending vs posted entries, a different cut-off), later days are not
compared, which also keeps two different accounts from ever being compared. FP: online-banking exports that show
pending items differently are skipped by that rule; statements of two accounts with no account number read and
identical transactions (not expected).
"""
from __future__ import annotations

from ..contract import Comparison, Document, Field, Signal
from .bank import transactions
from .common import money
from .cross_common import (CrossRule, by_doc, cents_of, days, ev, iso, label, note, plural, txt)


def _statement(fields: list[Field], st: Document, fs) -> dict | None:
    start, end = days(txt(fs.get("periodStart"))), days(txt(fs.get("periodEnd")))
    rows = transactions(fields, st.id)
    if start is None or end is None or not rows:
        return None
    out = []
    for r in rows:
        d, a = days(txt(r.get("date"))), cents_of(r.get("amount"))
        if d is None or a is None:
            return None
        desc = " ".join((txt(r.get("description")) or "").lower().split())
        out.append({"day": d, "key": f"{d}|{desc}|{a}", "balance": cents_of(r.get("balance")),
                    "field": r.get("balance")})
    acct = txt(fs.get("accountLast4")) or txt(fs.get("accountMasked"))
    return {"doc": st, "start": start, "end": end, "rows": out, "account": acct}


def _end_of_day(rows: list[dict], day: int) -> dict | None:
    last = None
    for r in rows:
        if r["day"] == day:
            last = r
    return last if last is not None and last["balance"] is not None else None


class OverlappingStatementsRule(CrossRule):
    rule_id, rule_version, points, precision = "X-DATE-03", "1", 5, "H"
    title = "Overlapping bank statements show different balances"
    question = "Can you download both statements again directly from your bank's website?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        sts = [d for d in docs if d.type == "bank_statement"]
        if not sts:
            return None
        if len(sts) < 2:
            return self.abstain_at(sts[0].id, "Only one bank statement: there is no second statement to compare.")
        fs = by_doc(fields)
        read = [s for s in (_statement(fields, st, fs.get(st.id, {})) for st in sts) if s is not None]
        if len(read) < 2:
            return self.abstain_at(sts[0].id, "The periods or transactions could not be read on two bank statements.")
        overlapping, compared, out = 0, 0, []
        for i, a in enumerate(read):
            for b in read[i + 1:]:
                lo, hi = max(a["start"], b["start"]), min(a["end"], b["end"])
                if lo > hi or (a["account"] and b["account"] and a["account"] != b["account"]):
                    continue
                overlapping += 1
                ra = [r for r in a["rows"] if lo <= r["day"] <= hi]
                rb = [r for r in b["rows"] if lo <= r["day"] <= hi]
                ca: dict[str, int] = {}
                cb: dict[str, int] = {}
                for day in sorted({r["day"] for r in ra} | {r["day"] for r in rb}):
                    for r in ra:
                        if r["day"] == day:
                            ca[r["key"]] = ca.get(r["key"], 0) + 1
                    for r in rb:
                        if r["day"] == day:
                            cb[r["key"]] = cb.get(r["key"], 0) + 1
                    if ca != cb:
                        break  # the two versions list different transactions from here on
                    ea, eb = _end_of_day(ra, day), _end_of_day(rb, day)
                    if ea is None or eb is None:
                        continue
                    compared += 1
                    if ea["balance"] != eb["balance"]:
                        la, lb = label(a["doc"], fs.get(a["doc"].id, {})), label(b["doc"], fs.get(b["doc"].id, {}))
                        out.append(ev(a["doc"].id, ea["field"], f"{iso(day)}: the {la} shows a balance of "
                                                                f"{money(ea['balance'])} at the end of the day"))
                        out.append(ev(b["doc"].id, eb["field"], f"{iso(day)}: the {lb} shows {money(eb['balance'])}"
                                                                f" after the same transactions"))
                        break  # one difference per pair of statements is enough
        if out:
            return self.fired(out)
        if not overlapping:
            return self.passed([note(sts[0].id, "No two bank statements cover the same days.")])
        if not compared:
            return self.abstain_at(sts[0].id, "The statements that cover the same days list different transactions, "
                                              "so their balances could not be compared.")
        return self.passed([note(sts[0].id, f"Overlapping statements show the same balances "
                                            f"({plural(compared, 'day')} compared).")])
