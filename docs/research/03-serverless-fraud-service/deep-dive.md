# 03 — Serverless document fraud-signal service with Canadian data residency (deep dive)

Research date / access date for all sources: **2026-12-13**. Not legal advice. No real applicant data used.
Confidence: **High** = read on the vendor's own current docs page; **Medium** = vendor page plus partial or
conflicting evidence, or a reputable secondary source; **Low / unverified** = memory, community answers or
estimates. Prices are USD list prices unless noted. Canadian-region prices were often not visible; where a
US price is used as a proxy, this is stated.

Scope: the backend for **LEASE Intake** (see `../CONTEXT.md`). Upload a fixed set of documents (Canadian DL,
passport, employment letter, payslip, bank statement, credit report, NOA/T4) → classify → extract → per-document and
cross-document **signals** → evidence file + append-only audit log → scheduled deletion. The service shows
signals. It never accepts or rejects anyone. Fixed disclaimer: "Automated signals for review. Not a
determination of authenticity."

---

## 1. Key findings

1. **AWS ca-central-1 is the strongest platform for Canada-only processing today.**
   - **Claude on Bedrock:** a **Canada geo profile** (`ca.anthropic.claude-haiku-5-5`,
     `ca.anthropic.claude-sonnet-5-5`) routes *only* between ca-central-1 and ca-west-1 (High).
   - **Textract** has a ca-central-1 endpoint (High).
   - Step Functions, Lambda container images (up to 10 GB) and GuardDuty Malware Protection for S3 are available
     there too.
   - **Trap:** the `us.` geo profile called *from* ca-central-1 routes to US regions, and so does `global.` (High).
     The model ID string is a residency control. Enforce it with IAM/SCP.
2. **No major cloud offers Claude *in-Region* in Canada.** It is cross-region inside Canada only (Geo: CA).
   Whether "processed in ca-central-1 or ca-west-1" meets "Canadian data residency" is a legal/contract question,
   but both regions are in Canada (High for routing; legal reading **unverified**).
3. **Azure is a credible second option**, not the first:
   - Document Intelligence runs in Canada Central (Medium; Canada East has reported gaps).
   - Functions Flex Consumption is GA in Canada Central (Medium-High).
   - Container Apps serverless GPUs (A100/T4) are listed for Canada Central (Medium-High).
   - **Weak point:** Azure OpenAI in Canada. Regional *Standard* deployments are limited to legacy models being
     retired. GPT-5-family models are offered as Global or Regional *Provisioned* only, with no Data Zone for
     Canada (Medium; several community and secondary sources agree).
4. **GCP is the weakest fit for document AI in Canada:**
   - Document AI has northamerica-northeast1 only as a *limited-access* single region (request form; subset of
     processors) (High).
   - Cloud Run GPUs are not offered in either Canadian region (High).
   - Gemini on Vertex AI does offer **in-region ML processing in Montréal** for some Gemini 2.5-era models. The
     exact model list varies between page snapshots (Medium).
5. **Managed OCR is cheap at LEASE's volumes, but the managed "smart" models are US-centric:**
   - Textract AnalyzeID was trained on US licences and passports, not Canadian IDs (High, AWS responsible-AI page).
   - Textract AnalyzeLending is US mortgage-oriented.
   - The cost-effective design is **plain OCR (self-hosted or DetectDocumentText) + LEASE's own deterministic
     extractors/signals + vision-LLM fallback** for low-confidence pages.
6. **Estimated cost per application** (5–8 docs ≈ 12 pages; assumptions in §6). These are estimates; verify
   before quoting to customers.
   - Variable cost, self-hosted OCR on Lambda: about **$0.02–0.04**.
   - With Textract: about **$0.03–0.15** (up to ~$0.85 if you use Forms+Tables+Queries on every page).
   - LLM-first with Claude Haiku 5.5: about **$0.03**.
   - LLM-first with Claude Sonnet 5.5: about **$0.15–0.30**.
   - **Fixed monthly costs dominate at pilot scale:** about $30–60/month without VPC interface endpoints, about
     $180–250/month with them.
7. **Serverless vs a small container service: the honest answer is a hybrid.**
   - Lambda + Step Functions fits a bursty, asynchronous, per-application workflow. Most of the time there is no
     traffic, and you need per-stage retries and an audit trail.
   - Heavy OCR models (PaddleOCR / torch) in Lambda containers have **cold starts of several seconds**. For an
     asynchronous pipeline (results in minutes) that is acceptable.
   - **When to move the OCR stage to ECS Fargate:** if warm latency matters, or if volume justifies an always-on
     worker. Fargate also gives a FastAPI/docker-compose dev loop that matches production.
   - A single **FastAPI + worker on Fargate** is a legitimate alternative for a 1–2 person team and may ship
     faster. You lose the per-stage retries and state history that come with Step Functions.
8. **Privacy engineering points that are easy to get wrong:**
   - **Step Functions execution history:** it keeps state input/output (90 days after close). Pass only IDs and S3
     keys between states, never extracted PII.
   - **AI-service data use:** opt out of AI service data use for Textract (and similar) via an **AWS Organizations
     AI services opt-out policy**.
   - **Lifecycle timing:** S3 lifecycle expiry is asynchronous. Use an explicit deletion job with lifecycle as a
     backstop, and keep raw images out of backups.
   - **QLDB is gone** (end of support 2025-07-31). For the audit log, use an append-only table plus hash chain,
     exported to **S3 Object Lock (compliance mode)**, and keep **no PII in the audit log**. Then the WORM log never
     conflicts with deletion duties.
9. **Law is moving:**
   - **Bill C-36** (Protecting Privacy and Consumer Data Act) was tabled in **June 2026** and is at first reading
     (Medium). It would replace PIPEDA Part 1.
   - It reportedly requires a **privacy impact assessment before transferring personal information outside
     Canada**.
   - LEASE's Canada-only design anticipates that requirement.
   - Ontario has no general private-sector privacy statute; PIPEDA applies to commercial activity there (High,
     long-standing).

---

## 2. Platform options in Canada

### 2.1 AWS (ca-central-1 Montréal; ca-west-1 Calgary)

