"""Find what the renderer turns an element about, and keep quarter turns sharp."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from math import floor
from typing import Any, Final

from .flatten import translate_elements, without_turn
from .quarter_turn import is_plain_number
from .rendering import InkBox

type Element = dict[str, Any]
# Returns where the `element` leaves ink in a picture, or None if it draws nothing.
type MeasureInk = Callable[..., Awaitable[InkBox | None]]

# Their ink depends on a download or on recorded history, which is not worth fetching
# only for this; the editor turns these about the middle of their box. A diagram always
# lies below the element before it.
UNMEASURED_TYPES: Final = frozenset({"dlimg", "plot", "diagram"})
# So does an element with none of these, and then nobody knows its place here.
PLACE_KEYS: Final = frozenset({"y", "y_start", "points"})


def whole_pivot(middle: tuple[float, float]) -> tuple[int, int] | None:
    """
    Return the whole pixel that keeps a quarter turn sharp, or None without a need.

    The renderer turns about the middle of the ink. With one odd side that is half a
    pixel off in just one direction, so all turned pixels lie between two others. The
    renderer mixes these, which is soft on a display.
    """
    x, y = middle
    if (x + y) % 1 == 0:
        return None
    return floor(x), floor(y)


async def async_sharp(
    element: Element, measure: MeasureInk, margin: int = 0
) -> Element:
    """
    Return the element, with a pivot if a quarter turn would make it soft.

    The picture that `measure` draws has a `margin` that is not in the coordinates of
    the element.
    """
    if not _is_quarter_turn(element) or not _can_get_pivot(element):
        return element
    ink = await async_ink(element, measure, (margin, margin))
    pivot = ink and whole_pivot(middle_of(ink))
    return element if pivot is None else {**element, "pivot": list(pivot)}


def own_degrees(element: Element) -> float | None:
    """Return by how much an element is turned, or None if that is no number."""
    try:
        return float(element.get("rotation") or 0)
    except OverflowError, TypeError, ValueError:
        return None  # The renderer says what is wrong with it.


def _is_quarter_turn(element: Element) -> bool:
    """Whether an element is turned by 90 or 270 degrees, in either direction."""
    degrees = own_degrees(element)
    return degrees is not None and degrees % 180 == 90


def _can_get_pivot(element: Element) -> bool:
    """Whether an element has no pivot, and its ink shows where that has to be."""
    return (
        element.get("pivot") is None
        # It would be mirrored about the pivot too.
        and not element.get("mirror")
        and element["type"] not in UNMEASURED_TYPES
        and not PLACE_KEYS.isdisjoint(element)
    )


def middle_of(ink: InkBox) -> tuple[float, float]:
    """Return the middle of what an element draws."""
    left, top, right, bottom = ink
    return (left + right) / 2, (top + bottom) / 2


def turning_point(element: Element, middle: tuple[float, float]) -> tuple[float, float]:
    """Return what an element turns about: the middle of its ink, or a whole pixel."""
    whole = whole_pivot(middle) if _is_quarter_turn(element) else None
    return whole or middle


def given_point(element: Element) -> tuple[float, float] | None:
    """Return the point that an element says it turns about, if it gives two numbers."""
    pivot = element.get("pivot")
    if not isinstance(pivot, list | tuple) or len(pivot) != 2:
        return None
    x, y = pivot
    return (x, y) if is_plain_number(x) and is_plain_number(y) else None


async def async_ink(
    element: Element, measure: MeasureInk, move: tuple[int, int]
) -> InkBox | None:
    """Return where an element leaves ink, which is measured after a move."""
    upright = without_turn(element)
    if any(move):
        [upright] = translate_elements([upright], *move)
    ink = await measure(element=upright)
    if ink is None:
        return None
    (x, y), (left, top, right, bottom) = move, ink
    return left - x, top - y, right - x, bottom - y


async def async_find_middles(
    turned: dict[str, Element],
    measure: MeasureInk,
    margin: int,
    moves: dict[str, tuple[int, int]] | None = None,
) -> dict[str, dict[str, float]]:
    """
    Return the middle of the ink of each primitive, in display coordinates.

    That is what it turns about, and not the middle of the box the editor measures: a
    line of text has room above and below its letters. The editor rounds it for a
    quarter turn, because the exact one counts for another angle. `measure` draws with
    the preview's margin, so what hangs out of the display counts the way it does in
    the editor. Only what has one of the `moves` is measured somewhere else.
    """
    moves = moves or {}
    middles: dict[str, dict[str, float]] = {}
    for item_id, element in turned.items():
        if element["type"] in UNMEASURED_TYPES:
            continue
        move = moves.get(item_id, (margin, margin))
        ink = await async_ink(element, measure, move)
        if ink is None:
            continue
        x, y = middle_of(ink)
        middles[item_id] = {"x": x, "y": y}
    return middles
