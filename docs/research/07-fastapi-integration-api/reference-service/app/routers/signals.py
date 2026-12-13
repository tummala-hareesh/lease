"""Read-side: async jobs, extraction results (income-gated) and the signal report."""
from fastapi import APIRouter, Depends

from ..auth import Principal, require
from ..errors import ProblemError, not_found
from ..schemas import ExtractionResult, Job, SignalReport
from ..services import get_app, income_permitted, public_extraction
from ..store import Store, get_store

router = APIRouter(tags=["signals"])


@router.get("/v1/jobs/{job_id}", response_model=Job)
def get_job(job_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    job = store.org(p.org_id).jobs.get(job_id)
    if job is None:
        raise not_found("job")
    return job


@router.get("/v1/applications/{app_id}/extractions", response_model=list[ExtractionResult])
def list_extractions(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    app = get_app(org, app_id)
    permitted = income_permitted(org, app)
    return [public_extraction(org.extractions[d["id"]], permitted)
            for d in org.documents.values() if d["application_id"] == app_id and d["id"] in org.extractions]


@router.get("/v1/applications/{app_id}/signals", response_model=SignalReport)
def get_signals(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    get_app(org, app_id)
    report = org.signal_reports.get(app_id)
    if report is None:
        raise ProblemError(409, "not-ready", "Signals are not ready", "Submit the application and wait for signals.ready.")
    return report