| Capability | ca-central-1 | ca-west-1 | Confidence | Notes |
|---|---|---|---|---|
| Lambda (incl. container images ≤10 GB uncompressed, ≤10,240 MB memory, ≤900 s, /tmp ≤10,240 MB) | Yes | Yes | High (limits); High (region) | 1 vCPU ≈ 1,769 MB; ~5.8 vCPU at 10 GB |
| Step Functions (Standard/Express) | Yes | Not confirmed in search | High / unverified | Check the Regional Services List for ca-west-1 |
| SQS, SNS, EventBridge, S3, KMS, DynamoDB | Yes | Yes (core services) | High / Medium | |
| S3 Object Lock | Yes | Yes | Medium | Standard S3 feature |
| **Textract** | **Yes** (incl. FIPS endpoints) | **No endpoint listed** | High | Quotas in "other regions": AnalyzeDocument 1 TPS, DetectDocumentText 1 TPS, StartDocumentTextDetection 15 TPS, 100 concurrent async jobs. Raise via Service Quotas or use async APIs |
| Textract AnalyzeID | Listed for "other regions" at 1 TPS | — | Medium | **Trained on US DL/passports only.** Not a fit for Ontario DLs |
| **Bedrock: Claude Haiku 5.5 / Sonnet 5.5** | Geo (CA, US) + Global; **no In-Region** | Same | High | `ca.` profile → ca-central-1 + ca-west-1 only. `us.` from ca-central-1 → ca-central-1 + us-east-1/2 + us-west-2 |
| Bedrock: Amazon first-party models (embeddings, rerank) | In-Region | — | Medium | Per the regional compatibility page |
| GuardDuty Malware Protection for S3 | Yes (wherever GuardDuty runs) | Likely | Medium | |
| ECS Fargate | Yes | Yes | High | |

### 2.2 Microsoft Azure (Canada Central Toronto; Canada East Québec City)

| Capability | Canada Central | Canada East | Confidence | Notes |
|---|---|---|---|---|
| Functions **Flex Consumption** | GA (May 2025); availability zones in preview | Not confirmed | Medium-High | Verify with `az functionapp list-flexconsumption-locations`; one Q&A reports subscription-level restrictions |
| Durable Functions (orchestration) | Yes on Flex/Premium | — | Medium (memory) | Durable Task Scheduler is the newer managed backend; verify region |
| Container Apps + **serverless GPU** (A100, T4, scale-to-zero, per-second billing) | **Listed** | — | Medium-High | Good home for a GPU OCR/VLM model in Canada |
| Container Apps jobs (event-driven) | Yes | Yes | Medium | KEDA-scaled from Service Bus or Storage queues |
| **Document Intelligence** (Read, Layout, prebuilt ID, custom) | GA | Resource can be created, but reported 500s and model/API-version gaps | Medium | Verify that v4.0 GA prebuilt models (ID, bank statement, pay stub) exist per region before relying on them |
| **Azure OpenAI / Foundry models** | Regional Standard only for legacy models being retired; newer models only as Provisioned or Global | Same | Medium | Data Zones = US and EU only. No pay-as-you-go GPT-5-class model pinned to Canada |
| Claude on Foundry | Runs on Anthropic-hosted infrastructure (per secondary source) | — | Low-Medium | Not a Canadian-residency path |

### 2.3 Google Cloud (northamerica-northeast1 Montréal; -northeast2 Toronto)

| Capability | Status | Confidence |
|---|---|---|
| Cloud Run services and jobs | Available in both Canadian regions | High |
| Cloud Run **GPU** (L4, RTX PRO 6000) | **Not in either Canadian region.** Only us-central1, us-east4, europe-west1/4, asia-southeast1, asia-south1/2 | High |
| **Document AI** | northamerica-northeast1 is a *limited-access* single region (request form and project ID; subset of processors; GenAI custom extractor in preview). Multi-regions are only `us` and `eu` | High |
| **Gemini on Vertex AI** | Montréal listed for ML-processing residency for Gemini 2.5 Pro / Flash / Flash-Lite (one snapshot also lists 2.0 Flash). Model list differs between page snapshots. Only models listed on the data-residency page have the guarantee | Medium |
| Claude on Vertex | Global, `us` or `eu` endpoints only; no Canadian endpoint for current models | Medium |

### 2.4 Canadian-hosted and sovereign alternatives

| Option | What it is | Fit for LEASE | Confidence |
|---|---|---|---|
| OVHcloud Beauharnois (QC) | European-owned provider with a Canadian DC; GPU instances (aggregator claims H100 from ~$2.99/GPU-h) | Self-hosted OCR/VLM on VMs or Kubernetes; no serverless document AI | Low-Medium |
| ThinkOn (+ Hypertec, Aptum, eStruxture) | Canadian-owned sovereign cloud consortium, government-focused, GPU servers | Enterprise/government procurement path; not a serverless developer platform | Medium |
| Bell AI Fabric / BUZZ HPC / Cohere | Bell sovereign AI infrastructure; Cohere offers private deployments (VPC / on-prem) | Possible Canadian-owned LLM path later; SaaS listings do not guarantee Canadian processing | Medium (crypto-press sources for deal sizes) |
| Denvr, QScale | Canadian GPU-as-a-service / HPC colocation | Self-managed GPU only | Low-Medium |

**Sovereignty caveat (all US hyperscalers):** a US-headquartered provider can be compelled under the US CLOUD Act
regardless of server location. Data residency ≠ data sovereignty. Customer-managed KMS keys reduce, but do not
remove, this exposure. State this honestly in the privacy notice and DPA. (Medium; a common legal analysis, not
legal advice.)

### 2.5 Vision LLMs with in-Canada processing (summary)

| Model path | In-Canada processing? | How | Confidence |
|---|---|---|---|
| **Claude Haiku 5.5 / Sonnet 5.5 on Bedrock** | **Yes (Canada-only, two regions)** | Call from ca-central-1 with `ca.anthropic.claude-*-5-5` | **High** (AWS model cards) |
| Claude via `us.` or `global.` profiles | No | — | High |
| Claude Opus 5 / older Claude on Bedrock | Unclear / US+CA | Check each model card | Low |
| Gemini 2.5 family on Vertex, northamerica-northeast1 | Yes, for listed models | Regional endpoint | Medium |
| Azure OpenAI GPT-4o / GPT-5 family, Canada | Legacy Standard only (retiring) or Provisioned (expensive) | — | Medium |
| OpenAI direct API data-residency program incl. Canada (+10% price for newer models) | Contractual | — | Low-Medium (secondary source) |
| Self-hosted open-weights VLM (e.g., Qwen-VL class) on Canadian GPU | Yes | Azure Container Apps GPU (Canada Central), OVH Beauharnois, ECS/EC2 GPU in ca-central-1 | Medium |

Pricing and behaviour notes for Claude:
- **List prices (Anthropic API):** Haiku 5.5 = $0.10 / $0.50 per M input/output tokens (prompts ≤100K tokens);
  Sonnet 5.5 = $2 / $10 (High, Anthropic model table cached 2026-11-03).
