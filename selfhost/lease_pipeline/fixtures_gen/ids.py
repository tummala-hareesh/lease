"""Synthetic ID renderers: passport data page and Ontario driver's licence front, plus photo variants.

Each ID is drawn once as an image (plain coloured card, a generic silhouette, labelled fields, a large SPECIMEN
watermark), then placed in a PDF with an invisible text layer over the printed fields (like a scanned and
OCR'd page) and a visible "SPECIMEN – SYNTHETIC TEST DOCUMENT" line. The design is deliberately generic: no
coat of arms, no flags, no provincial symbols, no guilloche, no holograms or other security features.

Photo variants re-use the same image: rotation + perspective on a table background, or blur + downscale, saved as
JPEG. Everything is seeded, and text uses reportlab's bundled Vera font with the BASIC layout engine (no system fonts), so
output does not depend on the machine.
"""
from __future__ import annotations

import io
import random
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from pathlib import Path

import reportlab
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib.utils import ImageReader

from .pdfkit import Meta, Pdf
from .persona import Persona

SPECIMEN = "SPECIMEN – SYNTHETIC TEST DOCUMENT"
MRZ_EXTRACTOR = "mrz@1"
_FONTS: dict[int, ImageFont.FreeTypeFont] = {}


# Bitstream Vera (permissive licence) as shipped inside reportlab, whose version uv.lock pins: covers Latin-1 and
# the en dash, and does not depend on the fonts installed on the machine.
VERA = Path(reportlab.__file__).parent / "fonts" / "Vera.ttf"


def font(size: int) -> ImageFont.FreeTypeFont:
    if size not in _FONTS:
        _FONTS[size] = ImageFont.truetype(str(VERA), size=size, layout_engine=ImageFont.Layout.BASIC)
    return _FONTS[size]


@dataclass
class Placed:
    """Text printed on the card image, in pixels, with the Field it carries (if any)."""
    text: str
    box: tuple[int, int, int, int]
    name: str | None = None
    value: object = None
    extractor: str = "pdf_text@1"


