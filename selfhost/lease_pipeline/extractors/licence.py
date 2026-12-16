"""Ontario driver's licence, printed front only (the PDF417 barcode is the zxing spike's job): the value under each
label, the two address lines joined, the class next to its label. The card prints "SURNAME, GIVEN NAMES"; `name`
keeps it whole (normalize reorders it) and `surname` / `givenNames` split it for D-DL-01 and X-ID-01.
Mirrors js/pipeline/extract.js (driversLicence).
"""
from __future__ import annotations

import re

from . import ocr_patterns
from .layout import below, build_lines
from .out import Out
from .passport import printed_below

EXTRACTOR = "pdf_text/drivers_licence@0.1.0"

LABELS = [
    ("licenceNumber", re.compile(r"^(?:4d DL/NO|DL/NO|Licence No|Licence number|Driver's licence number)", re.I)),
    ("name", re.compile(r"^(?:1,2 NAME|Name)\b", re.I)),
    ("dateOfBirth", re.compile(r"^(?:3 DOB|DOB|Date of birth)", re.I)),
    ("issueDate", re.compile(r"^(?:4a ISS|ISS|Issue date|Date of issue)", re.I)),
    ("expiryDate", re.compile(r"^(?:4b EXP|EXP|Expiry date|Date of expiry)", re.I)),
    ("sex", re.compile(r"^(?:15 SEX|Sex)\b", re.I)),
]
ADDRESS = re.compile(r"^(?:8 ADDRESS|Address)", re.I)
CLASS = re.compile(r"^(?:9 CLASS|Class)\b", re.I)
ANY_LABEL = [rx for _, rx in LABELS] + [ADDRESS, CLASS, re.compile(r"^16 HGT", re.I)]


def _is_label(text: str) -> bool:
    return any(rx.search(text) for rx in ANY_LABEL)


def _split_name(out: Out, lines) -> None:
    name = next((f for f in out.fields if f.name == "name"), None)
    if name is not None and "," in str(name.value) and not out.has("surname"):
        sur, _, given = str(name.value).partition(",")
        words = [w for ln in lines for s in ln.segments if s.text == name.value for w in s.words]
        kw = {"extractor": name.extractor, "confidence": name.confidence}
        out.put("surname", sur.strip(), words, **kw)
        out.put("givenNames", given.strip(), words, **kw)


def extract(doc_id: str, layer: dict) -> list:
    out = Out(doc_id, EXTRACTOR)
    lines = build_lines(layer)
    printed_below(out, lines, LABELS)
    _split_name(out, lines)
    for ln in lines:
        seg = next((s for s in ln.segments if ADDRESS.search(s.text)), None)
        if seg is None:
            continue
        first = below(lines, ln, seg)
        if first is not None:
            first_line = next(x for x in lines if any(s is first for s in x.segments))
            second = below(lines, first_line, first)
            parts = [first] + ([second] if second is not None and not _is_label(second.text) else [])
            out.put("address", ", ".join(p.text for p in parts), [w for p in parts for w in p.words])
        break
    for ln in lines:
        i = next((k for k, s in enumerate(ln.segments) if CLASS.search(s.text)), None)
        if i is None:
            continue
        if i + 1 < len(ln.segments):
            out.add_seg("licenceClass", ln.segments[i + 1])
        elif (val := below(lines, ln, ln.segments[i])) is not None:
            out.add_seg("licenceClass", val)
        break
    if ocr_patterns.is_ocr(layer):  # B6b: a photo's labels are often unreadable
        ocr_patterns.licence(out, lines)
        _split_name(out, lines)
    return out.fields
