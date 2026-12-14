"""B6 spike B: synthetic AAMVA-style PDF417 test images for the fixture personas (synthetic data only).

For each persona with a driver's licence, builds an AAMVA DL/ID 2020-style payload (header + one "DL" subfile),
encodes it as PDF417 with pdf417gen (MIT), draws it on a synthetic "licence back" card, and writes degraded
variants like the fixture photos: clean scan, tilt+perspective on a table background, blur, blur+tilt, low
resolution (phone at a distance), JPEG q=60 + noise. Writes spikes/pdf417/data/{*.jpg,manifest.json}.

Whether real Ontario licences carry a full AAMVA PDF417 (and which elements) is UNVERIFIED (research 02, open
question 1). The payload layout here follows the AAMVA standard; Ontario's real one may differ.
usage: python generate.py   (needs pdf417gen, pillow, numpy)
"""
import json
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pdf417gen import encode, render_image

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / "fixtures" / "personas"
OUT = Path(__file__).resolve().parent / "data"
IIN_ONTARIO = "636012"  # AAMVA issuer identification number listed for Ontario


def aamva(p: dict) -> tuple[str, dict]:
    ident, dl, addr = p["identity"], p["driversLicence"], p["address"]
    d = lambda s: s.replace("-", "")  # Canadian jurisdictions use CCYYMMDD
    sex = {"M": "1", "F": "2"}.get(ident["sex"], "9")
    middle = ident.get("middleNames") or ""
    el = {
        "DCA": dl["licenceClass"], "DCB": "NONE", "DCD": "NONE",
        "DBA": d(dl["expiryDate"]), "DCS": ident["familyName"].upper(), "DAC": ident["givenNames"].upper(),
        "DAD": middle.upper() or "NONE", "DBD": d(dl["issueDate"]), "DBB": d(ident["dateOfBirth"]), "DBC": sex,
        "DAY": "UNK", "DAU": f"{dl.get('heightCm') or 170} cm", "DAG": addr["line1"].upper(), "DAI": addr["city"].upper(),
        "DAJ": addr["province"], "DAK": addr["postalCode"].replace(" ", "").ljust(11), "DAQ": dl["number"].replace("-", ""),
        "DCF": "SYNTH" + dl["number"][-5:], "DCG": "CAN", "DDE": "N", "DDF": "N", "DDG": "N",
    }
    sub = "DL" + "".join(f"{k}{v}\n" for k, v in el.items()).rstrip("\n") + "\r"
    header_len = 21 + 10  # compliance+sep+rs+cr (4) + "ANSI " (5) + IIN 6 + ver 2 + jver 2 + n 2 = 21; one designator = 10
    hdr = f"@\n\x1e\rANSI {IIN_ONTARIO}100001DL{header_len:04d}{len(sub):04d}"
    return hdr + sub, el


def card(code_img: Image.Image, label: str) -> Image.Image:
    W, H = 1012, 638  # CR80 at 300 dpi
    c = Image.new("RGB", (W, H), (232, 238, 242))
    g = ImageDraw.Draw(c)
    try:
        f = ImageFont.truetype("DejaVuSans.ttf", 22)
    except OSError:
        f = ImageFont.load_default()
    g.rectangle([0, 0, W, 54], fill=(28, 84, 104))
    g.text((20, 14), "SPECIMEN - SYNTHETIC TEST DOCUMENT - LICENCE BACK", fill="white", font=f)
    g.text((20, H - 40), label, fill=(60, 60, 60), font=f)
    cw = W - 80
    code = code_img.resize((cw, int(code_img.height * cw / code_img.width)), Image.NEAREST)
    c.paste(code, (40, 90))
    for i in range(0, W + H, 18):  # faint guilloche-like hatching, like the fixture cards
        g.line([(i, 54), (i - H, H)], fill=(222, 229, 234), width=1)
    c.paste(code, (40, 90))
    return c


def perspective(img: Image.Image, rng: random.Random, angle: float) -> Image.Image:
    bg = Image.new("RGB", (int(img.width * 1.35), int(img.height * 1.5)), (110, 84, 60))
    a = np.array(bg).astype(np.int16)
    a += np.array([((y // 9) % 2) * 8 for y in range(a.shape[0])], dtype=np.int16)[:, None, None]  # wood-ish stripes
    bg = Image.fromarray(a.clip(0, 255).astype(np.uint8))
    rot = img.convert("RGBA").rotate(angle, expand=True, resample=Image.BICUBIC)
    bg.paste(rot, ((bg.width - rot.width) // 2, (bg.height - rot.height) // 2), rot)
    w, h = bg.size; k = 0.04
    src = [(rng.uniform(0, k) * w, rng.uniform(0, k) * h), (w - rng.uniform(0, k) * w, rng.uniform(0, k) * h),
           (w - rng.uniform(0, k) * w, h - rng.uniform(0, k) * h), (rng.uniform(0, k) * w, h - rng.uniform(0, k) * h)]
    dst = [(0, 0), (w, 0), (w, h), (0, h)]
    A = []; B = []
    for (x, y), (u, v) in zip(dst, src):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; B += [u, v]
    coeffs = np.linalg.solve(np.array(A, float), np.array(B, float))
    return bg.transform((w, h), Image.PERSPECTIVE, tuple(coeffs), Image.BICUBIC)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rng = random.Random(6)
    items = []
    for pdir in sorted(FIX.iterdir()):
        p = json.loads((pdir / "persona.json").read_text())
        if not p.get("driversLicence"):
            continue
        payload, el = aamva(p)
        codes = encode(payload.encode("latin-1"), columns=13, security_level=5)
        code = render_image(codes, scale=3, ratio=3, padding=10)
        base = card(code, f"{p['id']} synthetic AAMVA payload, {len(payload)} bytes")
        variants = {
            "clean": base,
            "tilt": perspective(base, rng, 8),
            "blur": base.filter(ImageFilter.GaussianBlur(1.6)),
            "blur-tilt": perspective(base, rng, -6).filter(ImageFilter.GaussianBlur(1.3)),
            "lowres": base.resize((base.width // 2, base.height // 2), Image.BILINEAR),
            "jpeg-noise": Image.fromarray((np.array(base).astype(np.int16) + np.random.default_rng(6).normal(0, 12, (base.height, base.width, 3))).clip(0, 255).astype(np.uint8)),
            "hard": perspective(base, rng, 12).filter(ImageFilter.GaussianBlur(2.2)).resize((int(base.width * 0.6), int(base.height * 0.6)), Image.BILINEAR),
        }
        for v, im in variants.items():
            fn = OUT / f"{p['id']}-dlback-{v}.jpg"
            im.convert("RGB").save(fn, quality=60 if v in ("jpeg-noise", "hard") else 88)
            items.append({"id": f"{p['id']}/{v}", "persona": p["id"], "variant": v, "image": str(fn.relative_to(ROOT)),
                          "payload": payload, "elements": el, "width": im.width, "height": im.height})
    (OUT / "manifest.json").write_text(json.dumps({"items": items}, indent=1))
    print(len(items), "images ->", OUT)


if __name__ == "__main__":
    main()