class Card:
    def __init__(self, w: int, h: int, bg: tuple[int, int, int]):
        self.img = Image.new("RGB", (w, h), bg)
        self.d = ImageDraw.Draw(self.img)
        self.placed: list[Placed] = []

    def text(self, x: int, y: int, s: str, size: int, fill=(20, 24, 32), name: str | None = None, value=None,
             extractor: str = "pdf_text@1") -> None:
        f = font(size)
        self.d.text((x, y), s, font=f, fill=fill)
        l, t, r, b = self.d.textbbox((x, y), s, font=f)
        self.placed.append(Placed(s, (l, t, r, b), name, value, extractor))

    def label_value(self, x: int, y: int, label: str, value: str, *, name: str | None = None, field_value=None,
                    size: int = 26) -> None:
        self.text(x, y, label, 15, fill=(70, 80, 95))
        self.text(x, y + 20, value, size, name=name, value=field_value)

    def mono(self, x: int, y: int, s: str, size: int, step: int, name: str | None = None, value=None) -> None:
        """Monospaced line (for the MRZ) with Pillow's proportional font: one glyph per fixed cell."""
        f = font(size)
        for i, ch in enumerate(s):
            cx = x + i * step
            w = self.d.textlength(ch, font=f)
            self.d.text((cx + (step - w) / 2, y), ch, font=f, fill=(10, 10, 10))
        self.placed.append(Placed(s, (x, y, x + step * len(s), y + size), name, value, MRZ_EXTRACTOR))

    def silhouette(self, x: int, y: int, w: int, h: int) -> None:
        self.d.rectangle((x, y, x + w, y + h), fill=(205, 210, 218), outline=(150, 155, 165), width=2)
        cx = x + w // 2
        self.d.ellipse((cx - w // 5, y + h // 6, cx + w // 5, y + h // 6 + int(w * 0.46)), fill=(160, 166, 178))
        self.d.chord((x + 12, y + int(h * 0.64), x + w - 12, y + int(h * 1.34)), 180, 360, fill=(160, 166, 178))

    def watermark(self, word: str = "SPECIMEN") -> None:
        w, h = self.img.size
        layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        f = font(int(h * 0.22))
        tw = ld.textlength(word, font=f)
        ld.text(((w - tw) / 2, h * 0.36), word, font=f, fill=(200, 30, 30, 60))
        layer = layer.rotate(18, resample=Image.BICUBIC, center=(w / 2, h / 2))
        self.img = Image.alpha_composite(self.img.convert("RGBA"), layer).convert("RGB")
        self.d = ImageDraw.Draw(self.img)

    def pattern(self, rng: random.Random, colour: tuple[int, int, int]) -> None:
        """Plain diagonal hatching: generic background texture, not a security pattern."""
        w, h = self.img.size
        step = rng.randint(22, 30)
        for i in range(-h, w, step):
            self.d.line((i, 0, i + h, h), fill=colour, width=1)


def _d(d: date) -> str:
    return d.strftime("%d %b %Y").upper()


def passport_card(p: Persona) -> Card:
    i, pp = p.identity, p.passport
    rng = random.Random(f"{p.id}:passport-card")
    b = pp.template == "passport-b"
    card = Card(1250, 880, (236, 240, 230) if b else (232, 236, 244))
    card.pattern(rng, (222, 228, 214) if b else (218, 224, 236))
    card.d.rectangle((0, 0, 1250, 64), fill=(40, 90, 70) if b else (40, 60, 110))
    card.text(24, 16, SPECIMEN, 26, fill=(255, 255, 255))
    card.text(860, 16, "PASSPORT / PASSEPORT", 26, fill=(255, 255, 255))
    nat = "CANADIAN / CANADIENNE" if pp.nationality == "CAN" else "UTOPIAN (ICAO SPECIMEN STATE)"
    px, fx = (40, 380) if not b else (900, 40)
    card.silhouette(px, 110, 300, 390)
    y = 96
    card.label_value(fx, y, "Type / Type", "P")
    card.label_value(fx + 160, y, "Issuing state / État émetteur", pp.issuing_state, name="issuingState")
    card.label_value(fx + 520, y, "Passport No. / N° de passeport", pp.printed_number or pp.number,
                     name="documentNumber")
    y += 70
    card.label_value(fx, y, "Surname / Nom", i.family_name.upper(), name="surname", field_value=i.family_name)
    y += 70
    given = " ".join(x for x in (i.given_names, i.middle_names) if x)
    card.label_value(fx, y, "Given names / Prénoms", given.upper(), name="givenNames", field_value=given)
    y += 70
    card.label_value(fx, y, "Nationality / Nationalité", nat, name="nationality", field_value=pp.nationality)
    y += 70
    card.label_value(fx, y, "Date of birth / Date de naissance", _d(i.date_of_birth), name="dateOfBirth",
                     field_value=i.date_of_birth.isoformat())
    card.label_value(fx + 360, y, "Sex / Sexe", i.sex, name="sex")
    y += 70
    card.label_value(fx, y, "Date of issue / Date de délivrance", _d(pp.issue_date), name="issueDate",
                     field_value=pp.issue_date.isoformat())
    card.label_value(fx + 360, y, "Date of expiry / Date d'expiration", _d(pp.expiry_date), name="expiryDate",
                     field_value=pp.expiry_date.isoformat())
    y += 70
    card.label_value(fx, y, "Authority / Autorité", "SYNTHETIC TEST AUTHORITY", size=22)
    card.watermark()
    card.d.rectangle((0, 690, 1250, 880), fill=(250, 250, 246))
    l1, l2 = pp.mrz
    card.mono(36, 720, l1, 38, 26, name="mrz", value=f"{l1}\n{l2}")
    card.mono(36, 790, l2, 38, 26)
    return card


def licence_card(p: Persona) -> Card:
    i, lic, a = p.identity, p.drivers_licence, p.address
    assert lic is not None
    dob = lic.date_of_birth or i.date_of_birth
    rng = random.Random(f"{p.id}:dl-card")
    b = lic.template == "dl-b"
    card = Card(1012, 638, (240, 236, 226) if b else (230, 238, 240))
    card.pattern(rng, (228, 222, 210) if b else (214, 226, 230))
    card.d.rectangle((0, 0, 1012, 92), fill=(120, 60, 40) if b else (30, 80, 100))
    card.text(20, 10, SPECIMEN, 22, fill=(255, 255, 255))
    card.text(20, 46, "ONTARIO  DRIVER'S LICENCE / PERMIS DE CONDUIRE", 28, fill=(255, 255, 255))
    ymd = lambda d: d.strftime("%Y/%m/%d")  # noqa: E731
    px, fx = (24, 300) if not b else (760, 24)
    card.silhouette(px, 120, 220, 290)
    family = lic.surname or i.family_name
    given = lic.given_names or " ".join(x for x in (i.given_names, i.middle_names) if x)
    name = f"{family.upper()}, {given.upper()}"
    rows = [
        ("4d DL/NO" if not b else "Licence No. / N° de permis", lic.number, "licenceNumber", lic.number),
        ("1,2 NAME / NOM" if not b else "Name / Nom", name, "name", f"{given} {family}"),
        ("8 ADDRESS / ADRESSE", a.line1.upper(), "address", a.one_line()),
        ("", f"{a.city.upper()}, {a.province} {a.postal_code}", None, None),
        ("3 DOB / DDN" if not b else "Date of birth / Date de naissance", ymd(dob), "dateOfBirth", dob.isoformat()),
    ]
    y = 110
    for label, value, fname, fval in rows:
        if label:
            card.text(fx, y, label, 14, fill=(70, 80, 95))
            y += 18
        card.text(fx, y, value, 26, name=fname, value=fval)
        y += 38
    y += 4
    card.text(fx, y, "4a ISS", 14, fill=(70, 80, 95))
    card.text(fx + 200, y, "4b EXP", 14, fill=(70, 80, 95))
    card.text(fx + 400, y, "15 SEX", 14, fill=(70, 80, 95))
    card.text(fx + 500, y, "16 HGT", 14, fill=(70, 80, 95))
    y += 18
    card.text(fx, y, ymd(lic.issue_date), 24, name="issueDate", value=lic.issue_date.isoformat())
    card.text(fx + 200, y, ymd(lic.expiry_date), 24, name="expiryDate", value=lic.expiry_date.isoformat())
    card.text(fx + 400, y, i.sex, 24, name="sex")
    card.text(fx + 500, y, f"{lic.height_cm} cm", 24)
    y += 40
    card.text(fx, y, "9 CLASS / CATÉGORIE", 14, fill=(70, 80, 95))
    card.text(fx + 240, y - 4, lic.licence_class, 26, name="licenceClass")
    card.watermark()
    return card


def jpeg(img: Image.Image, quality: int) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality, optimize=False, progressive=False, subsampling=2)
    return buf.getvalue()


def card_pdf(doc_id: str, card: Card, meta: Meta, heading: str) -> Pdf:
    """Image-in-PDF with an invisible text layer over every printed field (positions scaled to points)."""
    pdf = Pdf(doc_id, meta)
    pdf.text(54, 40, SPECIMEN, font="Helvetica-Bold", size=12)
    pdf.text(54, 58, heading, size=9)
    w_px, h_px = card.img.size
    width = 504.0
    s = width / w_px
    x0, top0 = 54.0, 80.0
    pdf.c.drawImage(ImageReader(io.BytesIO(jpeg(card.img, 88))), x0, pdf.H - top0 - h_px * s, width, h_px * s)
    for pl in card.placed:
        l, t, r, b = pl.box
        size = max(4.0, (b - t) * s)
        pdf.text(x0 + l * s, top0 + t * s, pl.text, font="Courier" if pl.extractor == "mrz@1" else "Helvetica",
                 size=size, invisible=True, name=pl.name, value=pl.value, extractor=pl.extractor,
                 width=(r - l) * s)
    return pdf


def scan_meta(p: Persona, kind: str, issuer: str) -> Meta:
    days, tool = (3, "Synthetic Flatbed Scan 2.0") if kind == "passport" else (1, "Synthetic Phone Scanner 5.1")
    created = datetime.combine(p.as_of - timedelta(days=days), time(19, 12 if kind == "passport" else 41))
    return Meta(creator=tool, producer=tool + " PDF export", created=created, issuer=issuer,
                title=f"{kind} scan")


# ---------------------------------------------------------------- photo variants

def _solve(a: list[list[float]], b: list[float]) -> list[float]:
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(m[r][c]))
        m[c], m[piv] = m[piv], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return [m[i][n] / m[i][i] for i in range(n)]


