"""Domain operations shared by routers: gating, processing, erasure, retention."""
from __future__ import annotations

from datetime import date, datetime

from . import webhook_delivery
from .errors import not_found
from .pipeline import DEFAULT_EXTRACTORS, INCOME_FIELDS, RULESET_VERSION, ExtractedDoc, RuleContext, band_for, run_rules
from .schemas import ConsentPurpose, ExtractionResult, SignalReport
from .store import OrgData, Store, now


def get_app(org: OrgData, app_id: str) -> dict:
    app = org.applications.get(app_id)
    if app is None or app["status"] == "deleted":
        raise not_found("application")
    return app


def active_purposes(org: OrgData, app_id: str) -> set[ConsentPurpose]:
    return {c["purpose"] for c in org.consents[app_id] if c["withdrawn_at"] is None}


def income_permitted(org: OrgData, app: dict) -> bool:
    """Income is visible only when the policy has credit check + references + rental history
    AND the applicant consented to income review."""
    policy = org.policies[app["policy_id"]]
    return policy["income_review_permitted"] and ConsentPurpose.income_review in active_purposes(org, app["id"])


def public_extraction(raw: dict, permitted: bool) -> ExtractionResult:
    fields = dict(raw["fields"])
    withheld = [] if permitted else sorted(k for k in fields if k in INCOME_FIELDS)
    for k in withheld:
        fields.pop(k)
    return ExtractionResult(**{**raw, "fields": fields, "withheld_fields": withheld})


def process_application(store: Store, org_id: str, app_id: str, job_id: str, today: date | None = None) -> None:
    """Runs as a background job. Production: a queue worker (SQS/Service Bus/Pub/Sub in a CA region)."""
    org = store.org(org_id)
    job, app = org.jobs[job_id], org.applications[app_id]
    job["status"] = "running"
    try:
        docs = []
        for doc in (d for d in org.documents.values() if d["application_id"] == app_id and d["status"] == "uploaded"):
            extractor = next(e for e in DEFAULT_EXTRACTORS if e.supports(doc["document_type"]))
            fields = extractor.extract(doc["document_type"], org.blobs[doc["id"]])
            org.extractions[doc["id"]] = {"document_id": doc["id"], "document_type": doc["document_type"],
                                          "extractor": extractor.name, "extractor_version": extractor.version,
                                          "fields": fields}
            doc["status"] = "processed"
            docs.append(ExtractedDoc(doc["id"], doc["document_type"], fields))
        ctx = RuleContext(docs=docs, applicant_name=org.applicants[app_id]["full_name"],
                          today=today or now().date(), income_review_permitted=income_permitted(org, app))
        signals = run_rules(ctx)
        total = sum(s.points for s in signals)
        report = SignalReport(application_id=app_id, ruleset_version=RULESET_VERSION,
                              attention_band=band_for(total) if docs else "none",
                              signals=signals, generated_at=now())
        org.signal_reports[app_id] = report.model_dump()
        app["status"] = "ready_for_review"
        job.update(status="succeeded", finished_at=now())
        store.audit(org_id, "system", "signals.generated", "application", app_id,
                    ruleset_version=RULESET_VERSION, signal_rule_ids=[s.rule_id for s in signals])
        webhook_delivery.emit(store, org_id, "signals.ready", {"application_id": app_id, "job_id": job_id})
    except Exception as exc:  # noqa: BLE001 - job boundary
        job.update(status="failed", finished_at=now())
        store.audit(org_id, "system", "processing.failed", "application", app_id, error=type(exc).__name__)
        webhook_delivery.emit(store, org_id, "application.processing_failed", {"application_id": app_id})


def erase_application(store: Store, org_id: str, app_id: str, actor: str, reason: str) -> None:
    """Deletes documents, extracted data, signals and applicant PII. Keeps the audit trail
    (ids, actions, times: no document content) and the customer's decision status."""
    org = store.org(org_id)
    app = org.applications[app_id]
    for doc in [d for d in org.documents.values() if d["application_id"] == app_id]:
        org.blobs.pop(doc["id"], None)
        org.extractions.pop(doc["id"], None)
        doc.update(status="deleted", filename="[deleted]", sha256=None)
    org.signal_reports.pop(app_id, None)
    org.applicants.pop(app_id, None)
    for d in org.decisions[app_id]:
        d["note"] = None
    app["status"] = "deleted"
    store.audit(org_id, actor, "application.erased", "application", app_id, reason=reason)
    webhook_delivery.emit(store, org_id, "application.deleted", {"application_id": app_id, "reason": reason})


def purge_expired(store: Store, at: datetime | None = None) -> int:
    """Scheduled retention job: erase every application past its delete_after."""
    at = at or now()
    total = 0
    for org_id, org in list(store.orgs.items()):
        due = [a for a in org.applications.values() if a["status"] != "deleted" and a["delete_after"] <= at]
        for app in due:
            erase_application(store, org_id, app["id"], "system:retention", "retention_ttl")
        if due:
            webhook_delivery.emit(store, org_id, "retention.purged", {"count": len(due)})
        total += len(due)
    return total
