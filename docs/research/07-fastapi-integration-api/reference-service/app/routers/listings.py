"""Document-set policies (immutable) and listings (policy fixed at creation)."""
from fastapi import APIRouter, Depends

from ..auth import Principal, require
from ..errors import ProblemError, not_found
from ..schemas import INCOME_GATE, DocumentSetPolicy, DocumentSetPolicyCreate, Listing, ListingCreate
from ..store import Store, get_store, new_id, now

router = APIRouter(tags=["listings"])


@router.post("/v1/document-set-policies", status_code=201, response_model=DocumentSetPolicy)
def create_policy(body: DocumentSetPolicyCreate, p: Principal = Depends(require("intake:write")),
                  store: Store = Depends(get_store)):
    if len(set(body.required_documents)) != len(body.required_documents):
        raise ProblemError(422, "duplicate-document-type", "Each document type may appear once")
    pol = {**body.model_dump(), "id": new_id("pol"), "locked": True, "created_at": now(),
           "income_review_permitted": INCOME_GATE.issubset(set(body.checks))}
    store.org(p.org_id).policies[pol["id"]] = pol
    store.audit(p.org_id, p.actor, "policy.created", "policy", pol["id"],
                documents=[d.value for d in body.required_documents], checks=[c.value for c in body.checks],
                retention_days=body.retention_days)
    return pol


@router.get("/v1/document-set-policies", response_model=list[DocumentSetPolicy])
def list_policies(p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    return list(store.org(p.org_id).policies.values())


@router.get("/v1/document-set-policies/{policy_id}", response_model=DocumentSetPolicy)
def get_policy(policy_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    pol = store.org(p.org_id).policies.get(policy_id)
    if pol is None:
        raise not_found("policy")
    return pol


@router.post("/v1/listings", status_code=201, response_model=Listing)
def create_listing(body: ListingCreate, p: Principal = Depends(require("intake:write")),
                   store: Store = Depends(get_store)):
    org = store.org(p.org_id)
    if body.policy_id not in org.policies:
        raise not_found("policy")
    lst = {**body.model_dump(), "id": new_id("lst"), "created_at": now()}
    org.listings[lst["id"]] = lst
    store.audit(p.org_id, p.actor, "listing.created", "listing", lst["id"], policy_id=body.policy_id)
    return lst


@router.get("/v1/listings", response_model=list[Listing])
def list_listings(p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    return list(store.org(p.org_id).listings.values())


@router.get("/v1/listings/{listing_id}", response_model=Listing)
def get_listing(listing_id: str, p: Principal = Depends(require("intake:read")), store: Store = Depends(get_store)):
    lst = store.org(p.org_id).listings.get(listing_id)
    if lst is None:
        raise not_found("listing")
    return lst