- **Bedrock prices:** the Bedrock page is authoritative and was not visible in search.
  - Secondary sources say geo/regional endpoints carry about **+10%** over global.
  - AWS says cross-region routing itself adds no surcharge.
  - **Unverified.** Budget +10%.
- **Behaviour:** both models support image input and structured outputs on `bedrock-runtime` (High).
- **Quota:** the output-token quota burndown is 10× on Bedrock (High). Plan TPM quotas accordingly.

---

## 3. Reference architecture (recommended: AWS ca-central-1, ca-west-1 for DR)

```
 Applicant browser (consent captured first, versioned)
        │ 1. POST /applications/{id}/uploads  (API GW + Lambda: auth via signed invite token)
        ▼
 ┌─────────────────────┐  2. pre-signed S3 POST (content-length-range, content-type allowlist,
 │ API Gateway (HTTP)   │     key = tenant/app/doc-uuid, SSE-KMS w/ tenant key, 10-min expiry)
 │ + WAF + Lambda API   │──────────────────────────────────────────────┐
 └─────────────────────┘                                              ▼
                                                   ┌──────────────────────────────┐
                                                   │ S3 "quarantine" bucket        │
                                                   │ (Block Public Access, SSE-KMS,│
                                                   │  lifecycle expiry 2 d)        │
                                                   └──────────────┬───────────────┘
                     GuardDuty Malware Protection for S3 (scan +  │ object tag)
                                                                  ▼
                          EventBridge rule: scan result = NO_THREATS_FOUND
                                                                  │
                                       ┌──────────────────────────▼───────────────────────────┐
                                       │ Lambda "admit": magic-byte sniff, size/page/pixel     │
                                       │ limits, PDF sanity (qpdf/pikepdf), copy to "clean"    │
                                       │ bucket, write DOC row (DynamoDB), idempotency key     │
                                       └──────────────────────────┬───────────────────────────┘
                                                                  │ when the doc set is complete
                                                                  ▼
          ┌─────────────────────── Step Functions (Standard) per application ───────────────────────┐
          │ state input/output = IDs + S3 keys ONLY (no PII in execution history)                   │
          │                                                                                          │
          │  Map(doc) ──► preprocess ──► classify ──► OCR ──────────► extract ──► doc-signals        │
          │   (Lambda)    rasterize,     rules +      PaddleOCR/       per-type     PDF metadata,    │
          │               deskew,        layout       docTR in Lambda  parsers      MRZ check digits,│
          │               EXIF strip     cues; LLM    container (or    (Pydantic);  payslip math,    │
          │               + keep orig    fallback     Fargate worker); confidence   balance roll-fwd,│
          │                              if low conf  Textract opt.    < τ ──► VLM  font/producer    │
          │                                                            fallback                      │
          │                                                            (Bedrock ca. Claude Haiku 5.5;│
          │                                                             Sonnet 5.5 escalation)      │
          │  ──► cross-doc signals (name/DOB/address/employer/pay ↔ deposits, dates, duplicates)     │
          │  ──► report builder (evidence file JSON + PDF, fixed disclaimer, signal→evidence links)  │
          │  ──► audit append (hash-chained event)                                                   │
          │  Retry: per-state exponential backoff; Catch → "needs-review" + DLQ (SQS) + alarm        │
          └──────────────────────────────────────────────────────────────────────────────────────────┘
                                                                  │
         ┌────────────────────────┬───────────────────────────────┼───────────────────────────┐
         ▼                        ▼                               ▼                           ▼
 DynamoDB (apps, docs,   S3 "derived" bucket          Audit: DynamoDB append-only      Deletion scheduler
 extracted fields,       (evidence PDFs, page         table (hash chain, IDs only)     (EventBridge Scheduler
 signals; TTL attr)      crops; lifecycle expiry)     → daily export to S3 Object      → Lambda: delete S3
                                                      Lock (COMPLIANCE, N yrs)         objects + versions +
                                                                                       DDB items; write
                                                                                       deletion receipt to
                                                                                       audit; lifecycle =
                                                                                       backstop)
 Customer dashboard (Cognito, tenant-scoped) reads DynamoDB + short-lived pre-signed GETs.
 Observability: Powertools for AWS Lambda (structured logs w/ PII redaction, metrics, tracing),
 ADOT/OpenTelemetry → CloudWatch/X-Ray in ca-central-1. Log retention 14–30 d.
 Guardrails: SCP deny all regions except ca-central-1/ca-west-1; IAM deny bedrock:InvokeModel* unless the
 resource is a ca.* inference profile; Organizations AI-services opt-out policy; CloudTrail (org trail).
```

### 3.1 Component list

| # | Component | AWS service | Notes |
|---|---|---|---|
| 1 | Applicant API (invite, consent, upload URLs) | API Gateway HTTP API + Lambda (Python, FastAPI via Mangum, or plain handlers) | Consent record versioned per purpose, before any upload URL is issued |
| 2 | Upload | S3 pre-signed **POST** (not PUT) so the policy can enforce `content-length-range` and `Content-Type` | One key per doc slot; overwrite = new version |
| 3 | Malware scan | GuardDuty Malware Protection for S3 on the quarantine bucket | Alternative: ClamAV Lambda container (signature updates are on you) |
| 4 | Admission / sanitisation | Lambda (libmagic, pikepdf/qpdf, Pillow with `MAX_IMAGE_PIXELS`) | See §4.3 |
| 5 | Orchestration | Step Functions **Standard** (exactly-once, ≤1 year, visual history) with Map over docs | Express is cheaper but at-least-once and 5-min max; not needed at this volume |
| 6 | OCR | Lambda container image (PP-OCRv5 mobile via ONNX Runtime, or docTR; Tesseract for MRZ/OCR-B) | Option: Textract DetectDocumentText; Fargate worker if cold starts hurt |
| 7 | Extraction | Lambda (Python, Pydantic schemas; port the rules in `js/extract.js`) | MRZ via `mrz` / PassportEye |
| 8 | VLM fallback | Bedrock `ca.anthropic.claude-haiku-5-5` → escalate to `ca.anthropic.claude-sonnet-5-5` | Structured outputs; send a page crop + OCR text; never ask for an authenticity verdict |
| 9 | Signals | Lambda (port `js/risk.js`, `js/doc-authenticity.js`) | Fixed points → low/medium/high band, each with an evidence link |
| 10 | Results store | DynamoDB (on-demand, TTL, KMS CMK) | Aurora Serverless v2 if relational reporting is needed later |
| 11 | Evidence file | Lambda → PDF/JSON in S3 "derived" bucket | Fixed disclaimer on every page |
| 12 | Audit log | DynamoDB append-only (IAM denies Update/Delete) + SHA-256 hash chain → daily export to S3 Object Lock compliance mode | QLDB replacement |
| 13 | Deletion | EventBridge Scheduler per application → Lambda deleter; S3 lifecycle + DynamoDB TTL as backstops | Writes a deletion receipt (IDs + hashes) to the audit log |
| 14 | Keys | KMS CMK **per tenant** (S3 Bucket Keys on to cut KMS calls) | Crypto-shred a tenant by scheduling key deletion (7–30 days) |
| 15 | Customer UI auth | Cognito (ca-central-1) or an external IdP via OIDC | |
| 16 | Edge | WAF on API Gateway. Do **not** put CloudFront in front of document downloads (edge caches outside Canada) | Static UI via CloudFront is fine (no PII) |
| 17 | Observability | Powertools for AWS Lambda (Python), ADOT Lambda layer, CloudWatch alarms on DLQ depth / failed executions | |
| 18 | Governance | AWS Organizations, SCP region-deny, AI services opt-out policy, CloudTrail org trail, AWS Config, Security Hub | |

