"""B6 spike A scorer: turns raw engine outputs (data/raw/*.json, data/raw/rapidocr-py.json) into spikes/ocr/results.json.

Metrics per document (ground truth from data/manifest.json, built by prepare.py from the fixtures):
  - cer: character error rate of the ground-truth lines, each aligned to its best-matching substring of the OCR text
    (semi-global edit distance, so line splitting/merging/order by the OCR engine is not penalised; extra OCR text such
    as the SPECIMEN watermark is not penalised either). Strict: case- and accent-sensitive.
  - cerFolded: same after upper-casing and stripping accents.
  - keyFieldHits: key fields (name, DOB, expiry, document number, MRZ lines; amounts/names on financial docs) found
    verbatim in the OCR text after removing whitespace (strict), and accent-folded.
  - parity (Python RapidOCR vs browser ppv5): line-set similarity = 1 - normalised edit distance of the sorted line
    lists, and exact-identical line fraction.
Standard library only.
"""
import json
import statistics as st
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "data" / "raw"


def fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s.upper()) if not unicodedata.combining(c))


def lev(a: str, b: str) -> int:
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def substring_distance(pat: str, text: str) -> int:
    """min edit distance between pat and any substring of text (Sellers)."""
    if not pat:
        return 0
    prev = [0] * (len(text) + 1)
    for i, cp in enumerate(pat, 1):
        cur = [i] + [0] * len(text)
        for j, ct in enumerate(text, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (cp != ct))
        prev = cur
    return min(prev)


def doc_metrics(doc: dict, lines: list[str]) -> dict:
    text = "\n".join(lines)
    ftext = fold(text)
    tot = sum(len(g) for g in doc["gtLines"])
    # per-line: restrict the search window to OCR lines sharing a token (fast), fall back to full text
    d_strict = d_fold = 0
    for g in doc["gtLines"]:
        d_strict += substring_distance(g, text)
        d_fold += substring_distance(fold(g), ftext)
    nows = "".join(text.split())
    fnows = fold(nows)
    hits, fhits = {}, {}
    for k, v in doc["keyFields"].items():
        vv = "".join(v.split())
        hits[k] = vv in nows
        fhits[k] = fold(vv) in fnows
    return {"cer": d_strict / tot if tot else None, "cerFolded": d_fold / tot if tot else None,
            "keyFieldHits": hits, "keyFieldHitsFolded": fhits, "nLines": len(lines)}


def load(name):
    p = RAW / name
    return json.loads(p.read_text()) if p.exists() else None


def summarise(per_doc: list[dict], kinds: dict) -> dict:
    out = {}
    groups = {"all": per_doc}
    for k in ("photo", "pdf_render", "digital_pdf_render"):
        groups[k] = [d for d in per_doc if kinds[d["id"]] == k]
    for g, ds in groups.items():
        ds = [d for d in ds if d.get("cer") is not None]
        if not ds:
            continue
        nh = sum(sum(d["keyFieldHits"].values()) for d in ds)
        nf = sum(sum(d["keyFieldHitsFolded"].values()) for d in ds)
        nk = sum(len(d["keyFieldHits"]) for d in ds)
        mrz = [v for d in ds for k, v in d["keyFieldHits"].items() if k.startswith("mrz")]
        out[g] = {
            "docs": len(ds),
            "meanCER": round(st.mean(d["cer"] for d in ds), 4),
            "meanCERFolded": round(st.mean(d["cerFolded"] for d in ds), 4),
            "keyFieldHitRate": round(nh / nk, 3) if nk else None,
            "keyFieldHitRateFolded": round(nf / nk, 3) if nk else None,
            "mrzLineExactRate": round(sum(mrz) / len(mrz), 3) if mrz else None,
            "medianMsPerPage": round(st.median(d["ms"] for d in ds)),
            "p90MsPerPage": round(sorted(d["ms"] for d in ds)[int(0.9 * (len(ds) - 1))]),
        }
    return out


def main():
    man = json.loads((HERE / "data" / "manifest.json").read_text())
    docs = {d["id"]: d for d in man["docs"]}
    kinds = {d["id"]: d["kind"] for d in man["docs"]}
    runs = {}
    for p in sorted(RAW.glob("*.json")):
        r = json.loads(p.read_text())
        name = p.stem
        if r.get("error"):
            runs[name] = {"error": r["error"].split("\n")[0], "engineDownloadBytes": r.get("engineDownloadBytes"),
                          "consoleErrors": r.get("consoleErrors", [])[:3]}
            continue
        per = []
        for res in r["results"]:
            if res["id"] not in docs:
                continue
            m = doc_metrics(docs[res["id"]], [l["text"] for l in res["lines"]])
            per.append({"id": res["id"], "ms": round(res["ms"]), **m})
        runs[name] = {
            "engine": r.get("engine"), "throttle": r.get("throttle"), "threads": r.get("threads"),
            "crossOriginIsolated": r.get("crossOriginIsolated"), "initMs": round(r["initMs"]) if r.get("initMs") else None,
            "engineDownloadBytes": r.get("engineDownloadBytes"), "peakRendererMB": r.get("peakRendererMB"),
            "summary": summarise(per, kinds), "perDoc": per,
        }
    # parity: python RapidOCR vs browser ppv5 (same model files)
    parity = {}
    py = load("rapidocr-py.json")
    for bname in ("ppv5-x1", "ppv5-x4", "ppv5-x1-t4"):
        br = load(bname + ".json")
        if not (py and br) or br.get("error"):
            continue
        bl = {r["id"]: [l["text"] for l in r["lines"]] for r in br["results"]}
        sims, ident, cer_d = [], [], []
        for r in py["results"]:
            if r["id"] not in bl:
                continue
            a = [l["text"] for l in r["lines"]]
            b = bl[r["id"]]
            sa, sb = "\n".join(sorted(a)), "\n".join(sorted(b))
            sims.append(1 - lev(sa, sb) / max(1, max(len(sa), len(sb))))
            ident.append(len(set(a) & set(b)) / max(1, len(set(a) | set(b))))
            pc = runs.get("rapidocr-py", {}).get("perDoc", [])
            bc = runs.get(bname, {}).get("perDoc", [])
            pa = next((x["cer"] for x in pc if x["id"] == r["id"]), None)
            pb = next((x["cer"] for x in bc if x["id"] == r["id"]), None)
            if pa is not None and pb is not None:
                cer_d.append(abs(pa - pb))
        if sims:
            parity[bname] = {"docs": len(sims), "meanTextSimilarity": round(st.mean(sims), 4), "minTextSimilarity": round(min(sims), 4),
                             "meanIdenticalLineJaccard": round(st.mean(ident), 3),
                             "meanAbsCERDiff": round(st.mean(cer_d), 4) if cer_d else None,
                             "maxAbsCERDiff": round(max(cer_d), 4) if cer_d else None}
    out = {"generatedBy": "spikes/ocr/score.py", "testSet": {"docs": len(docs), "byKind": {k: sum(1 for v in kinds.values() if v == k) for k in set(kinds.values())}, "renderDpi": man["dpi"]},
           "runs": {k: {kk: vv for kk, vv in v.items() if kk != "perDoc"} for k, v in runs.items()},
           "parityPythonVsBrowser": parity,
           "perDoc": {k: v.get("perDoc") for k, v in runs.items() if v.get("perDoc")}}
    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    for k, v in out["runs"].items():
        print(k, json.dumps(v.get("summary", {}).get("all") or v.get("error")))
    print("parity", json.dumps(parity))


if __name__ == "__main__":
    sys.exit(main())
