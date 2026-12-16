"""Webhook endpoint management. Secrets are shown once on creation."""
from fastapi import APIRouter, Depends, Response

from .. import webhook_signing
from ..auth import Principal, require
from ..errors import not_found
from ..schemas import WebhookEndpoint, WebhookEndpointCreate, WebhookEndpointCreated
from ..store import Store, get_store, new_id, now

router = APIRouter(tags=["webhooks"])


@router.post("/v1/webhook-endpoints", status_code=201, response_model=WebhookEndpointCreated)
def create_endpoint(body: WebhookEndpointCreate, p: Principal = Depends(require("webhooks:manage")),
                    store: Store = Depends(get_store)):
    ep = {"id": new_id("whe"), "url": str(body.url), "events": [e.value for e in body.events],
          "secret": webhook_signing.new_secret(), "created_at": now()}
    store.org(p.org_id).webhooks[ep["id"]] = ep
    store.audit(p.org_id, p.actor, "webhook_endpoint.created", "webhook_endpoint", ep["id"], url=ep["url"])
    return ep


@router.get("/v1/webhook-endpoints", response_model=list[WebhookEndpoint])
def list_endpoints(p: Principal = Depends(require("webhooks:manage")), store: Store = Depends(get_store)):
    return [{k: v for k, v in ep.items() if k != "secret"} for ep in store.org(p.org_id).webhooks.values()]


@router.delete("/v1/webhook-endpoints/{endpoint_id}", status_code=204)
def delete_endpoint(endpoint_id: str, p: Principal = Depends(require("webhooks:manage")),
                    store: Store = Depends(get_store)):
    if store.org(p.org_id).webhooks.pop(endpoint_id, None) is None:
        raise not_found("webhook endpoint")
    store.audit(p.org_id, p.actor, "webhook_endpoint.deleted", "webhook_endpoint", endpoint_id)
    return Response(status_code=204)
