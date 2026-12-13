# 02 — Python tooling for document fraud detection (deep dive)

**Question:** Which Python tools should LEASE Intake use to classify, extract and produce fraud *signals* for Canadian
tenant-application documents (passport, driver's licence, bank statements, payslips, employment letters, credit
reports, CRA Notice of Assessment / T4)?

**Accessed:** 2026-12-13 (all URLs, GitHub stats and PyPI versions below were checked on this date).
**Scope:** open-source Python libraries, models with downloadable weights, and cloud SDKs with Canadian regions.
**Not legal advice.** Licence notes are a summary of what the projects publish. Have counsel review before
shipping anything copyleft or with custom terms.

Confidence key: **High** = read on the primary source today; **Medium** = primary source is partial or the claim
rests on one secondary source; **Low / unverified** = inference or community report only. Treat it as a hypothesis.

---

## 0. TL;DR

1. **Most signals that matter are deterministic and cheap.** They are PDF structure and metadata, font and text-layer
   consistency, arithmetic (payslip YTD, bank running balance), MRZ check digits, DL barcode vs. front text, and
   cross-document name, DOB and address matching. The tools are pikepdf, pypdf, pdfplumber/pdfminer.six,
   pypdfium2, pyHanko, zxing-cpp, FastMRZ/PassportEye, rapidfuzz, Pydantic and pandera. All are permissive or
   weak-copyleft, small, and run on CPU in serverless functions.
2. **OCR:** run **PaddleOCR PP-OCRv5 through RapidOCR (ONNX Runtime)** on CPU in a container. Keep
   **Tesseract** as a fallback for MRZ and simple scans. Use **Docling** (MIT, Apache weights) for table-heavy bank
   statements where the PDF has no text layer.
3. **Licence traps** for a paid service:
   - **PyMuPDF / pymupdf4llm** are AGPL-3.0; the alternative is a commercial licence from Artifex.
   - **LayoutLMv2/v3 weights** are CC BY-NC-SA 4.0, so no commercial use.
   - **TruFor** is limited to "nonprofit purposes".
   - **MVSS-Net** has no licence at all.
   - **Surya / Marker weights** use a modified OpenRAIL-M with a free tier only under US$5M funding or revenue.
   - **MinerU** uses custom Apache-plus terms that require public attribution.
   - **InsightFace models** are non-commercial.
   - **`mrz`** is GPL-3 and stale. **peepdf** is GPL-3 and stale. **DocTamper** data is non-commercial.
4. **Pixel-level tamper models are a weak investment.** Classical ELA and copy-move are noisy on re-compressed
   phone photos. The one commercially usable modern model, **CAT-Net** (relicensed to Apache-2.0 code and CC-BY-4.0
   weights), was trained on natural images, not documents. Add these later as low-weight signals at most.
5. **Cloud:** none of the three big document AI clouds has a *Canada-specific* prebuilt for DL, payslip or bank
   statement, with residency, that we could verify:
   - **Azure Document Intelligence** v4 `prebuilt-idDocument` covers worldwide passports and "Other" driver's
     licences. Canada is not named explicitly. Its bank statement and pay stub models are US-only.
   - **AWS Textract** has a ca-central-1 endpoint, but AnalyzeID is documented for **US-government IDs only**.
   - **Google Document AI** identity, bank-statement and paystub processors are `us`/`eu` only. A Montréal
     region exists for some processors.
   - Use the clouds for **generic OCR or layout in-region**, if at all.
6. **Vision LLMs** are useful as a fallback extractor and classifier. Residency is the gating question:
   - **Vertex AI (Montréal)** documents ML-processing residency for listed Gemini models.
   - **Azure OpenAI** Regional Standard in Canada offers a narrow model set.
   - **Bedrock ca-central-1** reaches recent Claude models mainly through cross-Region inference. That can process
     **outside Canada**, so it needs a deliberate decision.

---

## 1. Constraints that shape the choice

| Constraint (from CONTEXT.md) | Implication for tooling |
|---|---|
| Paid commercial hosted service | Avoid AGPL/GPL in the served code path unless commercially licensed. Avoid NC/research-only weights. Note custom "open" licences with thresholds or attribution. |
| Canadian data residency | Self-hosted in ca-central-1 / ca-west-1 / Canada Central / Montréal, or cloud APIs that guarantee in-region processing. Cross-region inference is a residency problem. |
| Signals, never decisions | Prefer explainable, evidence-linked checks (a rule with a pointer to the page/box) over opaque scores. ML outputs become *one* signal with a stated weight. |
| Scheduled deletion, minimal collection | Do not build embeddings/indices of applicant data that outlive the retention window. Cross-applicant linkage needs its own purpose and consent analysis (open question). |
| Serverless-friendly | AWS Lambda zip: 250 MB unzipped; container image: 10 GB. PyTorch CPU stacks cold-start in seconds. Keep light checks in functions and OCR/ML in containers (see topic 03). |

---

## 2. OCR and layout

