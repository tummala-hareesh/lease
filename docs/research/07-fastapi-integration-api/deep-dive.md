# 07: FastAPI integration API for landlord and property-management software (deep dive)

Topic: "Create Python FastAPI-based services so that we can plug into large landlord software too."
Researched and written 2026-12-13. All URLs were accessed 2026-12-13. This is not legal advice. Statements
from third-party integration vendors (Propexo, Supergood, Apideck, apis.io) are secondary sources and are
marked as such. Reference code is in [`reference-service/`](reference-service/README.md).

Confidence: **H** = primary source (vendor or standards body) · **M** = consistent secondary sources ·
**L** = a single secondary source, or inference.

---

## 1. Key findings

1. **No major property-management system (PMS) offers self-serve API access.** Yardi, Entrata, RealPage,
   AppFolio, MRI and Rent Manager all require a partner agreement, then certification or QA, then enablement
   for each client. Some charge annual fees (Yardi per interface; Rent Manager about US$3k per year per
   Propexo; AppFolio Stack has a vendor fee and possibly revenue share per Propexo). (H/M)
2. **Yardi's Standard Interface Partner Program (SIPP) is out of reach for a new vendor.** It requires a
   company at least 2 years old, **3 mutual Voyager clients**, a separate Data Exchange Agreement per
   interface type, and an annual licence fee per interface. Yardi also sells its own Canadian screening and
   **ID Verify for Canada**, and ScreeningWorks Pro Document Authentication (built with Snappt). Inside
   Yardi, LEASE would compete with a native product. (H for requirements; L for the "about $25K per
   interface" figure)
3. **The closest pattern to copy is Snappt, a US document-fraud vendor.** The PMS triggers it, Snappt emails
   the applicant a **hosted upload link**, and the result lands back in the PMS (Yardi: the Document
   Verification tab with a PDF; RealPage OneSite: the activity log, with review in Snappt's own inbox).
   RealPage reportedly does not accept file uploads through its API (Propexo). **LEASE must therefore host
   the consent and upload flow itself and push back status, links and a PDF evidence file. It cannot rely
   on the PMS to move documents.** (M)
4. **Smaller platforms are the realistic first integrations.** Buildium Open API (Premium plan; webhooks
   signed with HMAC-SHA256 per a secondary source), Rent Manager (partner token, about US$3k per year),
   AppFolio Stack (OAuth 2.0, sandbox and webhooks after approval; about 3+ months), and Canadian
   **liv.rent** (enterprise webhooks, XML feed, Zapier). A unified-API vendor such as Propexo is a shortcut
   for PMS write-back. (M)
5. **Canadian listing and screening players do not publish open APIs.** Rentsync/Rentals.ca's API is for
   listing syndication (LIFT). SingleKey offers its API to partners only (it integrates with Yardi, Buildium,
   Rent Manager and Entrata). FrontLobby builds custom integrations. Zillow offers only feeds and a Lead API,
   with no screening API. LEASE should not expect to plug into these. It should make its own API easy for
   them to adopt. (M)
6. **Industry data standards exist but encode outcomes.** MITS (NMHC) publishes a Property-Marketing/ILS data
   dictionary (v3 to v5; v5 adds fee categories) and a **Resident Screening Schema v2.0**. We did not open
   the schema. Screening schemas of this kind usually carry a decision or recommendation field. If LEASE maps
   to MITS, it must leave outcome and fee fields empty. (H that the standards exist; L about the field
   contents, which are **unverified**)
7. **The API design building blocks are now standard or close to it.** RFC 9457 problem details (RFC).
   Idempotency-Key header (IETF httpapi draft **-09**, 2026-11-21, still a working-group document).
   RateLimit header fields (draft **-12**, 2026-11-20). Standard Webhooks (HMAC-SHA256 over
   `id.timestamp.body`, 5-minute tolerance, recommended by OWASP). (H)
8. **Canadian privacy law.** Bill C-27 (CPPA) died. **Bill C-36, the Protecting Privacy and Consumer Data
   Act**, was tabled in June 2026. It would replace Part 1 of PIPEDA, create a new regulator, and add an
   explicit duty to assess and mitigate privacy risk *before transferring personal information outside
   Canada*. PIPEDA still applies today. Canadian residency remains a selling point and is likely to become a
   compliance requirement. (H for tabling; C-36's parliamentary stage is **unverified**)

---

## 2. Integration surfaces by platform

| Platform | Access model | Auth / transport | Screening / document hooks | Fit for LEASE | Conf. |
|---|---|---|---|---|---|
| **Yardi Voyager / Breeze / RentCafe** | Standard Interface Partner Program: company ≥2 yrs, ≥3 mutual Voyager clients, Data Exchange Agreement per interface type, annual fee per interface, dev sandbox | Yardi interfaces (historically SOAP/XML; not re-verified) | Native Resident Screening (Canada), ID Verify for Canada, ScreeningWorks Pro doc authentication (Snappt). RentCafe ILS feeds Canadian listings | Later (2027+), once 3 mutual clients exist. Until then, use a standalone link and PDF evidence file | H/L |
| **Entrata** | Partner program, new API gateway (legacy one deprecated 2025-04-15); developer.entrata.com; IP allow-listing; per-client, per-service enablement | API key issued per client/service | ResidentVerify integrates Snappt (2024) | US-centric; low Canadian priority | M |
| **RealPage** (OneSite, RealPage Exchange) | Registered Vendor (free, limited) or App Partner (paid, fuller APIs); keys from the RPX team | API key per vendor | Snappt pattern: status "Not Completed", applicant emailed, activity-log update. **No file upload via API** (Propexo) | Low Canadian priority | M |
| **AppFolio Stack** | Partner form, security questionnaire, build and test with AppFolio, then marketplace listing. Alternative: customer-provided Database API (Plus read-only / Max read-write) | OAuth 2.0, sandbox, webhooks for approved partners (apis.io) | SafeRent runs screening inside AppFolio | Medium. US-heavy, some Canadian users | M |
| **Buildium Open API** | Customer enables it (Premium plan) | Client id + secret per account; webhooks signed with HMAC-SHA256, managed in the UI (secondary) | `ApplicantsApi` (create/update applicant); applicant webhook events | **High (early)**. Self-serve per customer, used by small and mid Canadian PMs | M |
| **Rent Manager** | Partner programme about US$3k/yr (Propexo), test portal, Partner Web Access approval | Partner token auth required in production; REST (WAPI) | 200+ partners; SingleKey is listed | **High (early)** | M |
| **MRI Software** (Residential, Canada) | Partner Connect; no self-serve portal; MIX partner key under agreement | MIX API key; about 1,000 req / 5 min (Apideck) | Not public | Medium. Strong in Canadian commercial and multi-res | M/L |
| **Rentsync / Rentals.ca** | LIFT API (developer portal) | Not verified | Listing syndication only | Listing context only | M |
| **liv.rent** (Canada) | Enterprise plan; account manager sets up integrations | Webhooks, XML feed, Zapier; Yardi / Buildium / RentSync connectors | No screening API found | **High**. Canadian, enterprise webhooks | M |
| **SingleKey** | Partner-only API, co-labelling | Not public | Integrates Yardi, Buildium, Rent Manager, Entrata | Partner or competitor; possible referral path | M |
| **FrontLobby** | Custom integrations, no public docs | n/a | Rent reporting | Low | M |
| **Zillow Rentals** | Free listing feed program (4–6 wk test); Lead API (HTTP POST to your endpoint, fixed fields) | Feed / webhook | Screening via Experian/CIC; no partner API | Not relevant in Canada | M |

### How screening and fraud vendors typically integrate (synthesis)

1. **Hosted applicant link or iframe.** The PMS or the agent creates the application. The vendor emails or
   embeds a link. The applicant consents and uploads on the vendor's domain, so the PMS never touches the
   documents. This is the Snappt pattern, and LEASE's `applicant_url` follows it.
2. **Result write-back.** The vendor pushes status, a summary and a PDF report into the PMS "screening"
   tab, activity log or document store, through the partner interface.
3. **Webhook to the integrator.** For platforms the vendor does not certify with, it sends webhooks plus a
   REST read API. Unified-API vendors (Propexo and similar) can translate these into PMS writes.
4. **SSO / deep link.** Leasing agents click through from the PMS into the vendor's review inbox, using
   OIDC/SAML or a signed deep link.
5. **Standards feeds.** MITS ILS XML is used for listing data. MITS screening is less common in public
   vendor material.

---

## 3. API design practices applied

| Concern | Choice for LEASE | Why / source |
|---|---|---|
| AuthN | **OAuth2 client credentials** (one client per org per integration, scoped) for platforms. **Per-org API keys** (`lk_live_…`, stored hashed, prefix-identifiable, rotatable, scoped) for smaller customers. SSO (OIDC/SAML) for human users | Matches the PMS ecosystem (AppFolio OAuth 2.0; Buildium client id/secret; Rent Manager partner token). Enterprise questionnaires ask for scoped, rotatable credentials |
| Multi-tenancy | `org_id` comes from the credential, never from the request. Every query is scoped by org, and Postgres row-level security backs this up. Another org's ids return **404**, never 403 | Avoids leaking that an id exists |
| Platform-on-behalf-of | A PMS partner credential plus a `Lease-Org` header that is valid only for orgs that granted the partner access (connected-account model) | Needed once one PMS integration serves many PM companies |
| Idempotency | `Idempotency-Key` on POST/PATCH; required on application creation. Same key and body replays the stored response; different body gives 422; in flight gives 409; 24 h TTL | IETF draft-ietf-httpapi-idempotency-key-header-09 |
| Async work | `POST …/submit` returns **202**, `Location: /v1/jobs/{id}` and `Retry-After`. Poll the job or receive `signals.ready` | OCR plus rules take seconds to minutes |
| Webhooks | Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<b64>`); HMAC-SHA256; secret rotation by sending several signatures; **thin payloads (ids only, no PII)**; transactional outbox; exponential retries over about 1.5 days, then the endpoint is disabled and the customer told; receivers dedupe on `webhook-id` | standardwebhooks.com; OWASP Webhook Security Cheat Sheet |
| Errors | RFC 9457 `application/problem+json`, with stable `type` URIs such as `…/consent-required`, `…/document-not-in-policy` and `…/idempotency-key-reused` | RFC 9457 |
| Versioning | Major version in the path (`/v1`). Additive changes only within v1. OpenAPI 3.1 published per release. Optional date-pinned `Lease-Version` header later. Deprecation and Sunset headers, at least 12 months' notice | Common practice |
| Rate limits | Per credential, token bucket; `RateLimit-Policy` / `RateLimit` headers; 429 with `Retry-After` | IETF draft-ietf-httpapi-ratelimit-headers-12 |
| Uploads | Presigned, single-use PUT to object storage in a Canadian region (about 15 min, size and type conditions). Object-created event, then malware scan, then pipeline | Keeps large files off the API tier |
| Embeddable widget | `applicant_url` is used as a link or iframe. A short-lived applicant session token is bound to one application. CSP `frame-ancestors` set to the customer's allow-listed origins. No customer JavaScript runs inside | Snappt-style hosted flow |
| Audit | Append-only, hash-chained events with no document content or applicant PII. Cursor-paginated `GET /v1/audit-events`; **NDJSON export** for SIEM / evidence | Ontario "same criteria plus audit log" rule; SOC 2 CC7 |
| Deletion | `DELETE /v1/applications/{id}` (customer request); consent withdrawal erases data; scheduled TTL purge; `application.deleted` and `retention.purged` webhooks so the PMS can delete its copies | PIPEDA Principle 4.5 (retention); C-36 direction |
| Residency | All storage, queues, OCR and LLM calls stay in `ca-central-1` / Canada Central / `northamerica-northeast1`. Subprocessors are listed. Any non-Canadian processing would need the C-36-style pre-transfer assessment | CONTEXT.md; Bill C-36 commentary |
| Trust package for enterprise buyers | SOC 2 Type II (Type I first, within about 6–12 months); annual pen test; DPA and subprocessor list; SSO/SCIM; data-flow diagram; incident SLA; Canadian residency attestation. SingleKey markets SOC 2, so buyers will ask | Practice; SingleKey (competitor) signal (M) |

---

## 4. Resource model

```
Org ─┬─ User (SSO)                         ApiCredential (OAuth client / API key, scopes)
     ├─ DocumentSetPolicy (immutable) ─── Listing ─── Application ─┬─ Consent (per purpose, versioned)
     ├─ WebhookEndpoint                                            ├─ Document ── ExtractionResult
     └─ AuditEvent (hash chain)                                    ├─ SignalReport ── Signal*
                                                                   ├─ EvidenceFile (JSON now, PDF later)
                                                                   ├─ Decision* (recorded BY customer)
                                                                   └─ Job (async processing)
```

| Resource | Key fields | Rule encoded |
|---|---|---|
| DocumentSetPolicy | `required_documents[]`, `checks[]` ⊆ {credit_check, references, rental_history}, `retention_days` (≤180 placeholder), `consent_text_version`, `locked: true`, `income_review_permitted` (derived) | Same documents for every applicant; immutable; income gate is derived, not settable |
| Listing | `label`, `external_ref` (PMS unit id), `policy_id` | No rent-to-income, fee or deposit fields |
| Application | `status` ∈ awaiting_consent → collecting_documents → processing → ready_for_review / deleted; `applicant_url`; `delete_after` | Status has no outcome values |
| Consent | `purpose` ∈ identity_verification, document_fraud_signals, income_review; `consent_text_version` must match the policy; `method`; `withdrawn_at` | Consent before collection; withdrawal erases data |
| Document | `document_type` (must be in the policy), `upload_url`, `sha256`, `delete_after` | Collect only the standard set |
| ExtractionResult | `fields{}`, `withheld_fields[]`, extractor + version | Income fields withheld unless the policy has all three checks **and** income consent |
| Signal / SignalReport | `rule_id`, `rule_version`, `points`, `title`, `evidence`, `source`, `document_ids`; `attention_band` (none/low/medium/high), fixed `disclaimer` | Review attention only. No "score", no "fraud", no outcome |
| Decision | `status` ∈ offer_made, not_proceeding, applicant_withdrew, on_hold; `recorded_by`; `made_by: "customer"` | Only ever written by the customer |
| AuditEvent | `seq`, `actor`, `action`, `resource`, `details` (no PII), `prev_hash`, `hash` | Tamper-evident trail |
| WebhookEndpoint | `url`, `events[]`, secret (shown once) | Thin payloads |

**Deliberately absent:** application fee, holding or damage deposit, payment, price, credit-score minimum,
income ratio or multiple, threshold, recommendation, approve/reject, pass/fail, "fraud score", tenant score.
A test (`test_openapi_has_no_fee_outcome_or_ratio_terms`) scans every OpenAPI property name, title, enum and
path for these terms. Request models use `extra="forbid"`, so `application_fee: 50` returns 422 instead of
being silently ignored.

---

## 5. Endpoint list (v1)

| Method | Path | Notes |
|---|---|---|
| POST/GET | `/v1/document-set-policies`, `/{id}` | No PUT or PATCH (immutable) |
| POST/GET | `/v1/listings`, `/{id}` | Policy fixed at creation |
| POST | `/v1/applications` | **Idempotency-Key required**; returns `applicant_url` |
| GET | `/v1/applications?listing_id=`, `/{id}` | |
| POST/GET | `/v1/applications/{id}/consents` | |
| POST | `/v1/applications/{id}/consents/{cid}/withdraw` | Required-purpose withdrawal erases the data |
| POST/GET | `/v1/applications/{id}/documents` | POST returns a presigned `upload_url` |
| PUT | `/v1/uploads/{token}` | Stand-in for the object-store presigned PUT |
| POST | `/v1/applications/{id}/submit` | 202 + `Location: /v1/jobs/{id}` |
| GET | `/v1/jobs/{id}` | queued / running / succeeded / failed |
| GET | `/v1/applications/{id}/extractions` | Income-gated |
| GET | `/v1/applications/{id}/signals` | 409 `not-ready` until processed |
| GET | `/v1/applications/{id}/evidence-file` | JSON bundle (PDF in production); the view is audited |
| POST/GET | `/v1/applications/{id}/decisions` | Customer-recorded |
| DELETE | `/v1/applications/{id}` | Erasure |
| POST/GET/DELETE | `/v1/webhook-endpoints` | |
| GET | `/v1/audit-events?after_seq=&limit=`, `/v1/audit-events/export` | NDJSON |
| *Later* | `/oauth/token`, `/v1/applicant-sessions` (widget token), `/v1/webhook-endpoints/{id}/test`, `/v1/webhook-messages` (replay), `/v1/orgs/{id}/connections` (partner-on-behalf-of) | |

## 6. Webhook event catalogue

`application.created` · `consent.recorded` · `consent.withdrawn` · `document.uploaded` ·
`application.submitted` · `signals.ready` · `application.processing_failed` · `decision.recorded` ·
`application.deleted` · `retention.purged`. Every payload has the shape
`{type, timestamp, data:{ids only}}`. Receivers fetch details with their credential.

## 7. Error model (RFC 9457)

`application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, plus extensions such as
`errors[]` and `missing[]`. Types used in the scaffold: `validation-error`, `unauthorized`,
`insufficient-scope`, `not-found`, `consent-required`, `consent-version-mismatch`, `document-not-in-policy`,
`document-exists`, `document-set-incomplete`, `invalid-state`, `not-ready`, `upload-url-invalid`,
`upload-size`, `idempotency-key-required`, `idempotency-key-reused`, `idempotency-key-in-flight`.

## 8. Reference scaffold status

`reference-service/` contains FastAPI with Pydantic v2 models, routers for listings, applications,
documents, signals, webhooks and audit, an API-key auth stub with scopes, an in-memory per-org store, the
idempotency middleware, a Standard Webhooks signer, outbox delivery with retries, `Extractor` /
`SignalRule` protocols, and `MrzCheckDigitRule` (a port of `mrzOk`/`parseMrz` TD3 from `js/extract.js`,
with points and bands as in `js/risk.js`) plus `IdExpiredRule`.

**Tests: 19 passed** (Python 3.13.7; fastapi 0.168.0, pydantic 2.14.4, starlette 1.10.0, httpx 0.29.0,
pytest 9.2.0) in a scratch venv outside the repo. A mutation check (temporarily adding `application_fee` to
`Listing`) made the OpenAPI compliance test fail, as intended. There was one warning: Starlette deprecates
`httpx` in `TestClient` in favour of `httpx2`. It is harmless for now.

## 9. Recommendation for LEASE

1. **Build the API first, PMS certifications second.** Ship `/v1` with the hosted applicant link, the
   webhooks and the PDF evidence file. Any brokerage, PM or integrator can use this without anyone's
   permission.
2. **Sequence the integrations:** (a) Zapier/Make app and generic webhooks; (b) Buildium and Rent Manager,
   both customer-enabled or cheap; (c) liv.rent enterprise; (d) AppFolio Stack (start the security
   questionnaire early); (e) a Yardi SIPP application once 3 mutual Voyager clients exist; (f) MRI Partner
   Connect for Canadian multi-residential operators. Consider a unified-API vendor for write-back instead of
   building each connector.
3. **Write back evidence, never outcomes.** In the PMS, post a status ("LEASE evidence ready"), a link and a
   PDF. If a PMS screening interface or MITS screening schema requires a decision or recommendation field,
   leave it empty or set to "review", and document why. Never map `attention_band` to accept/reject.
4. **Get the trust package going now:** SOC 2 Type I, then Type II; DPA; subprocessor list; Canadian
   residency; pen test. Enterprise buyers and every partner program's security questionnaire will ask.
5. **Keep the schema itself the compliance boundary.** Run the forbidden-term and income-gate tests in CI
   for every API change.

## 10. Open questions

- What exactly do Yardi's screening interface and the MITS Resident Screening Schema v2.0 require (fields,
  decision codes, transport)? This needs the documents from Yardi or NMHC. **Unverified.**
- Do Buildium's webhooks actually cover applicant events, and in what payload shape? The claim comes from a
  secondary source; check developer.buildium.com.
- What are AppFolio Stack's fees and revenue share in 2026, and how many of its customers are Canadian?
- Can a PMS partner hold one credential for many orgs (connected accounts)? What consent UX does the PM's
  end customer need for that?
- What is Bill C-36's parliamentary stage, and will its cross-border transfer assessment apply to US-hosted
  LLM fallbacks? This needs counsel.
- Does a hosted applicant flow on LEASE's domain create a direct relationship with the applicant (and so
  controller obligations), or is LEASE purely the PM's service provider? This needs counsel.
- Will customers accept an attention band at all, or only a list of signals? (Product question; the band
  already exists in `js/risk.js`.)

---

## Sources (accessed 2026-12-13)

**Yardi**
- Become an Interface Partner: https://www.yardi.com/?p=359162 and https://yardi.com/?p=2754 (requirements as quoted in search results; the page returned 403 to our fetcher)
- Resident Screening for Canada brochure: https://resources.yardi.com/documents/resident-screening-for-canada-brochure
- ID Verify for Canada brochure: https://resources.yardi.com/documents/id-verify-for-canada-brochure
- ScreeningWorks Pro document authentication: https://resources.yardi.com/documents/screeningworks-pro-document-authentication-brochure
- Yardi & Snappt partnership: https://www.yardi.com/?p=358989
- RentCafe ILS (Canada, Breeze Premier): https://resources.yardi.com/documents/rentcafe-ils-for-yardi-breeze-premier-canada-brochure
- PetScreening joins SIPP: https://prnewswire.com/news-releases/petscreening-announces-joining-yardis-standard-interface-partnership-program-300925701.html
- SnapInspect qualified Yardi interface vendor (Apr 2026): https://www.aap.com.au/aapreleases/cision20260423ae42444/
- Secondary, fee estimate: https://supergood.ai/api-report-card/yardi-systems

**Entrata / RealPage / AppFolio / Buildium / Rent Manager / MRI**
- Entrata partners: https://www.entrata.com/partners · API docs notice: https://docs.entrata.com/api-documentation · Enhanced API program (2024): https://www.entrata.com/press/entrata-introduces-enchanced-api-program-commitment-to-building-best-partner-ecosystem-in-the-industry · Snappt + Entrata: https://www.entrata.com/press/snappt-and-entrata-unveil-partnership-to-enhance-document-fraud-detection
- RealPage Exchange: https://www.realpage.com/exchange/ · Registered Vendor tech spec: https://www.realpage.com/lp/online-data-exchange-migration/assets/Registered_Vendor_Technical_Specifications.pdf · Propexo notes (no file upload): https://docs.propexo.com/pms-guidance/real-page/important-notes
- AppFolio Stack: https://www.appfolio.com/stack · become a partner: https://appfolio.com/stack/become-a-partner · SafeRent: https://www.appfolio.com/partners/saferent · Propexo guide: https://docs.propexo.com/pms-guidance/appfolio/integration-and-partnership · apis.io: https://apis.io/providers/appfolio/
- Buildium Open API: https://developer.buildium.com/ · https://www.buildium.com/features/open-api · Ruby gem ApplicantsApi: https://www.rubydoc.info/gems/buildium-ruby/Buildium/ApplicantsApi · secondary (webhooks): https://www.usecarly.com/blog/buildium-api/
- Rent Manager: https://www.rentmanager.com/what-is-an-api/ · Integrations Periodical May 2026: https://www.rentmanager.com/?p=62226 · Propexo approval: https://docs.propexo.com/pms-guidance/rent-manager/approval-qa-process
- MRI Partner Connect guide: https://www.mrisoftware.com/wp-content/uploads/2021/09/PartnerConnect_ProgramGuide_External_01.04.2021.pdf · MRI Information Exchange: https://www.mrisoftware.com/products/mri-information-exchange/ · Apideck (secondary): https://developers.apideck.com/apis/accounting/mrisoftware/connection

**Canadian platforms and screening vendors**
- Rentsync: https://rentsync.com · LIFT API: https://lift-api.rentsync.com · integrations blog: https://rentsync.com/resources/blog/rentsync-integrations-optimizing-your-property-management-tech-stack
- liv.rent integrations guide (2026): https://liv.rent/blog/rental-laws/landlords-liv-rent-intergration-tools/ · large portfolios: https://liv.rent/blog/livrent/landlords-large-portfolios-automating-processes-livrent-integrations/
- SingleKey API: https://www.singlekey.com/tenant-screening-api-solutions · enterprise: https://www.singlekey.com/enterprise-tenant-screening
- FrontLobby integration: https://frontlobby.com/2024/09/how-to-integrate-rent-reporting-into-your-property-management-software-in-canada/
- Snappt Yardi: https://snappt.com/yardi/ · RealPage: https://snappt.com/?p=3273 · apis.io: https://apis.io/providers/snappt/
- Zillow Rentals feeds: https://www.zillowgroup.com/developers/api/rentals/rentals-feed-integrations/ · Lead API: https://www.zillowgroup.com/developers/api/rentals/lead-api

**Standards**
- MITS approved standards (NMHC): https://www.nmhc.org/research-insight/reta/approved-mits-standards/ · MITS 5.0 fee categories: https://bbcmag.com/advancing-data-models-now-enable-multifamily-fee-transparency/
- RFC 9457 Problem Details: https://www.rfc-editor.org/rfc/rfc9457
- Idempotency-Key draft -09: https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/
- RateLimit headers draft -12: https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/
- Standard Webhooks spec: https://raw.githubusercontent.com/standard-webhooks/standard-webhooks/main/spec/standard-webhooks.md
- OWASP Webhook Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html
- ICAO Doc 9303: https://www.icao.int/publications/pages/publication.aspx?docnum=9303

**Privacy law**
- Bill C-36 (DLA Piper, Jun 2026): https://www.dlapiper.com/en/insights/publications/2026/06/canada-tables-bill-c36-the-protecting-privacy-and-consumer-data-act
- Gowling, Understanding Bill C-36: https://gowlingwlg.com/insights-resources/articles/2026/understanding-bill-c36
- Osler, What the PPCDA keeps and changes: https://www.osler.com/en/insights/reports/the-protecting-privacy-and-consumer-data-act-bill-c-36-key-obligations-and-enforcement-overview/what-the-ppcda-keeps-and-what-it-changes/