### 3.2 Pipeline patterns and settings

- **Idempotency.**
  - Key = `tenant/app/doc/sha256(content)/stage/stage_version`.
  - Use the Powertools Idempotency utility (DynamoDB) in every Lambda, so retries and duplicate S3 events are
    harmless.
  - Name Step Functions executions `app-{id}-{attempt}`; name reuse is rejected, which dedupes starts.
- **Retries.**
  - Per state: `Retry` on `Lambda.TooManyRequestsException`, `ThrottlingException` and Bedrock throttles, with
    backoff 2× and jitter, max 3–5 attempts.
  - `Catch` → mark the doc `needs_review` and continue the application. A failed stage must yield a visible
    "could not analyse" signal, not a silent pass.
- **DLQ.** Use SQS DLQs on asynchronous Lambda invokes and EventBridge targets. Alarm on depth > 0. A re-drive
  runbook is required.
- **Per-stage versioning.**
  - Every output record carries `{stage, stage_version, model_id, ocr_engine_version, rules_version}`.
  - Lambda aliases per stage. The Step Functions definition pins alias ARNs, and a new rules version means a new
    alias.
  - This lets an evidence file be reproduced and explained later (needed for disputes and SOC 2 change management).
- **Timeouts.**
  - Lambda OCR: 120–300 s per page batch. Step Functions task `TimeoutSeconds` ≥ Lambda timeout.
  - Whole-execution timeout: about 30 min, then the application goes to `needs_review`.
- **Batching.**
  - OCR per document (all pages in one invoke) to amortise model load.
  - Map `MaxConcurrency` about 4–8 per application, and account-level reserved concurrency on the OCR function to
    protect Bedrock/Textract quotas (Textract in ca-central-1 defaults to 1 TPS for sync AnalyzeDocument).
- **Cold starts with PaddleOCR / torch.**
  - Container images run about 1–3 GB with ONNX Runtime and 3–6 GB with torch.
  - First-invoke init of **~5–15 s** is typical (one anecdotal report: 8–12 s PaddleOCR init on CPU; **unverified**
    for Lambda).
  - Mitigations:
    - Use ONNX Runtime models instead of the full Paddle/torch frameworks.
    - Load models at module init, not per invoke.
    - Use 3–4 GB memory for more vCPU.
    - Use provisioned concurrency (1) during business hours if latency matters.
  - **SnapStart supports Python but not container images (Medium; verify).** It therefore does not help a 2–6 GB
    OCR image.
  - An AWS sample IDP pipeline runs **PP-OCRv5 on CPU in Lambda** (2,048 MB, 10-min timeout) to avoid SageMaker
    cold starts (Medium).
- **GPU needs.**
  - None for the recommended design. OCR on CPU is about 1.75–3.8 s/page for the PP-OCRv5 server model on a Xeon
    (vendor/CVPR figures); the mobile model is faster.
  - GPU only matters if you self-host a VLM. Then use ECS on EC2 GPU in ca-central-1 or Azure Container Apps GPU in
    Canada Central, not Lambda (no GPU).

---

## 4. Security and privacy

### 4.1 Encryption and tenant isolation
- **Keys and storage.**
  - SSE-KMS with a **customer-managed key per tenant** (brokerage/PM company). S3 Bucket Keys reduce KMS request
    cost.
  - DynamoDB encrypted with a CMK. Use per-tenant partition keys, with IAM condition keys
    (`dynamodb:LeadingKeys`) on the dashboard role.
- **Optional envelope layer:** a per-application data key (KMS `GenerateDataKey`) encrypting extracted fields at
  the application layer. Then deleting one wrapped key crypto-shreds that application even in backups.
- **Key costs:** KMS CMK about $1/key/month plus request charges (Medium; long-standing list price). 100 tenants
  ≈ $100/month.

### 4.2 Retention and deletion guarantees
- **S3 lifecycle expiration is asynchronous.** Objects become unbillable at expiry, but physical removal can lag
  (Medium). For a *guarantee*:
  1. A per-application EventBridge Scheduler job at `consent_time + retention` (e.g., 30/60/90 days, set per
     tenant) calls a deleter Lambda.
  2. The deleter removes all object **versions** (versioned buckets), DynamoDB items and derived artefacts.
  3. It writes a deletion receipt (IDs + hashes only) to the audit log.
  4. Lifecycle rules (expire current + `NoncurrentVersionExpiration` + abort incomplete multipart) and DynamoDB TTL
     act as backstops.
- **Backups.**
  - Do not back up raw documents at all; they are re-requestable from the applicant.
  - If DynamoDB PITR is on, its 1–35 day window is a known residual. Document it in the retention schedule, or use
    application-level encryption with per-application keys so deleted applications are unreadable in backups.
- **Logs.**
  - CloudWatch log groups with 14–30 day retention.
  - **No PII in logs:** use the Powertools logger with an allowlist of fields; never log OCR text, field values,
    names or images. Log doc IDs, stage, timings and signal codes.
  - Disable Bedrock model invocation logging (or point it at a KMS-encrypted bucket with short retention).
- **Step Functions history:** pass IDs only. Execution history (input/output) is retained 90 days after close and
  cannot be purged on demand (Medium).