| Tool | What it is | Quality on our docs | CPU/GPU, speed | Licence (code / weights) | Maintenance (GitHub, PyPI) | Serverless fit |
|---|---|---|---|---|---|---|
| **PaddleOCR 3.x** (PP-OCRv5, PP-StructureV3, PaddleOCR-VL) | Detection, recognition, layout and table pipelines | Strong on printed Latin text, rotated phone photos and tables. PP-OCRv5 is a top open OCR. | CPU OK for PP-OCRv5 mobile/server. The PaddlePaddle wheel is ~185 MB. VL models want a GPU. | Apache-2.0 / Apache-2.0 (HF `PP-OCRv5_server_det`) | 94.3k★, pushed 2026-12-03; `paddleocr` 3.8.0 (2026-12-03) | Heavy with Paddle runtime: use a container |
| **RapidOCR** | PP-OCR models exported to ONNX, run with onnxruntime | Same models as PaddleOCR, fewer features | CPU-friendly; `rapidocr` wheel ~26 MB + onnxruntime ~26 MB | Apache-2.0 | 8.8k★, pushed 2026-12-13; 3.10.1 (2026-12-08) | **Best OCR fit** for a slim container; possibly a Lambda layer (verify size with models) |
| **Tesseract** + `pytesseract` / `tesserocr` | Classic LSTM OCR, system binary | Good on clean scans and the MRZ (OCR-B). Weaker on photos, skew and tables. | CPU, fast | Apache-2.0 (engine and pytesseract); tesserocr MIT | Engine 77.9k★, active. pytesseract 0.3.13 (2024-08). tesserocr 2.13.0 (2026-11). | Binary must be in the image; well-trodden Lambda layers exist |
| **docTR** (Mindee) | Two-stage det+reco, PyTorch | Good on documents; comparable to PaddleOCR on printed text (unverified head-to-head on our set) | CPU OK, GPU faster. Needs torch (CPU wheel is large). | Apache-2.0 | 6.5k★, pushed 2026-12-12; `python-doctr` 1.2.0 (2026-11-24) | Container only (torch) |
| **EasyOCR** | CRAFT + CRNN, PyTorch | Fine for scene text; weaker on dense docs | GPU preferred | Apache-2.0 | 30.2k★, but last PyPI release 1.7.2 is **2024-09** | Poor (torch, slow); **not recommended** |
| **Surya** (Datalab) | OCR, layout, reading order, tables | Very good; moved to a VLM backend (vLLM on GPU, llama.cpp on CPU) | GPU strongly preferred (CPU 0.19 pages/s on an M4 Max per README) | Code Apache-2.0; **weights: modified AI Pubs OpenRAIL-M, free only for research, personal use, or startups < US$5M funding/revenue** | 21.7k★; `surya-ocr` 0.24.1 (2026-12-04) | Poor |
| **Marker** (Datalab) | PDF to Markdown/JSON on top of Surya | Excellent conversion quality | GPU | Code Apache-2.0 (per GitHub today; older releases were GPL-3); **weights carry the same Surya restriction** | 41.2k★; `marker-pdf` 2.2.1 (2026-11-27) | Poor |
| **Docling** (IBM / LF AI) | PDF/image to structured doc, layout (Heron), TableFormer, optional OCR engines, Granite-Docling VLM | Very good for tables (bank statements) and reading order | CPU workable for layout and tables. The VLM is better on GPU. | MIT; models Apache-2.0 (`docling-layout-heron`, `granite-docling-258M`) | 71.9k★; `docling` 2.158.0 (2026-12-10), very frequent releases | Container (torch). Pin the version: fast release cadence. |
| **Unstructured** | ETL partitioner wrapping many parsers and OCR | Generic; not tuned for forensics | Depends on backends | Apache-2.0 (open-core; hosted API is paid) | 15.9k★; 0.27.39 (2026-12-02) | Heavy dependency tree; overkill |
| **MinerU** | PDF to Markdown/JSON with layout and VLM backends | Strong on complex PDFs | GPU preferred | **"MinerU Open Source License"**: Apache-2.0 + extra terms. Commercial use OK below 100M MAU / US$20M monthly revenue, **but online services must publicly disclose that MinerU is used**; the licence terminates automatically on breach. (Older versions were AGPL.) | 85.1k★; `mineru` 4.4.6 (2026-12-13) | Poor; attribution obligation |

**Assessment (confidence: High for licences and status; Medium for relative quality, which needs our own benchmark):**

- Most bank statements, payslips, credit reports and NOAs arrive as **digital PDFs with a text layer**. Do not OCR
  them. Extract with pdfplumber/pdfminer.six, which also yields per-character font, size and position for forensics.
  OCR is needed for phone photos of IDs, scanned letters and "printed then scanned" PDFs. A digital-origin
  statement that arrives as image-only is itself a weak signal.
- **Default OCR:** RapidOCR (PP-OCRv5 in ONNX) on CPU. **Fallback:** Tesseract. Use `--psm 6` and an OCR-B
  traineddata for MRZ strips. **Tables:** Docling.
- **Benchmark before committing.** Build a 50–100 page synthetic set (no real applicant data). Measure CER/field
  accuracy and p95 latency on the target container size.

---

## 3. PDF parsing and forensics

### 3.1 Libraries

