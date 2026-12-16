"""Payslip from the PDF text layer: header labels, then the earnings/deductions table by column position.

Raw printed strings out ("2,400.00", "Bi-weekly"); stage 3 types them. Mirrors js/pipeline/extract.js (payslip).
"""
from __future__ import annotations

import re

from .layout import DATE, MONEY_RX, Line, Segment, build_lines, seg_hit
from .out import Out

EXTRACTOR = "pdf_text/payslip@0.1.0"

HEADER = [
    ("employer", re.compile(r"^(?:Employer|Company|Employer name)\s*:\s*(.+)$", re.I)),
    ("employee", re.compile(r"^(?:Employee Name|Employee|Name)\s*:\s*(.+)$", re.I)),
    ("payDate", re.compile(r"^(?:Pay Date|Date Paid|Payment Date|Cheque Date)\s*:\s*(" + DATE + r")$", re.I)),
    ("frequency", re.compile(r"^(?:Pay frequency|Frequency|Pay schedule)\s*:\s*(.+)$", re.I)),
    ("rate", re.compile(r"^(?:Hourly rate|Rate of pay|Pay rate)\s*:\s*(\$?\d[\d,]*\.\d{2})", re.I)),
]
PERIOD = re.compile(r"^(?:Pay Period|Period)\s*:\s*(" + DATE + r")\s*(?:to|-|through)\s*(" + DATE + r")$", re.I)

# Table rows: label -> (current-column field, year-to-date-column field)
ROWS = [
    (re.compile(r"^Regular(?: salary| hours| earnings| pay)?$", re.I), "regular", "ytdRegular"),
    (re.compile(r"^(?:Bonus|Bonus pay)$", re.I), "bonus", "ytdBonus"),
    (re.compile(r"^(?:Gross Pay|Gross earnings|Total earnings|Gross)$", re.I), "gross", "ytdGross"),
    (re.compile(r"^(?:CPP contributions|CPP|Canada Pension Plan|QPP)$", re.I), "cpp", "ytdCpp"),
    (re.compile(r"^(?:EI premiums|EI|Employment Insurance)$", re.I), "ei", "ytdEi"),
    (re.compile(r"^(?:Income tax|Federal tax|Tax|Income tax deducted)$", re.I), "tax", "ytdTax"),
    (re.compile(r"^Total Deductions$", re.I), "totalDeductions", "ytdTotalDeductions"),
    (re.compile(r"^(?:Net Pay|Net amount|Net)$", re.I), "net", "ytdNet"),
]
COLS = [("hours", re.compile(r"^Hours$", re.I)), ("rate", re.compile(r"^Rate$", re.I)),
        ("current", re.compile(r"^(?:Current|This period|Amount)$", re.I)),
        ("ytd", re.compile(r"^(?:Year to date|YTD)$", re.I))]
NUM_RX = re.compile(r"^\d[\d,]*\.\d{2}$")
COL_SLACK = 15.0


def _columns(ln: Line) -> dict[str, float] | None:
    cols = {}
    for s in ln.segments[1:]:
        for key, rx in COLS:
            if rx.search(s.text):
                cols[key] = s.x1
    return cols if "current" in cols else None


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
    cols: dict[str, float] | None = None
    for ln in lines:
        first = ln.segments[0]
        for name, rx in HEADER:
            if (h := seg_hit(first, rx)) is not None:
                out.add(name, h)
        if (h := seg_hit(first, PERIOD, 1)) is not None:
            out.add("payPeriodStart", h)
            out.add("payPeriodEnd", seg_hit(first, PERIOD, 2))
        c = _columns(ln)
        if c is not None:
            cols = c
            continue
        if cols is None or len(ln.segments) < 2:
            continue
        for rx, cur_name, ytd_name in ROWS:
            if not rx.search(first.text):
                continue
            for s in ln.segments[1:]:
                if not (NUM_RX.search(s.text) or MONEY_RX.search(s.text)):
                    continue
                key = _column(cols, s)
                if key == "current":
                    out.add_seg(cur_name, s)
                elif key == "ytd":
                    out.add_seg(ytd_name, s)
                elif key == "hours" and cur_name == "regular":
                    out.add_seg("hours", s)
            break
    return out.fields