def _perspective_coeffs(dst: list[tuple[float, float]], src: list[tuple[float, float]]) -> list[float]:
    a, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    return _solve(a, b)


def photo_tilt(img: Image.Image, seed: str) -> bytes:
    r = random.Random(seed + ":tilt")
    img = img.resize((int(img.width * 0.72), int(img.height * 0.72)), Image.LANCZOS)
    w, h = img.size
    pad = int(w * 0.12)
    W, H = w + 2 * pad, h + 2 * pad
    jit = lambda: r.uniform(-0.05, 0.05) * w  # noqa: E731
    dst = [(pad + jit(), pad + jit()), (pad + w + jit(), pad + jit()), (pad + w + jit(), pad + h + jit()),
           (pad + jit(), pad + h + jit())]
    angle = r.uniform(-7, 7)
    table = Image.new("RGB", (W, H), (118, 92, 70))
    td = ImageDraw.Draw(table)
    for y in range(0, H, 9):
        td.line((0, y, W, y + r.randint(-3, 3)), fill=(110 + r.randint(0, 16), 86, 64), width=3)
    # Perspective: map the card's corners to the jittered quadrilateral; the mask keeps the table outside it.
    coeffs = _perspective_coeffs(dst, [(0, 0), (w, 0), (w, h), (0, h)])
    warped = img.transform((W, H), Image.PERSPECTIVE, coeffs, Image.BILINEAR)
    mask = Image.new("L", (w, h), 255).transform((W, H), Image.PERSPECTIVE, coeffs, Image.BILINEAR)
    table.paste(warped, (0, 0), mask)
    out = table.rotate(angle, resample=Image.BILINEAR, fillcolor=(118, 92, 70))
    return jpeg(out, 70)


def photo_blur(img: Image.Image, seed: str) -> bytes:
    r = random.Random(seed + ":blur")
    out = img.resize((int(img.width * 0.66), int(img.height * 0.66)), Image.LANCZOS)
    out = out.filter(ImageFilter.GaussianBlur(r.uniform(1.0, 1.6)))
    return jpeg(out, 58)
