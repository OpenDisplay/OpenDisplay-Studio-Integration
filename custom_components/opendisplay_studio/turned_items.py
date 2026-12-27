"""Turn what turned Inklets and containers draw, at its place in a picture."""

from __future__ import annotations

from math import ceil
from typing import TYPE_CHECKING, Any, Final

from .measure import primitive_box, union
from .odl import Box
from .quarter_turn import combined_turn, frame_point, is_plain_number, turned_element
from .renderer_defaults import RENDERER_DEFAULTS
from .validation import size_limit

if TYPE_CHECKING:
    from .compiler import CompiledDashboard
    from .margins import Fit
    from .quarter_turn import Point, Size

# Letters and round shapes can reach a little out of the box that is measured for them.
INK_ROOM: Final = 2
# Their parts have whole pixels, so one that is made smaller can stay larger than its
# place.
TYPES_WITH_PARTS: Final = frozenset({"qrcode", "rectangle_pattern"})


def _with_ink(bounds: Box, element: dict[str, Any]) -> Box:
    """Return the box of an item with room for all that one of its elements draws."""
    edge = element.get("stroke_width")
    if element["type"] == "line":
        # Its box is only as wide as its places. Half of the width would be enough.
        edge = element.get("width", 1)
    room = INK_ROOM + (ceil(abs(edge)) if is_plain_number(edge) else 0)
    return Box(
        bounds.x - room,
        bounds.y - room,
        bounds.width + 2 * room,
        bounds.height + 2 * room,
    )


def _with_parts(bounds: Box, element: dict[str, Any]) -> Box:
    """Return the box of an item that was made smaller with all parts of an element."""
    kind = element["type"]
    if kind not in TYPES_WITH_PARTS:
        return bounds
    try:
        return union([bounds, primitive_box(RENDERER_DEFAULTS[kind] | element, (0, 0))])
    except ArithmeticError, LookupError, TypeError, ValueError:
        return bounds  # The renderer says what is wrong with it.


def margin_with_room(compiled: CompiledDashboard, size: Size, margin: int) -> int:
    """
    Return the margin of a picture, larger than `margin` if something turned needs it.

    The renderer draws an element upright before it turns it, and cuts off what is
    outside of the picture. A strip that stands along the longer side of a display can
    be too wide for that. One pixel more at each edge is for a whole point to turn it
    about.

    There is room for the largest frame that can be stored. A pattern, or what an Inklet
    draws, can be much larger. It may lose its ends, or the picture would need too much
    memory.
    """
    if not compiled.turns:
        return margin
    needed = [margin]
    for item_id, element in zip(compiled.element_items, compiled.elements, strict=True):
        if item_id in compiled.turns:
            box = _with_ink(Box(**compiled.item_bounds[item_id]), element)
            sides = zip((box.width, box.height), size, strict=True)
            needed += [
                ceil((min(side, size_limit(shown) + 2 * INK_ROOM) - shown) / 2) + 1
                for side, shown in sides
            ]
    return max(needed)


class TurnedItems:
    """The turned items of a dashboard, at their places in one picture of it."""

    def __init__(
        self, compiled: CompiledDashboard, size: Size, margin: int, fit: Fit | None
    ) -> None:
        """Take the size of the display, and the margin and the fit of the picture."""
        self._margin = margin
        self._fit = fit
        self._picture_size = (size[0] + 2 * margin, size[1] + 2 * margin)
        # The points are made smaller here, once for all elements of an item, so that
        # these stay together.
        self._turns = {
            item_id: combined_turn(
                (self._in_picture(frame_point(frame)), degrees)
                for frame, degrees in turns
            )
            for item_id, turns in compiled.turns.items()
        }
        self._bounds = {
            item_id: self._box_in_picture(Box(**compiled.item_bounds[item_id]))
            for item_id in compiled.turns
        }

    def turned(self, item_id: str, element: dict[str, Any]) -> dict[str, Any]:
        """Return an element of an item as it is drawn, turned if the item is."""
        turn = self._turns.get(item_id)
        if turn is None:
            return element
        bounds = self._bounds[item_id]
        if self._fit is not None:
            bounds = _with_parts(bounds, element)
        bounds = _with_ink(bounds, element)
        return turned_element(element, turn, bounds, self._picture_size)

    def _in_picture(self, point: Point) -> Point:
        x, y = point
        if self._fit is not None:
            x, y = self._fit.across(x), self._fit.down(y)
        return x + self._margin, y + self._margin

    def _box_in_picture(self, box: Box) -> Box:
        x, y = self._in_picture((box.x, box.y))
        right, bottom = self._in_picture((box.right, box.bottom))
        return Box(x, y, right - x, bottom - y)
