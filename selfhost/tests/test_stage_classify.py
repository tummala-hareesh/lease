"""B5 stage 1 Classify (ADR-002): rules first over the text layer (bilingual cues, MRZ line), typeConfidence 0-1,
matched cues kept for the evidence file, user override always wins. Golden: every persona and variant PDF is
classified as the type in expected/documents.json (100% on digital PDFs); the rules equal js/pipeline's."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path

import pytest

from lease_pipeline import bench
from lease_pipeline.contract import Document
from lease_pipeline.stages import admit, classify

REPO = Path(__file__).resolve().parents[2]
FIX = REPO / "fixtures"
BASES = sorted([*(FIX / "personas").iterdir(), *(FIX / "variants").iterdir()])
ALL = ("identity", "credit", "references", "income", "employment", "public")


def stub(source: str = "pdf_text") -> Document:
    return Document(id="d1", type="unknown", type_confidence=0.0, source=source, sha256="0" * 64, pages=1)


def text_of(base: Path, m: dict) -> str | None:
    if not m["path"].endswith(".pdf"):
        return None
    rel = m["path"].replace("docs/", "textlayer/")[:-4] + ".json"
    tl = json.loads((base / rel).resolve().read_text(encoding="utf-8"))
    return "\n".join(p["text"] for p in tl["pages"])


def fixture_docs():
    for base in BASES:
        expected = {d["id"]: d for d in json.loads((base / "expected" / "documents.json").read_text())}
        for m in json.loads((base / "manifest.json").read_text())["documents"]:
            yield base, m, expected[m["id"]]


def test_rules_equal_the_js_rules():
    src = (REPO / "js" / "pipeline" / "classify-rules.js").read_text(encoding="utf-8")
    m = re.search(r"const LEASE_CLASSIFY_RULES = (\{.*?\n\});", src, re.S)
    assert m and json.loads(m.group(1)) == classify.RULES


def test_every_rule_compiles_and_targets_contract_types():
    from typing import get_args
    from lease_pipeline.contract.models import DocumentType
    types = set(get_args(DocumentType))
    assert classify.RULES["typeOrder"] and set(classify.RULES["typeOrder"]) <= types
    cues = [r["cue"] for r in classify.RULES["rules"]]
    assert len(cues) == len(set(cues)), "cue ids are unique"
    for r in classify.RULES["rules"]:
        re.compile(r["pattern"])
        assert set(r["types"]) <= types and r["on"] in ("text", "line") and r["weight"] > 0


@pytest.mark.parametrize("text,expected", [
    ("PASSPORT / PASSEPORT\nP<CANDOE<<JANE<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nAB123456<4CAN9001011F3001017<<<<<<<<<<<<<<02",
     "passport"),
    ("ONTARIO DRIVER'S LICENCE / PERMIS DE CONDUIRE\nDOB 1990/01/01\nCLASS G EXP 2030/01/01", "drivers_licence"),
    ("PERMIS DE CONDUIRE\nDate de naissance 1990-01-01", "drivers_licence"),
    ("Permanent Resident Card / Carte de résident permanent\nDate of birth", "pr_card"),
    ("Earnings Statement\nPay Period 2026-03-01 to 2026-03-14\nGross Pay 2,400.00\nNet Pay 1,859.13", "payslip"),
    ("Bulletin de paie\nSalaire brut 2 400,00\nSalaire net 1 859,13\nPériode de paie", "payslip"),
    ("Chequing Account Statement\nStatement period 2026-01-01 to 2026-01-31\nOpening balance 1.00\n"
     "Closing balance 2.00", "bank_statement"),
    ("Relevé de compte\nSolde d'ouverture 1,00\nSolde de clôture 2,00\nPériode du relevé", "bank_statement"),
    ("To whom it may concern:\nThis letter confirms that Jane Doe is employed full-time.\nSincerely,",
     "employment_letter"),
    ("À qui de droit,\nNous confirmons que Jane Doe est à notre emploi à temps plein.\nVeuillez agréer",
     "employment_letter"),
    ("Equifax Canada\nCredit Report\nCredit score 712\nTrade lines", "credit_report"),
    ("Canada Revenue Agency\nNotice of Assessment\nLine 15000 Total income", "notice_of_assessment"),
    ("Agence du revenu du Canada\nAvis de cotisation\nLigne 15000 Revenu total", "notice_of_assessment"),
    ("T4 Statement of Remuneration Paid\nBox 14 Employment income", "t4"),
    ("T4 État de la rémunération payée\nCase 14 Revenus d'emploi", "t4"),
    ("Residential Tenancy Agreement (Standard Form of Lease)\nLandlord\nTenant\nRental unit", "previous_lease"),
    ("Grocery list: eggs, milk", "unknown"),
    ("", "unknown"),
])
def test_classifies_bilingual_cues(text, expected):
    doc = classify.run(stub(), text)
    assert doc.type == expected, (text, doc.type_cues)
    assert 0 <= doc.type_confidence <= 1
    if expected == "unknown":
        assert doc.type_confidence == 0.0 and doc.type_cues == []
    else:
        assert doc.type_confidence >= 0.5 and doc.type_cues


def test_out_of_scope_records_do_not_become_a_lease():
    """A court or police record that mentions landlord/tenant stays unknown (no contract type for it)."""
    text = "Ontario Courts Public Portal\nCivil case search\nLandlord v. Tenant\nCourt file number 123"
    assert classify.run(stub(), text).type == "unknown"


def test_cues_are_recorded_for_the_evidence_file():
    doc = classify.run(stub(), "Earnings Statement\nNet Pay 1.00\nGross Pay 2.00\nPay Date 2026-01-01")
    assert {"payslip:earnings_statement", "payslip:net_pay", "payslip:gross_pay", "payslip:pay_date"} <= \
        set(doc.type_cues)
    assert doc.type_overridden_by_user is False


def test_confidence_is_higher_with_more_and_clearer_cues():
    weak = classify.run(stub(), "Net pay\nGross pay\nDeductions")
    strong = classify.run(stub(), "Earnings statement\nNet pay\nGross pay\nDeductions\nPay period\nPay date\nYTD")
    mixed = classify.run(stub(), "Net pay\nGross pay\nDeductions\nOpening balance")
    assert weak.type == strong.type == mixed.type == "payslip"
    assert strong.type_confidence > weak.type_confidence > mixed.type_confidence


def test_user_override_always_wins():
    doc = classify.run(stub(), "Earnings statement\nNet pay\nGross pay", override="bank_statement")
    assert (doc.type, doc.type_confidence, doc.type_overridden_by_user) == ("bank_statement", 1.0, True)
    assert doc.type_cues == ["user_override"]
    again = classify.run(doc, "PASSPORT P<CANDOE<<JANE")
    assert again.type == "bank_statement" and again.type_overridden_by_user, "re-running classify keeps it"
    with pytest.raises(ValueError):
        classify.run(stub(), "", override="not_a_type")


def test_image_without_ocr_text_is_left_unknown_with_low_confidence():
    img = (FIX / "personas" / "p01" / "docs" / "passport-photo-blur.jpg").read_bytes()
    doc = classify.run(admit.run(img, doc_id="ph", consented=ALL))
    assert doc.source == "image" and doc.type == "unknown" and doc.type_confidence == 0.0


def test_pdf_text_read_by_python_matches_the_shared_textlayer():
    """Python classifies straight from the PDF bytes; JS from the dump. Same text, so same result."""
    base = FIX / "personas" / "p02"
    for m in json.loads((base / "manifest.json").read_text())["documents"]:
        if m["path"].endswith(".pdf"):
            data = (base / m["path"]).read_bytes()
            assert classify.pdf_text(data) == text_of(base, m), m["id"]


# ---------- golden ----------


@pytest.mark.parametrize("base", BASES, ids=lambda b: b.name)
def test_every_fixture_pdf_is_classified_as_its_true_type(base):
    for b, m, exp in (x for x in fixture_docs() if x[0] == base):
        data = (b / m["path"]).read_bytes()
        doc = admit.run(data, doc_id=m["id"], consented=ALL)
        text = classify.pdf_text(data) if doc.source != "image" else ""
        out = classify.run(doc, text)
        if doc.source == "image":
            assert out.type == "unknown" and out.type_confidence == 0.0, m["id"]  # OCR text comes in B6
        else:
            assert out.type == exp["type"], (m["id"], out.type, out.type_cues)
            assert out.type_confidence >= 0.5
        assert admit.recheck_consent(out, ALL) is None


def test_accuracy_table_is_100_percent_on_digital_pdfs():
    rows = bench.classify_fixtures(FIX)
    table = bench.classify_accuracy(rows)
    pdf_rows = [r for r in table if r["type"] != "photo (no OCR yet)"]
    assert pdf_rows and all(r["correct"] == r["total"] for r in pdf_rows), table
    assert {"passport", "drivers_licence", "payslip", "bank_statement", "employment_letter"} <= \
        {r["type"] for r in pdf_rows}
    assert Counter(r["key"] for r in rows).most_common(1)[0][1] == 1, "each file counted once"
    assert "| passport |" in bench.format_classify_table(table)


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_python_equals_js_for_every_fixture_document():
    """ADR-001 item 3: the browser stages (js/pipeline) give the same source, type, confidence and cues."""
    out = subprocess.run(["node", str(REPO / "tests" / "parity" / "classify-fixtures.js")], cwd=REPO,
                         capture_output=True, text=True, check=True).stdout
    js = {r["key"]: r for r in json.loads(out)}
    py = bench.classify_fixtures(FIX)
    assert len(py) == len(js)
    for r in py:
        assert js[r["key"]] == r, r["key"]


def test_stage_version_bumped():
    assert classify.STAGE_VERSION == "1.0.0"
