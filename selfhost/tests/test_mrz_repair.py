"""B6c: MRZ repair for OCR'd passports (research 08 rec. 3; BUILD-ORDER B6c). OCR reads about half of MRZ lines
exactly; most slips are look-alikes in the wrong class of position (1/I, 0/O, |) and filler runs one '<' short or long.

    repair_td3(line1, line2) -> Td3 | None
        lines   the two 44-character lines, characters repaired by position class (letters, digits, either)
        repaired  line-2 positions that were changed or inserted (the check digits cover line 2 only)
        names_ok  False when line 1 held a character that cannot be repaired (a lower-case letter, a symbol that is
                  not a look-alike): the names are then not read from the MRZ

The rules then trust a failed check digit only when nothing it covers was repaired (tests/test_rules_mrz_ocr.py).
"""
from __future__ import annotations

import pytest

from lease_pipeline.extractors.mrz_repair import SPANS, repair_td3

L1 = "P<CANBELANGER<<EMILIE<JOSEE<<<<<<<<<<<<<<<<<"
L2 = "VX593731<4CAN9106237F2905017<<<<<<<<<<<<<<02"


def test_clean_lines_pass_through():
    r = repair_td3(L1, L2)
    assert (r.lines, r.repaired, r.names_ok) == ((L1, L2), (), True)


def test_names_needing_a_repair_are_not_trusted():
    """EM1L1|E is EMILIE read with two characters for one I: a per-character repair gives EMILIIE, wrong with nothing
    to show it. Line 2 is still repaired and used."""
    r = repair_td3("P<CANBELANGER<<EM1L1|E<}0SEE<<<<<<<<<<<<<<<<<", L2)
    assert r.lines[1] == L2 and not r.names_ok
    assert not repair_td3("p<CANZHANG<dWE1L|N<<<<<<<<<<<<<<<<<<<<<<<<<<", "VM449840<8CAN7903177<3102101<<<<<<<<<<<<<<04").names_ok


def test_lower_case_p_and_spaces_are_fine():
    r = repair_td3("p<CANMACPHERSON<<ROBERT<JAMES<<<<<<<<<<< <<<<", "NG482136<5CAN7201301M2707130<<<<<<<<<<<<<<06")
    assert r.lines[0] == "P<CANMACPHERSON<<ROBERT<JAMES<<<<<<<<<<<<<<<" and r.names_ok


def test_letters_in_digit_positions_are_repaired_and_recorded():
    r = repair_td3(L1, "VX593731<4CAN91O6237F29O5017<<<<<<<<<<<<<<02")
    assert r.lines[1] == L2 and r.repaired == (15, 23)


def test_a_digit_in_the_nationality_is_a_letter():
    r = repair_td3("P<UTOGONCALVES<<J0ANA<BEATR1Z<<<<<<<<<<<<<<<", "LA081592<0UT09805116F3301155<<<<<<<<<<<<<<08")
    assert r.lines[1] == "LA081592<0UTO9805116F3301155<<<<<<<<<<<<<<08"
    assert r.repaired == (12,) and not r.names_ok  # J0ANA, BEATR1Z


@pytest.mark.parametrize("filler,inserted", [(13, (41,)), (15, ())])
def test_a_filler_run_one_short_or_long_is_fixed(filler, inserted):
    r = repair_td3(L1, "VX593731<4CAN9106237F2905017" + "<" * filler + "02")
    assert r.lines[1] == L2 and r.repaired == inserted


def test_line_one_filler_is_padded_or_trimmed():
    assert repair_td3(L1[:-2], L2).lines[0] == L1
    assert repair_td3(L1 + "<<", L2).lines[0] == L1


def test_not_an_mrz():
    assert repair_td3("PASSPORT / PASSEPORT", L2) is None
    assert repair_td3(L1, "VX593731<4CAN9106237F2905017") is None  # no filler run to stretch
    assert repair_td3(L1, "VX5937#1<4CAN9106237F2905017<<<<<<<<<<<<<<02") is None  # not a look-alike


def test_spans_follow_icao_9303_td3():
    assert SPANS["document number"] == tuple(range(0, 10))
    assert SPANS["composite"] == tuple([*range(0, 10), *range(13, 20), *range(21, 44)])


# ---- the passport extractor on OCR layers (fixture photos: RapidOCR) ----
import json  # noqa: E402
from pathlib import Path  # noqa: E402

from lease_pipeline.extractors import EXTRACTORS  # noqa: E402
from lease_pipeline.goldens import FIXTURES  # noqa: E402


def _photos():
    for base in sorted([*(FIXTURES / "personas").iterdir(), *(FIXTURES / "variants").iterdir()]):
        for d in json.loads((base / "manifest.json").read_text(encoding="utf-8"))["documents"]:
            if d["type"] == "passport" and d.get("role") == "photo_variant" and (base / "ocr" / f"{d['id']}.json").exists():
                yield base, d