- **AI service data use:** apply an **AWS Organizations AI services opt-out policy** so Textract (and other AI
  services) do not store or use content for service improvement (Medium-High; long-standing AWS feature). Bedrock
  states it does not use prompts for training (Medium).
- **Support cases:** never attach documents.

### 4.3 Upload hardening (file-type sniffing, bombs)
- **Allowlist by magic bytes**, not extension: PDF, JPEG, PNG, HEIC/HEIF (convert to JPEG).
- **Rejections:**
  - SVG, Office files, archives.
  - Files over about 20 MB.
  - PDFs over about 30 pages.
  - Images over about 50 MP (Pillow `Image.MAX_IMAGE_PIXELS`; catch `DecompressionBombError`).
- **PDF bombs and active content:**
  - Parse with pikepdf/qpdf under a CPU/time cap.
  - Reject encrypted PDFs (or ask for an unlocked copy).
  - Reject excessive object counts or stream expansion ratios.
  - Strip JavaScript, embedded files and launch actions.
  - Rasterise pages (PyMuPDF/pdfium) at a fixed DPI inside the sandboxed Lambda, and keep the original only for
    the metadata/incremental-update signals.
- **Zip bombs:** archives are not accepted at all. Still cap decompressed stream sizes in PDFs (Flate bombs).
- **Pre-signed POST policy:** bind key, content-type and `content-length-range`; expire in about 10 min; one doc
  slot per URL.
- **Malware scanning:**
  - GuardDuty Malware Protection for S3 bills per object evaluated plus per GB scanned. The per-GB price dropped to
    **$0.09/GB** (us-east-1) in Feb 2025 (High).
  - Free allowance: 1,000 objects and 1 GB per month per one AWS doc (Medium).
  - The feature tags objects. Gate admission on the tag via EventBridge.
  - ClamAV alternative: a Lambda container with freshclam updates from a scheduled job. It is cheaper at scale but
    you own the signatures.

### 4.4 Network
- **Pilot:** Lambdas *outside* a VPC are acceptable. The pipeline touches only AWS APIs (S3, DynamoDB, KMS,
  Bedrock, Textract) over TLS within the region, and you avoid about $150/month of interface endpoints.
- **Scale / enterprise:**
  - Lambdas in private subnets with **no NAT**.
  - Gateway endpoints for S3 and DynamoDB (free).
  - Interface endpoints for KMS, Bedrock Runtime, Textract, Step Functions, SQS, Logs, ECR, STS.
  - Bucket policies with `aws:SourceVpce`.

### 4.5 Audit-log immutability (QLDB replacement)
- Amazon QLDB reached **end of support on 2025-07-31** (High). AWS steers users to Aurora PostgreSQL. Aurora alone
  does not give cryptographic verifiability or immutability (High, AWS blog).
- Recommended design:
  1. A DynamoDB table `audit_events`. Each event holds `prev_hash` and `hash = SHA-256(prev_hash || canonical_json)`.
     The writer role has PutItem only; Update/Delete are denied by IAM and SCP.
  2. Hourly or daily, a Lambda exports new events plus a signed **digest** (KMS asymmetric key `Sign`) to an S3
     bucket with **Object Lock in COMPLIANCE mode** (retention, e.g., 7 years; nobody, including root, can shorten
     it).
  3. CloudTrail (org trail, log-file validation on) covers the control plane.
- **Content rule:** audit events contain only pseudonymous IDs, document-type codes, rule versions, signal codes,
  actor IDs, consent version and hashes. **No names or field values.** The WORM archive then never holds personal
  information that must be deleted, which avoids the PIPEDA retention vs immutability conflict.
- Alternatives:
  - Azure SQL Database **ledger** tables (cryptographic digests) if on Azure.
  - Immutable Blob storage (time-based retention) on Azure.
  - Bucket Lock on GCS.
  - CloudTrail Lake for AWS API events only.

### 4.6 Compliance path
- **PIPEDA**
  - Valid consent.
  - Purpose limitation: only the standard document set.
  - Safeguards proportional to sensitivity (IDs and bank statements are highly sensitive).
  - Retain only as long as necessary.
  - Breach-of-security-safeguards reporting to the OPC and notification of individuals when there is a "real risk
    of significant harm".
  - Keep breach records for 24 months.
  - Accountability for processors (the DPA with each brokerage).

  (High; established law. Not legal advice.)
- **Bill C-36 (PPCDA)**
  - Tabled June 2026, first reading.
  - Would repeal PIPEDA Part 1.
  - Creates a new Digital Safety and Data Protection Commission.
  - Private right of action.
  - **PIA before cross-border transfer** (Medium; law-firm summaries).

  Design for it now: a Canada-only processing record and a written PIA.
- **Ontario**
  - No general private-sector privacy act; PIPEDA applies.
  - The RTA / OHRC hard rules in `CONTEXT.md` constrain *product behaviour* (no income-only rejection, same
    documents for all) more than infrastructure.
  - The audit log must prove "same documents and criteria for every applicant".
- **SOC 2 path**
  1. Pick a compliance-automation tool (Vanta / Drata / Secureframe class).
  2. Write policies.
  3. Turn on AWS Config / Security Hub / GuardDuty.
  4. **SOC 2 Type I** (point in time) in about 3–4 months.
  5. **Type II** after a 3–12 month observation window.

  Inherit AWS's SOC reports via AWS Artifact. Competitor SingleKey advertises SOC 2, so expect brokerages to ask.

---

## 5. Managed OCR vs self-hosted vs vision LLM

| Approach | Strengths | Weaknesses | Canada residency |
|---|---|---|---|
| Self-hosted OCR (PP-OCRv5 mobile via ONNX, docTR, Tesseract for MRZ) | Cheapest marginal cost; full control; versionable; no vendor data use | Cold starts; you own accuracy on poor photos; table structure harder | Fully in your region |
| Textract DetectDocumentText / AnalyzeDocument (Tables, Queries) | Strong on scanned statements/tables; async APIs; no model ops | ca-central-1 quotas start at 1 TPS sync; AnalyzeID/Lending are US-trained; per-page cost rises fast with Forms | ca-central-1 only (not ca-west-1) |
| Azure DI (Read, Layout, prebuilt ID, custom) | Good layout/table model; custom extraction; prebuilt ID (check Canadian DL coverage) | Region/model gaps in Canada East; prices not visible on the public page (community figures only) | Canada Central |
| Vision LLM (Claude Haiku/Sonnet 5.5 on Bedrock `ca.`) | Handles odd layouts, letters, handwriting; schema-constrained JSON; good classifier | Must never be the "authenticity" judge; non-deterministic; cost and quota; possible refusals | Canada-only geo profile |

