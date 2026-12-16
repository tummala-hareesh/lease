"""CORS for the browser app (ADR-001 item 6: the landlord may point LEASE at this server). Only listed origins get
CORS headers; a wildcard is refused, so no other web page can send documents here from a visitor's browser.

    LEASE_ALLOWED_ORIGINS   comma-separated exact origins, e.g. "https://lease.example.ca,http://intranet:8080".
                            Unset: the public app (APP_ORIGINS) and http://localhost / http://127.0.0.1 on any port
                            (a local copy of the app). When set, the list replaces that default.

A public https page calling a server on this machine or the local network may be asked to pass a Private Network
Access preflight: an allowed origin gets `Access-Control-Allow-Private-Network: true`.
"""
from __future__ import annotations

import os
import re

from starlette.datastructures import Headers
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import Response

# The public app; the second is its Vercel address before the project was renamed (2026-12-16), kept during the switch.
APP_ORIGINS = ["https://lease-ontario.vercel.app", "https://tenant-screening-rose.vercel.app"]
LOCALHOST = r"^http://(localhost|127\.0\.0\.1)(:\d{1,5})?$"
METHODS = ["GET", "POST"]
HEADERS = ["Authorization", "Content-Type"]


def allowed_origins(env: str | None = None) -> tuple[list[str], str | None]:
    """(exact origins, origin regex or None) from LEASE_ALLOWED_ORIGINS (default: the app + localhost)."""
    raw = os.environ.get("LEASE_ALLOWED_ORIGINS") if env is None else env
    if raw is None or not raw.strip():
        return list(APP_ORIGINS), LOCALHOST
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    for o in origins:
        if "*" in o:
            raise ValueError("LEASE_ALLOWED_ORIGINS: a wildcard origin is not allowed; list each origin")
        if not re.fullmatch(r"https?://[^/\s]+", o):
            raise ValueError(f"LEASE_ALLOWED_ORIGINS: {o!r} is not an origin like https://host[:port]")
    return origins, None


class LeaseCORS(CORSMiddleware):
    """Starlette CORS with the Private Network Access answer kept for allowed origins only (Starlette adds it to
    every preflight once allow_private_network is on, even a refused one)."""

    def preflight_response(self, request_headers: Headers) -> Response:
        response = super().preflight_response(request_headers)
        if not self.is_allowed_origin(request_headers.get("origin", "")) and \
                "access-control-allow-private-network" in response.headers:
            del response.headers["access-control-allow-private-network"]
        return response


def install(app) -> None:
    origins, regex = allowed_origins()
    app.add_middleware(LeaseCORS, allow_origins=origins, allow_origin_regex=regex, allow_methods=METHODS,
                       allow_headers=HEADERS, allow_credentials=False, allow_private_network=True, max_age=600)
