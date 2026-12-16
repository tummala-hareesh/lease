"""B6b: reading OCR'd ID photos. Phone photos lose the tiny printed labels ("4d DL/NO", "3 DOB"), so after the label
pass an OCR layer gets a pattern pass (extractors/ocr_patterns.py): values found by their shape and their order on the
card (Ontario licence number, YYYY/MM/DD dates, "SURNAME, GIVEN" line; passport number, DD MON YYYY dates). It only
fills fields the label pass missed, with extractor pattern/<type>@<v> and confidence PATTERN_CONFIDENCE, and never runs
on a PDF text layer.

Acceptance on the fixture photos (fixtures/**/ocr/): no field gets another field's value (each value read is close to
the truth: OCR character slips like K1V -> KIV are allowed, B6c repairs the MRZ), and enough fields are read.
"""
from __future__ import annotations

import difflib
import json
from pathlib import Path

import pytest

from lease_pipeline import goldens
from lease_pipeline.extractors import EXTRACTORS, ocr_patterns

PERSONAS = sorted((goldens.FIXTURES / "personas").iterdir())
PHOTOS = [(b, d) for b in PERSONAS for d in json.loads((b / "manifest.json").read_text())["documents"]
          if d.get("role") == "photo_variant" and (b / "textlayer" / f"{d['of']}.json").exists()]  # fronts (B6d: not backs)


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def truth(base: Path, doc: dict) -> dict:
    tl = load(base / "textlayer" / f"{doc['of']}.json")
    return {f.name: f.value for f in EXTRACTORS[doc["type"]](doc["of"], tl)}


def read(base: Path, doc: dict):
    return EXTRACTORS[doc["type"]](doc["id"], load(base / "ocr" / f"{doc['id']}.json"))


def close(a, b) -> bool:
    if isinstance(b, bool) or isinstance(a, bool):
        return a == b
    return difflib.SequenceMatcher(None, str(a), str(b)).ratio() >= 0.85


@pytest.mark.parametrize("base,doc", PHOTOS, ids=lambda x: x["id"] if isinstance(x, dict) else x.name)
def test_every_value_read_from_a_photo_is_its_own_fields_value(base, doc):
    want = truth(base, doc)
    for f in read(base, doc):
        if f.name.startswith("mrz"):  # OCR'd MRZ: B6c (repair) decides; the MRZ rules abstain on it until then
            continue
        assert f.name in want, f.name
        assert close(f.value, want[f.name]), (f.name, f.value, want[f.name])


def test_enough_is_read_from_the_photos():
    """Printed (non-MRZ) fields read exactly, over all persona photos. Floor, not target: bench-report has the table."""
    hit = total = 0
    for base, doc in PHOTOS:
        want = {k: v for k, v in truth(base, doc).items() if not k.startswith("mrz")}
        got = {f.name: f.value for f in read(base, doc)}
        total += len(want)
        hit += sum(1 for k, v in want.items() if got.get(k) == v)
    assert hit / total >= 0.6, (hit, total)


def test_patterns_fill_only_what_the_labels_missed_and_say_so():
    base = goldens.FIXTURES / "personas" / "p01"
    doc = next(d for _, d in PHOTOS if d["id"] == "drivers_licence-photo-blur")
    fields = read(base, doc)
    pat = [f for f in fields if f.extractor == ocr_patterns.DL]
    assert {f.name for f in pat} >= {"licenceNumber", "name", "dateOfBirth", "expiryDate"}
    assert all(f.confidence == ocr_patterns.PATTERN_CONFIDENCE for f in pat)
    assert len({f.name for f in fields}) == len(fields)


def test_patterns_never_run_on_a_pdf_text_layer():
    base = goldens.FIXTURES / "personas" / "p01"
    for t, name in (("drivers_licence", "drivers_licence"), ("passport", "passport")):
        fields = EXTRACTORS[t](name, load(base / "textlayer" / f"{name}.json"))
        assert not [f for f in fields if f.extractor.startswith("pattern/")]


def test_an_ontario_licence_number_starts_with_a_letter():
    assert ocr_patterns.licence_number("08381-92918-55804") == "O8381-92918-55804"
    assert ocr_patterns.licence_number("B7571-17839-10523") == "B7571-17839-10523"
    assert ocr_patterns.licence_number("B7571-17839-1052") is None


def test_a_postal_code_is_repaired_by_position_or_refused():
    assert ocr_patterns.postal("OTTAWA, ON KIV 0Z9") == "OTTAWA, ON K1V 0Z9"
    assert ocr_patterns.postal("TORONTO, ON M4K") is None
    assert ocr_patterns.postal("MISSISSAUGA, ON L5B 0Z8") == "MISSISSAUGA, ON L5B 0Z8"


def test_a_label_read_address_gets_its_postal_code_repaired_too():
    """A sharp photo: the label pass reads the address, but OCR still reads K1V as KIV. (Built from the licence's PDF
    layer marked as OCR, with the misread put in.)"""
    base = goldens.FIXTURES / "personas" / "p01"
    tl = load(base / "textlayer" / "drivers_licence.json")
    tl["extractor"] = "ocr/test@1"
    for w in tl["pages"][0]["words"]:
        if w["text"] == "K1V":
            w["text"] = "KIV"
    by = {f.name: f for f in EXTRACTORS["drivers_licence"]("dl", tl)}
    assert by["address"].value == "57 JUNIPER HOLLOW CRESCENT, OTTAWA, ON K1V 0Z9"
    tl["extractor"] = "pypdf@x"  # a PDF is never repaired: what it says is what it says
    by = {f.name: f for f in EXTRACTORS["drivers_licence"]("dl", tl)}
    assert by["address"].value.endswith("ON KIV 0Z9")
