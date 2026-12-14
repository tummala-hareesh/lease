"""POST /v1/evidence-file: the document pipeline on this server for the browser app (B12, ADR-001 item 6).

The landlord opts in ("Use my self-host server" in LEASE Settings); js/selfhost-client.js then sends one application's
files here and gets back the same sealed evidence file js/pipeline/run.js would give in the browser
(lease_pipeline.pipeline.run; tests/test_evidence_endpoint.py checks every fixture folder against its golden).

Request: multipart/form-data
  request  a JSON text field (EvidenceRequest): consent purposes (required: none -> every file is refused unread),
           unit policy, header, optional `now` and `auditLog` (the caller's log, to chain this run's events onto), and
           `documents`: one {id, name?, type?} per file part, same order ("type" = the type the landlord gave the file;
           it wins over the classifier). Omitted: ids doc1, doc2 ... and each part's file name.
  files    the files, in the order the landlord added them.
Response: 200 application/json, the evidence file. Errors: RFC 9457 problem details (401, 411, 413, 415, 422).

POST /v1/documents/read: stages 0-3 on ONE file -> {"document", "fields"} or {"refused"}: what the browser keeps for
a screening when the landlord uses their own server to read documents (js/ui-pipeline.js). Stages 4-8 then run in the
browser (JS = Python), so the evidence file is the same as for a document read in the browser.
Request: multipart/form-data, a `request` JSON text field (ReadRequest: consent purposes, the document's {id, name?,
type?}) and one `file` part. tests/test_read_endpoint.py: read each file + evaluate = the golden, every fixture.

Nothing is kept (ADR-001 item 5, ADR-005 5h): the bytes are read into memory (uploads up to the size cap never spool
to a temp file), run through stages 0-8 and dropped with the request. No store, no audit row, no log line with
content. Size and page limits per file are stage 0's (a refused file is listed in the evidence file, not an error);
the request as a whole is capped at MAX_REQUEST_BYTES and MAX_FILES.
"""
from __future__ import annotations

import json
import re
from datetime import datetime

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartParser

from lease_pipeline import pipeline
from lease_pipeline.pipeline_constants import MAX_BYTES, PURPOSE_LABELS

from ..auth import selfhost_access
from ..errors import ProblemError

router = APIRouter(tags=["self-host"])

MAX_FILES = 30                         # one application; the browser reads at most 10 documents per screening
MAX_REQUEST_BYTES = 100 * 1024 * 1024  # all files of one application; each file is also held to stage 0's 20 MB
MAX_JSON_BYTES = 4 * 1024 * 1024       # the `request` field, audit log included
# Keep uploads in memory: Starlette spools a file part larger than 1 MB to a temp file on disk by default.
MultiPartParser.spool_max_size = max(MultiPartParser.spool_max_size, MAX_REQUEST_BYTES, MAX_BYTES)

_NOW = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z")


class EvidenceDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=128)
    name: str | None = Field(None, max_length=255)
    type: str | None = Field(None, description="Contract document type (passport, payslip, ...); wins over the "
                                               "classifier. Checked by the pipeline.")


class EvidencePolicy(BaseModel):
    """The unit policy (js/policy.js): only version and requiredDocs are read; other keys pass through."""
    model_config = ConfigDict(extra="allow")
    version: int | str | None = None
    requiredDocs: list[str] = Field(default_factory=list)


