"""B6b: OCR for photos (research 08, ADR-003 a). OCR output becomes the shared text-layer shape, so stages 2-3 read a
photo like a PDF text layer; every Field read from OCR names the engine in `extractor` ("ocr/<engine>+<extractor>").

    lease_pipeline.ocr.layer_from_lines(doc_id, sha256, width, height, lines, engine) -> text layer
    lease_pipeline.ocr.read(doc_id, content) -> text layer | None    (None: no OCR engine here -> stage 2 abstains)
    fixtures/**/ocr/<doc>.json    RapidOCR's layer for each fixture photo (`make ocr-fixtures`); the goldens and the
                                  JS tests read these, so JS = Python stays exact on the fixtures.

Shared word-splitting cases: tests/parity/ocr-layer-cases.json (js/pipeline/ocr-layer.js must give the same).
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from lease_pipeline import goldens, ocr, pipeline
from lease_pipeline.contract import Document
from lease_pipeline.stages import extract

REPO = Path(__file__).resolve().parents[2]
CASES = REPO / "tests" / "parity" / "ocr-layer-cases.json"


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def line(text, box, score=0.99):
    return {"text": text, "score": score, "box": box}


# ---------------------------------------------------------------- lines -> text layer

def test_a_level_line_splits_into_words_by_character_share():
    tl = ocr.layer_from_lines("d", "ab", 200, 100, [line("AB CD", [[10, 20], [110, 20], [110, 40], [10, 40]])], "ocr/x@1",
                              unclip=0)
    assert tl["docId"] == "d" and tl["sha256"] == "ab" and tl["extractor"] == "ocr/x@1" and tl["numPages"] == 1
    assert tl["info"] is None
    (pg,) = tl["pages"]
    assert (pg["page"], pg["width"], pg["height"], pg["text"], pg["deskew"]) == (1, 200, 100, "AB CD", 0.0)
    # 2 + 0.5 + 2 = 4.5 units over 100 px: AB = 0..44.4, space, CD = 55.6..100
    assert pg["words"] == [{"text": "AB", "bbox": [10.0, 20.0, 54.4, 40.0], "line": 0},
                           {"text": "CD", "bbox": [65.6, 20.0, 110.0, 40.0], "line": 0}]


def test_words_on_a_tilted_line_get_their_own_small_boxes():
    # 10 px rise over 100 px on a level page (two level lines outvote it): each word's box only covers its own share
    level = [line("LEVEL LINE", [[0, 200 + i], [200, 200 + i], [200, 210 + i], [0, 210 + i]]) for i in (0, 40)]
    tl = ocr.layer_from_lines("d", "", 300, 300, [line("AAAA BBBB", [[0, 10], [90, 0], [90, 20], [0, 30]]), *level],
                              "ocr/x@1", unclip=0)
    a, b = tl["pages"][0]["words"][:2]
    assert a["bbox"][1] > 5 and b["bbox"][3] < 25
    assert a["bbox"][2] < b["bbox"][0]


def test_the_detectors_padding_is_taken_off_the_line_box():
    """PP-OCR's detector grows each text box by d = unclip * w * h / (2 (w + h)) on every side (unclip 1.6): a 200 x 20
    text line comes back 232.7 x 52.7. Undone, label and value lines 20 px apart stay apart."""
    d = 1.6 * 200 * 20 / (2 * 220)
    W, H = 200 + 2 * d, 20 + 2 * d
    tl = ocr.layer_from_lines("d", "", 400, 400, [line("ABCD", [[50 - d, 50 - d], [50 - d + W, 50 - d],
                                                                [50 - d + W, 50 - d + H], [50 - d, 50 - d + H]])],
                              "ocr/x@1")
    assert tl["pages"][0]["words"][0]["bbox"] == [50.0, 50.0, 250.0, 70.0]


def test_a_tilted_photo_is_deskewed_so_rows_stay_rows():
    """Two rows 30 px apart on a photo turned 8 degrees: after deskewing (the median angle of the long lines), the
    rows' word boxes no longer overlap vertically, and the page records the angle it took off."""
    import math
    a = math.radians(8)

    def rot(x, y):
        return [x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)]
    rows = [line("FIRST ROW OF TEXT", [rot(100, 100), rot(400, 100), rot(400, 120), rot(100, 120)]),
            line("SECOND ROW OF TEXT", [rot(100, 150), rot(400, 150), rot(400, 170), rot(100, 170)])]
    tl = ocr.layer_from_lines("d", "", 600, 600, rows, "ocr/x@1", unclip=0)
    pg = tl["pages"][0]
    assert pg["deskew"] == 8.0
    first = [w for w in pg["words"] if w["text"] in ("FIRST", "ROW", "OF", "TEXT")][:4]
    second = [w for w in pg["words"] if w["text"] == "SECOND"]
    assert max(w["bbox"][3] for w in first) < second[0]["bbox"][1]


