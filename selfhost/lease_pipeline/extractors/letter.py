"""Employment letter from the PDF text layer: sentence patterns over the running text, signer block by position.

Fields: letterDate, employee, employer, jobTitle, employmentType, startDate, annualSalary | hourlyRate,
hoursPerWeek, signerName, signerTitle, contactName, contactPhone, contactEmail, contactDomain.
Mirrors js/pipeline/extract.js (employmentLetter).
"""
from __future__ import annotations

import re

from .layout import DATE, DATE_RX, Text, build_lines
from .out import Out

EXTRACTOR = "pdf_text/employment_letter@0.1.0"
AMOUNT = r"(\$\d[\d,]*(?:\.\d{2})?)"
PHONE = r"(\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4})"
SENTENCES = [
    ("employee", re.compile(r"confirms? that (.+?) (?:is|has been|was) (?:employed|working)", re.I)),
    ("employer", re.compile(r"(?:employed by|working for|works for) (.+?) as an? ", re.I)),
    ("jobTitle", re.compile(r"(?:employed by|working for|works for) .+? as an? (.+?)(?= on an? | since |, |\. |\.$)",
                            re.I)),
    ("employmentType", re.compile(r" on an? ([a-z][a-z ,-]*?) basis", re.I)),
    ("startDate", re.compile(r"(?:since|start date of|started on|starting) (" + DATE + r")", re.I)),
    ("annualSalary", re.compile(r"annual salary[^$]{0,60}?" + AMOUNT, re.I)),
    ("annualSalary", re.compile(AMOUNT + r" (?:per year|per annum|annually|a year)", re.I)),
    ("hourlyRate", re.compile(r"hourly rate[^$]{0,60}?" + AMOUNT, re.I)),
    ("hourlyRate", re.compile(AMOUNT + r" (?:per hour|an hour|/hour|/hr)", re.I)),
    ("hoursPerWeek", re.compile(r"(\d+(?:\.\d+)?) hours (?:per|a) week", re.I)),
    ("contactName", re.compile(r"(?:please )?contact (.+?) at ", re.I)),
    ("contactPhone", re.compile(r"contact .{0,60}?" + PHONE, re.I)),
    ("contactPhone", re.compile(PHONE)),
]
EMAIL = re.compile(r"([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})")
SENTENCES.append(("contactEmail", EMAIL))
CLOSING = re.compile(r"^(?:Sincerely|Regards|Best regards|Kind regards|Yours truly|Yours sincerely),?$", re.I)


def extract(doc_id: str, layer: dict) -> list:
    out = Out(doc_id, EXTRACTOR)
    lines = build_lines(layer)
    for ln in lines:
        if DATE_RX.search(ln.text):
            out.put("letterDate", ln.text, ln.words)
            break
    text = Text(lines)
    for name, rx in SENTENCES:
        if not out.has(name):
            out.add(name, text.search(rx))
    if (h := text.search(EMAIL)) is not None:
        out.put("contactDomain", h.value.split("@", 1)[1].lower(), h.words)
    for i, ln in enumerate(lines):
        if CLOSING.search(ln.text):
            sign = [x for x in lines[i + 1:i + 3] if x.page == ln.page]
            if sign:
                out.put("signerName", sign[0].text, sign[0].words)
            if len(sign) > 1 and sign[1].y0 - sign[0].y1 < 12:
                out.put("signerTitle", sign[1].text, sign[1].words)
            break
    return out.fields
