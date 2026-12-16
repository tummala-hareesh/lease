# 02 — Python fraud tooling: summary

Accessed 2026-12-13. Full detail, tables and sources: [deep-dive.md](deep-dive.md). Not legal advice.

## Key findings

1. **The best signals are deterministic, cheap and explainable.** They need only small, permissive, CPU-only
   libraries that fit serverless functions. Examples:
   - PDF revisions, producer and date metadata (**pikepdf, pypdf**)
   - Off-font digits in amounts (**pdfplumber**)
   - Text layer vs. rendered page (**pypdfium2** + OCR)
   - Signature coverage (**pyHanko**)
   - MRZ check digits (**FastMRZ**)
   - DL front vs. PDF417 barcode (**zxing-cpp**)
   - Payslip and bank running-balance arithmetic (**Pydantic + pandera**)
   - Cross-document name, DOB and address matching (**RapidFuzz, jellyfish, nameparser**)
2. **OCR:** RapidOCR (PaddleOCR PP-OCRv5 on ONNX Runtime, Apache-2.0) on CPU in a container. Tesseract is the
   fallback, mainly for the MRZ. Docling (MIT, Apache weights) handles image-only bank-statement tables. Most
   statements, NOAs and credit reports are digital PDFs and should not be OCR'd at all.
3. **Licence traps for a paid service:**
   - PyMuPDF/pymupdf4llm: **AGPL**, or a paid Artifex licence.
   - LayoutLMv2/v3 weights: **CC BY-NC-SA**.
   - TruFor: **non-profit only**.
   - MVSS-Net: **no licence**.
   - DocTamper data: **non-commercial**.
   - InsightFace models: **non-commercial**.
   - Surya/Marker weights: free only under **US$5M** funding/revenue.
   - MinerU: custom licence with a **public-attribution** duty.
   - `mrz` and peepdf: **GPL-3** and stale.
4. **Pixel-level tamper models are low ROI.** ELA and copy-move are noisy on re-compressed phone photos. The only
   commercially usable modern model is **CAT-Net** (now Apache-2.0 code, CC-BY-4.0 weights), and it was trained on
   natural images, not documents. **No maintained open-source recapture detector** was found.
5. **Cloud prebuilts don't fit Canada:**
   - **AWS Textract** AnalyzeID covers US-government IDs only. A ca-central-1 endpoint exists for generic OCR.
   - **Google Document AI** ID, bank and paystub processors run in `us`/`eu` only.
   - **Azure Document Intelligence** v4 ID model covers worldwide passports and "Other" DLs. Canada is not named.
     Its bank statement and pay stub models are US-only. Canada Central availability comes from community reports.
6. **Vision-LLM fallback:** residency decides the provider.
   - Vertex AI Montréal documents in-country ML processing for listed Gemini models.
   - Azure OpenAI Regional Standard in Canada has a narrow model set.
   - Bedrock ca-central-1 reaches recent Claude models mostly through **cross-Region inference, which may process
     outside Canada**.
7. **Face matching:** do not do it. The fixed document set has no selfie, biometrics are sensitive under PIPEDA,
   and the common models are non-commercial. **SIN** appears on T4/NOA: redact it at extraction and never store it.

## Recommendation for LEASE

**Core (phase 1, permissive, CPU, Canadian region):**
- python-magic
- pikepdf, pypdf, pdfplumber/pdfminer.six, pypdfium2, pyHanko
- RapidOCR + Tesseract
- FastMRZ, zxing-cpp + an in-house AAMVA parser
- OpenCV quality gates
- Pydantic v2 + pandera
- Plain-Python evidence-linked rule functions (port of `js/risk.js`)
- RapidFuzz + jellyfish + nameparser
- Rules-first classifier, then embeddings + scikit-learn

Run the light PDF and validation checks in functions. Run OCR and barcode work in a container.

**Optional later:**
- Docling, or the full PaddleOCR PP-StructureV3
- An in-region vision LLM behind Pydantic validation
- Azure DI Read/Layout in Canada Central (after verifying the region)
- CAT-Net heat-map as a reviewer visual only
- DiT or LiLT (MIT) fine-tunes
- Splink + imagehash for cross-application rings, after a consent and purpose review
- libpostal sidecar

**Do not use:**
- PyMuPDF, LayoutLMv3 weights, TruFor, MVSS-Net, DocTamper, InsightFace and face matching
- Surya/Marker and MinerU in the served path
- `mrz`, peepdf, pyzbar (unreliable PDF417), usaddress (US-only), EasyOCR (stale), durable_rules / business-rules
- Textract AnalyzeID and Google ID/bank/paystub processors
- Bedrock CRIS or Azure OpenAI Global deployments
- ELA as a scored signal

## Open questions

1. What does an Ontario DL's PDF417 actually encode (full AAMVA?), and does the Ontario DL number encode the DOB?
   Specimen test needed.
2. Does Azure `prebuilt-idDocument` run in Canada Central/East, and does it read Ontario DLs?
3. Which Canadian issuers (CRA My Account, banks, payroll providers) digitally sign their PDFs? This sets pyHanko's
   value.
4. Is cross-application linkage permissible under our consent wording and PIPEDA purpose limits?
5. Which LLM model and region combination guarantees in-Canada processing at contract time?
6. We need a synthetic benchmark (no real data) for OCR accuracy and per-signal false-positive rates before
   setting risk points.
