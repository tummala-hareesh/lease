"""Text-layer dump of a fixture PDF: what a PDF text reader sees, shared by node --test and pytest (ADR-007 7a).

    fixtures/**/textlayer/<doc>.json  (sibling of docs/<doc>.pdf; photo variants have none)
      {docId, sha256, extractor, numPages, info: {Producer, Creator, CreationDate, ModDate} (raw PDF strings, as
       pdf.js getMetadata().info gives them), pages: [{page, width, height, text, words: [{text, bbox}]}]}

`text` is pypdf's extract_text() for the page (the same call the Python pipeline makes). `words` come from the
text-show operators with bboxes [x0, top, x1, bottom] in PDF points, top-left origin (contract BBox); widths use the
standard-14 font metrics bundled with reportlab (and the Bitstream Vera TrueType fonts it ships, which the
shared_font_subsets fixture embeds), so they are approximate for other embedded fonts and for horizontally scaled
invisible text (scanned IDs). The JS tests feed `numPages`, `info` and page texts to the browser stages in
place of pdf.js; Python reads the PDF itself. Both therefore classify the same text (B5 parity).
"""
from __future__ import annotations

import hashlib
import io
import math

import pypdf
from reportlab.pdfbase.pdfmetrics import standardFonts, stringWidth

EXTRACTOR = f"pypdf@{pypdf.__version__}"
INFO_KEYS = ("Producer", "Creator", "CreationDate", "ModDate")


def _mul(a, b):
    """3x3 affine product of PDF matrices [a b c d e f]: a then b."""
    return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
            a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
            a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]


# Embedded TrueType faces whose metrics reportlab ships (subset prefix "ABCDEF+" stripped) -> reportlab font file.
BUNDLED_TTF = {"BitstreamVeraSans-Roman": "Vera.ttf", "BitstreamVeraSans-Bold": "VeraBd.ttf"}


def _bundled(font: str) -> str | None:
    face = font.split("+", 1)[-1]
    if face not in BUNDLED_TTF:
        return None
    from reportlab.pdfbase import pdfmetrics
    if face not in pdfmetrics.getRegisteredFontNames():
        import os

        import reportlab
        from reportlab.pdfbase.ttfonts import TTFont
        pdfmetrics.registerFont(TTFont(face, os.path.join(os.path.dirname(reportlab.__file__), "fonts",
                                                          BUNDLED_TTF[face])))
    return face


def _width(s: str, font: str, size: float) -> float:
    font = _bundled(font) or font
    if font in standardFonts or font in BUNDLED_TTF:
        try:
            return stringWidth(s, font, size)
        except Exception:  # pragma: no cover - glyph outside the font's encoding
            pass
    return 0.5 * size * len(s)


def page_words(page) -> list[dict]:
    height = float(page.mediabox.height)
    words: list[dict] = []

    def visit(text, cm, tm, font_dict, font_size):
        if not text or not text.strip():
            return
        # pypdf prefixes a separator space to a run that follows another on the same line (' 2,400.00'); it is not
        # drawn, so it must not shift the words right by a space width (B6: bboxes of right-aligned amounts).
        text = text.lstrip(" ")
        m = _mul(tm, cm)
        size = font_size * math.hypot(m[2], m[3]) if (m[2] or m[3]) else font_size
        font = str(font_dict.get("/BaseFont", "")).lstrip("/") if font_dict else ""
        base_x, base_y = m[4], m[5]
        top = height - base_y - size * 0.8
        pos = 0
        for part in text.split(" "):
            if part.strip():
                x0 = base_x + _width(text[:pos], font, size)
                x1 = x0 + _width(part, font, size)
                words.append({"text": part.strip(),
                              "bbox": [round(x0, 1), round(top, 1), round(x1, 1), round(top + size, 1)]})
            pos += len(part) + 1

    page.extract_text(visitor_text=visit)
    return words


def dump(doc_id: str, data: bytes) -> dict:
    r = pypdf.PdfReader(io.BytesIO(data))
    meta = r.metadata or {}
    info = {k: (str(meta.get("/" + k)) if meta.get("/" + k) is not None else None) for k in INFO_KEYS}
    pages = []
    for i, p in enumerate(r.pages, 1):
        pages.append({"page": i, "width": float(p.mediabox.width), "height": float(p.mediabox.height),
                      "text": p.extract_text(), "words": page_words(p)})
    return {"docId": doc_id, "sha256": hashlib.sha256(data).hexdigest(), "extractor": EXTRACTOR,
            "numPages": len(r.pages), "info": info, "pages": pages}


def textlayer_path(doc_path: str) -> str:
    """docs/<doc>.pdf -> textlayer/<doc>.json (works for ../../personas/<id>/docs/... too)."""
    head, _, name = doc_path.rpartition("docs/")
    return f"{head}textlayer/{name[:-4]}.json"