def test_watermark_sized_text_is_dropped():
    """A line more than 2.5x as tall as the median line (a big diagonal SPECIMEN stamp) is not document text."""
    rows = [line(f"ROW {i}", [[10, 30 * i], [200, 30 * i], [200, 30 * i + 16], [10, 30 * i + 16]]) for i in range(1, 5)]
    rows.append(line("MEN", [[50, 40], [250, 40], [250, 140], [50, 140]]))
    tl = ocr.layer_from_lines("d", "", 400, 400, rows, "ocr/x@1", unclip=0)
    assert "MEN" not in tl["pages"][0]["text"]
    assert len(tl["pages"][0]["words"]) == 8


def test_words_keep_their_ocr_line_so_a_line_is_one_column_segment():
    """Words of one OCR line are one phrase: the layout never splits them into column segments, whatever the gaps
    the character-share estimate leaves; separate OCR lines on one row still split."""
    from lease_pipeline.extractors.layout import build_lines
    tl = ocr.layer_from_lines("d", "", 900, 100, [
        line("402 LARKSPUR AVENUE", [[10, 10], [400, 10], [400, 22], [10, 22]]),
        line("4b EXP", [[600, 10], [700, 10], [700, 22], [600, 22]])], "ocr/x@1", unclip=0)
    assert [w["line"] for w in tl["pages"][0]["words"]] == [0, 0, 0, 1, 1]
    (ln,) = build_lines(tl)
    assert [s.text for s in ln.segments] == ["402 LARKSPUR AVENUE", "4b EXP"]


def test_lines_join_with_newlines_and_empty_text_is_dropped():
    tl = ocr.layer_from_lines("d", "", 100, 100, [line(" X ", [[0, 0], [10, 0], [10, 5], [0, 5]]),
                                                 line("  ", [[0, 9], [10, 9], [10, 14], [0, 14]]),
                                                 line("Y", [[0, 20], [10, 20], [10, 25], [0, 25]])], "ocr/x@1")
    assert tl["pages"][0]["text"] == "X\nY"
    assert [w["text"] for w in tl["pages"][0]["words"]] == ["X", "Y"]


def test_shared_cases_match():
    for c in load(CASES)["cases"]:
        i = c["input"]
        assert ocr.layer_from_lines(i["docId"], i["sha256"], i["width"], i["height"], i["lines"], i["engine"],
                                    unclip=i["unclip"]) == c["expect"], c["name"]


# ---------------------------------------------------------------- engine + stage 2

class FakeEngine:
    name = "ocr/fake@1"

    def __init__(self, lines):
        self._lines, self.calls = lines, 0

    def lines(self, content: bytes):
        self.calls += 1
        return 400, 300, self._lines


DL_LINES = [line("DRIVER'S LICENCE / PERMIS DE CONDUIRE", [[10, 10], [300, 10], [300, 24], [10, 24]])]


def test_read_uses_the_engine_and_records_its_name(monkeypatch):
    eng = FakeEngine(DL_LINES)
    monkeypatch.setattr(ocr, "_engine", eng)
    tl = ocr.read("dl", b"jpegbytes")
    assert eng.calls == 1
    assert tl["extractor"] == "ocr/fake@1" and tl["sha256"] == hashlib.sha256(b"jpegbytes").hexdigest()
    assert tl["pages"][0]["text"].startswith("DRIVER'S LICENCE")


def test_read_without_an_engine_is_none(monkeypatch):
    monkeypatch.setattr(ocr, "_engine", None)
    monkeypatch.setattr(ocr, "engine", lambda: None)
    assert ocr.read("dl", b"x") is None


def test_tests_replay_the_committed_ocr_lines(fixture_ocr):
    base = goldens.FIXTURES / "personas" / "p01"
    want = load(base / "ocr" / "passport-photo-blur.json")
    got = ocr.read("passport-photo-blur", (base / "docs" / "passport-photo-blur.jpg").read_bytes())
    assert got == {k: v for k, v in want.items() if k != "lines"}


