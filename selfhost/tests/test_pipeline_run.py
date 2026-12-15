"""B9 end-to-end runner (ADR-002): lease_pipeline.pipeline.run(files, *, consent, policy, now) chains stages 0-8 and
returns the evidence file. Its browser twin js/pipeline/run.js must give the same JSON (test_pipeline_parity.py); the
per-fixture goldens in tests/parity/evidence/ are regenerated with `make goldens` (they change when a stage changes,
e.g. when stage 6 cross-document signals lands).
"""
from __future__ import annotations

import hashlib
import json
import re

import pytest

from lease_pipeline import audit, goldens, pipeline
from lease_pipeline.contract import Assessment, Comparison, Document, Field, Signal
from lease_pipeline.stages import cross_doc_signals, per_doc_signals, stage_versions

ALL = ("identity", "credit", "references", "income", "employment", "public")
NOW = "2026-04-15T12:00:00.000Z"
P01 = goldens.FIXTURES / "personas" / "p01"


@pytest.fixture(scope="module")
def p01_files():
    return goldens.fixture_files(P01)


@pytest.fixture(scope="module")
def p01(p01_files):
    return pipeline.run(p01_files, consent=ALL, policy=goldens.POLICY, now=NOW, header={"ref": "fixture:p01"})


def test_runs_every_stage_and_returns_the_evidence_file(p01, p01_files):
    assert p01["format"] == "lease-evidence-file" and p01["header"]["generatedAt"] == NOW
    assert p01["versions"]["stages"] == stage_versions()
    assert [d["id"] for d in p01["documents"]] == [f["id"] for f in p01_files]
    for d, f in zip(p01["documents"], p01_files):
        Document.model_validate(d)
        assert d["sha256"] == hashlib.sha256(f["content"]).hexdigest()
    assert {d["type"] for d in p01["documents"]} == {"passport", "drivers_licence", "payslip", "bank_statement",
                                                    "employment_letter", "t4", "credit_report"}  # B14
    assert all(Field.model_validate(f) for f in p01["fields"]) and len(p01["fields"]) > 50
    assert all(Comparison.model_validate(c) for c in p01["comparisons"]) and p01["comparisons"]
    a = Assessment.model_validate(p01["assessment"])
    assert a.signals and {s.status for s in a.signals} >= {"passed", "abstained"}
    assert p01["refused"] == []


def test_photos_are_typed_by_the_user_and_read_by_ocr(p01):
    """B6b: a photo is read from its OCR layer; every field names the OCR engine first. B6d: a licence back is read
    from its barcode."""
    photos = [d for d in p01["documents"] if d["source"] == "image"]
    assert len(photos) == 6 and all(d["typeOverriddenByUser"] for d in photos)
    backs = [d for d in photos if d["id"].startswith("drivers_licence-back")]
    for d in backs:
        mine = [f for f in p01["fields"] if f["docId"] == d["id"]]
        assert mine and all(f["extractor"].startswith("barcode/zxing-cpp@") for f in mine)
        assert any(f["name"] == "barcodeLicenceNumber" and f["value"] for f in mine)
    for d in [d for d in photos if d not in backs]:
        mine = [f for f in p01["fields"] if f["docId"] == d["id"]]
        assert mine and all(f["extractor"].startswith("ocr/rapidocr@") for f in mine)
        assert any(f["name"] in ("dateOfBirth", "documentNumber", "licenceNumber") and f["value"] for f in mine)


def test_a_photo_with_no_ocr_here_abstains(p01_files, monkeypatch):
    from lease_pipeline import barcode, ocr
    monkeypatch.setattr(ocr, "_engine", None)
    monkeypatch.setattr(barcode, "_engine", None)
    files = [{k: v for k, v in f.items() if k not in ("textlayer", "barcode")} for f in p01_files]
    ev = pipeline.run(files, consent=ALL, now=NOW)
    photos = {d["id"] for d in ev["documents"] if d["source"] == "image"}
    mine = [f for f in ev["fields"] if f["docId"] in photos]
    assert mine and all(f["value"] is None and f["extractor"].startswith("abstain/") for f in mine)


