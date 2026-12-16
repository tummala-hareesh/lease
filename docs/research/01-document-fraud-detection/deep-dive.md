# 01 — How to detect fraud in tenant-application documents (deep dive)

Research date: 2026-12-13. All URLs accessed 2026-12-13 unless noted. Not legal advice. No real applicant data used.

Scope: Canadian passport, Ontario/Canadian driver's licence (DL), bank statements, payslips (pay stubs), employment
letters, Equifax/TransUnion Canada credit reports, CRA Notice of Assessment (NOA) and T4.

Confidence key: **H** = confirmed by a primary or official source; **M** = consistent secondary or vendor sources;
**L** = single or unofficial source, or my inference. Items marked **UNVERIFIED** must not ship as rules until checked.

---

## 1. Key findings

1. **The fraud has moved from crude edits to templates and generators. Visual inspection no longer catches it.**
   Inscribe's 2026 report: about 1 in 16 documents (≈6%) flagged as fraudulent in 2025. Financial-detail edits appear
   in 91.2% of flagged documents. Template-based manipulation rose from 1 in 14 (2024) to 1 in 5 (2025) of flagged
   documents. AI-generated documents were still under 5% of fraud in 2025, but monthly volume rose about fivefold
   May→Dec 2025. Bank statements and payslips are the top AI-generated targets. (M, vendor data)
   Resistant AI's 2026 report covers 170M+ documents: 9.08% high-risk; 160+ template-farm sites selling 350,000+
   templates at about $28 each; serial fraud up 7x. (M, vendor data)
2. **Layering beats any single detector.** Resistant AI reports that combining layers catches 40% more fraud than any
   one method, and that most declines come from several signals together. Metadata alone is "not a reliable
   standalone indicator". (M) This supports LEASE's evidence-and-points design (`js/risk.js`) over a single verdict.
3. **The highest-precision signals are deterministic content checks.** These are MRZ check digits, arithmetic
   (gross − deductions = net, running balances, YTD), statutory-rate checks (CPP/EI 2026), cross-document
   consistency (net pay ↔ bank deposit, employer ↔ employer, DOB ↔ DL number), and institution/transit-number
   validity. They are cheap, explainable and reproducible, and they work on photos as well as PDFs.
4. **File forensics is valuable but noisy.** Producer/creator strings, incremental saves and modify-after-create all
   have legitimate causes: signing, print-to-PDF, bank portals that use Acrobat libraries, form filling. Treat them as
   "warning", never "high", unless they combine with a content anomaly. This matches the existing
   `doc-authenticity.js` tiering. (H, per PDF Association and vendor docs)
5. **Pixel forensics (ELA, copy-move, ML localization) is mostly a "Phase 3" capability.** Academic detectors trained
   on synthetic tamper datasets (DocTamper, etc.) generalize poorly to real human-made forgeries. ELA has well-known
   false positives. Do not show raw ELA heatmaps to landlords. (M)
6. **Format hopping hides evidence.** Resistant AI: 1 in 4 image/scan submissions show signs of format hopping
   (print → photo/scan, screenshot) to strip digital traces. High-risk documents are more than 5x as likely to have
   stripped metadata. Policy lever for LEASE: **ask for the original PDF** download for bank statements, credit reports
   and NOAs, and signal "image only where a PDF normally exists" as a low-weight, *unassessable* state rather than a
   red flag. (M)
7. **External verification is the only way to authenticate. Everything else is a plausibility check.** In Canada:
   - Credit: bureau pull with consent, or live login.
   - Bank: consent-based aggregation (Flinks/Plaid-style screen-scraping today). The Consumer-Driven Banking Act
     received royal assent in March 2026, but read access is not yet live as of Dec 2026.
   - Income/NOA: the CRA income-verification tool for lenders is still at consultation/pilot stage. Its status for
     landlords is unknown.
   - Employer: call a number found independently, not the one on the letter.
   - ID: Interac Verification Service / IDV vendors.
   (M/H, see §7)
8. **Privacy constrains what LEASE should collect and keep.** The OPC says landlords "likely do not need to take a copy"
   of sensitive documents like a DL or pay stubs. Viewing them is enough for many purposes. Landlords cannot require
   a SIN. The OPC's August 2025 biometrics guidance requires necessity/proportionality and a non-biometric
   alternative. Face-matching selfie↔ID should be **out of scope** for v1. Redact SIN on T4/NOA at ingestion. (H)
