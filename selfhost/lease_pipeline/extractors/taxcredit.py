"""B14: T4 slip, CRA Notice of Assessment and consumer credit report from the PDF text layer.

Ports the legacy browser reader (js/extract.js xT4 / xNoa / xCredit) into the pipeline: the same facts, now as
contract Fields with a bbox. Each pattern is tried line by line, top to bottom; the first line that matches gives the
field. Box and line rows ("Box 14 Employment income 62,400.00") take the amount printed last on the row. The SIN is
never read.

Fields:
  t4                    taxYear, employer, employee, employmentIncome (box 14), incomeTaxDeducted (box 22)
  notice_of_assessment  taxYear, assessmentDate, taxpayerName, address, totalIncome (line 15000),
                        netIncome (line 23600)
  credit_report         bureau, fullName, dateOfBirth, address, reportDate, score, collections, latePayments,
                        inquiries, publicRecords, bankruptcies (bankruptcies and consumer proposals)
Mirrors js/pipeline/extract.js (TAXCREDIT).
"""
from __future__ import annotations

import re

from .layout import DATE, MONEY, Text, build_lines
from .out import Out

I = re.I
LAST_AMOUNT = r".*? (" + MONEY + r")$"
YEAR = r"\b(?:tax year|year)\s*:?\s*(20\d\d)\b"
ADDRESS = re.compile(r"^(?:address|current address|mailing address)\s*:\s*(.+)$", I)

T4 = ("pdf_text/t4@0.1.0", [
    ("taxYear", re.compile(YEAR, I)),
    ("employer", re.compile(r"^employer'?s name\s*:?\s*(.+)$", I)),
    ("employee", re.compile(r"^employee'?s name\s*:?\s*(.+)$", I)),
    ("employmentIncome", re.compile(r"^(?:box 14\b|employment income\b)" + LAST_AMOUNT, I)),
    ("incomeTaxDeducted", re.compile(r"^(?:box 22\b|income tax deducted\b)" + LAST_AMOUNT, I)),
])
NOA = ("pdf_text/notice_of_assessment@0.1.0", [
    ("taxYear", re.compile(YEAR, I)),
    ("assessmentDate", re.compile(r"^(?:date issued|date of notice|notice date)\s*:?\s*(" + DATE + r")", I)),
    ("taxpayerName", re.compile(r"^(?:taxpayer|name)\s*:\s*(.+)$", I)),
    ("address", ADDRESS),
    ("totalIncome", re.compile(r"^(?:line 15000\b|total income\b)" + LAST_AMOUNT, I)),
    ("netIncome", re.compile(r"^(?:line 23600\b|net income\b)" + LAST_AMOUNT, I)),
])
CREDIT = ("pdf_text/credit_report@0.1.0", [
    ("bureau", re.compile(r"\b(Equifax|TransUnion|Trans Union)\b", I)),
    ("fullName", re.compile(r"^(?:consumer|consumer name|name)\s*:\s*(.+)$", I)),
    ("dateOfBirth", re.compile(r"^(?:date of birth|birth date|dob)\s*:?\s*(" + DATE + r")", I)),
    ("address", ADDRESS),
    ("reportDate", re.compile(r"^(?:report date|date of report|date issued|file date)\s*:?\s*(" + DATE + r")", I)),
    ("score", re.compile(r"\b(?:credit score|beacon score|score)\s*:?\s*([3-9]\d\d)\b", I)),
    ("collections", re.compile(r"^collections?\s*:?\s*(\d+)$", I)),
    ("latePayments", re.compile(r"^(?:late payments?|past due)\b.*? (\d+)$", I)),
    ("inquiries", re.compile(r"^inquiries\b.*? (\d+)$", I)),
    ("publicRecords", re.compile(r"^public records?\s*:?\s*(\d+)$", I)),
    ("bankruptcies", re.compile(r"^(?:bankruptc(?:y|ies)|consumer proposals?)\b.*? (\d+)$", I)),
])
BUREAU = {"equifax": "Equifax", "transunion": "TransUnion", "trans union": "TransUnion"}


def _read(doc_id: str, layer: dict, spec) -> list:
    extractor, patterns = spec
    out = Out(doc_id, extractor)
    lines = build_lines(layer)
    for name, rx in patterns:
        for ln in lines:
            hit = Text([ln]).search(rx)
            if hit is not None:
                value = BUREAU.get(hit.value.lower(), hit.value) if name == "bureau" else hit.value
                out.put(name, value, hit.words)
                break
    return out.fields


def extract_t4(doc_id: str, layer: dict) -> list:
    return _read(doc_id, layer, T4)


def extract_noa(doc_id: str, layer: dict) -> list:
    return _read(doc_id, layer, NOA)


def extract_credit(doc_id: str, layer: dict) -> list:
    return _read(doc_id, layer, CREDIT)
