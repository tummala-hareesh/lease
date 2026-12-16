"""The nine ADR-002 stages, in order. Each module exposes STAGE_VERSION and a pure run()."""
from . import admit, assess, classify, cross_doc_signals, extract, normalize, per_doc_signals, report, resolve

STAGES = [
    ("admit", admit), ("classify", classify), ("extract", extract), ("normalize", normalize),
    ("resolve", resolve), ("per_doc_signals", per_doc_signals), ("cross_doc_signals", cross_doc_signals),
    ("assess", assess), ("report", report),
]


def stage_versions() -> dict[str, str]:
    return {name: mod.STAGE_VERSION for name, mod in STAGES}


__all__ = ["STAGES", "stage_versions", "admit", "classify", "extract", "normalize", "resolve", "per_doc_signals",
           "cross_doc_signals", "assess", "report"]