| Tool | Use for | Licence | Status | Notes |
|---|---|---|---|---|
| **pikepdf** (qpdf) | Low-level object access, xref, `/Info`, **XMP** (`open_metadata()`), object streams, repair detection, page and resource inspection | MPL-2.0 (file-level copyleft; fine to use unmodified) | 2.8k★; 10.18.4 (2026-12-05) | Best structural-forensics library. Wheel ~10 MB. |
| **pypdf** | Pure-Python read/write, metadata, incremental-write support, form fields | BSD-3-Clause | 10.3k★; 7.3.1 (2026-12-08) | No native deps; good Lambda fit |
| **pdfplumber** (on pdfminer.six) | Text **with char-level fontname, size and coordinates**; tables; visual debugging | MIT | 11.0k★; 0.11.11 (2026-11-21) | The key tool for "one amount in a different font or baseline" signals |
| **pdfminer.six** | Underlying layout and text engine | MIT | 7.1k★; 20260107 | Use via pdfplumber |
| **pypdfium2** | Fast rendering of pages to images (for OCR and render-vs-text comparison) | BSD-3 / Apache-2.0 (PDFium) | 0.9k★; 5.15.2 (2026-11-09) | **Permissive replacement for PyMuPDF rendering**; ~3 MB wheel |
| **PyMuPDF** (`fitz`) / pymupdf4llm | Fast everything | **AGPL-3.0 or Artifex commercial licence** | 11.3k★; 2.2 (2026-11-25); wheel up to ~87 MB | Using it in a hosted service triggers AGPL network-use obligations. **Do not use without buying a licence.** |
| **pyHanko** | Validate PDF **digital signatures**, including whether bytes were appended after signing (incremental-update coverage) | MIT | 7.8 MB; 0.38.2 (2026-11-19) | Useful if any issuer signs PDFs (some banks and payroll platforms; **unverified for CRA and Canadian banks**) |
| **pdfid** (Didier Stevens) | Keyword triage (`/JS`, `/OpenAction`, `/EmbeddedFile`, `/AcroForm`) | Public domain per author | Suite pushed 2026-12-04; not on PyPI as a library | Upload **security** triage. Vendor the script or reimplement the ~20 keyword counts with pikepdf. |
| **peepdf** | Interactive malicious-PDF analysis | **GPL-3.0**, last push 2024-08, Python 2 heritage | Stale | **Do not use** |
| **ExifTool** via `pyexiftool` | Broadest metadata reader (EXIF, XMP, ICC, PDF, MakerNotes) | ExifTool: Perl, Artistic/GPL. pyexiftool: **dual GPLv3+ / BSD** (choose BSD). | pyexiftool 0.5.6 (2023-10), low activity | Needs Perl in the image. Run as a subprocess. Most of the value is available from pikepdf + Pillow/exifread. |
| **exifread** / Pillow `getexif()` | Image EXIF (Software, DateTime, camera model) | BSD-style | exifread 3.5.1 (2025-08) | Small. Phone uploads often strip EXIF, so absence is not a signal. |
| **python-magic** | True file type by magic bytes | MIT (libmagic BSD) | 0.4.27 (2022), stable | Reject mismatched extension vs. content |

### 3.2 Concrete PDF signals and how to compute them

| Signal | How (library) | Strength / false-positive notes |
|---|---|---|
| **Incremental updates** (document saved more than once) | Count `%%EOF` and `startxref` occurrences in raw bytes. Walk `/Prev` chains (pikepdf/qpdf exposes xref; pypdf `reader.xref`). Diff objects between revisions. | Medium. Legit causes: e-signing, form-fill, some bank portals. **High** when the changed objects are content streams on the amount region. Already prototyped in `js/doc-authenticity.js`. |
| **Producer/Creator mismatch** | `/Info` and XMP `pdf:Producer`, `xmp:CreatorTool` (pikepdf) vs. the expected issuer generator. Flag editors: online PDF editors, "Microsoft Word", image-to-PDF tools on a "bank" statement. | Medium. Needs a per-issuer allowlist, built from consented, synthetic or known-good samples. |
| **Date inconsistencies** | `CreationDate` vs `ModDate` vs XMP `xmp:ModifyDate` vs statement period/pay date (pikepdf) | Medium. `ModDate` well after `CreationDate` plus an editor producer is a stronger combination. |
| **Info dict vs XMP disagreement** | pikepdf `open_metadata()` vs `pdf.docinfo` | Medium. Many editors update one but not the other. |
| **Font anomalies in key fields** | pdfplumber `chars`: fontname, size and baseline per glyph within amount/name/date boxes. Subset-prefix mismatches (`ABCDEF+Arial` vs `GHIJKL+Arial`). | **High** when the only off-font glyphs are digits in amounts |
| **Text layer vs rendering mismatch** | Render with pypdfium2, OCR the region, compare with the text-layer string. Also detect white boxes over text (drawn rectangles overlapping chars via pdfplumber `rects`). | High when it fires; compute cost is moderate |
| **Image-only "digital" statement** | No text layer plus one full-page image per page | Weak alone (people print and scan) |
| **Signature invalid or modified after signing** | pyHanko `validate_pdf_signature`, coverage level | High where issuers sign |
| **Embedded JS / launch actions** | pdfid-style keyword counts with pikepdf | A security issue, not fraud; quarantine the file |

Confidence: High that these libraries expose the needed data. Medium on how discriminative each signal is; this
needs calibration on synthetic and consented samples.

---

## 4. MRZ, IDs and DL barcodes

| Tool | What | Licence | Status | Fit |
|---|---|---|---|---|
| **FastMRZ** | MRZ detect, read, parse and ICAO 9303 check-digit validation. OpenCV + bundled ONNX model; **no Tesseract, torch or GPU** | Apache-2.0 | 176★, pushed 2026-12-06; 3.1.1 (2026-11-21); wheel ~5 MB | **Primary MRZ reader** |
| **PassportEye** | MRZ locate (skimage) + Tesseract OCR + parse | MIT | 474★, pushed and released 2.3.1 on 2026-11-23 | Fallback; needs the Tesseract binary |
| **`mrz`** (Arg0s1080) | MRZ generator and checker | **GPL-3.0**; last release 0.6.2 in **2020** | Stale | **Do not use.** Check digits are about 15 lines (already in `js/extract.js`). |
| **zxing-cpp** (Python binding) | Barcode reader, **including PDF417** (back of North American DLs) | Apache-2.0 | 2.1k★; 3.2.2 (2026-12-10); ~1.4 MB | **Primary barcode reader** |
| **pyzbar** (ZBar) | 1D/QR reader | MIT | Last release 2022 | **Not suitable.** ZBar's PDF417 support is incomplete or disabled in common builds (Medium confidence); also unmaintained. |
| **aamva-parser** (PyPI; `btmash/py-aamva-parser`) | Parses AAMVA DL/ID payloads, "US and Canadian" | ISC | 0★, 0.1.2 (2026-04); port of `joptimus/aamva-parser` (MIT, 21★) | Tiny and immature. **Vendor or write our own parser.** The AAMVA element format (`DAQ`, `DCS`, `DAC`, `DBB`, `DBA`, ...) is simple. |

