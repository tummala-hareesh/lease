# 07: FastAPI integration API (summary)
2026-12-13 · Not legal advice · Full detail: [deep-dive.md](deep-dive.md) · Code: [reference-service/](reference-service/README.md)

## Key findings
- **Every large property-management system (PMS) is partner-gated.** Yardi's Standard Interface Partner Program (SIPP) needs a company at least 2 years old, **3 mutual Voyager clients**, an agreement per interface type, and an annual fee per interface. Yardi also sells its own Canadian screening, ID Verify and document authentication (with Snappt). Entrata, RealPage, AppFolio Stack and MRI all require partner agreements, security questionnaires and enablement for each client. (H/M)
- **Easier first targets:** Buildium Open API (the customer enables it on Premium), Rent Manager (partner program, about US$3k/yr per Propexo), liv.rent enterprise (webhooks, XML, Zapier), then AppFolio Stack (about 3+ months). (M)
- **The model to copy is Snappt.** The PMS triggers it, the applicant gets a *hosted upload link*, and results go back to the PMS as a status plus a PDF. RealPage reportedly cannot take file uploads by API, so LEASE must host the consent and upload flow itself. (M)
- Canadian players (Rentsync/Rentals.ca, SingleKey, FrontLobby) publish no open screening APIs. Zillow offers only feeds and leads. (M)
- **Standards to adopt:** RFC 9457 errors; Idempotency-Key (IETF draft -09); RateLimit headers (draft -12); Standard Webhooks HMAC signing; OAuth2 client credentials plus per-org API keys. (H)
- **Privacy:** C-27 died. **Bill C-36 (PPCDA)** was tabled in June 2026 and adds a privacy-risk assessment before transfers outside Canada. Canadian residency is likely to become a requirement. Its stage in Parliament is unverified. (H/L)

## Design (enforced in the schema and tested)
- Resources: Policy (immutable, fixed document set) → Listing → Application → Consent / Document / Extraction / SignalReport / EvidenceFile / Decision (*recorded by the customer*) / Job / AuditEvent / WebhookEndpoint.
- No fee, deposit, score, ratio, threshold or approve/reject field exists anywhere. A test scans the OpenAPI spec, and unknown fields return 422.
- Income fields are withheld unless the policy has **credit check, references and rental history** *and* the applicant consented to income review. Rules that use income do not run otherwise.
- Consent comes before collection, and only the policy's documents are accepted. Every record has a retention `delete_after`; there is a purge job and a DELETE API. The audit log is append-only and hash-chained, has no PII, and exports as NDJSON.
- Processing is async (202 + job + `signals.ready` webhook). Webhooks are thin (ids only) and signed with HMAC.

## Reference scaffold
FastAPI + Pydantic v2, in-memory store, API-key stub, idempotency middleware, Standard Webhooks signer with outbox retries, `Extractor`/`SignalRule` protocols, and an MRZ check-digit rule ported from `js/extract.js`. **19/19 tests pass** (Python 3.13, FastAPI 0.168) in a scratch venv. Not production.

## Recommendation
1. Ship a public `/v1` API, the hosted applicant link, webhooks and the PDF evidence file first. Anyone can adopt these without a PMS's permission.
2. Integrate in this order: Zapier/webhooks → Buildium and Rent Manager → liv.rent → AppFolio Stack → Yardi SIPP (after 3 mutual clients) → MRI. Consider a unified-API vendor for write-back.
3. Write back evidence and links, never outcomes. If a PMS field asks for a decision, leave it empty.
4. Start the SOC 2 (Type I, then Type II), DPA, subprocessor and pen-test package now.

## Open questions
What exact fields do Yardi's screening interface and the MITS Resident Screening Schema v2.0 require (they may assume a decision)? Do Buildium's applicant webhooks exist and in what form? What are AppFolio's 2026 fees? Is a partner credential valid across many orgs? Where does C-36 stand? Is LEASE a controller or a service provider for the hosted flow?
