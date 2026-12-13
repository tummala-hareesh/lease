"""B4 synthetic fixture generator (ADR-007 7a/7b). Dev-only: needs the `dev` dependency group (reportlab, Pillow,
pypdf, pyHanko). Deterministic: fixed seeds, fixed PDF dates/IDs, so `make fixtures` reproduces identical bytes.

Everything produced is fictional: people, employers, banks, payroll providers, numbers. ID documents use obviously
synthetic styling with a "SPECIMEN – SYNTHETIC TEST DOCUMENT" watermark and never imitate real government artwork.

    python -m lease_pipeline.fixtures_gen            # write ../fixtures   (make fixtures)
    python -m lease_pipeline.fixtures_gen --check    # exit 1 if committed fixtures are stale (make fixtures-check)
"""
