"""B6d: the back of a synthetic Ontario driver's licence: an AAMVA DL/ID payload as a PDF417 barcode (pdf417gen, MIT).

The payload follows the AAMVA DL/ID card design standard (2020: header, one "DL" subfile, one element per line). Whether
real Ontario licences carry a full AAMVA PDF417, and with which elements, is UNVERIFIED (research 02, open question 1;
research 08): this is the layout the standard gives, from spike 08 (spikes/pdf417/generate.py). Names are upper case
without accents, dates CCYYMMDD (Canadian jurisdictions), sex 1/2/9.

`overrides` replaces elements (variants only): a barcode that disagrees with the front, or the back of a re-issued card.
"""
from __future__ import annotations

import random
import unicodedata

from PIL import Image
from pdf417gen import encode, render_image

from .ids import SPECIMEN, Card
from .persona import Persona

IIN_ONTARIO = "636012"  # AAMVA issuer identification number listed for Ontario
SEX = {"M": "1", "F": "2", "X": "9"}


def _ascii_upper(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c)).upper()


def elements(p: Persona, overrides: dict[str, str] | None = None) -> dict[str, str]:
    i, lic, a = p.identity, p.drivers_licence, p.address
    assert lic is not None
    ymd = lambda d: d.strftime("%Y%m%d")  # noqa: E731
    family = lic.surname or i.family_name
    given = (lic.given_names or i.given_names).split()
    first, middle = given[0], " ".join(given[1:]) if lic.given_names else i.middle_names
    el = {
        "DCA": lic.licence_class, "DCB": "NONE", "DCD": "NONE", "DBA": ymd(lic.expiry_date),
        "DCS": _ascii_upper(family), "DAC": _ascii_upper(first), "DAD": _ascii_upper(middle) or "NONE",
        "DBD": ymd(lic.issue_date), "DBB": ymd(lic.date_of_birth or i.date_of_birth), "DBC": SEX[i.sex],
        "DAY": "UNK", "DAU": f"{lic.height_cm} cm", "DAG": _ascii_upper(a.line1), "DAI": _ascii_upper(a.city),
        "DAJ": a.province, "DAK": a.postal_code.replace(" ", "").ljust(11), "DAQ": lic.number.replace("-", ""),
        "DCF": "SYNTH" + lic.number[-5:].replace("-", ""), "DCG": "CAN", "DDE": "N", "DDF": "N", "DDG": "N",
    }
    el.update(overrides or {})
    return el


def payload(p: Persona, overrides: dict[str, str] | None = None) -> str:
    el = elements(p, overrides)
    sub = "DL" + "\n".join(f"{k}{v}" for k, v in el.items()) + "\r"
    header_len = 21 + 10  # "@\n\x1e\r" + "ANSI " + IIN(6) + version(2) + jurisdiction version(2) + entries(2); + 1 designator
    return f"@\n\x1e\rANSI {IIN_ONTARIO}100001DL{header_len:04d}{len(sub):04d}" + sub


def card(p: Persona, overrides: dict[str, str] | None = None) -> Image.Image:
    """The licence back (CR80 at 300 dpi): header band, the PDF417 code, a plain hatching like the front."""
    b = p.drivers_licence is not None and p.drivers_licence.template == "dl-b"
    c = Card(1012, 638, (240, 236, 226) if b else (230, 238, 240))
    c.pattern(random.Random(f"{p.id}:dl-back"), (228, 222, 210) if b else (214, 226, 230))
    c.d.rectangle((0, 0, 1012, 60), fill=(120, 60, 40) if b else (30, 80, 100))
    c.text(20, 16, SPECIMEN, 22, fill=(255, 255, 255))
    code = render_image(encode(payload(p, overrides).encode("latin-1"), columns=13, security_level=5),
                        scale=3, ratio=3, padding=10)
    w = 1012 - 80
    code = code.convert("RGB").resize((w, int(code.height * w / code.width)), Image.NEAREST)
    c.img.paste(code, (40, 96))
    c.text(20, 638 - 44, "ONTARIO  DRIVER'S LICENCE (BACK) / PERMIS DE CONDUIRE (VERSO)", 20, fill=(60, 60, 60))
    return c.img
