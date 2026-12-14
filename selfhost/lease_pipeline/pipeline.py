"""End-to-end runner (ADR-002): stages 0-8 over the files of one application -> the evidence file (JSON).

Browser twin: js/pipeline/run.js (same JSON for the same inputs: selfhost/tests/test_pipeline_parity.py on every
fixture folder; goldens in tests/parity/evidence/, `make goldens`).

    run(files, *, consent, policy=None, now=None, header=None, audit_log=(), observe=None) -> evidence file (dict)

files      [{"id", "content": bytes, "name"?, "type"?, "textlayer"?}] in the order the landlord added them.
           "type" is the type the landlord gave the file: it is the declared type for the consent check and wins over
           the classifier (ADR-002: the user can override). Photos need it until OCR lands (nothing to classify).
           "textlayer" is optional: the text-layer dump (lease_pipeline.textlayer); read from the bytes if absent.
consent    the purposes the applicant consented to (ADR-005 5f). Required: with none, every file is refused unread.
policy     the unit policy (js/policy.js shape: {version, requiredDocs, ...}) for completeness (ADR-005 5d).
now        injected clock, ISO 8601 (default: the current UTC time). It is the evidence file's generatedAt, every
           audit event's `at`, and its date is the as-of date for ID expiry.
header     {ref, applicant, unit} for the evidence file header; ref also labels the audit events.
audit_log  the existing audit log: this run's events are chained onto its head (default: a new chain).
observe    rule ids counted at 0 points (default: each stage's own observe set; () turns observe mode off, e.g. to
           see in the bench what the band would be once rules leave observe mode).

Steps per file: 0 admit (consent with the declared type, sniff, limits, sha256) -> 1 classify (rules over the text
layer, or the landlord's type) -> consent re-checked for the typed document (refused: nothing it held is kept). Then
over all admitted documents: 2 extract -> 3 normalize (SIN removed) -> 4 resolve -> 5 per-document signals ->
6 cross-document signals -> 7 assess -> 8 report + seal. Refusals are listed in the evidence file, never fatal; bad
input (duplicate ids, an unknown type) is an error.
"""
from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime, timezone

from .stages import (admit, assess, classify, cross_doc_signals, extract, normalize, per_doc_signals, report, resolve,
                     stage_versions)
from .textlayer import dump


def now_iso() -> str:
    """The current UTC time as JavaScript's Date.toISOString() prints it (2026-04-15T12:00:00.000Z)."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def rule_catalogue() -> dict[str, str]:
    """Every rule of stages 5 and 6, id -> version, in stage order."""
    rules = [*per_doc_signals.DEFAULT_RULES, *getattr(cross_doc_signals, "DEFAULT_RULES", [])]
    return {r.rule_id: r.rule_version for r in rules}


def default_observe() -> frozenset[str]:
    return frozenset(per_doc_signals.OBSERVE) | frozenset(getattr(cross_doc_signals, "OBSERVE", ()))


def _text(layer: dict | None) -> str:
    return "\n".join(p["text"] for p in layer["pages"]) if layer else ""


def run(files: Iterable[dict], *, consent: Iterable[str], policy: dict | None = None, now: str | None = None,
        header: dict | None = None, audit_log: Iterable[dict] = (), observe: Iterable[str] | None = None) -> dict:
    consented = list(consent)
    now = now or now_iso()
    docs, layers, refused, seen = [], {}, [], set()
    for i, f in enumerate(files):
        doc_id = f.get("id") or f"doc{i + 1}"
        if doc_id in seen:
            raise ValueError(f"duplicate document id: {doc_id!r}")
        seen.add(doc_id)
        user_type = f.get("type")
        if user_type is not None and user_type not in classify.RULES["typeOrder"]:
            raise ValueError(f"unknown document type: {user_type!r}")
        content = f["content"]
        try:  # stage 0
            doc = admit.run(content, doc_id=doc_id, name=f.get("name") or "", consented=consented,
                            declared_type=user_type)
        except admit.Refusal as r:
            refused.append({"id": doc_id, **r.to_dict()})
            continue
        layer = None
        if doc.source != "image":
            layer = f.get("textlayer") or dump(doc_id, content)
        doc = classify.run(doc, _text(layer), override=user_type)  # stage 1
        if r := admit.recheck_consent(doc, consented):
            refused.append({"id": doc_id, **r.to_dict()})
            continue
        docs.append(doc)
        layers[doc_id] = layer
    fields = normalize.run([f for d in docs for f in extract.run(d, textlayer=layers[d.id])], docs)  # stages 2-3
    comparisons = resolve.run(docs, fields)  # stage 4
    obs = default_observe() if observe is None else frozenset(observe)
    signals = per_doc_signals.run(docs, fields, observe=obs)  # stage 5
    signals += cross_doc_signals.run(docs, fields, comparisons)  # stage 6 (plugs in through this signature)
    evaluation = assess.evaluate(signals, docs=docs, fields=fields, policy=policy, as_of=now[:10], observe=obs)
    evidence = report.run(evaluation, documents=docs, fields=fields, comparisons=comparisons, refused=refused,
                          policy=policy, header=header, generated_at=now,
                          versions={"stages": stage_versions(), "rules": rule_catalogue()})
    return report.seal(evidence, at=now, audit_log=audit_log)
