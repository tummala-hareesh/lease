"""Collects contract Fields for one document (first value of a name wins unless `repeat`)."""
from __future__ import annotations

from ..contract import Field
from .layout import Hit, Segment, Word, union


class Out:
    def __init__(self, doc_id: str, extractor: str):
        self.doc_id, self.extractor = doc_id, extractor
        self.fields: list[Field] = []
        self._names: set[str] = set()

    def put(self, name: str, value, words: list[Word] | None, *, repeat: bool = False, extractor: str | None = None,
            confidence: float = 1.0) -> None:
        if name in self._names and not repeat:
            return
        self._names.add(name)
        self.fields.append(Field(doc_id=self.doc_id, name=name, value=value,
                                 page=words[0].page if words else None,
                                 bbox=union(words) if words else None,
                                 extractor=extractor or self.extractor, confidence=confidence))

    def add(self, name: str, hit: Hit | None, **kw) -> None:
        if hit is not None:
            self.put(name, hit.value, hit.words, **kw)

    def add_seg(self, name: str, seg: Segment, **kw) -> None:
        self.put(name, seg.text, seg.words, **kw)

    def drop(self, name: str) -> None:
        self.fields = [f for f in self.fields if f.name != name]
        self._names.discard(name)

    def has(self, name: str) -> bool:
        return name in self._names
