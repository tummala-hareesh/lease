"""B6d: the Ontario licence back (PDF417, AAMVA DL/ID) read by the self-host. Mirrors tests/pipeline-barcode.test.js.

    extractors/aamva.py     parse(text) -> {"iin", "elements"} | None; fields(doc_id, text) -> barcode* Fields
    barcode.py              decode(content) -> {"engine", "format", "text", "angle"} | None: zxing-cpp, and on a miss
                            the same image rotated by +-2..+-20 degrees (research 08: the PDF417 detector tolerates ~2)
    fixtures_gen/dl_back.py the synthetic back card: AAMVA payload from the persona's licence (+ variant overrides)
"""
from __future__ import annotations

import io
import json

import pytest
from PIL import Image

from lease_pipeline import barcode
from lease_pipeline.contract import Document
from lease_pipeline.extractors import aamva
from lease_pipeline.fixtures_gen import dl_back, ids
from lease_pipeline.fixtures_gen.persona import seed_personas
from lease_pipeline.stages import extract

P01 = next(p for p in seed_personas() if p.id == "p01")
zx = pytest.importorskip("zxingcpp", reason="zxing-cpp (the barcode extra) is not installed")


def test_payload_follows_aamva_and_parses_back():
    text = dl_back.payload(P01)
    assert text.startswith("@\n\x1e\rANSI 636012")
    a = aamva.parse(text)
    assert a["iin"] == "636012"
    el = a["elements"]
    assert el["DAQ"] == P01.drivers_licence.number.replace("-", "")
    assert el["DCS"] == "BELANGER" and el["DBB"] == P01.identity.date_of_birth.strftime("%Y%m%d")


def test_fields_from_the_payload():
    f = {x.name: x for x in aamva.fields("dl-back", dl_back.payload(P01))}
    i, lic = P01.identity, P01.drivers_licence
    assert f["barcodeLicenceNumber"].value == lic.number
    assert f["barcodeSurname"].value == "BELANGER"
    assert f["barcodeGivenNames"].value == "EMILIE JOSEE"
    assert f["barcodeDateOfBirth"].value == i.date_of_birth.isoformat()
    assert f["barcodeIssueDate"].value == lic.issue_date.isoformat()
    assert f["barcodeExpiryDate"].value == lic.expiry_date.isoformat()
    assert f["barcodeSex"].value == i.sex
    assert all(x.extractor == aamva.EXTRACTOR and x.confidence == 1.0 for x in f.values())


def test_overrides_change_the_payload_only():
    text = dl_back.payload(P01, {"DBD": "20210105", "DAG": "1 OLD ROAD"})
    el = aamva.parse(text)["elements"]
    assert (el["DBD"], el["DAG"], el["DAQ"]) == ("20210105", "1 OLD ROAD", P01.drivers_licence.number.replace("-", ""))


@pytest.mark.parametrize("text", ["", "hello", "@\n\x1e\rANSI 63601", "@\n\x1e\rANSI 636012100001DL00310009"])
def test_not_aamva(text):
    assert aamva.parse(text) is None and aamva.fields("d", text) == []


def test_us_date_order():
    """AAMVA: Canadian jurisdictions write CCYYMMDD, US ones MMDDCCYY."""
    assert aamva.date("19910623") == "1991-06-23" and aamva.date("06231991") == "1991-06-23"
    assert aamva.date("1991062") is None and aamva.date("19911323") is None


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def test_decode_straight_and_tilted_backs():
    card = dl_back.card(P01)
    plain = barcode.decode(_png(card))
    assert plain["text"] == dl_back.payload(P01) and plain["angle"] == 0 and plain["format"] == "PDF417"
    assert plain["engine"].startswith("barcode/zxing-cpp@")
    tilted = barcode.decode(ids.photo_tilt(card, "p01:drivers_licence-back"))
    assert tilted is not None and tilted["text"] == dl_back.payload(P01)


def test_the_sweep_is_what_reads_a_tilted_back():
    img = dl_back.card(P01).rotate(9, expand=True, fillcolor=(255, 255, 255))
    assert barcode.decode(_png(img), angles=()) is None
    r = barcode.decode(_png(img))
    assert r is not None and r["angle"] != 0


def test_no_barcode():
    assert barcode.decode(_png(Image.new("RGB", (400, 300), (255, 255, 255)))) is None
    assert barcode.decode(b"not an image") is None


def test_extract_reads_the_back_of_a_licence():
    doc = Document(id="b", type="drivers_licence", type_confidence=1.0, source="image", sha256="0" * 64, pages=1)
    code = {"engine": "barcode/zxing-cpp@test", "format": "PDF417", "text": dl_back.payload(P01), "angle": 0}
    got = extract.run(doc, None, textlayer=None, barcode=code)
    names = {f.name for f in got}
    assert "barcodeLicenceNumber" in names and "text" not in names  # read: no abstention
    assert all(f.extractor == "barcode/zxing-cpp@test+" + aamva.EXTRACTOR for f in got)
    assert extract.run(doc.model_copy(update={"type": "passport"}), None, textlayer=None, barcode=code)[0].name == "mrz"


def test_engine_off(monkeypatch):
    monkeypatch.setenv("LEASE_BARCODE", "off")
    barcode._reset()
    try:
        assert barcode.engine() is None and barcode.read(_png(dl_back.card(P01))) is None
    finally:
        barcode._reset()


def test_fixture_barcode_files_match_a_fresh_decode():
    """fixtures/**/barcode/<doc>.json (make barcode-fixtures) are what zxing-cpp reads from each back photo."""
    from lease_pipeline.goldens import FIXTURES
    n = 0
    for path in sorted(FIXTURES.glob("*/*/barcode/*.json")):
        got = json.loads(path.read_text(encoding="utf-8"))
        img = next(path.parent.parent.glob(f"docs/{path.stem}.*"))
        fresh = barcode.decode(img.read_bytes())
        assert fresh is not None and (fresh["text"], fresh["angle"]) == (got["text"], got["angle"]), path
        n += 1
    assert n >= 10
