"""Bank statement from the PDF text layer: header labels, then transaction rows by column position.

Never emits the full account number: only `accountMasked` (all but the last 4 digits replaced by X) and
`accountLast4`. Transactions are flattened into Fields named transactions[i].date|description|amount|balance
(contract Field values are scalars); `deposit` repeats for each payroll or government-benefit credit.
Mirrors js/pipeline/extract.js (bankStatement).
"""
from __future__ import annotations

import re

from .layout import DATE, DATE_RX, MONEY_RX, Line, Segment, build_lines, seg_hit
from .out import Out

EXTRACTOR = "pdf_text/bank_statement@0.1.0"

INSTITUTION_RX = re.compile(r"\b(?:Bank|Credit Union|Trust|Savings|Caisse|Financial)\b", re.I)
HOLDER = re.compile(r"^(?:Account holder|Account name|Customer)\s*:\s*(.+)$", re.I)
INSTITUTION_NO = re.compile(r"^Institution(?: number| no\.?| #)?\s*:\s*(\d{3})$", re.I)
TRANSIT = re.compile(r"^(?:Transit|Branch transit)(?: number| no\.?| #)?\s*:\s*(\d{5})$", re.I)
ACCOUNT = re.compile(r"^Account(?: number| no\.?| #)?\s*:\s*([X*\d][X*\d -]{3,})$", re.I)
PERIOD = re.compile(r"^Statement period\s*:\s*(" + DATE + r")\s*(?:to|-|through)\s*(" + DATE + r")$", re.I)
OPENING = re.compile(r"^(?:Opening balance|Balance forward|Previous balance)$", re.I)
CLOSING = re.compile(r"^(?:Closing balance|Ending balance|New balance)$", re.I)
COLS = [("amount", re.compile(r"^Amount$", re.I)), ("withdrawals", re.compile(r"^(?:Withdrawals|Debits)$", re.I)),
        ("deposits", re.compile(r"^(?:Deposits|Credits)$", re.I)), ("balance", re.compile(r"^Balance$", re.I))]
INCOME_RX = re.compile(r"\b(?:PAYROLL|PAY DEP|DIRECT DEP|SALARY|GOVT DEP|ODSP|ONTARIO WORKS)\b", re.I)
COL_SLACK = 15.0


def mask_account(raw: str) -> tuple[str, str]:
    digits = [c for c in raw if c.isdigit()]
    last4 = "".join(digits[-4:])
    kept = 0
    out = []
    for c in reversed(raw.replace(" ", "").replace("-", "")):
        if c.isdigit():
            kept += 1
            out.append(c if kept <= 4 else "X")
        else:
            out.append("X" if c == "*" else c)
    return "".join(reversed(out)), last4


def _columns(ln: Line) -> dict[str, float] | None:
    cols = {}
    for s in ln.segments[1:]:
        for key, rx in COLS:
            if rx.search(s.text):
                cols[key] = s.x1
    return cols if "balance" in cols else None


def _column(cols: dict[str, float], seg: Segment) -> str | None:
    best, dist = None, COL_SLACK
    for key, x1 in cols.items():
        d = abs(seg.x1 - x1)
        if d <= dist:
            best, dist = key, d
    return best


def extract(doc_id: str, layer: dict) -> list:
    out = Out(doc_id, EXTRACTOR)
    lines = build_lines(layer)
    for ln in lines:
        if ln.page == 1 and INSTITUTION_RX.search(ln.segments[0].text):
            out.add_seg("institution", ln.segments[0])
            break
    cols: dict[str, float] | None = None
    n = 0
    for ln in lines:
        first = ln.segments[0]
        for s in ln.segments:
            out.add("accountHolder", seg_hit(s, HOLDER))
            out.add("institutionNumber", seg_hit(s, INSTITUTION_NO))
            out.add("transit", seg_hit(s, TRANSIT))
            if not out.has("accountMasked") and (h := seg_hit(s, ACCOUNT)) is not None:
                masked, last4 = mask_account(h.value)
                out.put("accountMasked", masked, h.words)
                out.put("accountLast4", last4, h.words)
        if (h := seg_hit(first, PERIOD, 1)) is not None:
            out.add("periodStart", h)
            out.add("periodEnd", seg_hit(first, PERIOD, 2))
        if len(ln.segments) >= 2 and MONEY_RX.search(ln.segments[-1].text):
            if OPENING.search(first.text):
                out.add_seg("openingBalance", ln.segments[-1])
            elif CLOSING.search(first.text):
                out.add_seg("closingBalance", ln.segments[-1])
        c = _columns(ln)
        if c is not None:
            cols = c
            continue
        if cols is None or len(ln.segments) < 3 or not DATE_RX.search(first.text):
            continue
        desc = ln.segments[1]
        amount = balance = None
        for s in ln.segments[2:]:
            if not MONEY_RX.search(s.text):
                continue
            key = _column(cols, s)
            if key == "amount":
                amount = (s.text, s)
            elif key == "withdrawals":
                amount = ("-" + s.text.lstrip("-"), s)
            elif key == "deposits":
                amount = (s.text, s)
            elif key == "balance":
                balance = (s.text, s)
        if amount is None:
            continue
        p = f"transactions[{n}]."
        out.put(p + "date", first.text, first.words)
        out.put(p + "description", desc.text, desc.words)
        out.put(p + "amount", amount[0], amount[1].words)
        if balance is not None:
            out.put(p + "balance", balance[0], balance[1].words)
        if not amount[0].startswith("-") and INCOME_RX.search(desc.text):
            out.put("deposit", amount[0], ln.words, repeat=True)
        n += 1
    return out.fields
