"""Append-only audit log: cursor-paginated reads and NDJSON export (for SIEM / evidence)."""
import json

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse

from ..auth import Principal, require
from ..schemas import AuditEvent
from ..store import Store, get_store

router = APIRouter(tags=["audit"])


@router.get("/v1/audit-events", response_model=list[AuditEvent])
def list_events(after_seq: int = 0, limit: int = Query(100, ge=1, le=1000),
                p: Principal = Depends(require("audit:read")), store: Store = Depends(get_store)):
    return [e for e in store.org(p.org_id).audit if e["seq"] > after_seq][:limit]


@router.get("/v1/audit-events/export", response_class=StreamingResponse)
def export_events(p: Principal = Depends(require("audit:read")), store: Store = Depends(get_store)):
    events = list(store.org(p.org_id).audit)
    lines = (json.dumps(e, default=str, sort_keys=True) + "\n" for e in events)
    return StreamingResponse(lines, media_type="application/x-ndjson",
                             headers={"content-disposition": "attachment; filename=audit-events.ndjson"})
