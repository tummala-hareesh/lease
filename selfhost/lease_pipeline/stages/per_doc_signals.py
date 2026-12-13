"""Stage 5 Per-document signals. Rules return a Signal (fired|passed|abstained) or None if not applicable."""
from __future__ import annotations

from typing import Protocol

from ..contract import Document, Field, Signal

STAGE_VERSION = "0.0.1"


class PerDocRule(Protocol):
    rule_id: str
    rule_version: str

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None: ...


# Empty until B8: rules start in observe mode and join once they pass golden fixtures (ADR-004).
DEFAULT_RULES: list[PerDocRule] = []


def run(docs: list[Document], fields: list[Field], rules: list[PerDocRule] | None = None) -> list[Signal]:
    out = []
    for rule in DEFAULT_RULES if rules is None else rules:
        for doc in docs:
            if (s := rule.evaluate(doc, fields)) is not None:
                out.append(s)
    return out
