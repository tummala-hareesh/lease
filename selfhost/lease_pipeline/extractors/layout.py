"""Lines, column segments and regex-to-bbox mapping over a text layer (fixtures_gen.textlayer shape: pages[].words[]
with `text` and `bbox` [x0, top, x1, bottom], top-left origin; {x0, y0, x1, y1} keys are accepted too).

Mirrored line for line by js/pipeline/layout.js; the parity test (test_extract_parity.py) runs both on every fixture
and requires identical Field JSON. Keep the arithmetic and the order of operations the same on both sides, and keep
regexes in the subset both engines read alike (ASCII classes, no \\w next to accented letters, no lookbehind).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

LINE_WINDOW = 3  # a word may join one of the last 3 lines opened on its page
SEG_GAP_MIN = 6.0  # a horizontal gap wider than max(6 pt, 0.45 x word height) starts a new column segment
SEG_GAP_RATIO = 0.45


@dataclass(frozen=True)
class Word:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    page: int
    ocr_line: int | None = None  # OCR layers only (lease_pipeline.ocr): the engine's text line the word came from


@dataclass
class Segment:
    words: list[Word]

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    @property
    def x0(self) -> float:
        return self.words[0].x0

    @property
    def x1(self) -> float:
        return self.words[-1].x1

    @property
    def bbox(self) -> tuple[float, float, float, float]:
        return union(self.words)


@dataclass
class Line:
    page: int
    words: list[Word] = field(default_factory=list)
    segments: list[Segment] = field(default_factory=list)

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    @property
    def y0(self) -> float:
        return self.words[0].y0

    @property
    def y1(self) -> float:
        return self.words[0].y1

    @property
    def bbox(self) -> tuple[float, float, float, float]:
        return union(self.words)


def union(words: list[Word]) -> tuple[float, float, float, float]:
    return (min(w.x0 for w in words), min(w.y0 for w in words), max(w.x1 for w in words), max(w.y1 for w in words))


def _box(w: dict) -> tuple[float, float, float, float]:
    b = w.get("bbox")
    return (b[0], b[1], b[2], b[3]) if b is not None else (w["x0"], w["y0"], w["x1"], w["y1"])


def build_lines(layer: dict) -> list[Line]:
    out: list[Line] = []
    for pg in layer.get("pages", []):
        n = pg["page"]
        words = [Word(w["text"], *_box(w), n, w.get("line")) for w in pg.get("words", []) if w["text"].strip()]
        words.sort(key=lambda w: (w.y0, w.x0))
        lines: list[Line] = []
        for w in words:
            cy = (w.y0 + w.y1) / 2
            target = None
            for ln in lines[-LINE_WINDOW:]:
                f = ln.words[0]
                if abs(cy - (f.y0 + f.y1) / 2) <= max(2.0, 0.35 * (f.y1 - f.y0)):
                    target = ln
                    break
            if target is None:
                target = Line(n)
                lines.append(target)
            target.words.append(w)
        for ln in lines:
            ln.words.sort(key=lambda w: w.x0)
            seg = [ln.words[0]]
            for prev, w in zip(ln.words, ln.words[1:]):
                same_ocr_line = prev.ocr_line is not None and prev.ocr_line == w.ocr_line
                if not same_ocr_line and w.x0 - prev.x1 > max(SEG_GAP_MIN, SEG_GAP_RATIO * (w.y1 - w.y0)):
                    ln.segments.append(Segment(seg))
                    seg = []
                seg.append(w)
            ln.segments.append(Segment(seg))
        out.extend(lines)
    return out


class Text:
    """Words joined into one string (" " inside a line, `sep` between lines) with offsets back to the words."""

    def __init__(self, lines: list[Line] | list[Segment], sep: str = " "):
        self.text = ""
        self.spans: list[tuple[int, int, Word]] = []
        for i, ln in enumerate(lines):
            if i:
                self.text += sep
            for j, w in enumerate(ln.words):
                if j:
                    self.text += " "
                self.spans.append((len(self.text), len(self.text) + len(w.text), w))
                self.text += w.text

    def words(self, start: int, end: int) -> list[Word]:
        return [w for s, e, w in self.spans if s < end and e > start]

    def search(self, rx: re.Pattern, group: int = 1) -> Hit | None:
        m = rx.search(self.text)
        if not m or m.group(group) is None:
            return None
        s, e = m.span(group)
        ws = self.words(s, e)
        return Hit(m.group(group), ws) if ws else None


@dataclass
class Hit:
    value: str
    words: list[Word]

    @property
    def page(self) -> int:
        return self.words[0].page

    @property
    def bbox(self) -> tuple[float, float, float, float]:
        return union(self.words)


def seg_hit(seg: Segment, rx: re.Pattern, group: int = 1) -> Hit | None:
    return Text([seg]).search(rx, group)


# ---- shared value patterns

MONEY = r"-?\$?\d{1,3}(?:,\d{3})*\.\d{2}"
MONTHS = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?"
DATE = (r"(?:\d{4}-\d{2}-\d{2}|\d{4}/\d{2}/\d{2}|\d{1,2} " + MONTHS + r" \d{4}|" + MONTHS + r" \d{1,2}, \d{4})")
MONEY_RX = re.compile(r"^" + MONEY + r"$")
DATE_RX = re.compile(r"^" + DATE + r"$", re.I)


def below(lines: list[Line], label: Line, seg: Segment, max_gap: float = 20.0) -> Segment | None:
    """The segment directly under `seg` (same left edge +-4 pt) in the next line(s) of the same page."""
    for ln in lines:
        if ln.page != label.page or ln.y0 <= label.y1 - 1 or ln.y0 > label.y1 + max_gap:
            continue
        for s in ln.segments:
            if abs(s.x0 - seg.x0) <= 4:
                return s
    return None


def line_of(lines: list[Line], seg: Segment) -> Line:
    return next(ln for ln in lines if any(s is seg for s in ln.segments))
