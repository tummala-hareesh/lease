"""App factory. Run: uvicorn app.main:app --reload"""
from fastapi import FastAPI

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

    return app


app = create_app()
