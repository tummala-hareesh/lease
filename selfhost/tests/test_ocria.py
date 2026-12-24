"""OCRia-nano as the photo reader (LEASE_OCR_ENGINE=ocria-nano): box conversion, MRZ lines from RapidOCR, fallback."""
from __future__ import annotations

import io
import math
from types import SimpleNamespace as NS

import pytest
from PIL import Image

from lease_pipeline import goldens, ocr
from lease_pipeline.contract import Document
from lease_pipeline.stages import extract


def item(text, x, y, w, h, words=(), conf=0.9):
    return NS(text=text, x=x, y=y, width=w, height=h, confidence=conf, words=[NS(x=a, y=b, width=c, height=d)
                                                                               for a, b, c, d in words])


def test_level_items_keep_their_box_in_pixels():
    (ln,) = ocr.ocria_lines([item("AB CD", 10, 20, 100, 10, [(10, 20, 40, 10), (60, 20, 50, 10)])], 2)
    assert ln["text"] == "AB CD" and ln["score"] == 0.9
    assert ln["box"] == [[20, 40], [220, 40], [220, 60], [20, 60]]


@pytest.mark.parametrize("deg", [6, -6])
def test_a_tilted_line_gets_its_own_width_height_and_angle_back(deg):
    th, w, h = math.radians(deg), 200, 12
    W, H = w * math.cos(th) + h * abs(math.sin(th)), w * abs(math.sin(th)) + h * math.cos(th)
    dy = 80 * math.sin(th)
    words = [(100 - 80 * math.cos(th) - 15, 100 - dy - 8, 30, 16), (100 + 80 * math.cos(th) - 15, 100 + dy - 8, 30, 16)]
    (ln,) = ocr.ocria_lines([item("A LONG LINE", 100 - W / 2, 100 - H / 2, W, H, words)], 1)
    assert ocr.page_angle([ln["box"]]) == pytest.approx(deg, abs=0.01)
    assert math.dist(*ln["box"][:2]) == pytest.approx(w) and math.dist(ln["box"][0], ln["box"][3]) == pytest.approx(h)


class Rapid:
    name = "ocr/rapidocr@9"
    calls = 0

    def lines(self, content):
        self.calls += 1
        box = [[10, 80], [190, 80], [190, 90], [10, 90]]
        return 200, 100, [{"text": "SURNAME", "score": 1.0, "box": box}, {"text": "P<CANX<<Y<<<", "score": 1.0, "box": box}]


def engine(items, mrz):
    e = object.__new__(ocr.OcriaEngine)
    e._mrz, e.name = mrz, "ocr/ocria-nano@t"
    e._eng = NS(parse=lambda b: NS(pages=[NS(width=100, height=50, text_items=items)]))
    return e


def png():
    b = io.BytesIO()
    Image.new("RGB", (200, 100)).save(b, "PNG")
    return b.getvalue()


def test_passport_mrz_lines_come_from_rapidocr_and_the_rest_from_ocria():
    r = Rapid()
    w, h, lines = engine([item("PASSPORT", 5, 5, 40, 5), item("P<CAN<<", 5, 40, 90, 5)], r).lines(png())
    assert (w, h) == (200, 100)
    assert [ln["text"] for ln in lines] == ["PASSPORT", "P<CANX<<Y<<<"]


def test_other_documents_never_call_rapidocr():
    r = Rapid()
    engine([item("DRIVER'S LICENCE", 5, 5, 60, 5)], r).lines(png())
    assert r.calls == 0


def test_ocria_mrz_is_kept_when_rapidocr_finds_none():
    r = Rapid()
    r.lines = lambda content: (200, 100, [])
    _, _, lines = engine([item("P<CAN<<", 5, 40, 90, 5)], r).lines(png())
    assert [ln["text"] for ln in lines] == ["P<CAN<<"]


def test_asked_for_but_not_installed_falls_back_and_the_name_says_so(monkeypatch):
    monkeypatch.setenv("LEASE_OCR_ENGINE", "ocria-nano")
    monkeypatch.setattr(ocr, "_engine", ocr.UNSET)
    monkeypatch.setattr(ocr, "ocria_available", lambda: False)
    monkeypatch.setattr(ocr, "available", lambda: True)
    monkeypatch.setattr(ocr, "RapidEngine", lambda d: Rapid())
    assert ocr.engine_name() == "rapidocr@9"


@pytest.mark.skipif(not (ocr.available() and ocr.ocria_available()),
                    reason="needs --extra ocr --extra ocria and `lit models pull ocria-nano`")
def test_the_real_engine_reads_a_tilted_passport_with_its_mrz():
    eng = ocr.OcriaEngine(ocr.RapidEngine(ocr.model_dir()))
    base = goldens.FIXTURES / "personas" / "p01"
    w, h, lines = eng.lines((base / "docs" / "passport-photo-tilt.jpg").read_bytes())
    tl = ocr.layer_from_lines("ph", "0" * 64, w, h, lines, eng.name, unclip=0)
    doc = Document(id="ph", type="passport", type_confidence=1.0, source="image", sha256="0" * 64)
    by = {f.name: f for f in extract.run(doc, textlayer=tl)}
    assert by["surname"].value == "BÉLANGER"
    assert by["mrzDocumentNumber"].value == "VX593731" and by["mrzCheckComposite"].value is True
    assert by["mrz"].extractor.startswith("ocr/ocria-nano@")