def test_pdfs_are_classified_by_the_rules(p01):
    pdfs = [d for d in p01["documents"] if d["source"] == "pdf_text"]
    assert pdfs and not any(d["typeOverriddenByUser"] for d in pdfs)
    assert all(d["typeCues"] and 0 < d["typeConfidence"] < 1 for d in pdfs)


def test_clean_persona_in_observe_mode_is_low_with_policy_completeness(p01):
    assert p01["assessment"]["band"] == "low" and p01["signals"] == []
    assert p01["completeness"]["missing"] == ["Document: Previous lease"]  # B14: p01 sends a credit report
    assert (p01["completeness"]["complete"], p01["completeness"]["total"]) == (4, 5)
    assert p01["header"]["policyVersion"] == goldens.POLICY["version"]


def test_consent_first_nothing_read_without_consent(p01_files):
    ev = pipeline.run(p01_files, consent=(), now=NOW)
    assert ev["documents"] == [] and ev["fields"] == [] and ev["assessment"]["signals"] == []
    assert {r["code"] for r in ev["refused"]} == {"consent_missing"}
    assert [r["id"] for r in ev["refused"]] == [f["id"] for f in p01_files]
    assert {e["type"] for e in ev["audit"]["events"]} == {"document_refused", "stage_run", "signals_run"}


def test_consent_is_rechecked_after_classify(p01_files):
    ev = pipeline.run(p01_files, consent=("identity",), now=NOW)
    assert {d["type"] for d in ev["documents"]} == {"passport", "drivers_licence"}
    income = [r for r in ev["refused"] if r.get("purpose") == "income"]
    assert len(income) == 7 and all(r["code"] == "consent_missing" for r in income)
    assert not any(f["docId"].startswith(("payslip", "bank", "employment")) for f in ev["fields"])


def test_unsupported_files_are_refused_not_fatal():
    ev = pipeline.run([{"id": "x", "name": "x.exe", "content": b"MZ\x90\x00 binary"},
                       {"id": "h", "name": "IMG_1.HEIC", "content": b"\0\0\0\x18ftypheic" + b"\0" * 16}],
                      consent=ALL, now=NOW)
    assert [(r["id"], r["code"]) for r in ev["refused"]] == [("x", "unsupported_type"), ("h", "heic")]


def test_bad_input_is_an_error():
    with pytest.raises(ValueError):
        pipeline.run([{"id": "a", "content": b"%PDF-"}, {"id": "a", "content": b"%PDF-"}], consent=ALL, now=NOW)
    with pytest.raises(ValueError):
        pipeline.run([{"id": "a", "content": b"\x89PNG\r\n\x1a\n", "type": "selfie"}], consent=ALL, now=NOW)
    with pytest.raises(TypeError):
        pipeline.run([], now=NOW)  # consent is required: consent first (ADR-005 5f)


def test_deterministic_with_an_injected_clock(p01, p01_files):
    again = pipeline.run(p01_files, consent=ALL, policy=goldens.POLICY, now=NOW, header={"ref": "fixture:p01"})
    assert again == p01
    later = pipeline.run(p01_files, consent=ALL, policy=goldens.POLICY, now="2026-04-16T08:00:00.000Z",
                         header={"ref": "fixture:p01"})
    assert later["footer"]["auditHead"] != p01["footer"]["auditHead"]
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", pipeline.run([], consent=ALL)["header"]
                        ["generatedAt"])


def test_text_layer_given_or_read_from_the_bytes_is_the_same(p01, p01_files):
    with_layers = [dict(f, textlayer=json.loads((P01 / "textlayer" / (f["id"] + ".json")).read_text()))
                   if f["name"].endswith(".pdf") else f for f in p01_files]
    assert pipeline.run(with_layers, consent=ALL, policy=goldens.POLICY, now=NOW, header={"ref": "fixture:p01"}) == p01


