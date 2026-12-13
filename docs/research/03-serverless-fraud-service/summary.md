# 03 — Serverless fraud-signal service, Canadian residency: summary

Access date 2026-12-13. Full sources and confidence levels: `deep-dive.md`. Not legal advice.

## Key findings
- **AWS ca-central-1 is the best platform today.**
  - Bedrock offers Claude Haiku 5.5 and Sonnet 5.5 through a **Canada geo profile** (`ca.anthropic.*`), which routes only between ca-central-1 and ca-west-1. There is no in-region Claude in Canada. (High confidence.)
  - The `us.` and `global.` profiles leave Canada, so the model ID is a residency control. Lock it down with IAM/SCP.
  - Textract is in ca-central-1 but not in ca-west-1. Step Functions, Lambda (10 GB container images) and GuardDuty Malware Protection for S3 are available.
- **Azure is the runner-up.**
  - Document Intelligence and Functions Flex Consumption run in Canada Central, and Container Apps has serverless GPUs there.
  - Azure OpenAI in Canada is limited to legacy or provisioned models. There is no Canadian Data Zone. (Medium.)
- **GCP is weakest.** Document AI is limited-access in Montréal, and Cloud Run GPUs are not offered in Canada. Gemini 2.5-family models do have in-Montréal ML processing. (Medium-High.)
- **Managed "smart" document models are US-centric.** Textract AnalyzeID was trained on US IDs only. Plain OCR plus LEASE's own rules wins on cost and fit.
- **Estimated cost per application** (about 12 pages; estimates, US-proxy prices):

  | Approach | Variable cost per application |
  |---|---|
  | Self-hosted OCR on Lambda | ~$0.02–0.04 |
  | Textract | ~$0.03–0.15 (up to $0.87 at worst) |
  | Azure DI | ~$0.05–0.40 |
  | Claude Haiku 5.5 first | ~$0.03 |
  | Claude Sonnet 5.5 first | ~$0.15–0.30 |

  Fixed costs dominate at pilot scale: about $30–60/month (no VPC), or about $250–500/month at scale.
- **Privacy traps:**
  - Step Functions execution history keeps payloads for 90 days, so pass IDs only.
  - Opt out of AI-service data use for Textract (and similar).
  - S3 lifecycle expiry is asynchronous, so use an explicit deletion job.
  - QLDB is retired (2025-07-31). Use a hash-chained append-only log exported to S3 Object Lock (compliance mode), with **no PII in the audit log**.
- **Law:** PIPEDA applies in Ontario. Bill C-36 (tabled June 2026, first reading) would require a PIA before transfers outside Canada. A Canada-only design anticipates this.

## Recommendation for LEASE
1. **Architecture (AWS, ca-central-1 primary, ca-west-1 for DR):**
   - Pre-signed S3 POST into a quarantine bucket, scanned by GuardDuty.
   - An admission Lambda sniffs file types and applies bomb limits.
   - A Step Functions Standard execution runs per application, with a Map over documents: preprocess → classify → OCR → extract → doc signals → cross-doc signals → evidence report → audit append.
   - Results go to DynamoDB. Each tenant gets its own KMS key.
   - An EventBridge Scheduler job deletes each application's data and writes a receipt.
2. **Extraction stack:**
   - Use the PDF text layer and MRZ deterministically first.
   - Self-hosted OCR (PP-OCRv5 via ONNX / docTR / Tesseract for MRZ) in a Lambda container.
   - **Claude Haiku 5.5 via `ca.`** as the low-confidence fallback, escalating to Sonnet 5.5.
   - Signals stay deterministic and evidence-linked. The LLM extracts; it never judges authenticity.
3. **Serverless vs container:**
   - Use Lambda + Step Functions for orchestration and retries.
   - Move the OCR stage alone to a Fargate SQS worker if cold starts (5–15 s) or the 15-minute limit hurt.
   - An all-Fargate FastAPI build is also valid. It costs about $80/month more at pilot scale, and you would build the retry/state machinery yourself.
4. **Ops:**
   - CDK for the app, Terraform for org/SCP guardrails (or all-Terraform).
   - Powertools for AWS Lambda + ADOT/OpenTelemetry, with PII-redacted logs.
   - Golden-file regression tests on synthetic documents in CI. OIDC deploys.
5. **Phases:**
   - **Spike (2–3 weeks):** OCR/VLM bake-off on about 200 synthetic documents; verify `ca.` routing and Canadian prices.
   - **Pilot (6–10 weeks):** full pipeline, PIA/DPA, penetration test, start SOC 2 readiness.
   - **Scale:** multi-account, VPC endpoints, ca-west-1 DR (no Textract there, so self-hosted OCR is required), SOC 2 Type I → Type II.

## Open questions
- Do customer contracts accept cross-region inference *within Canada* (`ca.` profile)? Confirm with counsel.
- Exact Bedrock `ca.` prices for Haiku/Sonnet 5.5, and Canadian prices for Lambda, Fargate, Textract and VPC endpoints.
- Do Azure DI prebuilt ID, bank statement and pay stub models work on Canadian documents in Canada Central?
- Are Step Functions and GuardDuty S3 available in ca-west-1? Is SnapStart still unavailable for container images?
- What default retention period per tenant? It drives the backup design.