def test_ocr_can_be_switched_off(monkeypatch):
    monkeypatch.setenv("LEASE_OCR", "off")
    monkeypatch.setattr(ocr, "_engine", ocr.UNSET)
    assert ocr.engine() is None


def _photo(doc_type="passport"):
    return Document(id="ph", type=doc_type, type_confidence=1.0, source="image", sha256="0" * 64)


def test_a_photo_with_an_ocr_layer_is_extracted_and_names_the_engine():
    base = goldens.FIXTURES / "personas" / "p01"
    tl = load(base / "ocr" / "passport-photo-tilt.json")
    fields = extract.run(_photo(), textlayer=tl)
    by = {f.name: f for f in fields}
    assert by["surname"].value and by["dateOfBirth"].value
    assert all(f.extractor.startswith(tl["extractor"] + "+") for f in fields)
    assert tl["extractor"].startswith("ocr/")


def test_a_photo_without_an_ocr_layer_still_abstains():
    (f,) = extract.run(_photo(), textlayer=None)
    assert f.extractor == extract.NEEDS_OCR and f.value is None


# ---------------------------------------------------------------- fixtures

PHOTOS = [(b, d) for b in goldens.bases() for d in load(b / "manifest.json")["documents"]
          if not d["path"].endswith(".pdf")]


def test_there_are_fixture_photos():
    assert len(PHOTOS) >= 30


@pytest.mark.parametrize("base,doc", PHOTOS, ids=lambda x: x["id"] if isinstance(x, dict) else x.name)
def test_every_fixture_photo_has_a_current_ocr_layer(base, doc):
    p = (base / ocr.ocr_path(doc["path"])).resolve()
    tl = load(p)
    assert tl["docId"] == doc["id"]
    assert tl["sha256"] == hashlib.sha256((base / doc["path"]).resolve().read_bytes()).hexdigest()
    assert tl["extractor"].startswith("ocr/rapidocr@")
    assert tl["pages"][0]["words"]


def test_ocr_path_mirrors_docs_path():
    assert ocr.ocr_path("docs/passport-photo-tilt.jpg") == "ocr/passport-photo-tilt.json"
    assert ocr.ocr_path("../../personas/p01/docs/x.png") == "../../personas/p01/ocr/x.json"


def test_goldens_feed_each_photo_its_ocr_layer():
    files = goldens.fixture_files(goldens.FIXTURES / "personas" / "p01")
    photo = next(f for f in files if f["id"] == "passport-photo-tilt")
    assert photo["textlayer"]["extractor"].startswith("ocr/")


def test_read_document_runs_ocr_on_a_photo(monkeypatch):
    base = goldens.FIXTURES / "personas" / "p01"
    tl = load(base / "ocr" / "drivers_licence-photo-blur.json")
    eng = FakeEngine(None)
    eng.lines = lambda content: (tl["pages"][0]["width"], tl["pages"][0]["height"], None)
    monkeypatch.setattr(ocr, "read", lambda doc_id, content: {**tl, "docId": doc_id})
    r = pipeline.read_document({"id": "dl", "content": (base / "docs" / "drivers_licence-photo-blur.jpg").read_bytes(),
                                "type": "drivers_licence"}, consent=goldens.CONSENT)
    assert any(f.value for f in r["fields"])
    assert all(f.extractor.startswith("ocr/") for f in r["fields"])


# ---------------------------------------------------------------- the real engine (skipped without models)

@pytest.mark.skipif(not ocr.available(), reason="RapidOCR or its pinned models not installed (uv sync --extra ocr; "
                                                 "python -m lease_pipeline.ocr --fetch)")
def test_rapidocr_reads_a_fixture_photo_like_its_committed_layer(monkeypatch):
    monkeypatch.setattr(ocr, "_engine", ocr.RapidEngine(ocr.model_dir()))
    base = goldens.FIXTURES / "personas" / "p01"
    want = load(base / "ocr" / "passport-photo-tilt.json")
    got = ocr.read("passport-photo-tilt", (base / "docs" / "passport-photo-tilt.jpg").read_bytes())
    a = {w["text"] for w in got["pages"][0]["words"]}
    b = {w["text"] for w in want["pages"][0]["words"]}
    assert len(a & b) / len(a | b) >= 0.9
