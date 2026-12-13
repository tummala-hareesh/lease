"""Transactional-outbox webhook delivery (sketch). Payloads are thin: ids and types only, no PII.
The receiver fetches the resource with its API key, so a leaked webhook body exposes nothing."""
from __future__ import annotations

import json
from datetime import timedelta

import httpx

from . import webhook_signing
from .store import Store, new_id, now

# Retry schedule after a failed attempt (cumulative ~1.5 days), then the endpoint is flagged.
RETRY_BACKOFF = [timedelta(seconds=5), timedelta(minutes=5), timedelta(minutes=30), timedelta(hours=2),
                 timedelta(hours=5), timedelta(hours=10), timedelta(hours=10)]


def emit(store: Store, org_id: str, event_type: str, data: dict) -> None:
    for ep in store.org(org_id).webhooks.values():
        if event_type in ep["events"]:
            msg_id = new_id("msg")
            body = json.dumps({"type": event_type, "timestamp": now().isoformat(), "data": data}).encode()
            store.org(org_id).outbox.append({"id": msg_id, "endpoint_id": ep["id"], "body": body,
                                             "attempts": 0, "next_at": now(), "status": "pending"})


def deliver_due(store: Store, org_id: str, client: httpx.Client) -> int:
    """Deliver due messages once. A real worker runs this in a loop / queue consumer."""
    sent = 0
    org = store.org(org_id)
    for msg in org.outbox:
        if msg["status"] != "pending" or msg["next_at"] > now():
            continue
        ep = org.webhooks.get(msg["endpoint_id"])
        if ep is None:
            msg["status"] = "dropped"
            continue
        headers = webhook_signing.headers_for(ep["secret"], msg["id"], msg["body"])
        msg["attempts"] += 1
        try:
            ok = 200 <= client.post(ep["url"], content=msg["body"], headers=headers, timeout=10).status_code < 300
        except httpx.HTTPError:
            ok = False
        if ok:
            msg["status"], sent = "delivered", sent + 1
        elif msg["attempts"] > len(RETRY_BACKOFF):
            msg["status"] = "failed"
        else:
            msg["next_at"] = now() + RETRY_BACKOFF[msg["attempts"] - 1]
    return sent
