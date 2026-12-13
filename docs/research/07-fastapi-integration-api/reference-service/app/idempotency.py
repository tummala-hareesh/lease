"""Idempotency-Key middleware (draft-ietf-httpapi-idempotency-key-header).

* Applies to POST and PATCH. Required on POST /v1/applications (creates applicant-facing links).
* Scope: (credential, key). Fingerprint: method + path + body hash.
* Same key + same fingerprint -> replay the stored response (header Idempotent-Replayed: true).
* Same key + different fingerprint -> 422. Same key still in flight -> 409.
* 5xx responses are not stored, so the client can retry. Production: Redis/Postgres with a 24 h TTL.
"""
from __future__ import annotations

import hashlib

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from .errors import problem_response

REQUIRED_ON = {("POST", "/v1/applications")}


class IdempotencyMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self.cache: dict[tuple[str, str], dict] = {}

    async def dispatch(self, request: Request, call_next):
        if request.method not in ("POST", "PATCH"):
            return await call_next(request)
        key = request.headers.get("idempotency-key")
        if key is None:
            if (request.method, request.url.path) in REQUIRED_ON:
                return problem_response(400, "idempotency-key-required", "Idempotency-Key header is required",
                                        instance=request.url.path)
            return await call_next(request)
        if not 1 <= len(key) <= 255:
            return problem_response(400, "idempotency-key-invalid", "Idempotency-Key must be 1-255 characters")
        body = await request.body()
        cred = hashlib.sha256(request.headers.get("authorization", "").encode()).hexdigest()
        fp = hashlib.sha256(request.method.encode() + request.url.path.encode() + b"\0" + body).hexdigest()
        slot = (cred, key)
        hit = self.cache.get(slot)
        if hit is not None:
            if hit["fp"] != fp:
                return problem_response(422, "idempotency-key-reused",
                                        "Idempotency-Key was already used with a different request")
            if hit.get("pending"):
                return problem_response(409, "idempotency-key-in-flight",
                                        "A request with this Idempotency-Key is still being processed")
            return Response(hit["body"], hit["status"], headers={**hit["headers"], "idempotent-replayed": "true"})
        self.cache[slot] = {"fp": fp, "pending": True}
        response = await call_next(request)
        content = b"".join([chunk async for chunk in response.body_iterator])
        headers = {k: v for k, v in response.headers.items() if k.lower() != "content-length"}
        if response.status_code >= 500:
            self.cache.pop(slot, None)
        else:
            self.cache[slot] = {"fp": fp, "status": response.status_code, "body": content, "headers": headers}
        return Response(content, response.status_code, headers=headers)