**Canadian specifics:**

- **Canadian passport** MRZ is TD3, starting `P<CAN` (High). The fixed document set should ask for the data page
  only.
- **Ontario DL barcode:** Ontario DLs carry a 2D barcode on the back. Ontario removed the magnetic stripe on cards
  issued from April 1, 2011, per a NY DMV reference. We found **no public Ontario field map**. Whether Ontario's
  PDF417 follows the full AAMVA layout, and which fields it encodes, is **unverified**. Test with a specimen;
  never use a real person's card.
- **Signal value:** the front text (OCR) and the barcode must agree on name, DOB, licence number and expiry.
  Edited images usually change the front only. **Implication:** the fixed document set should require **front and
  back** of the DL.
- **Ontario DL number** format (`A1234-12345-12345`): the letter matches the surname initial, and the trailing
  digits are widely reported to encode the DOB. This is **unverified** against an MTO source. It is not checked in
  `js/extract.js` today; that file only labels "Ontario driver licence". If confirmed, it is a cheap consistency
  signal.

---

## 5. Image forensics

### 5.1 Classical (OpenCV, scikit-image)

| Technique | Implementation | Value for us | Notes |
|---|---|---|---|
| Quality gates (blur via Laplacian variance, glare, resolution, perspective/crop of ID card) | OpenCV (`opencv-python-headless`, Apache-2.0 (as packaged on PyPI); 5.1.0.95, 2026-11). The largest wheel is ~81 MB; plain Linux builds are smaller. | **High:** "ask for a better photo" beats false fraud flags | Do these first |
| **ELA** (Error Level Analysis) | ~20 lines with Pillow (re-save at JPEG q=90, diff, amplify) | **Low.** Unreliable after messaging-app or phone re-compression; outputs are easy to over-read. | If shown at all, show it only as a reviewer visual with a caveat, not as a scored signal |
| **Copy-move detection** | Keypoint matching (ORB/SIFT in OpenCV 4.4+, SIFT patent expired) + RANSAC; or block-DCT matching | Low–Medium on documents. Repeated glyphs and logos cause false positives. | No maintained Python library; build in-house only if needed |
| **JPEG ghost / double-compression, noise residuals** | numpy/scikit-image (BSD-3; 0.26.0, 2025-12) | Low–Medium | Research-grade |
| **Perceptual hashing** (duplicate-upload detection) | `imagehash` (BSD-2; 5.0.3) | Medium: the same ID photo reused across applications | Cross-applicant use raises privacy and purpose questions (§8) |

### 5.2 Learned tamper-localisation models

| Model | Weights available? | Licence | Trained on | Verdict |
|---|---|---|---|---|
| **TruFor** (GRIP-UNINA, CVPR 2023) | Via Docker/test package | **"informational and nonprofit purposes"; "industrial or profit-oriented activities expressly prohibited"** | Natural images | **Do not use** (commercial ban) |
| **CAT-Net v1/v2** | Yes (Google Drive / Baidu) | **Code now Apache-2.0; weights and tampCOCO/compRAISE relaxed to CC-BY-4.0, commercial use OK with attribution** (README update). HRNet-derived parts have their own licence file, so check it. | Natural images, JPEG-artefact (DCT) stream | **The only commercially usable SOTA option found.** Domain shift to document photos is unknown; evaluate before using. Needs torch/GPU for speed. |
| **MVSS-Net / MVSS-Net++** | Checkpoints in repo | **No licence file**, so all rights reserved by default | Natural images | **Do not use** |
| **IML-ViT** | Code MIT; weights licence unclear (unverified) | MIT (code) | Natural images | Research only until the weights licence is confirmed |
| **IMDLBenCo** (benchmark framework) | Re-implementations | CC-BY-4.0 (repo) | — | Useful for evaluation, not production |
| **DocTamper** (document-specific dataset and model, CVPR 2023) | Dataset by application | **Dataset non-commercial, universities/research institutes only** | Document images | **Do not use** the dataset or derived weights |

**Assessment (confidence: High on licences; Medium on usefulness).** Pixel-level tamper models are the
lowest-ROI category for LEASE. Most fraud in this market is **fabricated** documents: template generators, fake pay
stubs, edited PDFs. PDF-structure, font, arithmetic and cross-document checks catch these better and more
explainably. Revisit in a later phase with CAT-Net plus a document-photo evaluation set.

### 5.3 Recapture / screen-photo detection

- **No maintained open-source Python model found** (Medium confidence). Literature exists: moiré analysis on
  DLC-2021 mock documents (Computer Optics 2025), a Swin-based recapture identifier (arXiv 2407.17170), and an IEEE
  OJSP 2026 paper that claims code is online (repository not located). Commercial APIs exist (e.g., Sightengine).
  That is a hosted US service, so residency fails.
- **Pragmatic approach:** FFT-based moiré energy (OpenCV/numpy), EXIF camera presence, and screen-bezel or
  pixel-grid detection, as a **low-weight** signal. Or skip it and ask for a "photo of the physical card" with
  quality gates.

