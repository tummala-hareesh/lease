"""Applications, consent, submit (async), customer-recorded decisions, evidence file, erasure."""
import secrets
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Response

from .. import webhook_delivery
from ..auth import Principal, require
from ..errors import ProblemError, not_found
from ..schemas import (REQUIRED_CONSENTS, Application, ApplicationCreate, Consent, ConsentCreate, Decision,
                       DecisionCreate, EvidenceFile, Job)
from ..services import (active_purposes, erase_application, get_app, income_permitted, process_application,
                        public_extraction)
from ..store import Store, get_store, new_id, now

router = APIRouter(tags=["applications"])
APPLICANT_BASE = "https://intake.example.ca/a/"  # placeholder: hosted consent + upload flow


@router.post("/v1/applications", status_code=201, response_model=Application)
def create_application(body: ApplicationCreate, p: Principal = Depends(require("intake:write")),
                       store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    lst = org.listings.get(body.listing_id)
    if lst is None:
        raise not_found("listing")
    pol = org.policies[lst["policy_id"]]
    created = now()
    app = {"id": new_id("app"), "listing_id": lst["id"], "policy_id": pol["id"], "external_ref": body.external_ref,
           "status": "awaiting_consent", "applicant_url": APPLICANT_BASE + secrets.token_urlsafe(24),
           "created_at": created, "delete_after": created + timedelta(days=pol["retention_days"])}
    org.applications[app["id"]] = app
    org.applicants[app["id"]] = body.applicant.model_dump()
    store.audit(p.org_id, p.actor, "application.created", "application", app["id"], policy_id=pol["id"])
    webhook_delivery.emit(store, p.org_id, "application.created", {"application_id": app["id"]})
    return app


@router.get("/v1/applications", response_model=list[Application])
def list_applications(listing_id: str | None = None, p: Principal = Depends(require("intake:read")),
                      store: Store = Depends(get_store)):
    apps = store.org(p.org_id).applications.values()
    return [a for a in apps if a["status"] != "deleted" and (listing_id is None or a["listing_id"] == listing_id)]


@router.get("/v1/applications/{app_id}", response_model=Application)
def get_application(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    return get_app(store.org(p.org_id), app_id)


@router.post("/v1/applications/{app_id}/consents", status_code=201, response_model=Consent)
def record_consent(app_id: str, body: ConsentCreate, p: Principal = Depends(require("intake:write")),
                   store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    app = get_app(org, app_id)
    pol = org.policies[app["policy_id"]]
    if body.consent_text_version != pol["consent_text_version"]:
        raise ProblemError(409, "consent-version-mismatch", "Consent text version does not match the policy",
                           f"The policy uses consent text version {pol['consent_text_version']}.")
    c = {**body.model_dump(), "id": new_id("cns"), "application_id": app_id, "granted_at": now(), "withdrawn_at": None}
    org.consents[app_id].append(c)
    if app["status"] == "awaiting_consent" and REQUIRED_CONSENTS.issubset(active_purposes(org, app_id)):
        app["status"] = "collecting_documents"
    store.audit(p.org_id, p.actor, "consent.recorded", "application", app_id,
                purpose=body.purpose.value, version=body.consent_text_version, method=body.method)
    webhook_delivery.emit(store, p.org_id, "consent.recorded", {"application_id": app_id, "consent_id": c["id"]})
    return c


@router.get("/v1/applications/{app_id}/consents", response_model=list[Consent])
def list_consents(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    get_app(org, app_id)
    return org.consents[app_id]


@router.post("/v1/applications/{app_id}/consents/{consent_id}/withdraw", response_model=Consent)
def withdraw_consent(app_id: str, consent_id: str, p: Principal = Depends(require("intake:write")),
                     store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    get_app(org, app_id)
    c = next((c for c in org.consents[app_id] if c["id"] == consent_id), None)
    if c is None:
        raise not_found("consent")
    c["withdrawn_at"] = c["withdrawn_at"] or now()
    store.audit(p.org_id, p.actor, "consent.withdrawn", "application", app_id, purpose=c["purpose"].value)
    webhook_delivery.emit(store, p.org_id, "consent.withdrawn", {"application_id": app_id, "consent_id": consent_id})
    if c["purpose"] in REQUIRED_CONSENTS:  # processing basis gone: erase
        erase_application(store, p.org_id, app_id, p.actor, "consent_withdrawn")
    return c


@router.post("/v1/applications/{app_id}/submit", status_code=202, response_model=Job)
def submit(app_id: str, response: Response, tasks: BackgroundTasks,
           p: Principal = Depends(require("intake:write")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    app = get_app(org, app_id)
    if app["status"] != "collecting_documents":
        raise ProblemError(409, "invalid-state", "Application cannot be submitted now", f"Status is {app['status']}.")
    pol = org.policies[app["policy_id"]]
    uploaded = {d["document_type"] for d in org.documents.values()
                if d["application_id"] == app_id and d["status"] == "uploaded"}
    missing = [t.value for t in pol["required_documents"] if t not in uploaded]
    if missing:
        raise ProblemError(409, "document-set-incomplete", "Required documents are missing", missing=missing)
    job = {"id": new_id("job"), "application_id": app_id, "status": "queued", "created_at": now(), "finished_at": None}
    org.jobs[job["id"]] = job
    app["status"] = "processing"
    store.audit(p.org_id, p.actor, "application.submitted", "application", app_id, job_id=job["id"])
    webhook_delivery.emit(store, p.org_id, "application.submitted", {"application_id": app_id, "job_id": job["id"]})
    tasks.add_task(process_application, store, p.org_id, app_id, job["id"])
    response.headers["Location"] = f"/v1/jobs/{job['id']}"
    response.headers["Retry-After"] = "2"
    return job


@router.post("/v1/applications/{app_id}/decisions", status_code=201, response_model=Decision)
def record_decision(app_id: str, body: DecisionCreate, p: Principal = Depends(require("intake:write")),
                    store: Store = Depends(get_store)):
    """The customer records what *they* decided. The service never suggests or computes this."""
    org = store.org(p.org_id)
    get_app(org, app_id)
    d = {**body.model_dump(), "id": new_id("dec"), "application_id": app_id, "made_by": "customer",
         "recorded_at": now()}
    org.decisions[app_id].append(d)
    store.audit(p.org_id, p.actor, "decision.recorded", "application", app_id, status=body.status,
                recorded_by=body.recorded_by)
    webhook_delivery.emit(store, p.org_id, "decision.recorded", {"application_id": app_id, "decision_id": d["id"]})
    return d


@router.get("/v1/applications/{app_id}/decisions", response_model=list[Decision])
def list_decisions(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    get_app(org, app_id)
    return org.decisions[app_id]


@router.get("/v1/applications/{app_id}/evidence-file", response_model=EvidenceFile)
def evidence_file(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    app = get_app(org, app_id)
    permitted = income_permitted(org, app)
    docs = [d for d in org.documents.values() if d["application_id"] == app_id]
    store.audit(p.org_id, p.actor, "evidence_file.viewed", "application", app_id)
    return {"application": app, "policy": org.policies[app["policy_id"]], "consents": org.consents[app_id],
            "documents": [{**d, "upload_url": None} for d in docs],
            "extractions": [public_extraction(org.extractions[d["id"]], permitted)
                            for d in docs if d["id"] in org.extractions],
            "signal_report": org.signal_reports.get(app_id), "decisions": org.decisions[app_id],
            "audit_events": [e for e in org.audit if e["resource_id"] == app_id]}


@router.delete("/v1/applications/{app_id}", status_code=204)
def delete_application(app_id: str, p: Principal = Depends(require("intake:write")), store: Store = Depends(get_store)):
    get_app(store.org(p.org_id), app_id)
    erase_application(store, p.org_id, app_id, p.actor, "customer_request")
    return Response(status_code=204)
