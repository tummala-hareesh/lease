"""Bench metrics over the shared fixtures (ADR-007 7d). `make bench-report` prints them.

classify_fixtures(): stage 0 + 1 on every unique fixture document (a variant's unchanged documents point into the
persona folder and are counted once), keyed by the file path relative to fixtures/. Same rows as
tests/parity/classify-fixtures.js produces from the browser stages, so the two can be compared exactly.
"""
from __future__ import annotations

import json
from pathlib import Path

from .stages import admit, classify

ALL_PURPOSES = ("identity", "credit", "references", "income", "employment", "public")
PHOTO_ROW = "photo (no OCR yet)"


def _fixture_docs(root: Path):
    seen: set[str] = set()
    for kind in ("personas", "variants"):
        for base in sorted((root / kind).iterdir()):
            for m in json.loads((base / "manifest.json").read_text(encoding="utf-8"))["documents"]:
                path = (base / m["path"]).resolve()
                key = path.relative_to(root.resolve()).as_posix()
                if key not in seen:
                    seen.add(key)
                    yield key, m, path


def classify_fixtures(root: Path) -> list[dict]:
    rows = []
    for key, m, path in _fixture_docs(root):
        data = path.read_bytes()
        doc = admit.run(data, doc_id=m["id"], consented=ALL_PURPOSES)
        out = classify.run(doc, classify.pdf_text(data) if doc.source != "image" else "")
        rows.append({"key": key, "trueType": m["type"], "source": out.source, "type": out.type,
                     "typeConfidence": out.type_confidence, "typeCues": out.type_cues})
    return rows


def classify_accuracy(rows: list[dict]) -> list[dict]:
    """Per true type: total, correct, accuracy and mean confidence (digital PDFs); photos in one row of their own."""
    groups: dict[str, list[dict]] = {}
    for r in rows:
        groups.setdefault(PHOTO_ROW if r["source"] == "image" else r["trueType"], []).append(r)
    table = []
    for name in sorted(groups, key=lambda n: (n == PHOTO_ROW, n)):
        g = groups[name]
        correct = sum(r["type"] == (r["trueType"] if name != PHOTO_ROW else "unknown") for r in g)
        table.append({"type": name, "total": len(g), "correct": correct,
                      "accuracy": correct / len(g), "meanConfidence": sum(r["typeConfidence"] for r in g) / len(g)})
    return table


def format_classify_table(table: list[dict]) -> str:
    lines = ["Stage 1 classify accuracy (fixtures, unique files; photos expected 'unknown' until OCR in B6)", "",
             "| type | files | correct | accuracy | mean confidence |", "|---|---:|---:|---:|---:|"]
    for r in table:
        lines.append(f"| {r['type']} | {r['total']} | {r['correct']} | {r['accuracy']:.0%} | "
                     f"{r['meanConfidence']:.2f} |")
    pdf = [r for r in table if r["type"] != PHOTO_ROW]
    tot, ok = sum(r["total"] for r in pdf), sum(r["correct"] for r in pdf)
    lines.append(f"| **all digital PDFs** | {tot} | {ok} | {ok / tot:.0%} | |" if tot else "")
    return "\n".join(lines)
