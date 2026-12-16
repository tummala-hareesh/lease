"""Public API schemas. The product rules are encoded here, not left to callers.

Rules enforced by the shape of the API (see tests/test_compliance.py):
  * No fee, deposit or payment fields anywhere (Ontario: no application fee, no damage deposit).
  * The service never computes an outcome. There is no approve/reject/recommendation/score field.
    A Decision exists only as something the *customer* records, for their own audit trail.
  * Income figures are withheld unless the listing's policy includes credit check, references AND
    rental history (O. Reg. 290/98; OHRC) and the applicant consented to income review.
  * Every listing uses one locked document-set policy: same documents for every applicant.
  * Everything that holds personal information carries a delete_after timestamp.
  * All request models forbid unknown fields, so `application_fee` and friends are rejected (422).
"""
from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

DISCLAIMER = "Automated signals for review. Not a determination of authenticity."
MAX_RETENTION_DAYS = 180  # placeholder ceiling; set the real value with privacy counsel


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------- enums
class DocumentType(str, Enum):
    drivers_licence = "drivers_licence"
    passport = "passport"
    pr_card = "pr_card"
    employment_letter = "employment_letter"
    payslip = "payslip"
    bank_statement = "bank_statement"
    credit_report = "credit_report"
    notice_of_assessment = "notice_of_assessment"
    t4 = "t4"
    reference_letter = "reference_letter"
    previous_lease = "previous_lease"


ID_DOCUMENTS = {DocumentType.drivers_licence, DocumentType.passport, DocumentType.pr_card}


class PolicyCheck(str, Enum):
    credit_check = "credit_check"
    references = "references"
    rental_history = "rental_history"


INCOME_GATE: frozenset[PolicyCheck] = frozenset(PolicyCheck)  # all three, together


class ConsentPurpose(str, Enum):
    identity_verification = "identity_verification"
    document_fraud_signals = "document_fraud_signals"
    income_review = "income_review"


REQUIRED_CONSENTS = {ConsentPurpose.identity_verification, ConsentPurpose.document_fraud_signals}


class EventType(str, Enum):
    application_created = "application.created"
    consent_recorded = "consent.recorded"
    consent_withdrawn = "consent.withdrawn"
    document_uploaded = "document.uploaded"
    application_submitted = "application.submitted"
    application_processing_failed = "application.processing_failed"
    signals_ready = "signals.ready"
    decision_recorded = "decision.recorded"
    application_deleted = "application.deleted"
    retention_purged = "retention.purged"


# ---------------------------------------------------------------- policy + listing
class DocumentSetPolicyCreate(Strict):
    name: str = Field(max_length=120)
    required_documents: list[DocumentType] = Field(min_length=1)
    checks: list[PolicyCheck] = Field(
        default_factory=list,
        description="Checks the customer performs. Income figures are only shown when all of "
        "credit_check, references and rental_history are listed.",
    )
    retention_days: int = Field(ge=1, le=MAX_RETENTION_DAYS)
    consent_text_version: str = Field(max_length=40)


class DocumentSetPolicy(DocumentSetPolicyCreate):
    id: str
    locked: Literal[True] = Field(True, description="Policies are immutable. Create a new one to change.")
    income_review_permitted: bool
    created_at: datetime


class ListingCreate(Strict):
    external_ref: str | None = Field(None, max_length=100, description="Unit/property id in the PMS.")
    label: str = Field(max_length=200)
    policy_id: str


class Listing(ListingCreate):
    id: str
    created_at: datetime


# ---------------------------------------------------------------- application
class ApplicantIn(Strict):
    full_name: str = Field(max_length=200)
    email: str = Field(max_length=254)


class ApplicationCreate(Strict):
    listing_id: str
    external_ref: str | None = Field(None, max_length=100, description="Prospect/guest-card id in the PMS.")
    applicant: ApplicantIn


ApplicationStatus = Literal[
    "awaiting_consent", "collecting_documents", "processing", "ready_for_review", "deleted"
]


