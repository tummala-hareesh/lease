# 01 — Document fraud detection: summary

Research date 2026-12-13. Full findings, sources and the 40-signal catalogue are in `deep-dive.md`. Not legal advice.

## Key findings
- **Fraud has industrialized.**
  - Inscribe: about 1 in 16 documents fraudulent in 2025. Template fraud rose from 1 in 14 to 1 in 5 of flagged documents. AI-generated fraud is still under 5% but grew about 5x in late 2025.
  - Resistant AI: 160+ template-farm sites selling 350k+ templates at about $28 each. Serial (reused) fraud up 7x.
  - Bank statements and payslips are the top targets. (Vendor data, medium confidence.)
- **Visual inspection no longer works. Layering does.** Combining layers catches about 40% more fraud than any one method. Metadata alone is not a reliable indicator.
- **The best precision per unit of effort comes from deterministic content checks.** These work on photos too:
  - MRZ check digits, including the composite digit, and MRZ ↔ printed-page comparison
  - payslip arithmetic and 2026 CPP/EI rates
  - bank running balances and institution/transit validity
  - net pay ↔ bank deposit
  - name/DOB/employer consistency across documents
- **File forensics is useful but noisy.** Editor producer strings, incremental saves and modify-after-create all have legitimate causes (signing, printing to PDF, Word letters). Two strong file-level signals:
  - revision diffs that show a changed amount
  - bank and payroll PDFs created in the same tool session
- **Pixel forensics is research-grade.** ELA and ML tamper heatmaps produce false positives and generalize poorly to real forgeries. Recapture (photo-of-screen) detection works but should only trigger "send the original PDF".
- **Ontario DL number:**
  - Confirmed by AGCO: starts with the surname's first letter; digits 9–10 = birth year (YY); last two digits = birth day.
  - Unverified: the female month +50 rule and the name-code digits. Do not implement them.
- **Some things cannot be caught from a copy:** physical security features, borrowed genuine documents, and stolen identities. Only source verification authenticates:
  - credit: bureau pull or live login
  - bank: consent-based aggregator. Regulated open banking is law (March 2026) but not live.
  - identity: Interac Verification Service or IDV vendors
  - employer: call a number you find yourself
  - NOA: the CRA income tool is not available to landlords
- **Privacy:**
  - OPC: landlords "likely do not need to take a copy" of ID and pay stubs, and cannot require a SIN.
  - OPC biometrics guidance (Aug 2025): necessity, proportionality, and a non-biometric alternative.

## Recommendations for LEASE
1. **Phase 1 (days–2 weeks), extend the existing JS rules:**
   - add MRZ composite and optional-data check digits, plus MRZ↔VIZ comparison
   - add Ontario DL ↔ DOB (YY/DD) and the surname initial (low weight)
   - add a 2027 payroll row (CPP 5.75%, YMPE $76,700; EI 1.64%, MIE $70,800) and CPP2
   - bank running-balance and institution/transit checks
   - T4/NOA arithmetic
   - the same-session-generation signal across PDFs
   - recognize signed PDFs so their revisions do not raise flags
2. **Keep the evidence-not-verdict format.** Add an "assessability" field ("image only: file checks not possible") and a "next step" line to each signal. No 0–100 authenticity score. The "high" band should need one high-precision content signal, or two medium signals from different layers.
3. **Policy over pixels:**
   - Ask for the original PDF download for bank statements, credit reports and NOAs. Treat screenshots as "unassessable", not suspicious.
   - Promote source verification (bureau pull, aggregator, live login) as the top positive signal. It offsets document-level points.
4. **Privacy by design:**
   - Auto-redact SIN.
   - Store extracted fields, signal evidence and hashes. Delete images on schedule.
   - No face matching in v1.
   - Cross-applicant reuse detection only with explicit consent wording and a PIA.
5. **Phase 2+:**
   - a genuine-issuer template library (banks, payroll providers, NOA by year)
   - PDF revision diffing
   - C2PA provenance checks
   - an optional vendor forensics/IDV layer, only after confirming Canadian data residency
6. **Fairness:** zero or low points for signals that proxy protected grounds ("no payroll deposits", "new employer", "thin credit file"). Never auto-reject. Same rules for every applicant.

## Open questions
- Official MTO spec for the Ontario DL number (month/sex encoding, effect of a name change, barcode format).
- Interac Verification Service and aggregator eligibility for landlords and brokerages. CRA tool scope.
- PIPEDA position on cross-customer duplicate detection by a SaaS processor.
- Vendor Canadian data residency (Resistant AI, Inscribe, Ocrolus).
- How to build a genuine-sample library lawfully without real applicant data.
