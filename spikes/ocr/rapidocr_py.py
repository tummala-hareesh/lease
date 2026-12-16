"""B6 spike A, Python side: RapidOCR (self-host `[ocr]` path) on the same test set and the same ONNX files
as the browser harness (PP-OCRv5 mobile det + latin PP-OCRv5 mobile rec), angle classifier off.

usage: python rapidocr_py.py MODEL_DIR OUT_JSON
"""
import json
import sys
import time
from pathlib import Path

from rapidocr import LangDet, LangRec, ModelType, OCRVersion, RapidOCR

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(__file__).resolve().parent / "data"


def main(model_dir: str, out: str) -> None:
    md = Path(model_dir)
    eng = RapidOCR(params={
        "Global.use_cls": False,
        "Global.log_level": "warning",
        "Det.model_path": str(md / "ch_PP-OCRv5_det_mobile.onnx"),
        "Det.ocr_version": OCRVersion.PPOCRV5, "Det.model_type": ModelType.MOBILE, "Det.lang_type": LangDet.CH,
        "Rec.model_path": str(md / "latin_PP-OCRv5_rec_mobile.onnx"),
        "Rec.ocr_version": OCRVersion.PPOCRV5, "Rec.model_type": ModelType.MOBILE, "Rec.lang_type": LangRec.LATIN,
    })
    man = json.loads((DATA / "manifest.json").read_text())
    res = []
    eng(str(ROOT / man["docs"][0]["image"]))  # warm-up
    for d in man["docs"]:
        t0 = time.perf_counter()
        r = eng(str(ROOT / d["image"]))
        ms = (time.perf_counter() - t0) * 1000
        lines = [{"text": t, "score": float(s)} for t, s in zip(r.txts or [], r.scores or [])]
        res.append({"id": d["id"], "ms": ms, "lines": lines})
        print(f"{d['id']}: {len(lines)} lines {ms:.0f} ms", file=sys.stderr)
    Path(out).write_text(json.dumps({"engine": "rapidocr-py", "results": res}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
