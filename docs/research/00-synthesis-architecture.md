# 00 — Synthesis: LEASE Intake architecture v2

2026-12-13. Draws on topics 01–07 in this folder. Not legal advice. Re-verify prices, cloud region availability and
Ontario rules before relying on them.

## 1. What changed from the first proposal
| Finding | Topic | Effect on the plan |
|---|---|---|
| DocuVerify (Toronto) already sells upload link + cross-doc checks + audit + ca-central-1 + 30-day delete at $0/$99/$399 a month; SingleKey has document AI and is OREA's partner | 05 | Fraud detection is **not** the differentiator. Lead with *Ontario-compliant, verdict-free intake + documented due diligence*. |
| *Carola v. VIP Realty* (2025 ONSC 440): $199,902 claim against agent and brokerage over a fraudulent-ID tenant survived a motion to strike | 05 | Beachhead = **GTA leasing realtors and brokerages** (~71k MLS condo leases a year; the agent pays). |
| LTB L1 hearings now ~7–9 weeks | 05 | Drop the "tribunal backlog" pitch; lead with cost of a bad tenant. |
| Ontario TAM ~$10–30M, year-3 SOM ~$0.3–1M ARR; Canada ≈ 3× | 06 | Viable beachhead, not venture-scale alone. Design for BC/AB rule packs early; Québec is a separate project. |
| Deterministic content checks beat pixel forensics; layering beats any single check; source verification is the only real authentication | 01, 04 | Signals engine = versioned rules. No pixel-forensics scoring. Ask for original PDFs; screenshots are "unassessable", not suspicious. |
| Licence traps: PyMuPDF (AGPL), LayoutLMv3 weights, TruFor, MVSS-Net, InsightFace, `mrz` (GPL) | 02 | Use pikepdf/pypdf/pdfplumber/pypdfium2, RapidOCR (ONNX), FastMRZ, zxing-cpp. |
| Cloud "smart" ID / paystub / bank models are US-only or not in Canada | 02, 03 | Self-hosted OCR + own rules. Cloud LLM only as a fallback extractor. |
| Bedrock `ca.anthropic.*` profiles route only within ca-central-1 / ca-west-1; `us.`/`global.` leave Canada | 03 (02 agrees for non-`ca.` profiles) | AWS ca-central-1. Lock allowed model IDs with IAM/SCP. |
| Every large PMS is partner-gated (Yardi: 3 mutual clients); Snappt's hosted-link pattern works everywhere | 07 | Own public `/v1` API + hosted applicant link first; Buildium / Rent Manager / liv.rent before Yardi. |

## 2. Architecture

```
 Customer (agent / brokerage / PM)            Applicant (phone)                 PMS / Zapier
   web app  ──┐                                 hosted link                       webhooks ◀─┐
              ▼                                    ▼                                         │
        ┌──────────── API: FastAPI /v1 (Lambda or Fargate, ca-central-1) ──────────────┐     │
        │ OAuth2 client creds + per-org API keys · Idempotency-Key · RFC 9457 errors   │     │
        │ Policy (immutable doc set) → Listing → Application → Consent (before upload) │     │
        └──────┬───────────────────────────────────────────────────────────────┬───────┘     │
               │ presigned POST                                                │ outbox ─────┘
               ▼                                                               │ (ids only, HMAC)
   S3 quarantine ─▶ GuardDuty malware scan ─▶ admission (magic-byte sniff, bomb limits)
               ▼
   Step Functions (one execution per application; pass IDs only, never content)
     Map over documents:
       classify (rules first) → extract:
          digital PDF  → pdfplumber/pypdf text layer + pikepdf metadata/revisions + pyHanko signatures
          passport     → FastMRZ (all check digits incl. composite) + MRZ↔printed page
          DL           → zxing-cpp PDF417 + OCR front; DL number ↔ DOB (YY / DD only)
          scans        → RapidOCR (PP-OCRv5 ONNX) container; Tesseract fallback
          low conf.    → Claude Haiku 5.5 via `ca.` profile → Sonnet 5.5 (extract only, never judge)
       → ExtractedField {value, page, bbox, extractor, confidence}; SIN redacted
     → Entity resolver (names, DOB, employer, payroll provider, addresses)
     → Signals engine (versioned ruleset; fired / passed / abstained; evidence refs; "question to ask")
          per-doc: payslip maths + CPP/EI/CPP2 by year, bank running balance, transit/institution
          cross-doc: net pay ↔ deposits (±$1, ±3 business days), YTD progression, T4 ≤ NOA lines,
                     DOB across IDs, same-tool-session PDFs from different issuers, layout fingerprint
     → Band (<3 / 3–7 / ≥8, family cap 10; "high" needs strong evidence); never a "fraud score"
     → Ontario policy gate (income withheld unless credit + references + rental history + consent)
     → Evidence file (PDF + JSON) with fixed disclaimer
     → Audit append (hash-chained, no PII) → S3 Object Lock export
   DynamoDB (results, per-tenant KMS) · EventBridge Scheduler deletion job + deletion receipt
```

**Product rules enforced in schema and tests** (already shown in `07-…/reference-service`): no fee/deposit/score/
ratio/threshold/outcome fields anywhere; decisions recorded only with `made_by: customer`; immutable policies;
consent before collection; `delete_after` on every record.

## 3. Build order
1. **Now (current JS app, days):** remove `met`/`not_met` outcomes and the realtor-PDF "Outcome" line; require rental
   history whenever income is used; add MRZ composite digit, 2027 payroll row, DL↔DOB (YY/DD), signed-PDF exemption
   for revision counts (topic 01 code gaps).
2. **Validate (2–4 weeks, parallel):** interview 15–20 GTA leasing agents + PMs (guide in topic 05 §8); legal opinion
   on intake flow and wording; synthetic "persona package" dataset + tamper operators.
3. **Spike (2–3 weeks):** port `extract.js`/`risk.js` to Python against shared golden fixtures; OCR/LLM bake-off on
   ~200 synthetic docs; confirm `ca.` routing and Canadian prices.
4. **Pilot (6–10 weeks):** reference service → real pipeline; hosted link; evidence file; 3–5 design partners;
   PIA/DPA, pen test, SOC 2 readiness. Measure minutes saved, signals acted on, applicant completion rate.
5. **Scale:** Zapier/webhooks → Buildium, Rent Manager → liv.rent → AppFolio → Yardi; BC/AB rule packs; SOC 2 Type I→II;
   ca-west-1 DR.

## 4. Decisions still open
- Pricing: agent seat ($59–79/mo) vs per-listing ($29–49) vs per-application ($15–25). Test in pilot.
- Cross-applicant duplicate detection (within one org, hashes only): needs consent wording + PIA before building.
- Does "Canadian residency" in contracts accept two-region in-Canada inference? Counsel.
- Unverified: Ontario DL month/sex encoding; Ontario DL barcode contents; applications per lease in 2026.
