"""Stage 8 Report (ADR-002, ADR-006 6a/6b): the evidence file (JSON) and the run's audit entries.

Browser twin: js/pipeline/report.js (same output; golden snapshot tests/parity/report-case.json). Pure: run() builds
the evidence file with unsealed audit events; seal() chains them (lease_pipeline.audit = js/audit.js) and puts the
head hash in the footer. The clock is an input (generated_at / at), so the same inputs give the same file and hashes.

The file keeps the browser evidence file's sections (js/evidence.js evidenceFileModel, B9a), so the browser's report,
PDF and applicant copy (6c) can read it:
  header        title, ref, applicant, unit, policyVersion, ruleset, generatedAt
  disclaimer    fixed: "Automated signals for review. Not a determination of authenticity."
  completeness  n of m complete (unit policy), what is missing, what to collect (expired ID) with a question each
  signals       the fired signals: evidence (document, page, box, text read), source link and a question each
  rules         one line: every rule once, as fired / passed / abstained / did not apply
  decision      the landlord's own decision and reason, labelled as theirs; LEASE leaves it empty
  footer        audit head hash and event count
and adds what the pipeline knows:
  documents     contract Documents (sha256, source, pages, pdfMeta, classifier cues, user override)
  refused       files admit refused (consent first, unsupported type...): id, code, message
  fields        contract Fields with provenance (page, bbox, extractor@version, confidence, user correction)
  comparisons   contract Comparisons (stage 4)
  assessment    the contract Assessment (stage 7): band, missing, every signal incl. passed and abstained
  bandBasis     how the band was reached: points per family (capped), strong evidence, rules that fired in
                observe mode (0 points), the rule in words
  versions      contract, ruleset, every stage version, every rule version
  audit         this run's events, sealed: document admitted/refused (type, sha256, code), field corrected
                (field name only), stage run (version), signals run (ruleset + rule ids). No personal data.
"""
from __future__ import annotations

from collections.abc import Iterable

from .. import audit
from ..contract import CONTRACT_VERSION, Comparison, Document, Field
from ..rules import RULESET_VERSION

STAGE_VERSION = "1.0.0"  # 1.0.0 (B9): evidence file JSON v2 + sealed audit events
DISCLAIMER = "Automated signals for review. Not a determination of authenticity."
FORMAT, VERSION = "lease-evidence-file", 2
BAND_NOTE = ("Review attention, not a decision about the applicant. Points of fired signals: under 3 low, 3 to 7 "
             "medium, 8 or more high; at most 10 points count per family of checks; high also needs one "
             "high-precision signal, or medium-precision signals from two families. Rules in observe mode count "
             "0 points.")
DECISION = {"label": "Landlord's decision and reason",
            "note": "Recorded by the landlord, in their own words. Not produced by LEASE."}
FOOTER_NOTE = "Audit log head (SHA-256). The log is tamper-evident, not tamper-proof."


def _dump(x):
    return x.model_dump(mode="json", by_alias=True) if hasattr(x, "model_dump") else dict(x)


def rule_statuses(signals: list[dict], catalogue: Iterable[str] = ()) -> dict:
    """Every rule once: fired if it fired on any document, else passed if it passed on one, else abstained; rules
    of the catalogue with no signal (no document of their kind) did not apply."""
    order = list(dict.fromkeys([*catalogue, *(s["ruleId"] for s in signals)]))
    seen: dict[str, set[str]] = {}
    for s in signals:
        seen.setdefault(s["ruleId"], set()).add(s["status"])
    out: dict[str, list[str]] = {"fired": [], "passed": [], "abstained": [], "notApplicable": []}
    for rid in order:
        st = seen.get(rid, set())
        key = ("fired" if "fired" in st else "passed" if "passed" in st else "abstained" if "abstained" in st
               else "notApplicable")
        out[key].append(rid)
    return out


def _rules_line(r: dict) -> str:
    n = sum(len(v) for v in r.values())
    line = (f"{n} rules ran, the same for every applicant: {len(r['fired'])} fired, {len(r['passed'])} passed, "
            f"{len(r['abstained'])} abstained")
    if r["notApplicable"]:
        line += f", {len(r['notApplicable'])} did not apply (no document of that kind)"
    return line + "."