**Recommendation:**
1. Deterministic first: PDF text layer via pdfplumber/PyMuPDF (most bank statements and payslips are digital PDFs,
   so no OCR is needed), then MRZ, then rules.
2. Self-hosted OCR for images and scans.
3. Claude Haiku 5.5 (`ca.`) as fallback classifier/extractor when confidence < τ, escalating to Sonnet 5.5 for hard
   pages.
4. Keep Textract DetectDocumentText as a switchable OCR engine and evaluate it in the spike.

Fraud *signals* stay deterministic and evidence-linked. The LLM extracts; it does not judge authenticity.

---

## 6. Cost model (per application)

### 6.1 Assumptions
- 6.5 documents / **12 pages** per application (range 8–20). About 25 MB uploaded across 8 objects.
- About half the pages are digital PDFs with a text layer (no OCR needed). The cost tables still charge OCR on all
  12 pages as a conservative bound.
- **Lambda price:** x86 $0.0000166667 per GB-s plus $0.20 per M requests. This is the us-east-1 rate, used as the
  ca-central-1 proxy (**unverified**; Canadian rates are often equal or slightly higher).
- **Step Functions Standard:** $0.025 per 1,000 state transitions (Medium, memory). About 120 transitions per
  application.
- **GuardDuty S3:** $0.09/GB scanned (High, us-east-1). The per-object price is **unverified**; about $0.0002/object
  is assumed.
- **Textract (US West Oregon list; Canadian price not shown):**
  - Detect $0.0015/page.
  - Tables $0.015.
  - Queries $0.015.
  - Tables+Queries $0.020.
  - Forms $0.05.
  - Forms+Tables+Queries $0.070.
  - AnalyzeID $0.025.
  - Expense $0.01.

  (High for US list.)
- **Azure DI:** Read about $1.50 per 1,000 pages; prebuilt/layout about $10 per 1,000; custom extraction about $30
  per 1,000 (**Low**: Microsoft Q&A answer; public page shows "$-").
- **Claude:** Anthropic list prices + 10% assumed for the Bedrock geo profile (**unverified**).
  - Image tokens ≈ width×height/750. A page downscaled to about 1,568 px on the long edge ≈ 1,600 tokens.
  - Per page: about 3,100 input tokens (image + prompt + OCR text) and about 1,600 output tokens (JSON + some
    thinking; use low effort).
- CAD ≈ USD × 1.38 (rough).

### 6.2 Variable cost per application (USD)

| Line item | (a) Self-hosted OCR (Lambda container) | (b1) Managed OCR: Textract | (b2) Managed OCR: Azure DI | (c1) VLM-first: Claude Haiku 5.5 | (c2) VLM-first: Claude Sonnet 5.5 |
|---|---|---|---|---|---|
| Pipeline baseline (Step Functions ~$0.003, glue Lambdas ~$0.002, S3/DynamoDB/KMS ~$0.002, GuardDuty ~$0.004, logs ~$0.002) | $0.013 | $0.013 | $0.013 + Azure equiv. | $0.013 | $0.013 |
| OCR | 12 pages × 3 s × 4 GB + 1 cold start (60 GB-s) ≈ 204 GB-s ≈ **$0.0034** | Detect all 12: $0.018; + Tables+Queries on 6 statement/payslip pages: $0.12 → **$0.14** (range $0.018–$0.84) | Read 12: $0.018; Layout/prebuilt 12: $0.12; custom 12: $0.36 → **$0.02–0.36** | (OCR optional) | (OCR optional) |
| VLM | Fallback on ~20% of pages with Haiku: ~$0.003; with Sonnet escalation on 5%: ~$0.015 | same fallback ~$0.003–0.015 | same | 12 × ~$0.0012 ≈ **$0.015** | 12 × ~$0.024 ≈ **$0.29** (low effort, no thinking ≈ $0.12) |
| **Total (rounded)** | **≈ $0.02–0.04** | **≈ $0.03–0.15** (worst ≈ $0.87) | **≈ $0.05–0.40** | **≈ $0.03** | **≈ $0.15–0.30** |

### 6.3 Fixed monthly costs (estimates)

| Item | Pilot (no VPC) | Scale (VPC + endpoints) |
|---|---|---|
| KMS CMKs (10 / 100 tenants + platform keys) | ~$15 | ~$105 |
| VPC interface endpoints (~9 × 2 AZ × ~$0.011/h) | $0 | ~$145 (**unverified** CA rate) |
| WAF (web ACL + a few rules) | ~$10 | ~$15 |
| CloudTrail org trail (management events), Config, Security Hub, GuardDuty base | ~$10–30 | ~$50–150 |
| Cognito, Route 53, CloudWatch alarms/dashboards | ~$5–15 | ~$20–40 |
| Provisioned concurrency for the OCR Lambda (1 × 4 GB, business hours) | optional ~$25 | ~$25–50 |
| **Total** | **≈ $30–60 / month** | **≈ $250–500 / month** |

**Interpretation.** At 500 applications/month the variable cost is about $10–20. Fixed costs dominate, so choose on
operability and residency, not per-page OCR cost. Even the most expensive path (Sonnet-first) is about $0.30 per
application, which is negligible against any realistic per-application price.

### 6.4 Serverless vs small container service (honest comparison)

| Dimension | Lambda + Step Functions | ECS Fargate (FastAPI + worker, SQS) | Cloud Run / Azure Container Apps |
|---|---|---|---|
| Idle cost | ~$0 compute | 1 always-on task 2 vCPU/4 GB ≈ $80/month at US rates (x86 ≈ $0.0405/vCPU-h + $0.0044/GB-h; CA likely ~10% higher, **unverified**); ARM ~20% less | Scale-to-zero; Cloud Run lacks GPU and has limited Document AI in Canada; ACA has GPU in Canada Central |
| Cold start | 5–15 s for OCR images | None (warm) | Seconds; can set min instances |
| Limits | 15 min, 10 GB image, 10 GB RAM, no GPU | None relevant; GPU needs ECS on EC2 | Cloud Run: 60 min requests / jobs longer; ACA GPU |
| Retries/state/audit | Built in (Step Functions history, Retry/Catch, Map) | You build it (Celery/RQ/SQS + DB state machine) | You build it (or Workflows / Durable Functions) |
| Local dev parity | Weaker (SAM local / LocalStack) | **Strong** (docker compose = prod) | Strong |
| Ops burden | Low infrastructure; more moving parts | Patch images, autoscaling policies | Low |
| Break-even | Cheaper below roughly 10k–30k apps/month (compute only) | Cheaper above, or when latency matters | — |

