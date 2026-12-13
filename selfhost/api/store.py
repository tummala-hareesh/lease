"""In-memory, per-organization store. Production: Postgres (row-level security on org_id) plus object
storage with SSE-KMS, both in a Canadian region; this file only shows the shape."""
from __future__ import annotations

import hashlib
import json
import secrets
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(8)}"


GENESIS = "0" * 64


@dataclass
class OrgData:
    policies: dict[str, dict] = field(default_factory=dict)
    listings: dict[str, dict] = field(default_factory=dict)
    applications: dict[str, dict] = field(default_factory=dict)
    applicants: dict[str, dict] = field(default_factory=dict)      # application_id -> PII
    consents: dict[str, list[dict]] = field(default_factory=lambda: defaultdict(list))
    documents: dict[str, dict] = field(default_factory=dict)
    blobs: dict[str, bytes] = field(default_factory=dict)          # document_id -> bytes
    extractions: dict[str, dict] = field(default_factory=dict)     # document_id -> raw result
    signal_reports: dict[str, dict] = field(default_factory=dict)  # application_id -> report
    decisions: dict[str, list[dict]] = field(default_factory=lambda: defaultdict(list))
    jobs: dict[str, dict] = field(default_factory=dict)
    webhooks: dict[str, dict] = field(default_factory=dict)
    outbox: list[dict] = field(default_factory=list)
    audit: list[dict] = field(default_factory=list)


class Store:
    def __init__(self) -> None:
        self.orgs: dict[str, OrgData] = defaultdict(OrgData)
        self.upload_tokens: dict[str, tuple[str, str, datetime]] = {}  # token -> (org, doc_id, expiry)

    def org(self, org_id: str) -> OrgData:
        return self.orgs[org_id]

    # Append-only, hash-chained audit log. Details must never contain document content or PII.
    def audit(self, org_id: str, actor: str, action: str, resource_type: str, resource_id: str,
              **details: Any) -> dict:
        log = self.org(org_id).audit
        prev = log[-1]["hash"] if log else GENESIS
        ev = {"seq": len(log) + 1, "at": now(), "actor": actor, "action": action,
              "resource_type": resource_type, "resource_id": resource_id, "details": details,
              "prev_hash": prev}
        payload = json.dumps({k: v for k, v in ev.items()}, default=str, sort_keys=True)
        ev["hash"] = hashlib.sha256((prev + payload).encode()).hexdigest()
        log.append(ev)
        return ev


def verify_chain(events: list[dict]) -> bool:
    prev = GENESIS
    for ev in events:
        body = {k: v for k, v in ev.items() if k != "hash"}
        if body["prev_hash"] != prev:
            return False
        digest = hashlib.sha256((prev + json.dumps(body, default=str, sort_keys=True)).encode()).hexdigest()
        if digest != ev["hash"]:
            return False
        prev = ev["hash"]
    return True


STORE = Store()


def get_store() -> Store:
    return STORE