def run(evaluation: dict, *, documents: Iterable[Document] = (), fields: Iterable[Field] = (),
        comparisons: Iterable[Comparison] = (), refused: Iterable[dict] = (), policy: dict | None = None,
        header: dict | None = None, generated_at: str = "", versions: dict | None = None) -> dict:
    """The evidence file for one application, audit events not yet sealed (see seal())."""
    docs = [_dump(d) for d in documents]
    flds = [_dump(f) for f in fields]
    comps = [_dump(c) for c in comparisons]
    refusals = [dict(r) for r in refused]
    assessment = _dump(evaluation["assessment"])
    comp, basis = evaluation["completeness"], evaluation["basis"]
    h = header or {}
    v = versions or {}
    rule_versions = dict(v.get("rules") or {})
    for s in assessment["signals"]:
        rule_versions.setdefault(s["ruleId"], s["ruleVersion"])
    statuses = rule_statuses(assessment["signals"], rule_versions)
    ref = h.get("ref") or "application"
    doc_type = {d["id"]: d["type"] for d in docs}
    events = (
        [{"type": "document_admitted", "ref": ref, "docType": d["type"], "sha256": d["sha256"]} for d in docs]
        + [{"type": "document_refused", "ref": ref, "code": r["code"],
            **({"purpose": r["purpose"]} if r.get("purpose") else {})} for r in refusals]
        + [{"type": "field_corrected", "ref": ref, "docType": doc_type.get(f["docId"]), "field": f["name"]}
           for f in flds if f.get("editedByUser")]
        + [{"type": "stage_run", "ref": ref, "stage": name, "version": ver}
           for name, ver in (v.get("stages") or {}).items()]
        + [{"type": "signals_run", "ref": ref, "ruleset": assessment["rulesetVersion"], "fired": statuses["fired"],
            "passed": statuses["passed"], "abstained": statuses["abstained"]}]
    )
    total = comp["total"]
    return {
        "format": FORMAT,
        "version": VERSION,
        "header": {"title": "Evidence file", "ref": h.get("ref") or "", "applicant": h.get("applicant") or "",
                   "unit": h.get("unit") or "", "policyVersion": (policy or {}).get("version"),
                   "ruleset": RULESET_VERSION, "generatedAt": generated_at},
        "disclaimer": DISCLAIMER,
        "completeness": {"complete": comp["complete"], "total": total,
                         "text": f"Evidence: {comp['complete']} of {total} complete" if total
                         else "Evidence: no documents required by a unit policy",
                         "missing": list(assessment["missing"]), "toCollect": [dict(x) for x in comp["toCollect"]]},
        "documents": docs,
        "refused": refusals,
        "fields": flds,
        "comparisons": comps,
        "signals": [s for s in assessment["signals"] if s["status"] == "fired"],
        "rules": {"ruleset": assessment["rulesetVersion"], **statuses, "line": _rules_line(statuses)},
        "assessment": assessment,
        "bandBasis": {"points": basis["points"], "families": basis["families"],
                      "strongEvidence": basis["strongEvidence"], "observed": list(basis["observed"]),
                      "note": BAND_NOTE},
        "versions": {"contract": CONTRACT_VERSION, "ruleset": RULESET_VERSION, "stages": dict(v.get("stages") or {}),
                     "rules": rule_versions},
        "decision": {**DECISION, "text": "", "date": ""},
        "audit": {"note": audit.NOTE, "prev": None, "events": events},
        "footer": {"auditHead": None, "auditEvents": 0, "note": FOOTER_NOTE},
    }


def seal(evidence: dict, *, at: str, audit_log: Iterable[dict] = ()) -> dict:
    """A copy of the evidence file whose audit events are sealed onto `audit_log` (genesis when empty), with the head
    hash and the whole log's event count in the footer."""
    log = list(audit_log)
    events = audit.append(log, evidence["audit"]["events"], at)
    return {**evidence, "audit": {**evidence["audit"], "prev": audit.head(log) or audit.GENESIS, "events": events},
            "footer": {**evidence["footer"], "auditHead": audit.head(events) or audit.head(log),
                       "auditEvents": len(log) + len(events)}}
