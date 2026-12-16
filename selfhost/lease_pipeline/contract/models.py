"""ADR-002 data model. Source of truth for the JSON Schema in repo-root schema/ (ADR-001 item 1).

Python attributes are snake_case; JSON names are camelCase so js/ and Python share field names.
Every model forbids unknown fields. There is deliberately no outcome/decision/score field anywhere:
the Assessment describes how much review attention the documents need, never a result (ADR-005 5a).
"""
from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, model_validator
from pydantic import Field as F
from pydantic.alias_generators import to_camel

CONTRACT_VERSION = "1.1.0"  # 1.1.0 (B5): Document.typeCues, Document.typeOverriddenByUser


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, validate_by_name=True,
                              validate_by_alias=True, serialize_by_alias=True, frozen=True)


DocumentType = Literal[
    "passport", "drivers_licence", "pr_card", "payslip", "bank_statement", "employment_letter",
    "credit_report", "notice_of_assessment", "t4", "reference_letter", "previous_lease", "unknown",
]
Source = Literal["pdf_text", "pdf_scan", "image"]
Confidence = Annotated[float, F(ge=0, le=1)]
Page = Annotated[int, F(ge=1, description="1-based page number")]
BBox = Annotated[tuple[float, float, float, float],
                 F(description="[x0, y0, x1, y1] in PDF points (or pixels for images), top-left origin")]
Scalar = str | int | float | bool | None


class Document(Contract):
    """One admitted file (stage 0), typed by stage 1."""

    id: str = F(min_length=1)
    type: DocumentType
    type_confidence: Confidence
    source: Source
    sha256: str = F(pattern=r"^[0-9a-f]{64}$")
    pages: int | None = F(None, ge=1)
    pdf_meta: dict[str, Scalar] | None = F(None, description="Producer, creator, dates, revision count, signed")
    type_cues: list[str] = F(default_factory=list,
                             description="Classifier cues that matched (stage 1), for the evidence file")
    type_overridden_by_user: bool = F(False, description="The user set the type; it wins over the classifier")


class Field(Contract):
    """One extracted value, with where it was read and by what."""

    # Mirrors _correction_keeps_original for JSON Schema users (js/).
    model_config = ConfigDict(json_schema_extra={
        "if": {"properties": {"editedByUser": {"const": True}}, "required": ["editedByUser"]},
        "then": {"properties": {"originalValue": {"not": {"type": "null"}}}, "required": ["originalValue"]},
    })

    doc_id: str
    name: str = F(min_length=1)
    value: Scalar
    page: Page | None = None
    bbox: BBox | None = None
    extractor: str = F(min_length=1, description="pdf_text | mrz | pdf417 | ocr | user, plus version")
    confidence: Confidence
    edited_by_user: bool = False
    original_value: Scalar = F(None, description="What the extractor read before the user corrected it")

    @model_validator(mode="after")
    def _correction_keeps_original(self) -> Field:
        if self.edited_by_user and self.original_value is None:
            raise ValueError("a user-corrected field must keep originalValue")
        return self


class Comparison(Contract):
    """Cross-document comparison of one field (stage 4)."""

    field: str
    doc_a: str
    doc_b: str
    level: Literal["exact", "equivalent", "compatible", "partial", "conflict", "unknown"]


class Evidence(Contract):
    doc_id: str
    page: Page | None = None
    bbox: BBox | None = None
    text: str = ""


class Signal(Contract):
    """Result of one rule. Passed and abstained results are stored too (proof the same rules ran for everyone)."""

    # Mirrors _points_only_when_fired for JSON Schema users (js/).
    model_config = ConfigDict(json_schema_extra={
        "if": {"properties": {"status": {"enum": ["passed", "abstained"]}}, "required": ["status"]},
        "then": {"properties": {"points": {"const": 0}}},
    })

    rule_id: str = F(min_length=1)
    rule_version: str = F(min_length=1)
    status: Literal["fired", "passed", "abstained"]
    points: int = F(ge=0, le=10)
    title: str
    evidence: list[Evidence] = F(default_factory=list)
    question: str = F(min_length=1, description="What to ask the applicant")
    source_link: str | None = None
    assessability: Literal["assessable", "unassessable", "not_run"] = F(
        description="unassessable: e.g. a photo where the original PDF is needed; not_run: selfHostOnly in browser")

    @model_validator(mode="after")
    def _points_only_when_fired(self) -> Signal:
        if self.status != "fired" and self.points != 0:
            raise ValueError("passed and abstained signals carry 0 points")
        return self


class Assessment(Contract):
    """Stage 7. A review-attention band and what is missing. No outcome field, by design."""

    ruleset_version: str
    band: Literal["low", "medium", "high"]
    missing: list[str] = F(default_factory=list)
    signals: list[Signal] = F(default_factory=list)


MODELS: dict[str, type[Contract]] = {
    "Document": Document, "Field": Field, "Comparison": Comparison, "Evidence": Evidence,
    "Signal": Signal, "Assessment": Assessment,
}