### 5.4 Face and portrait checks (privacy)

- The fixed document set contains **no selfie**. Face *matching* would mean adding biometric collection.
  Biometric data is sensitive under PIPEDA and OPC guidance. It also widens the consent, purpose and retention
  scope. **Recommendation: do not do face matching.**
- At most, run **portrait presence/position** on the ID (a face detector box in the expected region) as a
  template-consistency check. Do not compute embeddings or store templates. OpenCV's YuNet face detector (bundled
  with OpenCV, Apache-2.0 model in the OpenCV Zoo; verify) suffices.
- **InsightFace:** code MIT, but **models are "non-commercial research purposes only"**; buffalo_l needs a paid
  licence. **Do not use.**
- **DeepFace** (MIT wrapper) pulls third-party models with mixed licences. Avoid.
- `face_recognition`/dlib: MIT, but this is biometric matching. Out of scope for the reasons above.

---

## 6. Document classification

| Option | Licence | Fit |
|---|---|---|
| **Rules + keywords + layout cues** (existing `js/extract.js` approach) | — | **Start here.** Seven classes with strong lexical anchors: "Notice of Assessment", "Statement of Remuneration Paid", "P<CAN", Equifax/TransUnion headers. |
| **Image/text embeddings + logistic regression** (e.g., SigLIP2 `google/siglip2-base-patch16-224`, Apache-2.0; or a small sentence-embedding model on OCR text) | Apache-2.0 | Cheap second stage; trains with a few dozen synthetic examples per class |
| **DiT** (`microsoft/dit-base-finetuned-rvlcdip`) | **MIT** | Good document-image classifier backbone; RVL-CDIP classes do not map to ours, so fine-tune |
| **Donut** (`naver-clova-ix/donut-base`) | **MIT** | OCR-free classification and extraction; repo inactive since 2024-07; heavier |
| **LiLT** (`SCUT-DLVCLab/lilt-roberta-en-base`) | **MIT** | **Permissive LayoutLM-style alternative** for token classification (field extraction) |
| **LayoutLMv2 / LayoutLMv3** weights | **CC BY-NC-SA 4.0** on both `layoutlmv3-base` and `-large` HF cards (code in transformers is Apache-2.0; unilm repo MIT) | **Do not use.** Non-commercial weights; fine-tuned derivatives are at best legally unclear. |
| **Vision LLM** (Gemini / GPT / Claude via an in-region endpoint) | API ToS | Fallback when rules and the classifier disagree or confidence is low; also a fallback extractor. Must return structured JSON validated by Pydantic. **Never** the sole basis of a signal. |

Confidence: High (licences from HF API tags today); Medium (expected accuracy).

---

## 7. Schemas, validation, rules and anomaly detection

| Tool | Use | Licence / status | Notes |
|---|---|---|---|
| **Pydantic v2** | Typed extraction schemas per document type; validators for dates, postal codes (`A1A 1A1`), MRZ fields, money; JSON schema for LLM structured output | MIT; 2.14.4 (2026-11-19) | Core |
| **pandera** | DataFrame checks on **bank-statement transactions** (running balance = previous ± amount; date monotonicity; opening/closing reconciliation) and **payslip** lines (gross − deductions = net; YTD continuity across consecutive stubs) | MIT; 0.36.0 (2026-11-10). Repo `unionai-oss/pandera` | High-value deterministic signals |
| **Plain Python rules** (one function per rule returning `Signal(evidence=..., points=...)`) | Rules engine | — | **Recommended.** Mirrors `js/risk.js`: explainable, testable, versioned with the audit log. |
| `durable_rules` | Rete rules engine | MIT; **last release 2020-06** | **Do not use** (stale; complexity not needed) |
| `business-rules` (Venmo) | JSON rule DSL | MIT; last release 2022-03 | Not needed; stale |
| **scikit-learn IsolationForest** | Unsupervised outliers (e.g., round-number deposit patterns, pay-amount entropy) | BSD-3; 1.10.0 (2026-12-09) | **Later phase.** Needs a baseline population; the output is hard to explain to a landlord. |
| **PyOD** | 40+ outlier detectors | BSD-2; 3.6.9 (2026-11-22) | Same caveat; research tool |

Watch-out: **T4 box 12 and the NOA show the SIN.** Collecting the SIN for tenancy is discouraged by the Ontario
privacy commissioner (verify the specific guidance). The pipeline should **redact the SIN at extraction** and never
persist it. Pydantic schemas should simply have no SIN field.

---

## 8. Entity matching across documents

| Tool | Use | Licence / status | Canadian fit |
|---|---|---|---|
| **RapidFuzz** | Fuzzy string similarity (token_sort, partial_ratio, Jaro-Winkler) for names, employers, addresses | MIT; 3.14.7 (2026-12-01), active | Core |
| **jellyfish** | Phonetic codes (Metaphone, NYSIIS, Match Rating) + Damerau-Levenshtein | MIT; 1.3.0 (2026-10) | Useful for transliterated names |
| **nameparser** | Split full names into first/middle/last/suffix | **LGPL-2.1+** (fine as an unmodified dependency); 3.2.1 (2026-12-01) | Western-name bias; handle hyphenated, multi-part and francophone names (`de`, `Le`) with tests |
| **probablepeople** | CRF name parser | MIT; 0.5.6 (2024-10); US-trained | Optional |
| **usaddress** | US address CRF parser | MIT; 0.5.16 (2025-08) | **US-only. Do not use for Canadian addresses.** |
| **libpostal / pypostal** | International address parsing and normalisation (handles Canada, including French) | MIT; libpostal pushed 2026-05; pypostal 1.1.11 (2025-10) | Best quality, but needs **~2 GB of model data** and a C build. Run as a sidecar container, or start with regex for postal code, unit and civic number plus RapidFuzz. |
| **Splink** | Probabilistic record linkage (Fellegi-Sunter) at scale on DuckDB/Spark | MIT; 5.0.0 (2026-09-28), active | **Cross-application** fraud-ring detection: same employer phone or address across unrelated applicants. Privacy/purpose question below. |
| **dedupe** | Active-learning dedup | MIT; 3.0.3 (2024-08), slowing | Splink preferred |

