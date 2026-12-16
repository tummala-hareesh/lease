"""ADR-005 invariants on the data contract. If one fails, the contract broke a hard Ontario rule."""
import re

import pytest

from lease_pipeline.contract import MODELS, Assessment, Field

# Word-level checks so "missing" does not trip "sin". Words are split from camelCase / snake_case names.
FORBIDDEN_WORDS = {"outcome", "decision", "decided", "verdict", "approve", "approved", "approval", "reject",
                   "rejected", "accept", "accepted", "deny", "denied", "fee", "fees", "deposit", "deposits",
                   "score", "ratio", "threshold", "eligible", "eligibility", "qualified", "qualify", "sin",
                   "recommendation", "recommend"}
FORBIDDEN_JOINED = re.compile(r"renttoincome|incometorent|socialinsurance|incomemultiple|minincome", re.I)


def words(name: str) -> list[str]:
    return [w.lower() for w in re.findall(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+", name)]


def names_in(schema):
    """Every property name, title, enum value and const in a JSON Schema, recursively."""
    if isinstance(schema, dict):
        yield from schema.get("properties", {})
        if isinstance(schema.get("title"), str):
            yield schema["title"]
        yield from (str(e) for e in schema.get("enum", []) or [])
        if "const" in schema:
            yield str(schema["const"])
        for v in schema.values():
            yield from names_in(v)
    elif isinstance(schema, list):
        for v in schema:
            yield from names_in(v)


def test_words_helper():
    assert words("rentToIncome") == ["rent", "to", "income"]
    assert "sin" not in words("missing") and "sin" in words("tenant_sin")


@pytest.mark.parametrize("name", list(MODELS))
def test_no_forbidden_names_anywhere_in_contract(name):
    schema = MODELS[name].model_json_schema(by_alias=True)
    hits = [n for n in names_in(schema)
            if FORBIDDEN_WORDS & set(words(n)) or FORBIDDEN_JOINED.search(re.sub(r"[_\W]", "", n))]
    assert hits == []


def test_assessment_has_no_outcome():
    props = set(Assessment.model_json_schema(by_alias=True)["properties"])
    assert props == {"rulesetVersion", "band", "missing", "signals"}
    # Band describes review attention, never a result for the applicant.
    assert set(Assessment.model_json_schema()["properties"]["band"]["enum"]) == {"low", "medium", "high"}


def test_normalize_output_never_carries_a_sin():
    """ADR-005 5g: whatever extract read, nothing SIN-named or SIN-shaped leaves normalization."""
    from lease_pipeline.stages import normalize
    raw = [Field(doc_id="d1", name=n, value=v, extractor="ocr", confidence=0.9) for n, v in [
        ("sin", "046 454 286"), ("SIN", "046454286"), ("socialInsuranceNumber", "046454286"),
        ("tenant_sin", "x"), ("box_12", "046-454-286"), ("employer", "Example Foods Ltd")]]
    from lease_pipeline.contract import Document
    t4 = Document(id="d1", type="t4", type_confidence=1.0, source="pdf_text", sha256="0" * 64)
    out = normalize.run(raw, [t4])
    assert [f.name for f in out] == ["employer"]