def _fields(base, doc_id, folder):
    layer = json.loads((base / folder / f"{doc_id}.json").read_text(encoding="utf-8"))
    return {f.name: f for f in EXTRACTORS["passport"](doc_id, layer)}


def test_every_fixture_photo_mrz_is_read_and_line_two_matches_the_pdf():
    n = 0
    for base, d in _photos():
        photo, pdf = _fields(base, d["id"], "ocr"), _fields(base, d["of"], "textlayer")
        assert "mrz" in photo, (base.name, d["id"])
        assert photo["mrz"].value.split("\n")[1] == pdf["mrz"].value.split("\n")[1], (base.name, d["id"])
        for k in ("mrzDocumentNumber", "mrzDateOfBirth", "mrzExpiryDate", "mrzNationality", "mrzSex"):
            assert photo[k].value == pdf[k].value, (base.name, d["id"], k)
        if "mrzSurname" in photo:  # only when line 1's names needed no repair
            assert (photo["mrzSurname"].value, photo["mrzGivenNames"].value) == \
                   (pdf["mrzSurname"].value, pdf["mrzGivenNames"].value), (base.name, d["id"])
        n += 1
    assert n >= 12


def test_repaired_positions_are_a_field():
    """1-based ICAO positions of line 2 the repair changed or inserted; no field when nothing was repaired."""
    base = FIXTURES / "personas" / "p06"
    assert _fields(base, "passport-photo-tilt", "ocr")["mrzRepaired"].value == "13"
    assert "mrzRepaired" not in _fields(FIXTURES / "personas" / "p01", "passport-photo-tilt", "ocr")


def test_a_text_pdf_mrz_is_never_repaired():
    f = _fields(FIXTURES / "personas" / "p01", "passport", "textlayer")
    assert "mrzRepaired" not in f and f["mrz"].extractor == "mrz/passport@0.1.0"


# ---- JS = Python: tests/parity/mrz-repair-cases.json (read by tests/pipeline-extract.test.js) ----
PARITY = Path(__file__).resolve().parents[2] / "tests" / "parity" / "mrz-repair-cases.json"
INPUTS = [
    (L1, L2),
    ("P<CANBELANGER<<EM1L1|E<}0SEE<<<<<<<<<<<<<<<<<", L2),
    ("p<CANZHANG<<WE |L |N<<<<<<<<<<<<<<<<<<<<<<<<<<", "VM449840<8CAN7903177<3102101<<<<<<<<<<<<<<04"),
    ("p<CANZHANG<dWE1L|N<<<<<<<<<<<<<<<<<<<<<<<<<<", "VM449840<8CAN7903177<3102101<<<<<<<<<<<<<<04"),
    ("P<UTOGONCALVES<<J0ANA<BEATR1Z<<<<<<<<<<<<<<<", "LA081592<0UT09805116F3301155<<<<<<<<<<<<<<08"),
    (L1, "VX593731<4CAN91O6237F29O5017<<<<<<<<<<<<<<02"),
    (L1, "VX593731<4CAN9106237F2905017" + "<" * 13 + "02"),
    (L1, "VX593731<4CAN9106237F2905017" + "<" * 15 + "02"),
    (L1[:-2], L2), (L1 + "<<", L2),
    ("P<CANMÜLLER<<ANNA<<<<<<<<<<<<<<<<<<<<<<<<<<<", L2),
    ("P<CANSTRASSE«ßANNA<<<<<<<<<<<<<<<<<<<<<<<<<<<", L2),
    (L1, "VX593731<4CAN9106237Q2905017<<<<<<<<<<<<<<02"),
    (L1, "VX593731<4CAN9106237F2905017<<<<<<<<<<<<<<O2"),
    ("PASSPORT / PASSEPORT", L2), (L1, "VX593731<4CAN9106237F2905017"), (L1, "VX5937#1<4CAN9106237F2905017<<<<<<<<<<<<<<02"),
]


def parity_cases() -> dict:
    out = []
    for a, b in INPUTS:
        r = repair_td3(a, b)
        out.append({"line1": a, "line2": b, "expect": None if r is None else
                    {"lines": list(r.lines), "repaired": list(r.repaired), "namesOk": r.names_ok}})
    return {"about": "B6c MRZ repair: JS (js/pipeline/extract.js MRZ_REPAIR) = Python (extractors/mrz_repair.py). "
                     "Written by selfhost/tests/test_mrz_repair.py (LEASE_WRITE_PARITY=1).",
            "spans": {k: list(v) for k, v in SPANS.items()}, "cases": out}


def test_parity_cases_are_current():
    import os
    want = json.dumps(parity_cases(), ensure_ascii=False, indent=1) + "\n"
    if os.environ.get("LEASE_WRITE_PARITY"):
        PARITY.write_text(want, encoding="utf-8")
    assert PARITY.read_text(encoding="utf-8") == want