**Within one application** (same applicant across 7 documents): RapidFuzz plus normalised fields is enough. Name
matches, DOB matches exactly, the address on the DL vs. the bank statement, and employer on letter vs. payslip vs.
T4.

**Across applications** (rings, reused documents): technically easy with Splink and imagehash. Under PIPEDA it is a
**separate purpose**. It needs explicit disclosure in the versioned consent, and it must respect the deletion
schedule. **Open question for legal review.**

---

## 9. Cloud SDKs with Canadian regions

| Service | Canadian region | ID coverage relevant to us | Other prebuilt | Residency verdict |
|---|---|---|---|---|
| **Azure AI Document Intelligence** (`azure-ai-documentintelligence` 1.0.2, MIT) | Canada Central is used in practice (Microsoft Q&A; status-page feed). Canada East: a Microsoft moderator says supported (2026-02-16), but the pricing page omits it. **Not confirmed on the official region table: Medium/Low.** | v4.0 (2024-11-30 GA) `prebuilt-idDocument`: **worldwide passports**, US DL/ID/green card, India, Australia, and **"Other: Driver License, Identification Card, Residency Permit"**. Canada is **not named**, so Canadian DL support is implicit at best. Test with specimens. | `prebuilt-bankStatement.us` is **US, en-us only**. The pay stub model is US. Layout/Read are generic and usable. | Good candidate for in-region **Read/Layout OCR** and passports. Do not rely on it for Ontario DLs without testing. |
| **AWS Textract** (`boto3`) | **ca-central-1 endpoint exists** (official endpoints page). AnalyzeID and AnalyzeExpense have "Other Regions" quotas (1 TPS). ca-west-1 is **not listed**. | **AnalyzeID: "identity documentation issued by the U.S. government"**, so **no Canadian DL**. Non-US passport support is not stated. | AnalyzeDocument (forms, tables, queries) and Lending (US-oriented) | Usable for generic OCR, forms and tables in ca-central-1; **AnalyzeID not useful** |
| **Google Document AI** (`google-cloud-documentai` 3.17.0, Apache-2.0) | `northamerica-northeast1` (Montréal) is a supported single-region location, with **limited processor availability** | US Driver License parser (all 50 states + DC), Identity Proofing: **`us` and `eu` only** | Bank Statement and Pay Slip parsers: **`us`/`eu` only** | Specialised processors **fail residency**. Check which OCR/Form/Layout/Custom processors run in Montréal before relying on it. |
| **Vision LLM: Vertex AI Gemini** | Montréal is listed for **ML-processing residency** for specific Gemini models (list varies by page snapshot) | Generic | — | Best documented in-country processing guarantee among the LLM options (Medium; re-check the table) |
| **Vision LLM: Azure OpenAI** | Canada Central / East, **Regional Standard or PTU only**; avoid Global/Data-Zone deployments. Narrow model set (community reports: mostly the gpt-4o family; no GPT-5.x regional in Canada as of 2026). | Generic | — | Possible; model choice limited (Low/Medium) |
| **Vision LLM: Amazon Bedrock (Claude etc.)** | ca-central-1 reaches recent Claude models **mainly via cross-Region inference**. AWS says data at rest stays in Canada but **inference may run in other (incl. US) Regions**. In-Region availability varies by model. | Generic | — | **Treat CRIS as non-resident.** Use only models with in-Region support in ca-central-1, or not at all (Medium) |

Confidence: **High** for the Textract endpoint table, the AnalyzeID US scope, Google processor regions and the Azure
ID coverage table (read today). **Medium/Low** for Azure Canada region model availability and for LLM model lists.
These change monthly, so re-verify before contracting.

---

## 10. Serverless packaging notes

| Component | Approx. installed footprint | Where to run |
|---|---|---|
| pikepdf, pypdf, pdfplumber, pdfminer.six, pypdfium2, pyHanko, python-magic | ~30–50 MB total (estimate) | **Lambda zip / layer** (or any function runtime) in ca-central-1 |
| Pydantic, pandera (+pandas), rapidfuzz, jellyfish, nameparser | pandas ~60 MB; rest small | Lambda layer |
| zxing-cpp, FastMRZ (+onnxruntime, OpenCV headless) | ~100–150 MB (estimate) | Lambda container image, or the OCR container |
| RapidOCR + onnxruntime + models | ~80–120 MB (estimate) | Container (Lambda container image, ECS Fargate, Azure Container Apps, Cloud Run in Montréal) |
| Tesseract binary + eng + OCR-B traineddata | ~40–60 MB | Same container |
| Docling / docTR / CAT-Net (torch CPU) | 1–3 GB | Long-lived container; cold start of several seconds. Avoid per-request Lambda. |
| libpostal | ~2 GB data | Sidecar service only, if adopted |

Footprints are estimates from wheel sizes. Measure them in topic 03.

---

## 11. Recommended stack

### Core (phase 1, all permissive, CPU, in-region)