class EvidenceHeader(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ref: str | None = Field(None, max_length=200)
    applicant: str | None = Field(None, max_length=200)
    unit: str | None = Field(None, max_length=200)


class EvidenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent: list[str] = Field(description="Purposes the applicant consented to (ADR-005 5f): " +
                                           ", ".join(PURPOSE_LABELS))
    documents: list[EvidenceDocument] | None = None
    policy: EvidencePolicy | None = None
    header: EvidenceHeader | None = None
    now: str | None = Field(None, description="Injected clock, UTC, as Date.toISOString() prints it. "
                                              "Default: this server's time.")
    auditLog: list[dict] = Field(default_factory=list, description="The caller's audit log; this run's events are "
                                                                    "chained onto its head.")

    @field_validator("consent")
    @classmethod
    def _purposes(cls, v: list[str]) -> list[str]:
        unknown = sorted(set(v) - set(PURPOSE_LABELS))
        if unknown:
            raise ValueError(f"unknown consent purpose(s) {unknown}; expected some of {list(PURPOSE_LABELS)}")
        return v

    @field_validator("now")
    @classmethod
    def _now(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if not _NOW.fullmatch(v):
            raise ValueError("now must be UTC like 2026-04-15T12:00:00.000Z")
        datetime.fromisoformat(v.replace("Z", "+00:00"))  # a real date and time
        return v


def _invalid(detail: str, errors: list[dict] | None = None) -> ProblemError:
    ext = {"errors": errors} if errors is not None else {}
    return ProblemError(422, "validation-error", "Request is not valid", detail, **ext)


def _parse_request(raw, model: type[BaseModel] | None = None) -> BaseModel:
    if raw is None:
        raise _invalid("The `request` field (JSON) is required.")
    if isinstance(raw, UploadFile):
        raise _invalid("The `request` field must be a text field, not a file.")
    try:
        return (model or EvidenceRequest).model_validate(json.loads(raw))
    except json.JSONDecodeError as e:
        raise _invalid(f"The `request` field is not valid JSON: {e.msg}.") from None
    except ValidationError as e:
        errors = [{"loc": ["request", *e_["loc"]], "msg": e_["msg"], "type": e_["type"]} for e_ in e.errors()]
        raise _invalid("One or more fields of `request` are invalid or not allowed.", errors) from None


@router.post("/v1/evidence-file", dependencies=[Depends(selfhost_access)],
             summary="Run the document pipeline on one application's files and return the evidence file",
             responses={200: {"description": "The sealed evidence file (lease-evidence-file)"},
                        401: {"description": "LEASE_SELFHOST_TOKEN is set and the bearer token is missing or wrong"},
                        411: {"description": "No Content-Length"}, 413: {"description": "Request too large"},
                        415: {"description": "Not multipart/form-data"},
                        422: {"description": "Invalid request, or files and documents do not match"}})
async def evidence_file(request: Request) -> JSONResponse:
    if not request.headers.get("content-type", "").startswith("multipart/form-data"):
        raise ProblemError(415, "unsupported-media-type", "Send multipart/form-data",
                           "A `request` JSON field and one `files` part per document.")
    length = request.headers.get("content-length")
    if length is None or not length.isdigit():
        raise ProblemError(411, "length-required", "Content-Length is required")
    if int(length) > MAX_REQUEST_BYTES:
        raise ProblemError(413, "request-too-large", "Request too large",
                           f"At most {MAX_REQUEST_BYTES // (1024 * 1024)} MB per application. Send fewer or smaller "
                           "files (the original PDFs are usually small).")
    async with request.form(max_files=MAX_FILES + 1, max_fields=4, max_part_size=MAX_JSON_BYTES) as form:
        req = _parse_request(form.get("request"))
        parts = form.getlist("files")
        if len(parts) > MAX_FILES:
            raise ProblemError(422, "too-many-files", "Too many files", f"At most {MAX_FILES} files per application.")
        if any(not isinstance(p, UploadFile) for p in parts):
            raise _invalid("Each `files` part must be a file.")
        docs = req.documents if req.documents is not None else [
            EvidenceDocument(id=f"doc{i + 1}", name=p.filename) for i, p in enumerate(parts)]
        if len(docs) != len(parts):
            raise ProblemError(422, "documents-mismatch", "`documents` must describe each file, in order",
                               f"{len(docs)} document(s) described, {len(parts)} file part(s) sent.")
        files = []
        for d, p in zip(docs, parts):
            f = {"id": d.id, "name": d.name if d.name is not None else (p.filename or ""), "content": await p.read()}
            if d.type is not None:
                f["type"] = d.type
            files.append(f)
    try:
        evidence = await run_in_threadpool(
            pipeline.run, files, consent=req.consent,
            policy=req.policy.model_dump(exclude_unset=True) if req.policy else None, now=req.now,
            header=req.header.model_dump(exclude_none=True) if req.header else None, audit_log=req.auditLog)
    except ValueError as e:  # bad input the pipeline names: duplicate id, unknown document type, unknown policy type
        raise ProblemError(422, "invalid-application", "The application cannot be run", str(e)) from None
    finally:
        files.clear()  # drop the bytes with the request
    return JSONResponse(evidence)


# ---------------------------------------------------------------- one document (the browser's screening flow)

MAX_READ_BYTES = MAX_BYTES + 1024 * 1024  # one file (stage 0's limit) plus the small request field
MAX_READ_JSON_BYTES = 64 * 1024


class ReadRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent: list[str] = Field(description="Purposes the applicant consented to (ADR-005 5f)")
    document: EvidenceDocument

    @field_validator("consent")
    @classmethod
    def _purposes(cls, v: list[str]) -> list[str]:
        return EvidenceRequest._purposes(v)  # same purposes as /v1/evidence-file


def _dump(x) -> dict:
    return x.model_dump(mode="json", by_alias=True)


def _read_one(f: dict, consent: list[str]) -> dict:
    r = pipeline.read_document(f, consent=consent)
    if "refused" in r:
        return {"refused": r["refused"]}
    return {"document": _dump(r["document"]), "fields": [_dump(x) for x in r["fields"]]}


@router.post("/v1/documents/read", dependencies=[Depends(selfhost_access)],
             summary="Read one document (stages 0-3) and return its Document and Fields",
             responses={200: {"description": "{document, fields} once admitted and read, or {refused}"},
                        401: {"description": "LEASE_SELFHOST_TOKEN is set and the bearer token is missing or wrong"},
                        411: {"description": "No Content-Length"}, 413: {"description": "Request too large"},
                        415: {"description": "Not multipart/form-data"},
                        422: {"description": "Invalid request, not exactly one `file` part, or an unknown type"}})
async def read_document(request: Request) -> JSONResponse:
    if not request.headers.get("content-type", "").startswith("multipart/form-data"):
        raise ProblemError(415, "unsupported-media-type", "Send multipart/form-data",
                           "A `request` JSON field and one `file` part.")
    length = request.headers.get("content-length")
    if length is None or not length.isdigit():
        raise ProblemError(411, "length-required", "Content-Length is required")
    if int(length) > MAX_READ_BYTES:
        raise ProblemError(413, "request-too-large", "Request too large",
                           f"At most {MAX_BYTES // (1024 * 1024)} MB per document.")
    async with request.form(max_files=2, max_fields=2, max_part_size=MAX_READ_JSON_BYTES) as form:
        req = _parse_request(form.get("request"), ReadRequest)
        parts = form.getlist("file")
        if len(parts) != 1 or not isinstance(parts[0], UploadFile) or len(form.getlist("request")) != 1 or \
                any(k not in ("request", "file") for k in form.keys()):
            raise _invalid("Send exactly one `request` text field and one `file` part.")
        d = req.document
        f = {"id": d.id, "name": d.name if d.name is not None else (parts[0].filename or ""),
             "content": await parts[0].read()}
        if d.type is not None:
            f["type"] = d.type
    try:
        out = await run_in_threadpool(_read_one, f, req.consent)
    except ValueError as e:  # an unknown document type
        raise ProblemError(422, "invalid-document", "The document cannot be read", str(e)) from None
    finally:
        f.clear()  # drop the bytes with the request
    return JSONResponse(out)
