"""Turn what turned Inklets and containers draw, at its place in a picture."""

from __future__ import annotations

from functools import partial
from itertools import product
from math import ceil, cos, floor, radians, sin
from typing import TYPE_CHECKING, Any, Final

from .flatten import translate_elements, without_turn
from .measure import primitive_box, union
from .odl import Box
from .pivots import (
    PLACE_KEYS,
    UNMEASURED_TYPES,
    async_ink,
    own_degrees,
    turning_point,
)
from .quarter_turn import (
    QUARTER,
    Turn,
    combined_turn,
    corner_of,
    frame_point,
    is_plain_number,
    turned_element,
    way_inside,
)
from .renderer_defaults import RENDERER_DEFAULTS
from .validation import size_limit

if TYPE_CHECKING:
    from .compiler import CompiledDashboard
    from .margins import Fit
    from .pivots import MeasureInk
    from .quarter_turn import Point, Size
    from .rendering import InkBox

# Letters and round shapes can reach a little out of the box that is measured for them.
INK_ROOM: Final = 2
# Their parts have whole pixels, so one that is made smaller can stay larger than its
# place.
TYPES_WITH_PARTS: Final = frozenset({"qrcode", "rectangle_pattern"})
# Their ink depends on recorded history or on the element before them.
TYPES_WITHOUT_INK: Final = frozenset({"plot", "diagram"})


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


def _measured_box(element: dict[str, Any]) -> InkBox | None:
    """Return the edges of an element as its fields say, or None if they do not."""
    defaults = RENDERER_DEFAULTS.get(element["type"], {})
    try:
        box = primitive_box(defaults | element, (0, 0))
        edges = (box.x, box.y, box.right, box.bottom)
        # Studio does not know the box of every type.
        is_known = not box.is_empty and all(map(is_plain_number, edges))
    except ArithmeticError, LookupError, TypeError, ValueError:
        return None  # The renderer says what is wrong with it.
    return edges if is_known else None


def _with_parts(bounds: Box, element: dict[str, Any]) -> Box:
    """Return the box of an item that was made smaller with all parts of an element."""
    if element["type"] not in TYPES_WITH_PARTS or not (ink := _measured_box(element)):
        return bounds
    x, y, right, bottom = ink
    return union([bounds, Box(x, y, right - x, bottom - y)])


def _given_point(element: dict[str, Any]) -> tuple[float, float] | None:
    """Return the point that an element says it turns about, if it gives two numbers."""
    pivot = element.get("pivot")
    if not isinstance(pivot, list | tuple) or len(pivot) != 2:
        return None
    x, y = pivot
    return (x, y) if is_plain_number(x) and is_plain_number(y) else None


def _turned_box(box: Box, point: tuple[float, float], degrees: float) -> Box:
    """Return the whole pixels around a box that is turned clockwise about a point."""
    middle_x, middle_y = point
    cosine, sine = cos(radians(degrees)), sin(radians(degrees))
    corners = [
        (
            middle_x + (x - middle_x) * cosine - (y - middle_y) * sine,
            middle_y + (x - middle_x) * sine + (y - middle_y) * cosine,
        )
        for x, y in product((box.x, box.right), (box.y, box.bottom))
    ]
    # Not exact, a quarter turn could take in one pixel more.
    across, down = (
        [round(place, 6) for place in axis] for axis in zip(*corners, strict=True)
    )
    x, y = floor(min(across)), floor(min(down))
    return Box(x, y, ceil(max(across)) - x, ceil(max(down)) - y)