| Layer | Pick |
|---|---|
| Intake hygiene | python-magic (type sniff), pikepdf (open/repair, pdfid-style keyword triage), size and page limits |
| PDF text and forensics | **pdfplumber/pdfminer.six** (text + char fonts), **pikepdf** (xref revisions, Info vs XMP, producer), **pypdf** (pure-Python fallback), **pypdfium2** (render), **pyHanko** (signatures) |
| OCR | **RapidOCR (PP-OCRv5 ONNX)**; **Tesseract** fallback (MRZ, simple scans) |
| IDs | **FastMRZ** (+ own ICAO check digits); **zxing-cpp** PDF417 + **own AAMVA parser**; OpenCV quality gates |
| Classification | Rules/keywords first; then SigLIP2 or text-embedding + scikit-learn logistic regression |
| Schemas and arithmetic | **Pydantic v2** (per-doc models, no SIN field), **pandera** (running balance, payslip math, YTD continuity) |
| Signals | Plain-Python rule functions emitting evidence-linked signals (port of `js/risk.js`) |
| Cross-doc matching | **RapidFuzz** + **jellyfish** + **nameparser**; regex-based Canadian postal and address normalisation |

### Optional (phase 2+)

- **Docling** for image-only bank statements and tables (container).
- **PaddleOCR full pipeline** (PP-StructureV3) if RapidOCR's coverage is insufficient.
- **Vision-LLM fallback extractor** on an in-region endpoint (Vertex Montréal, or Azure OpenAI Regional Standard
  in Canada), behind Pydantic validation. Log prompts and outputs to the audit trail without images.
- **Azure Document Intelligence Read/Layout** in Canada Central as managed OCR, after confirming the region.
- **CAT-Net** tamper heat-map as a *reviewer visual*, after evaluation on document photos.
- **Splink + imagehash** cross-application linkage, **only after** a consent and purpose review.
- **libpostal** sidecar, if address matching quality is a measured problem.
- **DiT or LiLT** fine-tunes (MIT) once there is a synthetic training set.

### Do not use

| Tool | Reason |
|---|---|
| PyMuPDF / pymupdf4llm | AGPL-3.0; a hosted service must release its source or buy an Artifex licence. pypdfium2 + pdfplumber + pikepdf cover our needs. |
| LayoutLMv2 / LayoutLMv3 weights | CC BY-NC-SA 4.0 (non-commercial) |
| TruFor | Licence prohibits profit-oriented use |
| MVSS-Net | No licence (all rights reserved) |
| DocTamper dataset/weights | Non-commercial, research institutions only |
| InsightFace models; face matching generally | Non-commercial weights; biometric collection is outside the fixed document set and raises PIPEDA sensitivity |
| Surya / Marker in production (unless licensed) | Weights free only under US$5M funding/revenue. The threshold is low for a funded startup, so a licence is needed later. Also GPU-heavy. |
| MinerU (in the served path) | Custom licence with a public-attribution duty and automatic termination; earlier versions AGPL |
| `mrz` (Arg0s1080) | GPL-3.0; unmaintained since 2020 |
| peepdf | GPL-3.0; stale, Python 2 lineage |
| pyzbar | Unmaintained; unreliable PDF417 |
| usaddress | US-only address model |
| EasyOCR | No release since 2024-09; slower and weaker on documents than PP-OCRv5 |
| durable_rules, business-rules | Stale; a code-level rule set is more auditable |
| AWS Textract AnalyzeID, Google Document AI ID/bank/paystub processors | No Canadian ID coverage and/or no Canadian region |
| Bedrock cross-Region inference, Azure OpenAI Global deployments | Processing can leave Canada |
| ELA as a scored signal | High false-positive rate on re-compressed photos; misleading to non-experts |

---

## 12. Open questions

1. **Ontario DL PDF417 contents:** full AAMVA or a reduced set? Which AAMVA version? Needs a specimen test.
   Also confirm the cards issued in other provinces.
2. **Azure DI in Canada Central/East:** is `prebuilt-idDocument` v4 available there, and does it extract Ontario DL
   fields? Run a specimen test.
3. **Which issuers digitally sign PDFs?** CRA My Account NOA, major Canadian bank e-statements and payroll providers
   (ADP, Ceridian/Dayforce, Wagepoint). This decides how much pyHanko is worth.
4. **Cross-application linkage:** permitted under the consent wording and PIPEDA purpose limits? Retention
   interaction?
5. **SIN handling:** confirm guidance (Ontario IPC / OPC) and the redaction approach for T4/NOA.
6. **Vision-LLM provider:** which model/region combination guarantees in-Canada processing at contract time?
7. **Benchmark:** a synthetic document set (no real data) to measure OCR CER, field accuracy and per-signal
   false-positive rate before setting points in the risk band.
8. **Surya/Marker licence threshold:** if the team wants their quality later, price the commercial licence.

---

## 13. Sources (accessed 2026-12-13)

GitHub stars, licences and last-push dates come from the GitHub REST API (`gh api repos/<owner>/<repo>`). PyPI
versions and dates come from `https://pypi.org/pypi/<package>/json`. Hugging Face licence tags come from
`https://huggingface.co/api/models/<id>`.

OCR and layout
- PaddleOCR: https://github.com/PaddlePaddle/PaddleOCR · https://pypi.org/project/paddleocr/ · https://huggingface.co/PaddlePaddle/PP-OCRv5_server_det
- RapidOCR: https://github.com/RapidAI/RapidOCR
- docTR: https://github.com/mindee/doctr
- Tesseract: https://github.com/tesseract-ocr/tesseract · pytesseract https://github.com/madmaze/pytesseract
- EasyOCR: https://github.com/JaidedAI/EasyOCR · https://pypi.org/project/easyocr/
- Surya (licence and CPU/GPU notes): https://github.com/datalab-to/surya
- Marker: https://github.com/datalab-to/marker
- Docling: https://github.com/docling-project/docling · https://huggingface.co/docling-project/docling-layout-heron · https://huggingface.co/ibm-granite/granite-docling-258M
- Unstructured: https://github.com/Unstructured-IO/unstructured
- MinerU licence: https://github.com/opendatalab/MinerU/blob/master/LICENSE.md

