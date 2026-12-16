# LEASE Intake partner API: reference service

A small, runnable FastAPI sketch of the API that property-management platforms (Yardi, Entrata, AppFolio,
Buildium, Rent Manager, MRI and others) or brokerages would call. **This is not production code.** It uses an
in-memory store, demo API keys, a plain-text "extractor" and simulated presigned uploads.

The service shows evidence and signals. The customer decides. It never accepts or rejects an applicant.
*Automated signals for review. Not a determination of authenticity.*

## Run

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[test]"
pytest -q                      # 19 tests
uvicorn app.main:app --reload  # http://127.0.0.1:8000/docs
```

Demo keys: `Authorization: Bearer lk_test_org_a` (or `lk_test_org_b`, or `lk_test_readonly_a`).
`POST /v1/applications` requires an `Idempotency-Key` header.

## Flow

1. `POST /v1/document-set-policies`: fixed document set, checks, retention days, consent text version. Policies cannot be changed after creation.
2. `POST /v1/listings`: a unit, bound to one policy.
3. `POST /v1/applications`: returns `applicant_url` (hosted consent and upload flow, or an iframe src).
4. `POST /v1/applications/{id}/consents`: one record per purpose. Documents can only be collected after consent.
5. `POST /v1/applications/{id}/documents`: returns a single-use `upload_url`. `PUT` the bytes to it.
6. `POST /v1/applications/{id}/submit`: returns `202` plus `Location: /v1/jobs/{id}`. When processing finishes, a `signals.ready` webhook is sent.
7. `GET .../signals`, `.../extractions` and `.../evidence-file`: read the evidence and signals.
8. `POST .../decisions`: the customer records *their own* decision for the audit trail.
9. `DELETE /v1/applications/{id}` erases the data on request. A retention job (`services.purge_expired`) erases expired data on schedule.

## Rules the schema enforces (and tests check)

| Rule | Where |
|---|---|
| No fee, deposit, score, ratio, threshold or approve/reject fields anywhere in OpenAPI | `tests/test_compliance.py::test_openapi_has_no_fee_outcome_or_ratio_terms` |
| Unknown fields such as `application_fee`, `damage_deposit` or `min_income_ratio` return 422 | `extra="forbid"` on request models |
| Only the customer creates a Decision (`made_by: "customer"`) | `test_no_endpoint_produces_a_decision` |
| Income fields are withheld unless the policy has credit check, references and rental history, and the applicant consented to `income_review` | `services.income_permitted`, `public_extraction` |
| Rules that read income (`uses_income=True`) do not run unless income review is allowed | `pipeline.run_rules` |
| Same document set for every applicant; policies are immutable | `document-not-in-policy`, no PUT or PATCH on policies |
| Consent comes before collection; withdrawing a required consent erases the data | `consent-required`, `withdraw_consent` |
| Retention TTL (at most 180 days, a placeholder) | `delete_after`, `purge_expired` |
| Append-only, hash-chained audit log with no applicant PII; NDJSON export | `store.audit`, `verify_chain` |
| Tenant isolation: another org's ids return 404 | `test_tenant_isolation` |
| Errors use RFC 9457 `application/problem+json` | `app/errors.py` |
| Webhooks are signed per Standard Webhooks (HMAC-SHA256), carry thin payloads (ids only), and retry with backoff | `app/webhook_signing.py`, `app/webhook_delivery.py` |

## Extending the pipeline

Implement `pipeline.Extractor` (`supports`, `extract`) or `pipeline.SignalRule` (`id`, `version`,
`uses_income`, `evaluate`) and add it to `DEFAULT_EXTRACTORS` or `DEFAULT_RULES`. The example rule
`MrzCheckDigitRule` ports `mrzOk` and `parseMrz` (TD3) from `js/extract.js`. It uses the same points and bands
as `js/risk.js` (below 3 is low, 3 to 7 is medium, 8 or more is high).

## Not included (production gaps)

OAuth2 client-credentials token endpoint; hashed and rotatable keys; a database with row-level security;
object storage with KMS in `ca-central-1` or Canada Central; malware scanning; a real OCR or MRZ stack; a queue
worker; rate limiting (`RateLimit-Policy` / `RateLimit` headers, IETF draft); a webhook delivery worker and
dashboard; the applicant widget itself; SSO (SAML/OIDC) for customer users; and a PDF evidence file.
All test data is synthetic.
