"""Measure and fit text with the libraries that draw it, so both agree to the pixel."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, Final

import odl_layout  # type: ignore[import-untyped]
from odl_renderer import TextMetrics  # type: ignore[import-untyped]

from .measure import text_lines
from .odl import Box
from .primitives import DEFAULT_PRIMITIVES
from .quarter_turn import frame_point
from .render_warnings import Shortage

# The least a text can shrink to when it does not say so itself.
_SMALLEST_SIZE: Final[int] = DEFAULT_PRIMITIVES.field("text", "min_size")["min"]


def _drawn_box(element: dict[str, Any], metrics: Any) -> Box:
    """
    Return where the renderer's exact text layout puts a text of `metrics`.

    It rounds the middle down, unlike the boxes of `measure.py`.
    """
    across, down = element.get("anchor") or "la"
    left = element["x"]
    top = element["y"]
    match across:
        case "m":
            left -= metrics.width // 2
        case "r":
            left -= metrics.width
    match down:
        case "m":
            top -= metrics.height // 2
        case "s":
            top -= metrics.baseline
        case "b" | "d":
            top -= metrics.height
    return Box(left, top, max(1, metrics.width), max(1, metrics.height))


def _shortages(overflows: Iterable[Any]) -> tuple[Shortage, ...]:
    return tuple(
        Shortage(overflow.axis, overflow.available, overflow.required)
        for overflow in overflows
    )


def has_box(element: dict[str, Any]) -> bool:
    """Return whether an element is a text that shrinks to a box of its own."""
    return element.get("fit_height") is not None


def without_box(element: dict[str, Any]) -> dict[str, Any]:
    """Return an element without the box that only Studio knows."""
    if not has_box(element) and "min_size" not in element:
        return element
    return DEFAULT_PRIMITIVES.without_studio_fields(element)


@dataclass(frozen=True, slots=True)
class FittedText:
    """A text element to draw, the pixels it takes and where its room was too small."""

    element: dict[str, Any]
    box: Box
    shortages: tuple[Shortage, ...]


def fit_to_box(element: dict[str, Any], texts: odl_layout.TextMeasurer) -> FittedText:
    """
    Return a text that `has_box` in the largest size with which it fits there.

    The box is the one of the element and not that of its letters. One line without
    color markup is drawn as without a box, so that it stays where it is if it fits.
    """
    height = element["fit_height"]
    smallest = element.get("min_size") or _SMALLEST_SIZE
    plain = without_box(element)
    fit = texts.fit(plain, None, height, min_size=smallest)
    drawn = {**plain, "size": fit.size}
    is_colored = plain.get("parse_colors") and "max_width" in plain
    if is_colored or len(fit.metrics.lines) > 1 or len(text_lines(drawn)) > 1:
        # Without its exact layout the renderer breaks lines by other rules, and
        # counts color markup as letters.
        drawn = fit.element
    width = plain.get("max_width") or fit.metrics.width
    box = _drawn_box(plain, TextMetrics(width, height, lines=()))
    if plain.get("rotation"):
        # About the middle of its letters it would leave the box with a new text.
        drawn["pivot"] = list(frame_point(box))
    return FittedText(drawn, box, _shortages(fit.overflows))


class TextFitter:
    """
    Fits `text` elements into the room they have, for one render of a dashboard.

    For code that places text and must know its size: the anchors that need it, and text
    that shrinks to its box. Text in an automatic container is measured the same way,
    but gets its place, and its box, from `frame_primitives.py`.
    A text that Studio already draws without it keeps its own pixels and is measured by
    `measure.py`.

    Create one per render, in the executor, and use it there: it reads font files. The
    names of fonts must already be resolved to installed ones, see `font_fallback.py`.
    """

    def __init__(self, font_directories: list[str]) -> None:
        """Look for fonts in `font_directories`, the folders the renderer is given."""
        self._measurer = odl_layout.TextMeasurer(font_directories)

    def fit(
        self,
        element: dict[str, Any],
        *,
        width: int | None = None,
        height: int | None = None,
        min_size: int | None = None,
    ) -> FittedText:
        """
        Return `element` as it must be drawn to take the pixels it was measured with.

        `width` and `height` limit the text beside its own `max_width`. With a
        `min_size` a text that does not fit is drawn smaller, but not below it.
        """
        fit = self._measurer.fit(element, width, height, min_size=min_size)
        return FittedText(
            fit.element, _drawn_box(element, fit.metrics), _shortages(fit.overflows)
        )

    def fit_to_own_box(self, element: dict[str, Any]) -> FittedText:
        """Return a text that `has_box` as `fit_to_box()` does."""
        return fit_to_box(element, self._measurer)
