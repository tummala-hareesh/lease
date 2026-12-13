"""Stage 7 Assess: review-attention band + missing items. No outcome field (ADR-005 5a).

Stub: band thresholds only (<3 low, 3-7 medium, >=8 high). The per-family cap of 10 and the
strong-evidence requirement for "high" (ADR-004) arrive in B9.
"""
from __future__ import annotations

from ..contract import Assessment, Signal
from ..rules import RULESET_VERSION

STAGE_VERSION = "0.1.0"


def band_for(points: int) -> str:
    return "high" if points >= 8 else "medium" if points >= 3 else "low"


def run(signals: list[Signal], missing: list[str]) -> Assessment:
    points = sum(s.points for s in signals if s.status == "fired")
    return Assessment(ruleset_version=RULESET_VERSION, band=band_for(points), missing=list(missing),
                      signals=list(signals))
