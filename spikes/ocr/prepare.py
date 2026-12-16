"""B6 spike A: build the OCR test set from the synthetic fixtures.

Writes spikes/ocr/data/: page PNG renders of selected fixture PDFs, and manifest.json with, per document:
  - image path (fixture JPG, or the PNG render)
  - gtLines: ground-truth text lines (the PDF text layer of the matching PDF; for phone photos of IDs,
    the text layer of that persona's passport.pdf / drivers_licence.pdf, minus the PDF's own header lines)
  - keyFields: {name: printed string} for name / DOB / expiry / document number / MRZ lines, in the format
    that is printed on the document (checked to occur in the text layer).

Synthetic data only. Needs: pypdfium2, pillow (any venv) and poppler `pdftotext` on PATH.
"""
import json
import subprocess
import sys
from pathlib import Path

import pypdfium2 as pdfium

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / "fixtures" / "personas"
OUT = Path(__file__).resolve().parent / "data"
DPI = 150
MON = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()


def text_lines(pdf: Path) -> list[str]:
    t = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True, text=True, check=True).stdout
    out = []
    for raw in t.splitlines():
        # -layout puts columns on one line; split on runs of 3+ spaces so each printed field is its own line
        for part in [p.strip() for p in raw.split("   ")]:
            if part:
                out.append(" ".join(part.split()))
    return out


def render(pdf: Path, dest: Path) -> None:
    doc = pdfium.PdfDocument(str(pdf))
    img = doc[0].render(scale=DPI / 72).to_pil().convert("RGB")
    img.save(dest)


def fields(pid: str) -> dict:
    by = {}
    for f in json.loads((FIX / pid / "expected" / "fields.json").read_text()):
        by.setdefault(f["docId"], {}).setdefault(f["name"], f["value"])
    return by


def ymd_slash(d):
    return d.replace("-", "/")


def dmy_mon(d):
    y, m, dd = d.split("-")
    return f"{dd} {MON[int(m) - 1]} {y}"


def money(v):
    return f"{v:,.2f}"


def key_fields(doc_type: str, f: dict) -> dict:
    if doc_type == "passport":
        p = f["passport"]
        mrz = p["mrz"].split("\n")
        return {
            "docNumber": p["documentNumber"],
            "surname": p["surname"].upper(),
            "givenNames": p["givenNames"].upper(),
            "dob": dmy_mon(p["dateOfBirth"]),
            "expiry": dmy_mon(p["expiryDate"]),
            "mrz1": mrz[0],
            "mrz2": mrz[1],
        }
    if doc_type == "drivers_licence":
        d = f["drivers_licence"]
        parts = d["name"].split(" ")
        return {
            "docNumber": d["licenceNumber"],
            "name": None,  # filled from text layer (SURNAME, GIVEN order) below
            "dob": ymd_slash(d["dateOfBirth"]),
            "expiry": ymd_slash(d["expiryDate"]),
            "_nameParts": [x.upper() for x in parts],
        }
    if doc_type == "payslip":
        return {}
    return {}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    docs = []
    for pdir in sorted(FIX.iterdir()):
        pid = pdir.name
        f = fields(pid)
        id_lines = {}
        for t in ("passport", "drivers_licence"):
            pdf = pdir / "docs" / f"{t}.pdf"
            if pdf.exists():
                id_lines[t] = text_lines(pdf)[2:]  # drop the PDF's own "SPECIMEN / ... scanned by applicant" header
        # IDs: photo JPGs + PDF page render
        for t, lines in id_lines.items():
            kf = key_fields(t, f)
            if t == "drivers_licence":
                name_line = next(l for l in lines if "," in l and all(p in l for p in kf["_nameParts"]))
                kf["name"] = name_line
                del kf["_nameParts"]
            missing = [k for k, v in kf.items() if not any(v in l for l in lines)]
            if missing:
                print(f"WARN {pid} {t}: key fields not in text layer: {missing}", file=sys.stderr)
            for variant in ("photo-tilt", "photo-blur"):
                jpg = pdir / "docs" / f"{t}-{variant}.jpg"
                if jpg.exists():
                    docs.append({"id": f"{pid}/{t}-{variant}", "persona": pid, "type": t, "kind": "photo",
                                 "image": str(jpg.relative_to(ROOT)), "gtLines": lines, "keyFields": kf})
            png = OUT / f"{pid}-{t}.png"
            render(pdir / "docs" / f"{t}.pdf", png)
            docs.append({"id": f"{pid}/{t}-pdf", "persona": pid, "type": t, "kind": "pdf_render",
                         "image": str(png.relative_to(ROOT)), "gtLines": lines, "keyFields": kf})
        # Digital PDFs: first payslip, employment letter, first bank statement (page 1)
        picks = []
        pays = sorted((pdir / "docs").glob("payslip-*.pdf"))
        if pays:
            picks.append(("payslip", pays[0]))
        if (pdir / "docs" / "employment_letter.pdf").exists():
            picks.append(("employment_letter", pdir / "docs" / "employment_letter.pdf"))
        banks = sorted((pdir / "docs").glob("bank_statement-*.pdf"))
        if banks:
            picks.append(("bank_statement", banks[0]))
        for t, pdf in picks:
            lines = text_lines(pdf)
            doc_id = pdf.stem
            kf = {}
            ff = f.get(doc_id, {})
            if t == "payslip":
                kf = {"employee": ff.get("employee"), "net": money(ff["net"]), "gross": money(ff["gross"]),
                      "payDate": ff.get("payDate")}
            elif t == "employment_letter":
                kf = {"employee": ff.get("employee"), "employer": ff.get("employer"),
                      "salary": money(ff["annualSalary"]) if ff.get("annualSalary") else None}
            elif t == "bank_statement":
                kf = {"accountHolder": ff.get("accountHolder"), "closing": money(ff["closingBalance"]),
                      "opening": money(ff["openingBalance"])}
            kf = {k: v for k, v in kf.items() if v}
            missing = [k for k, v in kf.items() if not any(v in l for l in lines)]
            if missing:
                # printed form differs (e.g. initials, $ prefix) - keep only fields that are printed verbatim
                print(f"note {pid} {doc_id}: not printed verbatim, dropped: {missing}", file=sys.stderr)
                kf = {k: v for k, v in kf.items() if k not in missing}
            png = OUT / f"{pid}-{doc_id}.png"
            render(pdf, png)
            docs.append({"id": f"{pid}/{doc_id}", "persona": pid, "type": t, "kind": "digital_pdf_render",
                         "image": str(png.relative_to(ROOT)), "gtLines": lines, "keyFields": kf})
    (OUT / "manifest.json").write_text(json.dumps({"dpi": DPI, "docs": docs}, ensure_ascii=False, indent=1))
    print(f"{len(docs)} documents -> {OUT / 'manifest.json'}")


if __name__ == "__main__":
    main()