**Verdict:**
- Start with Lambda + Step Functions for orchestration and glue, keeping the OCR stage behind an interface.
- If OCR cold starts or the 15-minute ceiling bite, move only that stage to a **Fargate worker pulling from SQS**
  (Step Functions `.waitForTaskToken`).
- A team that strongly prefers one FastAPI codebase can run the whole pipeline on Fargate from day one and still
  meet every requirement here. The cost difference at pilot scale is tens of dollars per month.

---

## 7. IaC, observability, local dev, CI

- **IaC:**
  - **Terraform / OpenTofu** fits best if an Azure fallback is a real option (one tool for both clouds; mature
    modules for Organizations/SCPs).
  - **AWS CDK (Python or TypeScript)** is more productive for Step Functions definitions and Lambda container
    builds.
  - **SAM** is simplest for Lambda-only and offers `sam local`, but is weaker for org-level guardrails.
  - Recommendation: CDK for the app stack, plus a small Terraform repo for org/SCP/landing zone, or all-Terraform
    if the team knows it.
- **Observability:**
  - Powertools for AWS Lambda (Python): structured logger with redaction, metrics (EMF), tracer, idempotency,
    parameters.
  - AWS Distro for OpenTelemetry Lambda layer for OTel traces to X-Ray/CloudWatch, all in ca-central-1.
  - Business metrics: per-stage latency, fallback rate, confidence distribution, signals per type, DLQ depth,
    deletion SLA met.
  - Never put PII in span attributes.
- **Local dev:**
  - Pure-Python stage functions (input: bytes + metadata → output: Pydantic model), unit-tested against
    `tests/fixtures` (synthetic) without any cloud.
  - LocalStack or moto for S3/DynamoDB/SQS/Step Functions integration tests. LocalStack licensing/edition terms
    have changed recently, so **verify** before relying on the free tier.
  - Docker images run locally with the Lambda Runtime Interface Emulator.
- **CI (GitHub Actions):**
  - Lint/type-check, unit tests, and a golden-file regression suite on synthetic documents. Any change in extracted
    fields or signals must be reviewed, because it bumps `rules_version`.
  - Container build, image scan (ECR / Trivy), `cdk diff` / `terraform plan` on PR, deploy to dev on merge, manual
    approval for prod.
  - OIDC to AWS (no long-lived keys).

---

## 8. Phased build plan

### Phase 0: Spike (2–3 weeks). Goal: pick OCR/VLM engines with evidence.
- One sandbox AWS account in ca-central-1 with an SCP region-deny.
- Synthetic corpus of about 200 documents: generate from `tests/fixtures/documents.js` patterns, plus
  photographed/printed variants. Include tampered variants (edited pay amounts, re-saved PDFs, mismatched MRZ).
- Bake-off, measuring field-level accuracy, latency, cold start and cost:
  - PP-OCRv5 mobile (ONNX)
  - docTR
  - Tesseract (MRZ)
  - Textract Detect / Tables+Queries
  - Claude Haiku 5.5 and Sonnet 5.5 via `ca.` profiles
- Verify in-console:
  - The `ca.` profile routing via `GetInferenceProfile`.
  - Textract quotas in ca-central-1.
  - The Canadian prices.
- Port the `extract.js` / `risk.js` rules to Python with parity tests.
- **Exit criteria:** engine choice; per-page p50/p95 latency; cost per application within 2× of §6; zero PII in logs
  (log scan test).

### Phase 1: Pilot (6–10 weeks). Goal: 1–3 friendly brokerages, real flows, synthetic-to-real gated by DPA.
- Full pipeline per §3:
  - Pre-signed POST.
  - GuardDuty scan + admission.
  - Step Functions Standard.
  - DynamoDB.
  - Evidence PDF.
  - Hash-chained audit with Object Lock export.
  - Per-tenant KMS.
  - Deletion scheduler with receipts.
- Consent capture (versioned) and same-document-set enforcement per listing.
- Org setup: AWS Organizations, AI-services opt-out, CloudTrail, Config, GuardDuty, Security Hub, budgets/alarms.
- PIA, DPA template, privacy notice (state Canada-only processing, the CLOUD Act caveat and the retention period),
  breach runbook.
- Threat model; a light external penetration test before the first real applicant data.
- Start SOC 2 readiness (policies, evidence automation).

### Phase 2: Scale (ongoing)
- Multi-account (dev/stage/prod/log-archive/security) via Control Tower or Terraform.
- VPC + endpoints, WAF tuning, provisioned concurrency or a Fargate OCR worker, Textract async APIs with raised
  quotas.
- **DR in ca-west-1:**
  - S3 cross-region replication for derived data (not raw docs), DynamoDB global tables, and the `ca.` Bedrock
    profile already spans both regions.
  - Textract is **not** in ca-west-1, so DR must fall back to self-hosted OCR. One more reason to keep that path
    first-class.
- SOC 2 Type I → Type II.
- PM-platform integrations (see topic 07).
- Re-evaluate Azure DI / Gemini Montréal annually, since regional availability changes fast.
- Track Bill C-36 progress.

---

## 9. Open questions

1. Does "Canadian data residency" in customer contracts accept **cross-region inference between two Canadian
   regions** (`ca.` profile)? Most likely yes; confirm with counsel and state it in the DPA.
2. Exact **Bedrock prices for Haiku 5.5 / Sonnet 5.5 on the `ca.` geo profile** (premium vs global?). The pricing
   page was not readable in research.
3. Canadian-region prices for Lambda, Fargate, Textract, GuardDuty per-object, and VPC endpoints. US proxies were
   used.
4. Azure DI v4.0: are the prebuilt **ID (Canadian DL), bank statement and pay stub** models available in Canada
   Central today? Do they work on Canadian layouts?
5. Step Functions and GuardDuty Malware Protection for S3 availability in **ca-west-1** (DR plan).
6. Is Lambda SnapStart still unavailable for container images (late 2026)?
7. Retention period per tenant: what default (30/60/90 days after decision)? It drives backup design.
8. LocalStack licensing terms in 2026 for CI use.
9. Bill C-36 timeline and final wording on cross-border PIAs.

---

## 10. Sources (all accessed 2026-12-13)

