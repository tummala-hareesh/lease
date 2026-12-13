# 04 — Cross-document fraud detection pipeline: summary

Accessed 2026-12-13. Not legal advice. Full detail, code sketches, the 30-signal catalogue and sources are in `deep-dive.md`.

## Key findings
- **Vendors layer three things:** per-document forensics, per-document maths, and checks across the applicant's documents. A human reviews every flag. Examples: Ocrolus address verification across documents, Inscribe's "applicant-level context" and template/reuse matching, Plaid and Snappt comparing paystubs with deposits. Well-made fakes often fail only the cross-document checks. **[M, vendor claims]**
- **Patterns documented by regulators and GSEs** (Fannie Mae, Freddie Mac, FSRA, OSFI):
  - the same paystub font and format across borrowers at unrelated employers (template kits);
  - abnormal cheque numbering;
  - income out of line with the job;
  - an employer that cannot be found;
  - documents showing a different employer or income than the application.
  All of these call for verification. None is proof. **[H]**
- **Highest-value checks for LEASE:**
  1. Payslip net pay matched to bank credits: ±$1, ±3 business days, split deposits allowed, and the payer descriptor checked.
  2. YTD gross progression across consecutive stubs.
  3. DOB/name agreement across two government IDs (the Mississauga two-DL case), plus the Ontario DL number's surname initial and YY/DD encoding.
  4. T4 box 14 ≤ NOA line 10100 ≤ line 15000 for the same tax year.
  5. The same editing tool and font subsets on documents from *different* issuers.
- **Do not use LLMs to make signals.** Multimodal LLMs are unreliable at detecting manipulation and are not reproducible. Use them only as a fallback extractor (with provenance) or to draft explanations.
- **Perceptual hashes are weak for templates**, because filled-in content changes the hash. Use a layout fingerprint (box positions, fonts and labels, with values masked) for duplicate detection.

## Recommendation for LEASE
1. **Data model:** `Document`, then `ExtractedField` (page, bbox, extractor, confidence), then a resolved applicant `Entity` with typed `Comparison`s (agreement levels exact, equivalent, compatible, partial, conflict, unknown), then `Signal` (id, rule version, fired/passed/abstained, points, evidence refs, a question to ask the applicant), then `Assessment` (pinned ruleset version, band). Store passed and abstained results too, as proof that the same rules ran for everyone.
2. **Signals come only from deterministic, versioned rules.** Keep the fixed points and bands from `js/risk.js` (<3 / 3–7 / ≥8). Add a per-family cap of 10. Never call it a "fraud score", and never sort applicants by band.
3. **Abstain, don't penalise.** Missing or low-confidence fields give 0 points and a stated reason. A missing document is a completeness item, not a fraud signal.
4. **Name and employer resolver:**
   - names: compare as token sets; handle initials, nicknames, MRZ truncation and transliteration; cap transliteration differences at "partial";
   - employers: strip legal suffixes; when a payroll provider (ADP, Ceridian) appears in a deposit, treat the employer as unknown.
5. **Duplicate detection across applicants:**
   - only within one customer organisation;
   - hashes only, never images;
   - name the purpose in the consent text;
   - hashes expire with the retention schedule;
   - a hit never reveals the other applicant.
   Matching across customers needs legal review and a PIA.
6. **Evaluation:**
   - synthetic consistent "persona packages" plus labelled tamper operators;
   - DocTamper and Find it again for the forensic layer;
   - shadow mode before points count;
   - reviewer labels per signal (explained, confirmed, extraction error);
   - precision floor per rule;
   - **false-positive parity by subgroup** (newcomers, benefit recipients, self-employed, non-Latin and French names).
7. **Fairness:**
   - government-benefit deposits (OW, ODSP, EI, CCB) are ordinary income streams;
   - no penalty for non-T4 income, a thin or new credit file, or a missing NOA;
   - no income-to-rent signal (O. Reg. 290/98, Kearney v. Bramalea);
   - addresses are used only for consistency between the applicant's own documents, never as a risk feature.

## Open questions
- The month encoding in the Ontario DL number is **unverified**. Use year and day only until MTO confirms it.
- TransUnion Canada report layout: are previous addresses and employer dates included?
- Tolerances (±$1, ±3 business days, 20%) need calibration on real Canadian bank exports. No public descriptor conventions were found for the Big Five, Desjardins or the online banks.
- Legal review of within-organisation document fingerprinting, and of how long hashes are kept.
- Should an optional direct-source path (bank or payroll connection) be offered without disadvantaging applicants who decline it?
- Governance: who approves a ruleset release or the demotion of a rule?
