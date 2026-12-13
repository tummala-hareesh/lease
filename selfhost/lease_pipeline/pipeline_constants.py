"""Stage 0-1 constants shared with the browser: limits, consent purpose per document type, refusal messages.

Mirror of js/pipeline/constants.js (LEASE_PIPELINE); tests/test_stage_admit.py fails if the two differ (ADR-001
guardrail 1-3: one contract, no drift). PURPOSE_BY_TYPE follows js/consent.js DOC_PURPOSE, keyed by contract type.
"""
from __future__ import annotations

MAX_BYTES = 20 * 1024 * 1024   # 20 MB: a phone photo or a long statement fits; a video does not
MAX_PAGES = 30                 # longest expected document: a credit report or a 3-month statement
MAX_PDF_OBJECTS = 10_000       # bomb guard, counted in the raw bytes before any parser runs
MAX_PDF_STREAMS = 5_000
MIN_TEXT_CHARS = 20            # fewer non-space characters in the text layer than this = pdf_scan (needs OCR)

PURPOSE_BY_TYPE: dict[str, str | None] = {
    "passport": "identity", "drivers_licence": "identity", "pr_card": "identity",
    "payslip": "income", "bank_statement": "income", "employment_letter": "income",
    "notice_of_assessment": "income", "t4": "income",
    "credit_report": "credit",
    "previous_lease": "references", "reference_letter": "references",
    "unknown": None,
}

PURPOSE_LABELS = {"identity": "Identity", "credit": "Credit check", "references": "References and rental history",
                  "income": "Income", "employment": "Employment contact", "public": "Public records"}

REFUSALS = {
    "consent_missing": "Not read: record the applicant's consent for \"{purpose}\" first (Setup > Applicant consent). "
                       "Nothing from the file was kept.",
    "consent_none": "Not read: record the applicant's consent first (Setup > Applicant consent). "
                    "Nothing from the file was kept.",
    "empty": "This file is empty.",
    "too_large": "This file is larger than 20 MB. Ask for a smaller copy, or for the original PDF.",
    "heic": "This is an iPhone HEIC photo, which LEASE cannot read. Save it as JPEG (or export it as a PDF) and "
            "add it again.",
    "unsupported_type": "LEASE reads PDF, JPEG and PNG files only. Save the document as a PDF or a JPEG photo and "
                        "add it again.",
    "encrypted": "This PDF is password-protected. Ask the applicant for a copy without a password.",
    "pdf_too_complex": "This PDF is too complex to read safely. Ask for the original PDF from the issuer, or a "
                       "photo of the document.",
    "pdf_unreadable": "This PDF could not be read; it may be damaged. Ask for the original PDF again.",
    "too_many_pages": "This PDF has more than 30 pages. Ask for only the pages that are needed.",
}


def as_json() -> dict:
    """The same object as LEASE_PIPELINE in js/pipeline/constants.js."""
    return {
        "limits": {"maxBytes": MAX_BYTES, "maxPages": MAX_PAGES, "maxPdfObjects": MAX_PDF_OBJECTS,
                   "maxPdfStreams": MAX_PDF_STREAMS, "minTextChars": MIN_TEXT_CHARS},
        "purposeByType": PURPOSE_BY_TYPE,
        "purposeLabels": PURPOSE_LABELS,
        "refusals": REFUSALS,
    }
