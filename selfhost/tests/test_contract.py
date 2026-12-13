"""ADR-002 data contract: shapes, camelCase JSON names shared with js/, unknown fields rejected."""
import pytest
from pydantic import ValidationError

from lease_pipeline.contract import MODELS, Assessment, Comparison, Document, Evidence, Field, Signal


def test_models_and_camelcase_property_names_exactly_per_adr_002():
    props = {name: set(m.model_json_schema(by_alias=True)["properties"]) for name, m in MODELS.items()}
    assert props == {
        # B5 (contract 1.1.0): stage 1 records its matched cues and the user's override on the Document.
        "Document": {"id", "type", "typeConfidence", "source", "sha256", "pages", "pdfMeta", "typeCues",
                     "typeOverriddenByUser"},
        "Field": {"docId", "name", "value", "page", "bbox", "extractor", "confidence", "editedByUser",
                  "originalValue"},
        "Comparison": {"field", "docA", "docB", "level"},
        "Evidence": {"docId", "page", "bbox", "text"},
        "Signal": {"ruleId", "ruleVersion", "status", "points", "title", "evidence", "question", "sourceLink",
                   "assessability"},
        "Assessment": {"rulesetVersion", "band", "missing", "signals"},
    }


def test_enums():
    def enum(model, prop):
        return set(model.model_json_schema()["properties"][prop]["enum"])
    assert enum(Comparison, "level") == {"exact", "equivalent", "compatible", "partial", "conflict", "unknown"}
    assert enum(Signal, "status") == {"fired", "passed", "abstained"}
    assert enum(Assessment, "band") == {"low", "medium", "high"}
    assert enum(Document, "source") == {"pdf_text", "pdf_scan", "image"}


def test_json_roundtrip_uses_camelcase_and_python_accepts_both():
    f = Field(doc_id="d1", name="employer", value="Example Foods Ltd", page=1, bbox=(10, 20, 110, 32),
              extractor="pdf_text", confidence=0.99)
    j = f.model_dump(mode="json")
    assert j["docId"] == "d1" and j["editedByUser"] is False and j["originalValue"] is None
    assert j["bbox"] == [10, 20, 110, 32]
    assert Field.model_validate(j) == f
    assert Field.model_validate_json(f.model_dump_json()) == f


def test_extra_fields_forbidden_everywhere():
    for name, m in MODELS.items():
        assert m.model_config.get("extra") == "forbid", name
    with pytest.raises(ValidationError):
        Comparison.model_validate({"field": "name", "docA": "a", "docB": "b", "level": "exact", "approved": True})
    with pytest.raises(ValidationError):
        Assessment.model_validate({"rulesetVersion": "ON-2026.12", "band": "low", "missing": [], "signals": [],
                                   "outcome": "approve"})


def test_signal_invariants():
    base = dict(rule_id="D-MRZ-01", rule_version="1", title="t", question="Can you show the original?",
                assessability="assessable")
    # Passed and abstained results carry 0 points (ADR-002); a fired signal carries some.
    with pytest.raises(ValidationError):
        Signal(**base, status="abstained", points=2)
    with pytest.raises(ValidationError):
        Signal(**base, status="passed", points=1)
    with pytest.raises(ValidationError):
        Signal(**base, status="fired", points=11)
    # Every signal carries a question to ask the applicant.
    with pytest.raises(ValidationError):
        Signal(**{**base, "question": ""}, status="fired", points=5)
    s = Signal(**base, status="fired", points=5, evidence=[Evidence(doc_id="d1", page=1, text="L898902C36")])
    assert s.model_dump(mode="json")["evidence"][0] == {"docId": "d1", "page": 1, "bbox": None, "text": "L898902C36"}


def test_user_correction_keeps_original_value():
    with pytest.raises(ValidationError):
        Field(doc_id="d1", name="surname", value="Sample", extractor="ocr", confidence=0.5, edited_by_user=True)
    f = Field(doc_id="d1", name="surname", value="Sample", extractor="ocr", confidence=0.5, edited_by_user=True,
              original_value="5ample")
    assert f.original_value == "5ample"


def test_confidence_bounds():
    with pytest.raises(ValidationError):
        Field(doc_id="d1", name="x", value=1, extractor="ocr", confidence=1.5)
    with pytest.raises(ValidationError):
        Document(id="d1", type="passport", type_confidence=-0.1, source="image", sha256="0" * 64, pages=1)


def test_cross_field_rules_are_in_the_json_schema_too():
    """The browser validates with schema/ only, so Python-side validators must also be expressed as JSON Schema."""
    sig = Signal.model_json_schema(by_alias=True)
    assert sig["if"] == {"properties": {"status": {"enum": ["passed", "abstained"]}}, "required": ["status"]}
    assert sig["then"] == {"properties": {"points": {"const": 0}}}
    fld = Field.model_json_schema(by_alias=True)
    assert fld["if"] == {"properties": {"editedByUser": {"const": True}}, "required": ["editedByUser"]}
    assert fld["then"] == {"properties": {"originalValue": {"not": {"type": "null"}}}, "required": ["originalValue"]}


def test_sha256_shape():
    with pytest.raises(ValidationError):
        Document(id="d1", type="passport", type_confidence=1, source="image", sha256="abc", pages=1)