def _turned_in_place(
    element: dict[str, Any], turn: Turn, own: float, point: tuple[float, float] | None
) -> dict[str, Any]:
    """
    Return an element turned about its own point, after that has moved with the item.

    So a mirrored element stays right, because it is mirrored about the same point. The
    place is up to a pixel beside. An element whose point is unknown is not moved.
    """
    move = (0, 0)
    if point is not None:
        x, y = turn.point(point)
        move = floor(x - point[0]), floor(y - point[1])
    [moved] = translate_elements([element], *move)
    return {**moved, "rotation": own + turn.degrees}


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
        self,
        compiled: CompiledDashboard,
        size: Size,
        margin: int,
        fit: Fit | None,
        measure: MeasureInk,
    ) -> None:
        """
        Take the size of the display, and the margin and the fit of the picture.

        `measure` finds the ink of an element in that picture.
        """
        self._measure = measure
        self._history = compiled.history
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

    def __contains__(self, item_id: str) -> bool:
        """Whether an item is turned or in something turned."""
        return item_id in self._turns

    async def async_turned(
        self,
        item_id: str,
        element: dict[str, Any],
        loaded: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """
        Return an element of a turned item as it is drawn, with its own turn too.

        `loaded` is the same element with its picture, if `element` has only an address.
        """
        turn, bounds = self._turns[item_id], self._bounds[item_id]
        if self._fit is not None:
            bounds = _with_parts(bounds, element)
        bounds = _with_ink(bounds, element)
        own = own_degrees(element)
        if own is None:
            return element
        if not own and not element.get("mirror"):
            return turned_element(element, turn, bounds, self._picture_size)
        given = _given_point(element)
        point = given or await self._async_middle(loaded or element, bounds)
        is_exact = (
            own % QUARTER == 0
            and not element.get("mirror")
            and (given or element.get("pivot") is None)
        )
        if point is not None and is_exact:
            own_turn = Turn.about(point, int(own))
            upright = without_turn(element)
            return turned_element(
                upright, turn.after(own_turn), bounds, self._picture_size
            )
        return _turned_in_place(element, turn, own, point)

    async def async_seen_box(
        self, box: Box, before: dict[str, Any], drawn: dict[str, Any]
    ) -> Box:
        """
        Return where the box of a primitive with a turn of its own is seen.

        `before` is its element in the picture before all turns, and `drawn` the one
        that the renderer gets. So the box goes and turns with it, whatever decided
        that. Both boxes are in pixels of the dashboard.
        """
        start, end = corner_of(before) or (0, 0), corner_of(drawn) or (0, 0)
        moved = self._box_in_picture(box).moved(end[0] - start[0], end[1] - start[1])
        point = _given_point(drawn)
        if point is None:
            measure = self._measure
            if drawn["type"] == "plot":
                measure = partial(measure, history=self._history)
            ink = await async_ink(drawn, measure, (0, 0))
            x, y, right, bottom = ink or (moved.x, moved.y, moved.right, moved.bottom)
            point = (x + right) / 2, (y + bottom) / 2
        turned = _turned_box(moved, point, own_degrees(drawn) or 0)
        return self._on_dashboard(turned)

    def moves_inside(self, elements: dict[str, dict[str, Any]]) -> dict[str, Point]:
        """Return the moves from the display to where these are measured, if turned."""
        moves = {}
        for item_id, element in elements.items():
            if item_id in self:
                bounds = _with_ink(self._bounds[item_id], element)
                x, y = way_inside(bounds, self._picture_size)
                moves[item_id] = x + self._margin, y + self._margin
        return moves

    async def _async_middle(
        self, element: dict[str, Any], bounds: Box
    ) -> tuple[float, float] | None:
        """Return what an element without a point turns about, if it can be known."""
        if PLACE_KEYS.isdisjoint(element):
            return None
        ink = None
        if element["type"] not in TYPES_WITHOUT_INK:
            # All of it has to be in the picture that is measured.
            move = way_inside(bounds, self._picture_size)
            ink = await async_ink(element, self._measure, move)
        if ink is None and element["type"] in UNMEASURED_TYPES:
            ink = _measured_box(element)
        return ink and turning_point(element, ink)

    def _in_picture(self, point: Point) -> Point:
        x, y = point
        if self._fit is not None:
            x, y = self._fit.across(x), self._fit.down(y)
        return x + self._margin, y + self._margin

    def _on_dashboard(self, box: Box) -> Box:
        """Return the pixels of the dashboard that a box in the picture touches."""
        box = box.moved(-self._margin, -self._margin)
        if self._fit is None:
            return box
        window, (width, height) = self._fit.window, self._fit.size
        across, down = width / window.width, height / window.height
        x, y = floor((box.x - window.x) * across), floor((box.y - window.y) * down)
        right = ceil((box.right - window.x) * across)
        bottom = ceil((box.bottom - window.y) * down)
        return Box(x, y, right - x, bottom - y)

    def _box_in_picture(self, box: Box) -> Box:
        x, y = self._in_picture((box.x, box.y))
        right, bottom = self._in_picture((box.right, box.bottom))
        return Box(x, y, right - x, bottom - y)
