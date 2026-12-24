"""App factory. Run: uvicorn api.main:app --reload

Environment (read when the app is created):
  LEASE_SELFHOST_TOKEN    optional access token for POST /v1/evidence-file (api/auth.py selfhost_access)
  LEASE_ALLOWED_ORIGINS   browser origins allowed by CORS (api/cors.py; default: the LEASE app + localhost)
"""
import os

from fastapi import FastAPI

from lease_pipeline import ocr
from lease_pipeline.rules import RULESET_VERSION
from lease_pipeline.stages import stage_versions

from . import cors, errors
from .idempotency import IdempotencyMiddleware
from .routers import applications, audit, documents, evidence, listings, signals, webhooks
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
    app.state.selfhost_token = os.environ.get("LEASE_SELFHOST_TOKEN") or None
    app.add_middleware(IdempotencyMiddleware)
    cors.install(app)  # added last = outermost: error responses carry CORS headers too, so the app can show them
    for r in (listings, applications, documents, signals, webhooks, audit, evidence):
        app.include_router(r.router)

    @app.get("/healthz", tags=["meta"])
    def healthz():
        return {"ok": True}

    @app.get("/health", tags=["meta"])
    def health():
        """Liveness plus what would run: the ruleset version, every pipeline stage version and the photo reader."""
        return {"status": "ok", "rulesetVersion": RULESET_VERSION, "stageVersions": stage_versions(),
                "ocrEngine": ocr.engine_name()}

    return app


app = create_app()