AWS
- Bedrock model card, Claude Sonnet 5.5 (regional availability, `ca.` geo profile): https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html
- Bedrock model card, Claude Haiku 5.5 (launch 2026-10-07, `ca.` profile → ca-central-1 + ca-west-1): https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html
- Bedrock regional availability by model: https://docs.aws.amazon.com/bedrock/latest/userguide/models-region-compatibility.html
- Bedrock global cross-Region inference: https://docs.aws.amazon.com/bedrock/latest/userguide/global-cross-region-inference.html
- Bedrock pricing: https://aws.amazon.com/bedrock/pricing/
- Textract endpoints and quotas (ca-central-1 listed; ca-west-1 not): https://docs.aws.amazon.com/general/latest/gr/textract.html
- Textract pricing: https://aws.amazon.com/textract/pricing/
- Textract AnalyzeID responsible-AI note (US documents): https://aws.amazon.com/th/ai/responsible-ai/resources/textract-analyzeid/
- Lambda quotas: https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html
- GuardDuty Malware Protection for S3, price reduction (Feb 2025): https://aws.amazon.com/about-aws/whats-new/2025/02/amazon-guardduty-malware-protection-s3-price-reduction
- GuardDuty Malware Protection for S3 pricing: https://docs.aws.amazon.com/guardduty/latest/ug/pricing-malware-protection-for-s3-guardduty.html
- Introducing GuardDuty Malware Protection for S3: https://aws.amazon.com/blogs/aws/introducing-amazon-guardduty-malware-protection-for-amazon-s3
- Fargate pricing: https://aws.amazon.com/fargate/pricing/
- Replace QLDB with Aurora PostgreSQL for audit: https://aws.amazon.com/blogs/database/replace-amazon-qldb-with-amazon-aurora-postgresql-for-audit-use-cases/
- QLDB end of support (InfoQ): https://www.infoq.com/news/2024/07/aws-kill-qldb
- Canada West (Calgary) region launch: https://aws.amazon.com/blogs/aws/the-aws-canada-west-calgary-region-is-now-available
- AWS sample IDP pipeline (PP-OCRv5 on Lambda CPU): https://aws-samples.github.io/sample-aws-idp-pipeline/en/ocr

Anthropic
- Claude in Amazon Bedrock (regional endpoint premium note): https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock
- Model list and prices: Anthropic model table (claude-api reference, cached 2026-11-03)

Microsoft
- Azure Functions Flex Consumption how-to (region list command): https://learn.microsoft.com/azure/azure-functions/flex-consumption-how-to
- New regions for Flex Consumption (AZ492047, May 2025): https://mc.merill.net/message/AZ492047
- Container Apps serverless GPU overview (Canada Central A100/T4): https://learn.microsoft.com/en-us/azure/container-apps/gpu-serverless-overview
- Document Intelligence pricing: https://azure.microsoft.com/en-us/pricing/details/document-intelligence/
- Q&A: DI price per 1,000 pages: https://learn.microsoft.com/en-us/answers/a/12439288
- Q&A: DI in Canada East: https://learn.microsoft.com/en-us/answers/questions/5775430/does-document-intelligence-support-in-canada-east
- Q&A: model availability in Canada with strict data residency: https://learn.microsoft.com/en-us/answers/questions/5786353/model-availability-in-canada-region-with-strict-da
- Q&A: unable to deploy models in Canada Central: https://learn.microsoft.com/en-us/answers/questions/5834790/we-are-unable-to-deploy-any-models-in-canada-centr
- Foundry models by region: https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability

Google
- Document AI regions: https://docs.cloud.google.com/document-ai/docs/regions
- Cloud Run GPU (supported regions): https://docs.cloud.google.com/run/docs/configuring/services/gpu
- Cloud Run locations: https://docs.cloud.google.com/run/docs/locations
- Vertex AI generative AI data residency: https://cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency
- Google Canada blog, data residency for ML processing: https://blog.google/intl/en-ca/company-news/technology/announcing-data-residency-at-rest-and-during-machine-learning-ml-processing/

Canadian / sovereign / legal
- Chels.ai, "Which AI vendors keep data in Canada? 2026" (vendor with a self-hosting bias): https://www.chels.ai/blog/which-ai-vendors-keep-data-in-canada-2026
- Canadian cloud providers' sovereign offering (BetaKit): https://betakit.com/canadian-cloud-providers-unite-to-launch-sovereign-cloud-offering-for-government/
- ThinkOn/Hypertec/Aptum/eStruxture: https://www.connectcre.ca/stories/thinkon-hypertec-aptum-estruxture-partner-on-canadas-first-end-to-end-sovereign-ai-ready-government-cloud/
- BUZZ HPC / Bell / Cohere deal (HPCwire): https://www.hpcwire.com/off-the-wire/buzz-hpc-lands-220m-ai-infrastructure-deal-with-bell-canada-and-cohere/
- Canada sovereign GPU cloud costs (OVHcloud Beauharnois claim): https://journalarta.com/en/2026/11/23/canada-sovereign-ai-gpu-cloud-aws-azure-ovhcloud-2026/
- ISED/CFDIR Sovereign AI infrastructure resilience: https://ised-isde.canada.ca/site/spectrum-management-telecommunications/sites/default/files/documents/Sovereign-AI-Infrastructure-Resilience-v2-Eng.pdf
- Bill C-36 (DLA Piper): https://www.dlapiper.com/en/insights/publications/2026/06/canada-tables-bill-c36-the-protecting-privacy-and-consumer-data-act
- Bill C-36 (Gowling WLG): https://gowlingwlg.com/insights-resources/articles/2026/understanding-bill-c36
- Bill C-36 (McCarthy Tétrault): https://www.mccarthy.ca/en/insights/blogs/techlex/bill-c-36-what-organizations-need-to-know-about-canada-s-new-privacy-reform

OCR performance
- PP-OCRv5 introduction (CPU timings): https://paddlepaddle.github.io/PaddleOCR/main/en/version3.x/algorithm/PP-OCRv5/PP-OCRv5.html
- PP-OCRv5 CVPR 2026 supplement (1.75 s/image CPU): https://openaccess.thecvf.com/content/CVPR2026/supplemental/Cui_PP-OCRv5_A_Specialized_CVPR_2026_supplemental.pdf
- PaddleOCR initialisation time anecdote: https://dev.to/tildalice/paddleocr-vs-easyocr-initialization-time-killed-my-production-pipeline-3ao3

Unverified, from memory (flagged in the text): Step Functions per-transition price; Lambda SnapStart container-image
limitation; S3 lifecycle asynchrony; Step Functions 90-day history retention; AWS AI-services opt-out policy
behaviour; KMS $1/key/month; VPC endpoint hourly rate; LocalStack licensing changes.
