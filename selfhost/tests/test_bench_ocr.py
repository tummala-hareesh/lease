"""B6b acceptance: `make bench-report` has a field-accuracy table for photos (per type and degradation; printed fields
and MRZ apart), read from the committed OCR layers (RapidOCR), against what the same document's PDF gives."""
from __future__ import annotations

from lease_pipeline import bench_ocr


def test_photo_accuracy_rows():
    rows = bench_ocr.photo_accuracy()
    keys = {(r["type"], r["degradation"], r["part"]) for r in rows}
    assert ("drivers_licence", "blur", "printed") in keys and ("passport", "tilt", "mrz") in keys
    for r in rows:
        assert 0 <= r["exact"] <= r["read"] <= r["total"] and r["wrong"] <= r["read"]


def test_no_photo_field_gets_another_fields_value():
    assert all(r["wrong"] == 0 for r in bench_ocr.photo_accuracy() if r["part"] == "printed")


def test_report_is_a_markdown_table():
    md = bench_ocr.photo_report()
    assert md.startswith("## Photos (B6b)") and "| drivers_licence | blur | printed |" in md