9. **Ontario DL number.** Confirmed: it starts with the first letter of the surname; digits 9–10 = last two digits of
   the birth year; last two digits = day of birth (AGCO). Format is 1 letter + 14 digits (A####-#####-#####).
   **UNVERIFIED:** that the other digits encode surname and given names phonetically, and that the month field adds
   50 for females. Do not encode sex. Ontario now issues M/F/X. (H for confirmed parts; L for the rest)
10. **The rate tables need a 2027 row before January.** CRA 2027: CPP 5.75% (down from 5.95%), YMPE $76,700; EI 1.64%,
    MIE $70,800. `js/extract.js` `PAYROLL` stops at 2026 and falls back to 2026 for later years. (H)

---

## 2. Taxonomy of document fraud (tenant context)

Based on Resistant AI's eight-type taxonomy (https://resistant.ai/blog/types-of-document-fraud), extended for rental.

| # | Type | What it looks like in a rental application | Typical docs | Best detection layer |
|---|------|------------------------------------------|--------------|----------------------|
| T1 | **Template / generated fake (template farm)** | Pay stub from an online "paystub generator". Bank statement bought as an editable template ($10–$30). | Payslip, bank stmt, employment letter, NOA, credit report | Content math + statutory rates; template fingerprint vs known-genuine issuer layouts; cross-applicant reuse |
| T2 | **AI/LLM-generated document** | ChatGPT/ImageGen/Nano-Banana rendered payslip or statement image. LLM-written employment letter. | Payslip, bank stmt, letter, ID photo | C2PA/SynthID provenance (when not stripped); math/rate errors; nonexistent employer; generator artifacts (repeating text fragments) |
| T3 | **Tampering of a genuine document** | Real bank statement with balance/deposits edited in Acrobat/Sejda/Canva. Real credit report with the score changed. | Bank stmt, credit report, payslip, NOA | PDF structure (incremental saves, fonts, overlays); running-balance math; text-layer vs rendering mismatch |
| T4 | **Pre-digital modification / format hopping** | Edit → print → photograph or scan. A screenshot instead of the PDF. | Any | Recapture detection (moiré); "image where PDF is normal" policy signal; content math still works |
| T5 | **Identity mismatch / borrowed docs** | Real documents of a relative or friend with a stronger profile. A co-signer's pay stubs presented as the applicant's. | Payslip, bank stmt, credit report | Name/DOB/address consistency across docs; net-pay ↔ deposit link; live bureau pull |
| T6 | **Stolen identity** | Genuine ID and credit of a victim, applied for by someone else (rooming-house and organized-fraud cases). | ID, credit | Contact/phone/email consistency; credit file alerts; in-person ID viewing; IDV with liveness (vendor) |
| T7 | **Synthetic identity** | Real + fabricated data. Thin credit file built over months. | ID, credit | Bureau synthetic-ID scores; thin-file pattern; mismatch between ID data and bureau header |
| T8 | **Recycled / serial documents** | Same pay-stub template or same bank statement submitted for multiple applicants or listings. | Any | Exact hash + perceptual hash + layout fingerprint across submissions (privacy-gated, see §8) |
| T9 | **Counterfeit physical ID / deepfake ID photo** | Fake Ontario DL (Mississauga case: two DLs, same name, different DOBs). AI-generated portrait on a template. | DL, passport | MRZ/DL-number logic; template/security-feature checks (vendor); **cannot be authenticated from a copy** |
| T10 | **Fake verifier / collusion** | Employment letter with a phone number answered by an accomplice "HR". | Letter, payslip | Independent lookup of employer phone/domain; business registry; domain age |

Prevalence evidence for Ontario: a Toronto property manager (Menkes) flagged 90 of 175 applications in 6 months
(falsified pay stubs, invalid IDs) (https://payprop.com/blog/fraudulent-rental-applications). A London ON manager
reports doctored pay stubs and, recently, bank statements (https://amp.cbc.ca/lite/story/1.7283647). Toronto
managers describe fake T4s, IDs and job letters with phone numbers answered by people posing as HR
(https://storeys.com/rental-applications-toronto-fraudulent/). The Globe and Mail reports organized groups using fake
tenant applications (https://www.theglobeandmail.com/investing/personal-finance/household-finances/article-tenant-fraud-real-estate/).
(M — mostly 2022–2024 news; I found no 2025–26 Canadian quantitative study.)

Wider Canadian context:
- Equifax Canada: synthetic identity roughly doubled as a share of fraudulent credit applications 2022→2024
  (https://assets.equifax.com/marketing/canada/assets/reports_white_papers/eq-fraudtrends-report-2025-h1-en.pdf).
- TransUnion Canada (Oct 2025 survey): synthetic identity was 26% of fraud losses
  (https://newsroom.transunion.ca/canadian-business-leaders-say-fraud-cost-their-businesses-72-of-equivalent-revenues-synthetic-identity-fraud-losses-surge--transunion-study/).
- Equifax: about 71% of mortgage fraud involves false information such as statements, pay stubs and NOAs
  (https://www.equifax.ca/business/blog/all-news/-/story/key-fraud-concerns-mortgage-lenders-are-facing-today-1/).
- CMHC-linked reporting calls the NOA "easily falsified" (https://ca.finance.yahoo.com/news/exclusive-canada-housing-agency-pushes-110253377.html). (M)

ID-verification industry (Entrust/Onfido):
- 2026 report: digital forgeries were 35% of ID-document fraud in 2025, up from a 29% average for 2022–24. Deepfakes
  are linked to 1 in 5 biometric fraud attempts. Injection attacks rose 40%.
- 2027 report (Nov 2026): document fraud rate fell to 2.5%, but physical counterfeits still dominate (≈61%).
  Deepfakes rose 165%, injection attacks 224%.
- Sources: https://www.entrust.com/company/newsroom/deepfakes-social-engineering-and-injection-attacks-on-the-rise,
  https://www.entrust.com/company/newsroom/2027-identity-fraud-report,
  https://helpnetsecurity.com/2026/11/18/entrust-document-verification-fraud-report (M)

---

## 3. Detection techniques by layer

### 3.1 File / container forensics (PDF)

| Technique | What it finds | Notes / FP risk | Conf. |
|---|---|---|---|
| Producer / Creator / XMP CreatorTool | Editing tool (Acrobat, Sejda, iLovePDF, Canva, Word) vs issuer server engine (e.g. iText, PDFlib, bank-specific) | FP: some issuers generate with Acrobat libraries or Word (small employers, letters). Employment letters *are normally* Word → never flag "word processor" on letters. Learn a per-issuer baseline. | H |
| Incremental updates (count `%%EOF`, `startxref`, xref streams) | Content appended after creation | FP: digital signatures and LTV add 2–3 updates; form filling; "Linearized" files. Note that object streams/xref streams hide naive counts. Shadow attacks use *well-formed* updates (NDSS 2021: https://www.ndss-symposium.org/wp-content/uploads/ndss2021_1B-4_24117_paper.pdf). | H |
| Revision diffing | Recover the previous revision and show *which text changed* | High value as evidence when updates exist: "balance changed from $1,203 to $8,203". PDF Association talk (https://pdfa.org/wp-content/uploads/2025/10/1-3-11_00-CherieEkholm-In_Defence_of_Incremental_Saves.pdf). Ocrolus can often "recover the original" (https://docs.ocrolus.com/docs/detect). | H |
| CreationDate vs ModDate vs statement date | Created months after the statement period; modified long after creation; future dates; timezone oddities | FP: re-downloads regenerate dates. Statement PDFs downloaded today legitimately carry today's date. | M |
| Font inventory | Subset fonts per span; a digit run in a different font, or a non-subset font, inside an issuer-generated table | Strong when localized to a key field (amount, score, name). Existing `score_font` check is an example. FP: issuers mix fonts in headers. | M |
| Text layer vs rendered image | Text drawn as an image patch over a table; invisible text; white rectangles covering old text | Overlay rectangles and rasterized patches are a classic tamper pattern (Ocrolus "rasterized text overlays, inserted image layers"). | M |
| Object-structure fingerprint | Object ordering, compression filters, ID array, PDF version per issuer | Needs a corpus of known-genuine issuer files. Phase 2+. | M |
| Metadata stripped | No Info/XMP at all | Resistant AI: high-risk docs are >5x as likely to be stripped. Alone it is weak (some portals strip). | M |
| C2PA Content Credentials / SynthID | Image produced by OpenAI/Google generators | OpenAI images carry C2PA + SynthID (https://help.openai.com/en/articles/8912793-c2pa-in-images). **Absence proves nothing.** Presence on a "bank statement" is near-conclusive that it is not an issuer original. | H (presence) |

### 3.2 Image forensics (photos, scans, screenshots)

| Technique | Use | Precision / caveats | Conf. |
|---|---|---|---|
| EXIF / camera model / software tag | Photoshop/Snapseed in EXIF; screenshot dimensions; no EXIF | Messaging apps strip EXIF. Low weight. | M |
| Error Level Analysis (ELA) | Re-save JPEG and show compression differences | Many FPs on homogeneous areas and re-saved images (https://sourceforge.net/p/gimp-forensics/wiki/Error%20Level%20Analysis/). **Do not ship as a signal.** Internal triage at most. | M |
| JPEG ghosts / double-compression / noise-residual inconsistency | Pasted region from a different source | Better than ELA but still noisy on phone photos. Research grade. | M |
| Copy-move detection | Duplicated digits/logos/stamps (cloned deposit rows) | Useful for "cloned transactions" in statements. Moderate FP on repetitive tables. | M |
| ML tamper localization (TruFor, CVPR 2023; DocTamper models) | Heatmap of likely edits | DocTamper models trained on synthetic copy-move generalize poorly to real human forgeries (arXiv 2602.17322 notes this). Treat as research. | M |
| Recapture / screen-replay detection (moiré, chroma, boundary analysis) | Photo of a screen or of a printout | Kunina et al. 2023: 95.4% precision / 90.5% recall on DLC-2021. A 2026 IEEE OJSP paper reports AUC 0.91 under texture interference and notes that multimodal LLMs miss these artifacts (https://signalprocessingsociety.org/publications-resources/ieee-open-journal-signal-processing/2026/09/display-recaptured-document-image-detection-under-texture-interference). Many legit applicants photograph screens, so the action is "ask for the PDF", not "suspect". | M |
| Generator artifact detection (AI-generated) | Repeating text fragments, impossible glyphs, inconsistent table rules | Vendors claim this (Inscribe, Resistant AI). No open, validated detector suited to documents. Buy, don't build. | L |
| Portrait checks on ID (deepfake/face-swap) | Synthetic face on an ID template | Needs specialist vendor and liveness. Raises biometrics issues (§8). **Out of scope v1.** | M |

### 3.3 Content / semantic checks (highest precision per unit effort)

**Payslip (Ontario, 2026 tax year; H, CRA):**
- Gross − Σ deductions = net (±$1). YTD ≥ current. YTD ≈ periods-elapsed × gross. Rate × hours ≈ regular earnings.
  (Already in `paystubDerive`.)
- CPP 2026: 5.95% of (gross − $3,500/periods), until YMPE $74,600. CPP2: 4% on earnings between $74,600 and the YAMPE
  $85,000 (max $416). 2027: CPP **5.75%**, YMPE **$76,700**, basic exemption $3,500.
  Source: https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/canada-pension-plan-cpp/cpp-contribution-rates-maximums-exemptions.html
- EI 2026: 1.63% to MIE $68,900 (max $1,123.07). 2027: 1.64% to $70,800 (max $1,161.12).
  Source: https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/employment-insurance-ei/ei-premium-rates-maximums.html
- Federal lowest bracket 14% for 2026 (14.5% blended for 2025). Brackets: $58,523 / $117,045 / $181,440 / $258,482.
  Source: https://www.canada.ca/en/revenue-agency/services/tax/individuals/tax-rates-brackets/current-year.html.
  A full T4127 tax calculation is possible but noisy (TD1 claims, benefits, RRSP). Keep the current "2–45% of gross"
  band. Upgrade to "±X% of T4127 estimate with claim code 1" only as a low-weight warning.
- CPP/EI stop once YTD exceeds the maximums. CPP/EI present at all ages (CPP stops at 70, or at 65+ with election).
  A stub with **no CPP** for an employee under 65 is a strong signal unless the employee is exempt.
- Pay date falls on a business day; period length matches frequency (biweekly = 14 days). Pay-date weekday is
  constant across stubs. Pay-period dates are contiguous across consecutive stubs.
- Vacation pay ≥ 4% if itemized (Ontario ESA). Ontario Health Premium is withheld within income tax (not a separate
  line on most stubs). Low weight.
- Template generators often leave rounding patterns (all deductions to whole dollars) and identical stub numbers
  across periods. These are medium signals.

**Bank statement:**
- Running balance: opening + credits − debits = closing, and each row's balance = previous ± amount. This is
  high-precision; Ocrolus/Inscribe lead with it.
- Statement period end dates follow the bank's cycle. Transaction dates are within the period. No payroll deposits on
  bank holidays (direct deposit settles on business days).
- Institution number (3 digits) matches the bank name. Transit (5 digits) exists for that institution in the Payments
  Canada list (https://www.payments.ca/sites/default/files/Institution_numbers_and_clearing_arrangements.pdf). Common
  institution numbers: 001 BMO, 002 Scotiabank, 003 RBC, 004 TD, 006 National Bank, 010 CIBC. Note the two written
  forms: cheque format TTTTT-III, and EFT format 0IIITTTTT.
- Payroll deposits: regular cadence, an amount ≈ net pay on the stubs, and a descriptor that names the employer or
  payroll provider (e.g. "PAY", "PAYROLL", employer name). Cross-check with the payslip.
- Duplicate/cloned transactions (same amount, description and time pattern repeated). Round-number deposits
  immediately before the statement end ("balance pumping": real money parked briefly) are not tampering, but they are
  worth showing.
- Account holder name and address match the application.

**Employment letter:**
- The employer exists. Check the Ontario Business Registry / Corporations Canada (federal) search.
- The phone number on the letter matches an independently found number (website, Google Business).
- The email domain matches the company website. Free-mail domains (gmail) on a corporate letter. Domain age (a
  WHOIS registration date under 90 days is suspicious).
- Salary ↔ payslip pace (existing `salary_gap`). Start date ↔ YTD on stubs. Title/salary plausibility (low weight).
- LLM-written letters are fluent and generic. Fluency is **not** a signal: genuine HR letters are templated too.

**NOA / T4:**
- NOA: the tax year is the most recent assessed year. The NOA date falls after the typical filing window (Feb–Dec of
  the following year). Line 15000 total income ≥ line 23600 net income ≥ line 26000 taxable income. Refund/balance
  arithmetic. Name/address match.
- The NOA layout changes by year. A template for the wrong year is a useful fingerprint (needs genuine samples).
- T4: box 14 employment income; box 16 CPP ≤ annual max and ≈ 5.95% × (min(box 26, YMPE) − 3,500). Box 16A CPP2.
  Box 18 EI ≈ 1.63% × box 24 (2026). Box 22 tax plausible. Employer name matches the stubs and the letter.
- Box 14 vs payslip YTD at year end (cross-doc).
- **SIN:** do not collect. Redact on ingestion (OPC: landlords cannot require a SIN).

**Credit report (Equifax/TransUnion consumer disclosure):**
- Score in range 300–900. Bureau name present. Report date ≤ 30 days old. Name/DOB/address match. Expected sections
  present (existing `few_keywords`).
- Inquiries list should include a recent landlord/consumer inquiry if the applicant says they just pulled it (a soft
  inquiry may not show).
- Score near "score" label matches the declared score (existing `score_differs`).
- The definitive control is **source verification**: the landlord pulls the report through a member/screening
  provider, or the applicant logs in live. The existing `isSourceVerified` flow is right.

**Passport (ICAO 9303 TD3; H):**
- Two lines of 44 characters. Line 1: `P<CAN` + SURNAME<<GIVEN<NAMES padded with `<`.
- Line 2:
  - document number (9) + check digit
  - nationality `CAN`
  - DOB YYMMDD + check digit
  - sex
  - expiry YYMMDD + check digit
  - optional/personal number (14) + check digit
  - final **composite** check digit over doc no.+check, DOB+check, expiry+check, optional+check
- Weights 7-3-1, `<`=0, A=10…Z=35 (ICAO 9303 Part 3/4: https://www.icao.int/publications/documents/9303_p4_cons_en.pdf).
- Current `parseMrz` checks three digits but **not the optional-data or composite digits**. Adding them roughly doubles
  coverage of a crafted MRZ: fraudsters who recompute only the obvious digits get caught. (H)
- Cross-check MRZ ↔ visual zone (VIZ): name, DOB, expiry, document number must match. A mismatch is a very strong
  tamper sign (edits to the VIZ rarely get mirrored into a valid MRZ).
- Canadian passport number pattern: 2 letters + 6 digits (Microsoft Purview pattern definition,
  https://learn.microsoft.com/en-ca/purview/sit-defn-canada-passport-number) — **M, not an official spec**.
- Validity: adult 5 or 10 years; child under 16, 5 years. Expiry − issue must equal 5 or 10 years (to the day or the
  day before; issue date in VIZ only). (M, https://www.canada.ca/passport)
- Name truncation in the MRZ is legitimate for long names (FP risk for exact match). Use the MRZ as the canonical name
  (IRCC: https://www.canada.ca/en/immigration-refugees-citizenship/corporate/publications-manuals/operational-bulletins-manuals/identity-management/naming-procedures/read-travel-documents.html).

**Ontario driver's licence:**
- Number pattern A####-#####-##### (1 letter + 14 digits) (Tungsten/Kofax field spec, M:
  https://docshield.tungstenautomation.com/MobileIDCapture/en_US/2026.2-011svb9lqb/help/Field%20List/mobileidcapture_fieldtables/c_idtypedlontario.html).
- **Confirmed (AGCO, H):**
  - The first letter = first letter of the surname.
  - The 9th and 10th digits = last two digits of the birth year.
  - The last two digits = day of birth.
  - Source: https://www.agco.ca/en/alcohol/information-sheet-checking-id
- So the layout reads A####-####Y-YMMDD, where MM = month. **UNVERIFIED:** month +50 for females (an unofficial forum
  claim only). Digits 1–4 / 5–8 are a phonetic surname / given-name code. Do not implement either.
- FP risk:
  - Name changes (marriage). The sources found do not say whether the number is reissued, so it may legitimately
    keep the old surname initial.
  - OCR errors (0/O, 1/I).
  - Out-of-province licences use different formats.
- Signal design:
  - DOB YY/DD mismatch → strong (points 4).
  - Surname-initial mismatch → medium (2), with "name change?" in the evidence.
  - Would have caught the Mississauga "two DLs, same name, different DOBs" case if either DOB disagreed with the
    number.
- Physical features: laser-engraved secondary photo/signature/data, UV Ontario logo and Trillium, fine-line
  background, micro/rainbow print, 2D barcode, holographic overlay (AGCO; trucknews). These **cannot be verified from a
  flat copy**. They are for in-person viewing only.
- 2D barcode (PDF417, AAMVA-style): if the back of the card is uploaded and the barcode decodes, barcode fields must
  equal the front. This is high precision when available. **UNVERIFIED** that Ontario's barcode follows the AAMVA
  element IDs. Test on a genuine sample first. Note the privacy cost: it asks for more data (back of card).
- Other provinces: BC/Alberta/Quebec have their own number schemes. Quebec's encodes name and DOB (SAAQ).
  Validate province-specific rules only where confirmed. Default to "format check only".

### 3.4 Template matching against known issuer layouts

- Build per-issuer fingerprints from **genuine** samples (bank: RBC/TD/BMO/Scotia/CIBC/National/Desjardins/Tangerine/
  Simplii/EQ). Collect layout anchors, fonts, PDF producer, page size, logo hash, table column positions.
- A submitted "TD statement" whose producer, fonts and layout match no known TD variant is a **warning**, not a fraud
  verdict, because banks change templates. It needs continuous maintenance.
- Payroll providers (ADP, Ceridian Dayforce, Payworks, Wagepoint, QuickBooks, Rise) fingerprints for stubs.
  Known template-farm outputs (paystub generators) can be fingerprinted from their public samples. This is a strong
  signal when matched.
- Data-acquisition constraint: never use real applicant data for the library without explicit consent. Use staff's own
  documents with consent, or issuer public samples.

### 3.5 Behavioural / metadata signals (from the upload session)

- Time from link-open to upload. Many documents uploaded within seconds of each other with identical PDF producer and
  creation timestamps (generated in one batch). Same creation timestamp on "bank statement" and "pay stub" from
  different issuers: **strong** signal (they were made in the same tool session).
- Device/browser fingerprint shared across unrelated applicants. Same phone/email/employer phone across
  applicants/listings (collusion rings, Globe and Mail). Privacy-gated; see §8.
- Document identical (SHA-256) or near-identical (perceptual hash, layout+values) to another applicant's document.
  Resistant AI: serial fraud = 23% of its high-risk documents.
- Caution: behavioural signals carry higher human-rights risk (proxies for disability, age, newcomers using shared
  devices). Keep weights low and explanations clear.

### 3.6 External verification (authentication, not plausibility)

| Doc | Route in Canada (Dec 2026) | Status | Conf. |
|---|---|---|---|
| Credit report | Landlord/broker pulls via bureau member or screening provider with consent. Or a live applicant login checklist (existing `LIVE_STEPS`). | Available | H |
| Bank statement / income | Consent-based aggregation (Flinks, Plaid, Inverite-type) pulls transactions directly from the bank. Consumer-Driven Banking Act got royal assent Mar 2026. Draft regulations June 2026. Phase-1 read access not yet live. | Available via screen-scraping aggregators; regulated open banking pending | M (https://www.osler.com/en/insights/reports/2026-osler-legal-outlook/open-banking-in-canada-the-framework-is-in-place-the-work-begins-now/, https://gazette.gc.ca/rp-pr/p1/2026/2026-06-27/html/reg3-eng.html) |
| Identity | Interac Verification Service (bank-held data; BMO, CIBC, Desjardins, RBC, Scotiabank, TD and others). Or IDV vendors (document + liveness). | Available; relying-party eligibility for landlords unknown | M (https://www.interac.ca/en/verification/business/interac-verification-service/) |
| NOA / T4 | CRA income-verification tool consulted with mortgage industry (Budget 2024). Pilot discussed. Not confirmed operational, and not for landlords. Today: applicant shows CRA My Account live, or downloads NOA PDF from My Account. | Not available to landlords | M (https://www.canada.ca/en/revenue-agency/corporate/about-canada-revenue-agency-cra/transparency-proactive-disclosure-canada-revenue-agency/mortgage-industry-consultation-potential-income-verification-tool.html) |
| Employer | Phone HR at an independently sourced number. Business registry lookup. Payroll-data APIs (US "Work Number"-style coverage in Canada is limited) **UNVERIFIED** | Manual | M |
| Passport/DL | No public issuer validity API for private landlords. Physical features need in-person viewing. NFC chip read of the ePassport (passive authentication against Canada's CSCA) is possible on phones and is high-assurance. | Possible via IDV SDK; Phase 3 | M |

---

## 4. How vendors present signals (pattern to copy)

- **Ocrolus Detect** (https://docs.ocrolus.com/docs/detect):
  - 0–100 Authenticity Score plus a High/Medium/Low status.
  - Reason codes with confidence and a plain-language description.
  - Flags with severity, score impact and source.
  - Visual overlays of anomalous regions.
  - Explicit caveats: "final fraud decision rests with you". Name changes, image conversion and bank font choices can
    trigger flags. Scans and PDF→image conversions trip screenshot signals.
- **Resistant AI** (https://resistant.ai/blog/document-fraud-report-2026):
  - Four categories: High risk / Warning / Normal / Trusted.
  - Screenshots, print-to-PDF and single manipulation signals "require policy context". Metadata is not a standalone
    indicator.
- **Inscribe** (https://www.inscribe.ai/reports/2026-document-fraud-report): signals grouped as document-level (math,
  metadata), forensic (generation artifacts, fonts), cross-document/network, and contextual (phone, email, business
  web presence).
- **Implication for LEASE:** keep the current shape: signal id, points, title, evidence string, source link, docIds,
  band low/medium/high, and the fixed disclaimer. Add:
  - a **confidence/assessability** field per signal (e.g. "image only: file checks not possible")
  - a **"what to do next"** line (e.g. "ask for the PDF downloaded from online banking", "call the employer at a
    number you find yourself")
  - region highlights only where localization is deterministic (e.g. the row where the running balance breaks)
- Avoid any 0–100 "authenticity" score. It reads as a verdict and conflicts with the product rule.

---

## 5. Signal catalogue

Precision = how often a firing signal reflects real fraud or tampering, given correct extraction (my assessment from
sources and reasoning). Effort: S = days, M = 1–3 weeks, L = >1 month or vendor. "Exists" = already in
`js/risk.js`/`js/extract.js`/`js/doc-authenticity.js`.

| ID | Docs | Technique | Precision | Effort | Data needed | False-positive notes |
|---|---|---|---|---|---|---|
| **S01 mrz_check_digits** | Passport, PR card, TD1 IDs | ICAO 7-3-1 check digits on doc no., DOB, expiry (exists). **Add the optional-data and composite digits.** | High | S | MRZ text (OCR) | OCR misreads (O/0, <) dominate. Show "may be a misread photo". Ask for a clearer photo before raising points. |
| **S02 mrz_viz_mismatch** | Passport | MRZ fields vs printed name/DOB/expiry/number | High | S | MRZ + VIZ OCR | MRZ name truncation and transliteration (accents) are legit. Compare normalized forms. |
| **S03 passport_validity_span** | Passport | Expiry − issue ∈ {5y, 10y} (−1 day) | Med | S | VIZ issue + expiry | Emergency/temporary passports and special cases differ. Low points. |
| **S04 passport_number_pattern** | Passport | `^[A-Z]{2}\d{6}$` | Med | S | Doc number | Pattern from a non-official source (M). Older formats may exist. Warn only. |
| **S05 on_dl_dob_encoding** | Ontario DL | DL digits 9–10 = birth YY; last 2 = birth DD (AGCO) | High | S | DL number + DOB | OCR errors. Only apply when the issuer is detected as Ontario. |
| **S06 on_dl_surname_initial** | Ontario DL | First letter = surname initial | Med | S | DL number + surname | Name change after marriage may leave the old initial (unverified). Hyphenated/compound surnames. |
| **S07 dl_barcode_vs_front** | DL (back) | Decode PDF417, compare with front fields | High | M | Back-of-card image | Requires extra data (privacy). Ontario AAMVA conformity **unverified**. |
| **S08 id_expired** | ID | Expiry < today (exists) | High (as fact) | S | Expiry | Not fraud. Policy-only. Keep low points. |
| **S09 payslip_math** | Payslip | Gross − deductions = net. YTD ≥ current (exists) | High | S | Extracted amounts | Extraction errors (missed line items, employer-paid benefits shown in column). Show the line items used. |
| **S10 payslip_statutory_rates** | Payslip | CPP/CPP2/EI vs CRA rates and maxima by pay-date year (exists for 2024–26). **Add 2027.** | Med–High | S | Gross, freq, YTD, deductions | Exempt employees (CPP 70+ / elected, some EI exemptions). Mid-year start. Prior employer YTD. Quebec QPP/QPIP. |
| **S11 payslip_no_cpp** | Payslip | CPP absent while employee <65 and YTD < max | Med–High | S | Same + DOB from ID | Contractors paid via payslip-like invoices. Status-Indian exemptions (on-reserve income). Treat as "verify". |
| **S12 payslip_period_logic** | Payslip | Period length vs frequency. Pay date business day. Consecutive stubs contiguous. Stub numbers increment. | Med | S | Dates across stubs | Holiday shifts. Off-cycle bonus runs. |
| **S13 payslip_ytd_pace** | Payslip | YTD ≈ periods × gross (exists) | Med | S | YTD, gross, date | Mid-year start, raises, unpaid leave. Keep warning-level. |
| **S14 payslip_template_fingerprint** | Payslip | Match known generator templates / payroll-provider layouts | High when matched to a generator; Med when "unknown layout" | M–L | Genuine and generator sample library | Small employers use Excel/Word stubs legitimately. Unknown ≠ fake. |
| **S15 bank_running_balance** | Bank stmt | Row-level and opening/closing balance arithmetic | High | M | Table extraction of transactions | Table-extraction errors. Pending/hold lines. Multi-account statements. Show the exact row that breaks. |
| **S16 bank_institution_transit** | Bank stmt | Institution no. ↔ bank name; transit exists (Payments Canada list) | High | S–M | Institution/transit numbers; Payments Canada list | Credit unions via centrals (e.g. 809, 815, 828) share institution numbers. List changes weekly. |
| **S17 bank_holiday_deposit** | Bank stmt | Payroll/EFT credits posted on weekends/bank holidays | Med | S | Transaction dates, holiday calendar | Some banks post on weekends (online transfers, e-Transfers are 24/7). Limit to payroll-descriptor credits. |
| **S18 bank_cloned_rows** | Bank stmt | Duplicate transactions/rows, copy-move of row images | Med | M | Transactions; image for copy-move | Recurring bills are legitimately identical. Require identical date+amount+description pattern anomalies. |
| **S19 net_pay_to_deposit** | Payslip × bank | Net pay appears as deposit within ±3% and ±3 days (exists) | Med–High | S | Both docs | Split deposits to multiple accounts. Pay into a different account. Statement period doesn't cover the pay date. |
| **S20 employer_consistency** | Letter × payslip × T4 × bank descriptor | Employer name match (exists for letter↔stub). **Extend to T4 and deposit descriptor.** | Med | S | Names | Operating vs legal names. Payroll providers' descriptors (ADP, Ceridian) instead of the employer name. |
| **S21 salary_gap** | Letter × payslip | Annual salary vs stub pace >20% (exists) | Med | S | Salary, stubs | Hourly/variable pay, recent raise. |
| **S22 name_dob_consistency** | All | Name/DOB/address across docs vs application (exists for name) | Med–High | S | Extracted identities | Nicknames, middle names, married names, transliteration. Partial match = low points. |
| **S23 employer_existence** | Letter, payslip | Registry lookup (OBR / Corporations Canada), website, independent phone. Free-mail domain. Domain age. | Med | M | Employer name, phone, email domain; registry/WHOIS APIs | Sole proprietors and small businesses have no website. Newly registered legit employers. Output as "could not confirm", not "fake". |
| **S24 noa_t4_arithmetic** | NOA, T4 | Line ordering (15000 ≥ 23600 ≥ 26000). T4 boxes 16/18 vs 14/24/26 and maxima. | Med–High | S | Extracted lines/boxes | Multiple employers (per-T4 maxima still apply). Self-employment on NOA. |
| **S25 noa_year_template** | NOA | Layout and wording match the stated tax year | Med | M | Genuine NOA samples by year | CRA redesigns. My Account printouts vs mailed copies look different. |
| **S26 credit_report_checks** | Credit | Bureau name, score range, age, section keywords, score ↔ declared (exists) | Med | S | Text layer | Consumer-portal formats vary and change. |
| **S27 pdf_editor_producer** | All PDFs | Producer/Creator = known editor (exists) | Low–Med alone; High combined with S28 or a content break | S | PDF metadata | Bank/employer may generate with Acrobat. Letters are legitimately Word. Signing tools. |
| **S28 pdf_incremental_updates** | All PDFs | Appended revisions; mod-after-create (exists) | Low–Med alone | S | Raw bytes | Signatures/LTV, forms, linearization, re-saves by email clients. |
| **S29 pdf_revision_diff** | All PDFs | Extract the earlier revision and diff text/amounts | High (when it shows changed key fields) | M | Raw bytes, PDF parser | Legit form fill. Show the diff, let the human judge. |
| **S30 pdf_font_anomaly** | Bank, credit, payslip | Key field rendered in a different font/size or as an image overlay; white-box overlays | Med–High | M | Font/glyph info per span; drawing ops | Issuer headers mix fonts. Restrict to table cells/amount fields. |
| **S31 pdf_date_logic** | All PDFs | CreationDate before statement period end; future dates; Mod ≫ Create | Low–Med | S | Metadata + content dates | Re-downloads regenerate dates. Timezone. |
| **S32 metadata_stripped** | All PDFs | No Info/XMP | Low | S | Metadata | Many portals strip. Context only. |
| **S33 ai_provenance_present** | Images/PDF images | C2PA manifest or SynthID detection says AI-generated | High (presence) | S (C2PA) / M (SynthID via vendor) | File bytes; C2PA library | Absence means nothing. A legit document photographed with an AI-enhancing phone camera may carry C2PA with "AI edit" assertions. Read the assertions carefully. |
| **S34 image_where_pdf_expected** | Bank, credit, NOA | Upload is a screenshot/photo though the issuer offers PDF | Low (policy) | S | File type | Many honest applicants send screenshots. Use as "file checks not possible — request PDF", 0–1 points. |
| **S35 recapture_detected** | Any image | Moiré/screen-replay classifier | Med | M–L | Image; model | Phone photos of genuine screens are common. Action is "request the original". |
| **S36 pixel_tamper_localization** | Any image | ML localization (TruFor-type) / copy-move | Low–Med | L | Model + GPU | Poor generalization to real forgeries. Research only; do not score. |
| **S37 same_session_generation** | Multi-doc | Different issuers' PDFs share producer + creation timestamp (within minutes) or identical XMP DocumentID | High | S | PDF metadata across docs | Applicant "printed to PDF" all docs at once from a browser. Require *issuer-generated* type (bank/payroll) and the same non-browser producer. |
| **S38 cross_applicant_reuse** | Any | SHA-256 / perceptual / layout+value hash seen in another application | High (exact), Med (near) | M | Hash index across customers | Shared household documents (co-applicants, guarantors) are legit. Privacy/purpose limits on cross-customer matching (§8). |
| **S39 contact_reuse** | Application metadata | Same phone/email/employer phone across unrelated applicants | Med | M | Contact data index | Property managers' or agents' numbers. Shared family phones. Human-rights sensitivity. |
| **S40 source_verified** | Credit, bank, ID | Positive signal: verified at source (bureau pull, aggregator, live login, Interac) | Authoritative | S–L | Integration | Not fraud-proof (account takeover), but best available. Should cap or offset document-level points. |

---

## 6. High-precision vs noisy: summary

- **High precision, low effort (ship first):** S01–S02, S05, S09, S15, S16, S19, S22, S24, S37, S33 (presence only),
  S29 when a diff shows a changed amount.
- **Medium (show as "verify", low points):** S03, S04, S06, S10–S13, S17, S18, S20, S21, S23, S25, S26, S30.
- **Noisy (context only, 0–2 points, never "high" alone):** S27, S28, S31, S32, S34, S35, S36, S39.
- **Rule:** a "high" band should require either one high-precision content signal or two independent medium signals
  from different layers (file + content). This matches the Resistant AI finding that most declines come from combined
  signals, and limits harm from file-metadata false positives.

---

## 7. Limits: what cannot be detected from a copy

- Physical security features (laser engraving, UV, holograms, tactile elements, polycarbonate) cannot be verified from
  photos or PDFs. A perfect counterfeit DL photographed well passes all content checks. Only in-person viewing with
  UV/tilt, an ePassport chip read, or issuer/bank-based verification (Interac) reduces this.
- Borrowed genuine documents (T5) pass forensics. Only identity linkage (name/DOB/deposits/live pull) catches them.
- A tampered document that was printed and re-photographed loses all file evidence. Only content logic remains.
- A well-made template with correct math and rates is indistinguishable from genuine without issuer fingerprints or
  source verification.
- Stolen identity with genuine documents: document checks pass. You need contact and behaviour checks and identity
  verification against the person (liveness — biometric, see below).
- No check proves authenticity. That is why the fixed disclaimer stays: "Automated signals for review. Not a
  determination of authenticity."

## 8. Legal and privacy constraints (Ontario/Canada; not legal advice)

- **PIPEDA / OPC landlord guidance** (https://www.priv.gc.ca/en/privacy-topics/landlords-and-tenants/privacy-in-the-landlord-and-tenant-relationship/):
  - Landlords may ask for a DL, passport, employer, income, tax information and pay stubs for a reasonable purpose.
  - They "likely do not need to take a copy of those sensitive documents".
  - They cannot require a SIN.
  - LEASE uploads therefore need a clear necessity rationale (the fraud-signal purpose), consent per purpose, short
    retention, and the option to view without storing images (e.g. keep extracted fields + signal evidence +
    SHA-256, delete images after N days).
  - An OPC finding required a property manager to mark SIN/DL/banking requests as optional
    (https://priv.gc.ca/en/opc-actions-and-decisions/investigations/investigations-into-businesses/2009/pipeda-2009-017).
  - **Open question:** whether the required document set can include a DL *image* at all, or should allow "viewed in
    person" as an alternative.
- **Biometrics** — OPC Guidance for processing biometrics – for businesses (Aug 2025)
  (https://www.priv.gc.ca/en/privacy-topics/health-genetic-and-other-body-information/biometrics/gd_bio_org-final/):
  - necessity, effectiveness, minimal intrusiveness and proportionality
  - prefer 1:1 verification over identification
  - offer non-biometric alternatives unless biometrics are integral to the service
  - delete on consent withdrawal
  - Selfie-to-ID face matching and liveness should be optional, vendor-run, never mandatory, and is out of scope for v1.
- **SIN:** redact automatically on T4/NOA (OCR the box/field, blur before storage). Never use SIN for matching.
- **Cross-customer matching (S38/S39):** using one landlord's applicant data to flag another's applicant is a new
  purpose. It needs explicit consent wording, hash-only storage, and probably a PIA. Must check against PIPEDA
  purpose limitation. **Open question.**
- **Human rights (OHRC):**
  - Signals must not proxy protected grounds. Examples:
    - "no payroll deposits" penalizes social-assistance recipients
    - "newly registered employer" penalizes newcomers
    - "no credit file" penalizes newcomers and students
  - Keep these as context with zero or low points. Never auto-reject.
  - Apply the same document set and rules to every applicant (existing rule).
- **FINTRAC:** rental/leasing and property-management activities are outside PCMLTFA reporting obligations for real
  estate brokers. FINTRAC typologies are still useful for ideas but impose no duty (M, older FINTRAC material; recheck
  2025 amendments).
- **Criminal law:** falsifying an NOA or other documents is an offence (FSRA guidance:
  https://www.fsrao.ca/industry/mortgage-brokering/regulatory-framework/guidance-mortgage-brokering/final-guidance-detecting-and-preventing-mortgage-fraud).
  LEASE should not accuse. It presents evidence.

## 9. Recommended architecture for LEASE Intake (signal pipeline)

1. **Ingest:**
   - SHA-256, file type, size.
   - For PDFs: parse with PyMuPDF/pikepdf (metadata, revisions, fonts, drawing ops).
   - For images: EXIF + C2PA check (c2pa-python).
   - Redact SIN.
2. **Classify + extract** (existing JS logic ported to Python/Pydantic; vision-LLM fallback for extraction only, never
   for the verdict — a 2026 paper notes MLLMs miss recapture artifacts).
3. **Deterministic content checks:** S01–S26 (versioned rule tables: `rates/2026.json`, `rates/2027.json`; Payments
   Canada list refreshed weekly).
4. **File forensics:** S27–S32, S37, S29 diffs.
5. **Cross-document:** S19–S22, S37.
6. **Optional vendor layer (Phase 2+):** Resistant AI / Inscribe / Ocrolus-type document forensics API with Canadian
   data residency (verify residency per vendor); aggregator for bank data; IDV for ID with NFC/liveness as an *option*.
7. **Present:** existing signal schema, plus assessability and next-step fields. Band rule as in §6. Audit log entry per
   signal with rule version (`RISK_VERSION`).

## 10. Open questions

1. Ontario DL: authoritative MTO spec for digits 1–8 and month/sex encoding; whether the number changes on a surname
   change; whether the PDF417 barcode follows AAMVA element IDs. (Ask ServiceOntario/MTO, or test on consented
   genuine cards.)
2. Can a landlord/brokerage be an Interac Verification Service relying party? Pricing and eligibility.
3. CRA income-verification tool: will it extend beyond mortgage lenders, and when?
4. Consumer-driven banking Phase 1 go-live date and whether rental screening is an accredited use case.
5. PIPEDA position on cross-customer duplicate detection (S38/S39) for a SaaS processor. Is LEASE a processor
   (agent of each landlord) or a controller of the hash index?
6. Vendor data residency in Canada for document-forensics APIs (Resistant AI, Inscribe, Ocrolus). Unverified.
7. Genuine-sample library: how to lawfully assemble issuer templates (bank statements, NOAs by year, payroll
   providers) without real applicant data.
8. Base rates for Ontario rental applications. Only anecdotal (Menkes 90/175). LEASE's own signal statistics could
   become a differentiator (aggregate, anonymized).

## 11. Gaps and changes to existing code found during research (for follow-up issues; not edited here)

- `js/extract.js` `PAYROLL` has no 2027 row. Add CPP 5.75% / YMPE 76,700 / exemption 3,500; EI 1.64% / MIE 70,800
  (CRA pages above). CPP2 (4% between YMPE and YAMPE) is not modelled. That can cause CPP FPs for earners above YMPE.
- `parseMrz` (TD3) omits the optional-data and composite check digits. TD1 omits the composite (line 2, final position).
- No MRZ ↔ VIZ comparison. No Ontario DL number ↔ DOB check.
- `doc-authenticity.js` flags `design_tool` (Word/LibreOffice). That is right for credit reports, but must not be
  reused for employment letters.
- The incremental-update count uses `%%EOF` occurrences. Signed PDFs will trip it. Consider detecting `/ByteRange`
  signatures and reporting "signed document — revisions expected".

## Sources (all accessed 2026-12-13)

- Inscribe 2026 Document Fraud Report — https://www.inscribe.ai/reports/2026-document-fraud-report
- Inscribe 2025 Document Fraud Report — https://www.inscribe.ai/reports/2025-document-fraud-report
- Resistant AI Global Document Fraud Report 2026 — https://resistant.ai/blog/document-fraud-report-2026
- Resistant AI, eight types of document fraud — https://resistant.ai/blog/types-of-document-fraud
- Resistant AI serial fraud — https://resistant.ai/whitepaper/serialfraud
- Ocrolus Detect docs — https://docs.ocrolus.com/docs/detect
- Entrust 2026/2027 Identity Fraud Reports — https://www.entrust.com/company/newsroom/deepfakes-social-engineering-and-injection-attacks-on-the-rise ; https://www.entrust.com/company/newsroom/2027-identity-fraud-report ; https://helpnetsecurity.com/2026/11/18/entrust-document-verification-fraud-report
- ICAO Doc 9303 Part 4 (TD3) — https://www.icao.int/publications/documents/9303_p4_cons_en.pdf
- IRCC, how to read travel documents — https://www.canada.ca/en/immigration-refugees-citizenship/corporate/publications-manuals/operational-bulletins-manuals/identity-management/naming-procedures/read-travel-documents.html
- Microsoft Purview, Canada passport number pattern — https://learn.microsoft.com/en-ca/purview/sit-defn-canada-passport-number
- AGCO, checking ID — https://www.agco.ca/en/alcohol/information-sheet-checking-id ; https://www.agco.ca/en/alcohol/tips-checking-id
- Tungsten MobileID Ontario DL fields — https://docshield.tungstenautomation.com/MobileIDCapture/en_US/2026.2-011svb9lqb/help/Field%20List/mobileidcapture_fieldtables/c_idtypedlontario.html
- Ontario, change information on a DL — https://ontario.ca/page/change-information-drivers-licence
- Trucknews, Ontario secure DL — https://www.trucknews.com/regulations/ontario-s-new-secure-driver-s-licence-to-combat-identify-theft/1000072909
- AAMVA DL/ID card design standard — https://www.aamva.org/getmedia/99ac7057-0f4d-4461-b0a2-3a5532e1b35c/AAMVA-2020-DLID-Card-Design-Standard.pdf
- CRA CPP rates — https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/canada-pension-plan-cpp/cpp-contribution-rates-maximums-exemptions.html
- CRA EI rates — https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/employment-insurance-ei/ei-premium-rates-maximums.html
- CRA 2026 tax brackets — https://www.canada.ca/en/revenue-agency/services/tax/individuals/tax-rates-brackets/current-year.html
- CRA T4127 122nd ed. — https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/payroll-deductions-t4127-payroll-deductions-formulas/t4127-jan-122nd-edition-effective-january-1-2026/t4127-jan-payroll-deductions-formulas-computer-programs.html
- Payments Canada institution numbers — https://www.payments.ca/sites/default/files/Institution_numbers_and_clearing_arrangements.pdf
- CRA income verification consultation — https://www.canada.ca/en/revenue-agency/corporate/about-canada-revenue-agency-cra/transparency-proactive-disclosure-canada-revenue-agency/mortgage-industry-consultation-potential-income-verification-tool.html
- FSRA mortgage fraud guidance — https://www.fsrao.ca/industry/mortgage-brokering/regulatory-framework/guidance-mortgage-brokering/final-guidance-detecting-and-preventing-mortgage-fraud
- Osler, open banking 2026 — https://www.osler.com/en/insights/reports/2026-osler-legal-outlook/open-banking-in-canada-the-framework-is-in-place-the-work-begins-now/
- Canada Gazette I, Consumer-Driven Banking Regulations (2026-06-27) — https://gazette.gc.ca/rp-pr/p1/2026/2026-06-27/html/reg3-eng.html
- Interac Verification Service — https://www.interac.ca/en/verification/business/interac-verification-service/
- OPC landlord/tenant privacy — https://www.priv.gc.ca/en/privacy-topics/landlords-and-tenants/privacy-in-the-landlord-and-tenant-relationship/
- OPC PIPEDA-2009-017 — https://priv.gc.ca/en/opc-actions-and-decisions/investigations/investigations-into-businesses/2009/pipeda-2009-017
- OPC biometrics guidance for businesses (Aug 2025) — https://www.priv.gc.ca/en/privacy-topics/health-genetic-and-other-body-information/biometrics/gd_bio_org-final/
- NIST SP 800-63A-4 (July 2025) — https://csrc.nist.gov/pubs/sp/800/63/A/4/final
- NDSS 2021 Shadow Attacks — https://www.ndss-symposium.org/wp-content/uploads/ndss2021_1B-4_24117_paper.pdf
- PDF Association, In Defence of Incremental Saves (2025) — https://pdfa.org/wp-content/uploads/2025/10/1-3-11_00-CherieEkholm-In_Defence_of_Incremental_Saves.pdf
- DocTamper (CVPR 2023) slides — https://cvpr.thecvf.com/media/cvpr-2023/Slides/21237.pdf
- Document forgery generalization (arXiv 2602.17322) — https://www.arxiv.org/pdf/2602.17322 (abstract via search snippet; full text not retrieved)
- Recapture detection (IEEE OJSP 2026) — https://signalprocessingsociety.org/publications-resources/ieee-open-journal-signal-processing/2026/09/display-recaptured-document-image-detection-under-texture-interference
- ID card PAD systematic review — https://arxiv.org/html/2511.06056v1
- ELA pitfalls (GIMP forensics wiki) — https://sourceforge.net/p/gimp-forensics/wiki/Error%20Level%20Analysis/
- OpenAI C2PA/SynthID — https://help.openai.com/en/articles/8912793-c2pa-in-images ; https://openai.com/index/advancing-content-provenance
- Equifax Canada fraud trends H1 2025 — https://assets.equifax.com/marketing/canada/assets/reports_white_papers/eq-fraudtrends-report-2025-h1-en.pdf
- TransUnion Canada fraud study — https://newsroom.transunion.ca/canadian-business-leaders-say-fraud-cost-their-businesses-72-of-equivalent-revenues-synthetic-identity-fraud-losses-surge--transunion-study/
- Rental fraud news — https://payprop.com/blog/fraudulent-rental-applications ; https://amp.cbc.ca/lite/story/1.7283647 ; https://storeys.com/rental-applications-toronto-fraudulent/ ; https://www.theglobeandmail.com/investing/personal-finance/household-finances/article-tenant-fraud-real-estate/
- FINTRAC real estate scope (older material) — https://fintrac-canafe.canada.ca/guidance-directives/1-eng ; https://www.mnp.ca/en/insights/directory/anti-money-laundering-laws-and-the-real-estate-industry
- TruFor (Guillaro et al., CVPR 2023) — cited from prior knowledge; not retrieved in this session (L).
