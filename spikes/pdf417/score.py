"""B6 spike B scorer -> spikes/pdf417/results.json. Success = decoded bytes equal the encoded payload exactly.
Also checks the browser AAMVA parse against the persona (DL number, surname, DOB) = what D-DL-02 would compare.
"""
import json
import statistics as st
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "data" / "raw"


def main():
    man = json.loads((HERE / "data" / "manifest.json").read_text())
    items = {i["id"]: i for i in man["items"]}
    variants = sorted({i["variant"] for i in items.values()}, key=lambda v: ["clean", "lowres", "jpeg-noise", "blur", "tilt", "blur-tilt", "hard"].index(v))
    runs = {}
    for p in sorted(RAW.glob("*.json")):
        r = json.loads(p.read_text())
        by_var = {v: {"n": 0, "plain": 0, "sweep": 0, "plainMs": [], "sweepMs": []} for v in variants}
        field_ok = field_n = 0
        wrong = 0
        for res in r["results"]:
            if "plainTexts" not in res:  # zxing-cpp (Python) run: one decode, no separate sweep
                res = {**res, "plainTexts": res["texts"], "sweepTexts": res["texts"], "plainMs": res["ms"], "sweepMs": res["ms"]}
            it = items[res["id"]]
            b = by_var[it["variant"]]
            b["n"] += 1
            pl = it["payload"] in res["plainTexts"]
            sw = it["payload"] in res["sweepTexts"]
            wrong += sum(1 for t in res["sweepTexts"] if t != it["payload"])
            b["plain"] += pl
            b["sweep"] += sw
            b["plainMs"].append(res["plainMs"])
            b["sweepMs"].append(res["sweepMs"])
            if res.get("fields"):
                e = it["elements"]
                field_n += 1
                field_ok += all(res["fields"].get(k) == e[k] for k in ("DAQ", "DCS", "DBB", "DBA"))
        tot = {"n": sum(b["n"] for b in by_var.values()), "plain": sum(b["plain"] for b in by_var.values()), "sweep": sum(b["sweep"] for b in by_var.values())}
        runs[p.stem] = {
            "engine": r.get("engine"), "version": r.get("version"), "throttle": r.get("throttle"),
            "initMs": round(r["initMs"]) if r.get("initMs") else None, "engineDownloadBytes": r.get("engineDownloadBytes"),
            "total": {**tot, "plainRate": round(tot["plain"] / tot["n"], 3), "sweepRate": round(tot["sweep"] / tot["n"], 3)},
            "misreads": wrong,
            "aamvaFieldsMatch": f"{field_ok}/{field_n}" if field_n else None,
            "byVariant": {v: {"n": b["n"], "plainOk": b["plain"], "sweepOk": b["sweep"],
                              "medianPlainMs": round(st.median(b["plainMs"]), 1), "medianSweepMs": round(st.median(b["sweepMs"]), 1)}
                          for v, b in by_var.items() if b["n"]},
        }
    out = {"generatedBy": "spikes/pdf417/score.py", "images": len(items), "variants": variants, "runs": runs}
    (HERE / "results.json").write_text(json.dumps(out, indent=1))
    for k, v in runs.items():
        print(k, json.dumps(v["total"]), "misreads", v["misreads"], "fields", v["aamvaFieldsMatch"])
        for var, b in v["byVariant"].items():
            print("   ", var, b)


if __name__ == "__main__":
    main()
