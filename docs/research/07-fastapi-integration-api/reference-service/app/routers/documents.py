"""Document slots and (simulated) presigned uploads.

Production: the upload_url is an S3/Azure Blob presigned PUT in a Canadian region, single-use, ~15 min,
with content-length and content-type conditions; an object-created event triggers malware scanning.
Here the URL points back at this service so the flow is runnable.
"""
import hashlib
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response

from .. import webhook_delivery
from ..auth import Principal, require
from ..errors import ProblemError, not_found
from ..schemas import Document, DocumentCreate
from ..services import get_app
from ..store import Store, get_store, new_id, now

router = APIRouter(tags=["documents"])
MAX_BYTES = 15 * 1024 * 1024
UPLOAD_TTL = timedelta(minutes=15)


@router.post("/v1/applications/{app_id}/documents", status_code=201, response_model=Document)
def create_document(app_id: str, body: DocumentCreate, request: Request,
                    p: Principal = Depends(require("intake:write")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    app = get_app(org, app_id)
    if app["status"] != "collecting_documents":
        raise ProblemError(409, "consent-required", "Consent must be recorded before documents are collected",
                           f"Status is {app['status']}.")
    pol = org.policies[app["policy_id"]]
    if body.document_type not in pol["required_documents"]:
        raise ProblemError(422, "document-not-in-policy", "This document type is not part of the listing's policy",
                           "Only the policy's fixed document set may be collected (same for every applicant).")
    if any(d["application_id"] == app_id and d["document_type"] == body.document_type and d["status"] != "deleted"
           for d in org.documents.values()):
        raise ProblemError(409, "document-exists", "A document of this type already exists for this application")
    token = secrets.token_urlsafe(32)
    expires = now() + UPLOAD_TTL
    doc = {"id": new_id("doc"), "application_id": app_id, "document_type": body.document_type,
           "filename": body.filename, "status": "pending_upload",
           "upload_url": str(request.base_url).rstrip("/") + f"/v1/uploads/{token}", "upload_expires_at": expires,
           "sha256": None, "delete_after": app["delete_after"]}
    org.documents[doc["id"]] = doc
    store.upload_tokens[token] = (p.org_id, doc["id"], expires)
    store.audit(p.org_id, p.actor, "document.slot_created", "document", doc["id"],
                application_id=app_id, document_type=body.document_type.value)
    return doc


@router.get("/v1/applications/{app_id}/documents", response_model=list[Document])
def list_documents(app_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    get_app(org, app_id)
    return [{**d, "upload_url": None} for d in org.documents.values() if d["application_id"] == app_id]


@router.put("/v1/uploads/{token}", status_code=204, tags=["uploads"])
async def upload(token: str, request: Request, store: Store = Depends(get_store)):
    """Stand-in for the object store's presigned PUT. The token is the credential."""
    entry = store.upload_tokens.pop(token, None)
    if entry is None or entry[2] < now():
        raise ProblemError(403, "upload-url-invalid", "Upload URL is invalid, used or expired")
    org_id, doc_id, _ = entry
    content = await request.body()
    if not content or len(content) > MAX_BYTES:
        raise ProblemError(413, "upload-size", "File is empty or too large")
    org = store.org(org_id)
    doc = org.documents.get(doc_id)
    if doc is None or doc["status"] != "pending_upload":
        raise not_found("document")
    org.blobs[doc_id] = content
    doc.update(status="uploaded", sha256=hashlib.sha256(content).hexdigest(), upload_url=None, upload_expires_at=None)
    store.audit(org_id, "applicant", "document.uploaded", "document", doc_id, sha256=doc["sha256"], size=len(content))
    webhook_delivery.emit(store, org_id, "document.uploaded",
                          {"application_id": doc["application_id"], "document_id": doc_id})
    return Response(status_code=204)
