"""App factory. Run: uvicorn api.main:app --reload"""
from fastapi import FastAPI

from lease_pipeline.rules import RULESET_VERSION
from lease_pipeline.stages import stage_versions

from . import errors
from .idempotency import IdempotencyMiddleware
from .routers import applications, audit, documents, listings, signals, webhooks
from .schemas import DISCLAIMER

API_VERSION = "1.0.0"


def create_app() -> FastAPI:
    app = FastAPI(
        title="LEASE Intake Partner API (reference)",
        version=API_VERSION,
        description=(
            "Consent-first document intake and fraud signals for Ontario rentals. "
            "The service shows evidence and signals; the customer decides. "
            f"{DISCLAIMER} Not legal advice."
        ),
    )
    errors.install(app)
    app.add_middleware(IdempotencyMiddleware)
    for r in (listings, applications, documents, signals, webhooks, audit):
        app.include_router(r.router)

    @app.get("/healthz", tags=["meta"])
    def healthz():
        return {"ok": True}

    @app.get("/health", tags=["meta"])
    def health():
        """Liveness plus what would run: the ruleset version and every pipeline stage version."""
        return {"status": "ok", "rulesetVersion": RULESET_VERSION, "stageVersions": stage_versions()}

    return app


app = create_app()
