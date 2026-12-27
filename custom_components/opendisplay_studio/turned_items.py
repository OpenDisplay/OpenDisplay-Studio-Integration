"""Turn what turned Inklets and containers draw, at its place in a picture."""

from __future__ import annotations

from math import ceil
from typing import TYPE_CHECKING, Any, Final

from .odl import Box
from .quarter_turn import combined_turn, frame_point, is_plain_number, turned_element

if TYPE_CHECKING:
    from .compiler import CompiledDashboard
    from .margins import Fit
    from .quarter_turn import Point, Size

# Letters and round shapes can reach a little out of the box that is measured for them.
INK_ROOM: Final = 2


def _with_ink(bounds: Box, element: dict[str, Any]) -> Box:
    """Return the box of an item with room for all that one of its elements draws."""
    room = INK_ROOM
    width = element.get("width", 1)
    # The places of a line are in its middle, and an Inklet can make it of any width.
    if element["type"] == "line" and is_plain_number(width):
        room += min(ceil(abs(width) / 2), bounds.width + bounds.height)
    return Box(
        bounds.x - room,
        bounds.y - room,
        bounds.width + 2 * room,
        bounds.height + 2 * room,
    )


def margin_with_room(compiled: CompiledDashboard, size: Size, margin: int) -> int:
    """
    Return the margin of a picture, larger than `margin` if something turned needs it.

    The renderer draws an element upright before it turns it, and cuts off what is
    outside of the picture. A strip that stands along the longer side of a display can
    be too wide for that. One pixel more at each edge is for a whole point to turn it
    about.
    """
    if not compiled.turns:
        return margin
    needed = [margin]
    for item_id, element in zip(compiled.element_items, compiled.elements, strict=True):
        if item_id in compiled.turns:
            box = _with_ink(Box(**compiled.item_bounds[item_id]), element)
            sides = zip((box.width, box.height), size, strict=True)
            needed += [ceil((side - shown) / 2) + 1 for side, shown in sides]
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
        bounds = _with_ink(self._bounds[item_id], element)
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
