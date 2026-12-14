"""Deterministic reportlab output with field positions recorded as contract `Field`s.

reportlab runs with invariant=1 (fixed document ID derived from content) and a date formatter pinned to the
document's own creation time, so the same input always gives the same bytes. Coordinates passed in are top-left
origin in PDF points; bboxes in the recorded Fields use the same convention (contract BBox).
"""
from __future__ import annotations

import io
from dataclasses import dataclass, field
from datetime import datetime

from reportlab import rl_config
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen.canvas import Canvas

from ..contract import Field

PDF_TEXT = "pdf_text@1"
rl_config.useA85 = 0  # embed JPEG/stream bytes as binary: smaller files, and no slow pure-Python ASCII85


def toronto_offset(dt: datetime) -> str:
    """Fixed-rule Eastern offset (DST from the second Sunday of March to the first Sunday of November)."""
    y = dt.year
    start = max(d for d in range(8, 15) if datetime(y, 3, d).weekday() == 6)
    end = max(d for d in range(1, 8) if datetime(y, 11, d).weekday() == 6)
    dst = datetime(y, 3, start, 2) <= dt < datetime(y, 11, end, 2)
    return "-04:00" if dst else "-05:00"


def iso_local(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S") + toronto_offset(dt)


# TrueType fonts shipped with reportlab (Bitstream Vera, free licence). reportlab embeds them as subsets named
# "AAAAAA+BitstreamVeraSans-Roman" etc., which is what the X-META-02 tamper variant needs (the base-14 fonts used
# everywhere else are not embedded).
TTF = {"Vera": "Vera.ttf", "VeraBd": "VeraBd.ttf"}


def _register(name: str) -> None:
    import os

    import reportlab
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    if name in TTF and name not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(name, os.path.join(os.path.dirname(reportlab.__file__), "fonts", TTF[name])))


@dataclass
class Meta:
    creator: str
    producer: str
    created: datetime  # local Toronto time
    issuer: str
    title: str = ""
    author: str = ""
    font_map: dict[str, str] | None = None  # e.g. {"Helvetica": "Vera"}: typeset with other fonts (variants only)

    def pdf_meta(self, *, revisions: int = 1, signed: bool = False, template: str = "",
                 modified: datetime | None = None) -> dict:
        return {"issuer": self.issuer, "template": template, "creator": self.creator, "producer": self.producer,
                "creationDate": iso_local(self.created), "modDate": iso_local(modified or self.created),
                "revisions": revisions, "signed": signed}


@dataclass
class Pdf:
    doc_id: str
    meta: Meta
    pagesize: tuple[float, float] = letter
    fields: list[Field] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.buf = io.BytesIO()
        c = Canvas(self.buf, pagesize=self.pagesize, invariant=1, pageCompression=1)
        m = self.meta
        off = toronto_offset(m.created).replace(":", "'") + "'"
        c.setDateFormatter(lambda *_: m.created.strftime("D:%Y%m%d%H%M%S") + off)
        c.setCreator(m.creator)
        c.setProducer(m.producer)
        c.setTitle(m.title or self.doc_id)
        c.setAuthor(m.author or m.issuer)
        c.setSubject("Synthetic test document (LEASE fixtures)")
        self.c = c
        self.page = 1
        self.W, self.H = self.pagesize

    # ---- drawing

    def text(self, x: float, top: float, s: str, *, font: str = "Helvetica", size: float = 10,
             align: str = "left", name: str | None = None, value=None, invisible: bool = False,
             extractor: str = PDF_TEXT, width: float | None = None) -> float:
        """Draw `s` with its top edge at `top`; record a Field when `name` is given. Returns the text width."""
        if self.meta.font_map and font in self.meta.font_map:
            font = self.meta.font_map[font]
            _register(font)
        w = stringWidth(s, font, size)
        if align == "right":
            x -= w
        elif align == "center":
            x -= w / 2
        base = self.H - top - size * 0.8
        if invisible:
            t = self.c.beginText(x, base)
            t.setTextRenderMode(3)
            t.setFont(font, size)
            if width:  # stretch so the invisible text covers the image region it describes
                t.setHorizScale(100 * width / max(w, 1))
                w = width
            t.textOut(s)
            self.c.drawText(t)
        else:
            self.c.setFont(font, size)
            self.c.drawString(x, base, s)
        if name:
            self.field(name, s if value is None else value, (x, top, x + w, top + size), extractor=extractor)
        return w

    def field(self, name: str, value, bbox: tuple[float, float, float, float] | None = None,
              extractor: str = PDF_TEXT) -> None:
        bb = tuple(round(v, 1) for v in bbox) if bbox else None
        self.fields.append(Field(doc_id=self.doc_id, name=name, value=value, page=self.page, bbox=bb,
                                 extractor=extractor, confidence=1.0))

    def rule(self, x0: float, top: float, x1: float, width: float = 0.6, grey: float = 0.55) -> None:
        self.c.setStrokeGray(grey)
        self.c.setLineWidth(width)
        self.c.line(x0, self.H - top, x1, self.H - top)
        self.c.setStrokeGray(0)

    def box(self, x: float, top: float, w: float, h: float, fill=(0.93, 0.95, 0.97)) -> None:
        self.c.setFillColorRGB(*fill)
        self.c.rect(x, self.H - top - h, w, h, stroke=0, fill=1)
        self.c.setFillGray(0)

    def color(self, r: float, g: float, b: float) -> None:
        self.c.setFillColorRGB(r, g, b)

    def black(self) -> None:
        self.c.setFillGray(0)

    def new_page(self) -> None:
        self.c.showPage()
        self.page += 1

    def finish(self) -> bytes:
        self.c.showPage()
        self.c.save()
        return self.buf.getvalue()


def money(x: float) -> str:
    return f"{x:,.2f}"
