"""Hash-chained audit log (ADR-006 6a), the Python twin of js/audit.js: same entry shape, same chain, same hashes.

    entry = {seq, at, type, ref, ...event, prev, hash}
    hash  = hex sha256(prev + canonical_json(entry without hash)), prev = previous entry's hash (genesis: 64 zeros)

Tamper-evident, not tamper-proof: whoever holds the log can rewrite all of it; the chain shows an edit, a deletion or
a reordering after an entry was sealed, and an exported head hash pins what existed then. Events carry ids, types,
hashes and counts only, never personal data.
"""
from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable

GENESIS = "0" * 64
NOTE = ("Hash-chained audit log: tamper-evident, not tamper-proof. Each hash is SHA-256 of the previous hash followed "
        "by the event (keys sorted, without its hash). No personal data.")


def canonical_json(v) -> str:
    """js/audit.js canonicalJSON: keys sorted, no spaces, numbers as JavaScript prints them (2.0 -> 2)."""
    if isinstance(v, dict):
        return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + canonical_json(v[k]) for k in sorted(v)) + "}"
    if isinstance(v, (list, tuple)):
        return "[" + ",".join(canonical_json(x) for x in v) + "]"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return json.dumps(v, ensure_ascii=False)


def entry_hash(entry: dict) -> str:
    rest = {k: v for k, v in entry.items() if k != "hash"}
    return hashlib.sha256(((entry.get("prev") or "") + canonical_json(rest)).encode("utf-8")).hexdigest()


def sealed(entry: dict) -> bool:
    return isinstance(entry.get("hash"), str) and bool(entry["hash"])


def head(log: Iterable[dict]) -> str | None:
    hashes = [e["hash"] for e in log if sealed(e)]
    return hashes[-1] if hashes else None


def next_seq(log: list[dict]) -> int:
    seqs = [e["seq"] for e in log if isinstance(e.get("seq"), int)]
    return max([*seqs, len(log)]) + 1


def append(log: list[dict], events: Iterable[dict], at: str) -> list[dict]:
    """New sealed entries for `events`, chained onto `log` (not modified). Same as appendAudit + sealAudit in JS."""
    prev = head(log) or GENESIS
    seq = next_seq(log)
    out = []
    for ev in events:
        e = {"seq": seq, "at": at,
             **{k: v for k, v in ev.items() if k not in ("seq", "at", "prev", "hash")}, "prev": prev}
        e["hash"] = entry_hash(e)
        out.append(e)
        prev, seq = e["hash"], seq + 1
    return out


def verify(log: list[dict], prev: str = GENESIS) -> dict:
    """{ok, brokenAt, sealed, head}: walks the chain from `prev` (genesis for a whole log)."""
    n = 0
    for i, e in enumerate(log):
        if not sealed(e) or e.get("prev") != prev or entry_hash(e) != e["hash"]:
            return {"ok": False, "brokenAt": i, "sealed": n, "head": head(log)}
        prev, n = e["hash"], n + 1
    return {"ok": True, "brokenAt": None, "sealed": n, "head": head(log)}