class Application(Strict):
    id: str
    listing_id: str
    policy_id: str
    external_ref: str | None
    status: ApplicationStatus
    applicant_url: str = Field(description="Link (or iframe src) for the applicant consent/upload flow.")
    created_at: datetime
    delete_after: datetime


class ConsentCreate(Strict):
    purpose: ConsentPurpose
    consent_text_version: str
    method: Literal["applicant_widget", "customer_attested"]


class Consent(ConsentCreate):
    id: str
    application_id: str
    granted_at: datetime
    withdrawn_at: datetime | None = None


# ---------------------------------------------------------------- documents
class DocumentCreate(Strict):
    document_type: DocumentType
    filename: str = Field(max_length=200)
    content_type: Literal["application/pdf", "image/jpeg", "image/png", "text/plain"]


class Document(Strict):
    id: str
    application_id: str
    document_type: DocumentType
    filename: str
    status: Literal["pending_upload", "uploaded", "processed", "deleted"]
    upload_url: str | None = Field(None, description="Single-use, short-lived. PUT the bytes here.")
    upload_expires_at: datetime | None = None
    sha256: str | None = None
    delete_after: datetime


FieldValue = str | float | int | bool | None


class ExtractionResult(Strict):
    document_id: str
    document_type: DocumentType
    extractor: str
    extractor_version: str
    fields: dict[str, FieldValue]
    withheld_fields: list[str] = Field(
        default_factory=list,
        description="Income fields hidden because the policy or consent does not permit income review.",
    )


# ---------------------------------------------------------------- signals
class SignalSource(Strict):
    label: str
    url: str | None = None


class Signal(Strict):
    rule_id: str
    rule_version: str
    points: int = Field(ge=0, le=10)
    title: str
    evidence: str
    source: SignalSource | None = None
    document_ids: list[str] = Field(default_factory=list)


class SignalReport(Strict):
    application_id: str
    ruleset_version: str
    attention_band: Literal["none", "low", "medium", "high"] = Field(
        description="How much review attention the documents need. Not an outcome."
    )
    signals: list[Signal]
    disclaimer: Literal["Automated signals for review. Not a determination of authenticity."] = DISCLAIMER
    generated_at: datetime


class Job(Strict):
    id: str
    application_id: str
    status: Literal["queued", "running", "succeeded", "failed"]
    created_at: datetime
    finished_at: datetime | None = None


# ---------------------------------------------------------------- decision (customer-recorded)
class DecisionCreate(Strict):
    status: Literal["offer_made", "not_proceeding", "applicant_withdrew", "on_hold"]
    note: str | None = Field(None, max_length=2000)
    recorded_by: str = Field(max_length=200, description="Customer user who made the decision.")


class Decision(DecisionCreate):
    id: str
    application_id: str
    made_by: Literal["customer"] = "customer"
    recorded_at: datetime


# ---------------------------------------------------------------- webhooks + audit
class WebhookEndpointCreate(Strict):
    url: HttpUrl
    events: list[EventType] = Field(min_length=1)


class WebhookEndpoint(Strict):
    id: str
    url: str
    events: list[EventType]
    created_at: datetime


class WebhookEndpointCreated(WebhookEndpoint):
    secret: str = Field(description="Shown once. Standard Webhooks format (whsec_...).")


class AuditEvent(Strict):
    seq: int
    at: datetime
    actor: str
    action: str
    resource_type: str
    resource_id: str
    details: dict[str, Any] = Field(default_factory=dict)
    prev_hash: str
    hash: str


class EvidenceFile(Strict):
    application: Application
    policy: DocumentSetPolicy
    consents: list[Consent]
    documents: list[Document]
    extractions: list[ExtractionResult]
    signal_report: SignalReport | None
    decisions: list[Decision]
    audit_events: list[AuditEvent]
    disclaimer: Literal["Automated signals for review. Not a determination of authenticity."] = DISCLAIMER


class Problem(BaseModel):
    """RFC 9457 problem details."""

    type: str
    title: str
    status: int
    detail: str | None = None
    instance: str | None = None
