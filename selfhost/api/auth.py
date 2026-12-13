"""API-key auth stub. Production: OAuth2 client-credentials tokens (per-org client) and/or hashed,
prefixed, rotatable per-org API keys with scopes, stored in a secrets manager in a Canadian region."""
from __future__ import annotations

import hashlib
from dataclasses import dataclass

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .errors import ProblemError

# Demo keys only. Never ship real keys in code.
DEMO_KEYS = {
    "lk_test_org_a": ("org_a", {"intake:write", "intake:read", "audit:read", "webhooks:manage"}),
    "lk_test_org_b": ("org_b", {"intake:write", "intake:read", "audit:read", "webhooks:manage"}),
    "lk_test_readonly_a": ("org_a", {"intake:read"}),
}

_bearer = HTTPBearer(auto_error=False, description="Per-organization API key (lk_...) or OAuth2 access token")


@dataclass(frozen=True)
class Principal:
    org_id: str
    key_id: str  # short hash, safe to log
    scopes: frozenset[str]

    @property
    def actor(self) -> str:
        return "api_key:" + self.key_id


def principal(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> Principal:
    if creds is None or creds.credentials not in DEMO_KEYS:
        raise ProblemError(401, "unauthorized", "Missing or invalid credentials")
    org, scopes = DEMO_KEYS[creds.credentials]
    return Principal(org, hashlib.sha256(creds.credentials.encode()).hexdigest()[:12], frozenset(scopes))


def require(scope: str):
    def dep(p: Principal = Depends(principal)) -> Principal:
        if scope not in p.scopes:
            raise ProblemError(403, "insufficient-scope", "Insufficient scope", f"This call needs '{scope}'.")
        return p
    return dep
