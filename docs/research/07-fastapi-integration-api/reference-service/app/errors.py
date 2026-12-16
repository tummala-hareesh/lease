"""RFC 9457 problem details for every error the API returns."""
from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

PROBLEM_BASE = "https://docs.intake.example.ca/problems/"  # placeholder domain
PROBLEM_JSON = "application/problem+json"


class ProblemError(Exception):
    def __init__(self, status: int, slug: str, title: str, detail: str | None = None, **ext):
        self.status, self.slug, self.title, self.detail, self.ext = status, slug, title, detail, ext


def problem_response(status: int, slug: str, title: str, detail: str | None = None,
                     instance: str | None = None, **ext) -> JSONResponse:
    body = {"type": PROBLEM_BASE + slug, "title": title, "status": status}
    if detail:
        body["detail"] = detail
    if instance:
        body["instance"] = instance
    body.update(ext)
    return JSONResponse(body, status_code=status, media_type=PROBLEM_JSON)


def not_found(what: str) -> ProblemError:
    # Cross-tenant lookups also land here: never reveal that another org's id exists.
    return ProblemError(404, "not-found", "Resource not found", f"No {what} with that id in your organization.")


def install(app: FastAPI) -> None:
    @app.exception_handler(ProblemError)
    async def _problem(request: Request, exc: ProblemError):
        return problem_response(exc.status, exc.slug, exc.title, exc.detail, str(request.url.path), **exc.ext)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        errors = [{"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]} for e in exc.errors()]
        return problem_response(422, "validation-error", "Request is not valid",
                                "One or more fields are invalid or not allowed.", str(request.url.path),
                                errors=errors)

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        return problem_response(exc.status_code, "http-" + str(exc.status_code), str(exc.detail),
                                instance=str(request.url.path))