PDF
- pdfplumber https://github.com/jsvine/pdfplumber · pdfminer.six https://github.com/pdfminer/pdfminer.six
- pypdf https://github.com/py-pdf/pypdf · pikepdf https://github.com/pikepdf/pikepdf · pypdfium2 https://github.com/pypdfium2-team/pypdfium2
- PyMuPDF licence: https://pymupdf.readthedocs.io/en/latest/about.html · https://github.com/pymupdf/PyMuPDF
- pyHanko: https://pypi.org/project/pyhanko/
- Didier Stevens Suite (pdfid): https://github.com/DidierStevens/DidierStevensSuite · peepdf https://github.com/jesparza/peepdf
- pyexiftool: https://github.com/sylikc/pyexiftool

MRZ, barcodes
- FastMRZ: https://github.com/sivakumar-mahalingam/fastmrz · PassportEye https://github.com/konstantint/PassportEye · mrz https://github.com/Arg0s1080/mrz
- zxing-cpp: https://github.com/zxing-cpp/zxing-cpp · pyzbar https://github.com/NaturalHistoryMuseum/pyzbar
- aamva-parser: https://github.com/btmash/py-aamva-parser · https://github.com/joptimus/aamva-parser
- Ontario DL magnetic stripe removal (NY DMV reference): https://www.ejustice.ny.gov/LawEnforcement/docs/dmv/P4_EndofMagneticStripeCanadaDriverLicense.pdf
- AAMVA PDF417 overview (vendor): https://idanalyzer.com/en/blog/reading-pdf417-barcodes-on-north-american-driver-licenses

Image forensics
- TruFor (licence text in `test_docker/LICENSE.txt`): https://github.com/grip-unina/TruFor
- CAT-Net (relicensing note): https://github.com/mjkwon2021/CAT-Net
- MVSS-Net: https://github.com/dong03/MVSS-Net
- IML-ViT: https://github.com/SunnyHaze/IML-ViT · IMDLBenCo https://github.com/scu-zjz/IMDLBenCo
- DocTamper: https://github.com/qcf-568/DocTamper
- InsightFace licence: https://github.com/deepinsight/insightface · DeepFace https://github.com/serengil/deepface
- Recapture research: https://arxiv.org/html/2407.17170v2 · https://www.computeroptics.ru/KO/PDF/KO47-4/470417.pdf · https://signalprocessingsociety.org/index%2Ephp/publications-resources/ieee-open-journal-signal-processing/2026/09/display-recaptured-document-image-detection-under-texture-interference · https://sightengine.com/docs/image-recapture-detection

Classification
- LayoutLMv3: https://huggingface.co/microsoft/layoutlmv3-base · https://huggingface.co/microsoft/layoutlmv3-base/discussions/7
- DiT: https://huggingface.co/microsoft/dit-base-finetuned-rvlcdip · Donut https://huggingface.co/naver-clova-ix/donut-base · LiLT https://huggingface.co/SCUT-DLVCLab/lilt-roberta-en-base · SigLIP2 https://huggingface.co/google/siglip2-base-patch16-224

Validation, matching
- Pydantic https://github.com/pydantic/pydantic · pandera https://github.com/unionai-oss/pandera
- durable_rules https://github.com/jruizgit/rules · business-rules https://github.com/venmo/business-rules
- scikit-learn https://github.com/scikit-learn/scikit-learn · PyOD https://github.com/yzhao062/pyod
- RapidFuzz https://github.com/rapidfuzz/RapidFuzz · jellyfish https://github.com/jamesturk/jellyfish · nameparser https://github.com/derek73/python-nameparser · probablepeople https://github.com/datamade/probablepeople · usaddress https://github.com/datamade/usaddress · libpostal https://github.com/openvenues/libpostal · pypostal https://github.com/openvenues/pypostal · Splink https://github.com/moj-analytical-services/splink · dedupe https://github.com/dedupeio/dedupe

Cloud
- Azure DI ID model: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/id-document
- Azure DI bank statement (US): https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/bank-statement
- Azure DI Canada East Q&A: https://learn.microsoft.com/en-us/answers/questions/5775430/does-document-intelligence-support-in-canada-east
- Azure OpenAI Canada residency Q&A: https://learn.microsoft.com/en-us/answers/questions/5786353/model-availability-in-canada-region-with-strict-da · https://learn.microsoft.com/en-us/answers/questions/5926885/azure-openai-data-residency-in-canada-east-quebec
- AWS Textract endpoints and quotas: https://docs.aws.amazon.com/general/latest/gr/textract.html
- AWS AnalyzeID scope: https://docs.aws.amazon.com/textract/latest/dg/how-it-works-identity.html
- Bedrock Canada CRIS: https://aws.amazon.com/blogs/machine-learning/accelerate-generative-ai-innovation-in-canada-with-amazon-bedrock-cross-region-inference · https://docs.aws.amazon.com/bedrock/latest/userguide/models-region-compatibility.html
- Google Document AI processors: https://docs.cloud.google.com/document-ai/docs/processors-list · regions https://docs.cloud.google.com/document-ai/docs/regions
- Vertex AI data residency: https://cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency
