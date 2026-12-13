/* ======================= PIPELINE CONSTANTS (stages 0-1) ======================= */
// Limits, consent purpose per contract document type (same semantics as js/consent.js DOC_PURPOSE) and the refusal
// messages admit gives. Mirror of selfhost/lease_pipeline/pipeline_constants.py: the object literal below must stay
// strict JSON, because selfhost/tests/test_stage_admit.py parses it and compares it with the Python values.
const LEASE_PIPELINE = {
  "limits": {
    "maxBytes": 20971520,
    "maxPages": 30,
    "maxPdfObjects": 10000,
    "maxPdfStreams": 5000,
    "minTextChars": 20
  },
  "purposeByType": {
    "passport": "identity",
    "drivers_licence": "identity",
    "pr_card": "identity",
    "payslip": "income",
    "bank_statement": "income",
    "employment_letter": "income",
    "notice_of_assessment": "income",
    "t4": "income",
    "credit_report": "credit",
    "previous_lease": "references",
    "reference_letter": "references",
    "unknown": null
  },
  "purposeLabels": {
    "identity": "Identity",
    "credit": "Credit check",
    "references": "References and rental history",
    "income": "Income",
    "employment": "Employment contact",
    "public": "Public records"
  },
  "refusals": {
    "consent_missing": "Not read: record the applicant's consent for \"{purpose}\" first (Setup > Applicant consent). Nothing from the file was kept.",
    "consent_none": "Not read: record the applicant's consent first (Setup > Applicant consent). Nothing from the file was kept.",
    "empty": "This file is empty.",
    "too_large": "This file is larger than 20 MB. Ask for a smaller copy, or for the original PDF.",
    "heic": "This is an iPhone HEIC photo, which LEASE cannot read. Save it as JPEG (or export it as a PDF) and add it again.",
    "unsupported_type": "LEASE reads PDF, JPEG and PNG files only. Save the document as a PDF or a JPEG photo and add it again.",
    "encrypted": "This PDF is password-protected. Ask the applicant for a copy without a password.",
    "pdf_too_complex": "This PDF is too complex to read safely. Ask for the original PDF from the issuer, or a photo of the document.",
    "pdf_unreadable": "This PDF could not be read; it may be damaged. Ask for the original PDF again.",
    "too_many_pages": "This PDF has more than 30 pages. Ask for only the pages that are needed."
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = LEASE_PIPELINE;