def test_the_clock_sets_the_as_of_date_for_id_expiry(p01_files):
    ev = pipeline.run(p01_files, consent=ALL, now="2029-06-01T12:00:00.000Z")  # passport 2029-05-01, DL 2027-06-23
    assert ev["assessment"]["missing"] == ["Identity verification: ask for a current ID (the one supplied has expired)"]
    expired = {f["docId"] for f in ev["fields"] if f["name"] == "expiryDate" and f["value"]
               and f["value"] < "2029-06-01"}
    assert {"passport", "drivers_licence"} <= expired  # and every photo whose expiry date OCR read
    assert {x["docId"] for x in ev["completeness"]["toCollect"]} == expired
    assert ev["assessment"]["band"] == "low", "an expired ID never adds points"


def test_audit_chain_verifies_and_holds_no_personal_data(p01):
    events = p01["audit"]["events"]
    assert audit.verify(events)["ok"] and p01["footer"]["auditHead"] == events[-1]["hash"]
    assert [e["type"] for e in events].count("document_admitted") == len(p01["documents"])
    persona = json.loads((P01 / "persona.json").read_text())
    log = json.dumps(events, ensure_ascii=False)
    for secret in (persona["identity"]["familyName"], persona["identity"]["givenNames"],
                   persona["identity"]["dateOfBirth"], persona["employers"][0]["legalName"],
                   persona["address"]["line1"], persona["passport"]["number"]):
        assert secret not in log, secret


def test_observe_mode_off_shows_what_the_band_would_be():
    tampered = goldens.FIXTURES / "variants" / "p01--pdf_incremental_amount_edit"
    files = goldens.fixture_files(tampered)
    on = pipeline.run(files, consent=ALL, now=NOW)
    off = pipeline.run(files, consent=ALL, now=NOW, observe=())
    assert on["bandBasis"]["observed"] == ["D-PDF-01"] and on["bandBasis"]["points"] == 0
    assert off["bandBasis"]["observed"] == [] and off["bandBasis"]["points"] == 5
    assert (on["assessment"]["band"], off["assessment"]["band"]) == ("low", "medium")


def test_stage_6_plugs_in_through_its_run_signature(monkeypatch, p01_files):
    fired = Signal(rule_id="X-DATE-03", rule_version="1", status="fired", points=5, title="t", question="q?",
                   assessability="assessable")
    seen = {}

    def fake(docs, fields, comparisons, observe=frozenset()):
        seen["n"] = (len(docs), len(fields), len(comparisons))
        seen["observe"] = observe
        return [fired]
    monkeypatch.setattr(cross_doc_signals, "run", fake)
    ev = pipeline.run(p01_files, consent=ALL, now=NOW, observe=())  # observe mode off: the fired signal counts
    assert seen["observe"] == frozenset()
    assert seen["n"][0] == 16 and seen["n"][2] > 0
    assert [s["ruleId"] for s in ev["signals"]] == ["X-DATE-03"]
    assert ev["assessment"]["band"] == "medium" and ev["bandBasis"]["families"] == {"DATE": {"points": 5,
                                                                                            "counted": 5}}


def test_rule_catalogue_lists_every_per_document_rule(p01):
    assert list(p01["versions"]["rules"])[:len(per_doc_signals.DEFAULT_RULES)] == [
        r.rule_id for r in per_doc_signals.DEFAULT_RULES]


def test_goldens_are_current():
    assert goldens.check() == [], "run `make goldens`, review the diff, commit"


def test_every_fixture_folder_has_a_golden():
    idx = json.loads(goldens.INDEX.read_text(encoding="utf-8"))
    bases = [f"{b.parent.name}/{b.name}" for b in goldens.bases()]
    assert [r["base"] for r in idx["runs"]] == bases and len(bases) == 36  # 6 personas + 30 variants (B6d: +1)
    assert idx["policy"] == goldens.POLICY and idx["consent"] == list(ALL)
