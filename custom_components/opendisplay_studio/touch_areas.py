"""
Where the touch areas of a picture are, and which one a point belongs to.

All places are pixels of the dashboard: before the picture is made smaller for the frame
of a display, and before it is turned for the display.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import product
from math import ceil, cos, floor, radians, sin
from typing import TYPE_CHECKING, Any, Final

from .items import DEBUG_GRID, TOUCH
from .odl import Box
from .pivots import given_point, own_degrees, turning_point
from .quarter_turn import overlap, turn_of_frames

if TYPE_CHECKING:
    from collections.abc import Collection, Mapping

    from .compiler import CompiledDashboard
    from .flatten import Placed
    from .margins import Fit
    from .quarter_turn import Point, Size

FINGERTIP_MM: Final = 9
# The known displays with touch have 230 pixels per inch. Some do not say so.
USUAL_PIXELS_PER_MM: Final = 230 / 25.4
# An area never gets larger than this share of the shorter side because of a finger.
MOST_OF_SIDE: Final = 1 / 4


@dataclass(frozen=True, slots=True)
class TouchArea:
    """What can be touched, as far as it is on the display."""

    item_id: str
    name: str
    # The upright box around what is seen of the item, after all turns.
    box: Box


def touch_areas(
    compiled: CompiledDashboard,
    failed: Collection[str],
    middles: Mapping[str, Mapping[str, float]],
    size: Size,
) -> tuple[TouchArea, ...]:
    """
    Return the touch areas of a picture in the order in which they are drawn.

    `failed` are the items that the renderer could not draw. `middles` says what the
    turned primitives turn about, see `async_find_middles`.
    """
    display = Box(0, 0, *size)
    areas = (
        TouchArea(
            placed.item["id"],
            placed.item[TOUCH]["name"],
            overlap(_seen_box(placed, compiled, middles), display),
        )
        for placed in compiled.touchable
        if placed.item["id"] not in failed
    )
    return tuple(area for area in areas if not area.box.is_empty)


def _seen_box(
    placed: Placed,
    compiled: CompiledDashboard,
    middles: Mapping[str, Mapping[str, float]],
) -> Box:
    """Return the upright box around an item where it is seen."""
    item_id = placed.item["id"]
    box = Box(**compiled.item_bounds[item_id])
    if placed.item.get("primitive", {}).get("type") == DEBUG_GRID:
        # It shows places of the display, so it is not turned with what it is in.
        return box
    element = compiled.measured_primitives.get(item_id)
    if element is not None and (degrees := own_degrees(element)):
        box = _turned_box(box, _own_point(element, box, middles.get(item_id)), degrees)
    return turn_of_frames(placed.turns).box(box)


def _own_point(
    element: dict[str, Any], box: Box, middle: Mapping[str, float] | None
) -> tuple[float, float]:
    """Return what a primitive turns about. Without a `middle` it is that of its box."""
    if middle is None:
        x, y = (box.x + box.right) / 2, (box.y + box.bottom) / 2
    else:
        x, y = middle["x"], middle["y"]
    return given_point(element) or turning_point(element, (x, y))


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


def fingertip(pixels_per_mm: float | None, fit: Fit | None, size: Size) -> int:
    """Return how many pixels of a dashboard a fingertip covers on a display."""
    pixels = FINGERTIP_MM * (pixels_per_mm or USUAL_PIXELS_PER_MM)
    if fit is not None:
        pixels /= fit.scale
    return min(round(pixels), floor(min(size) * MOST_OF_SIDE))


def reach_of(box: Box, size: Size, finger: int) -> Box:
    """Return a box made at least as large as a finger, evenly, but on the display."""
    width, height = max(box.width, finger), max(box.height, finger)
    x = box.x - (width - box.width) // 2
    y = box.y - (height - box.height) // 2
    return Box(
        max(0, min(x, size[0] - width)),
        max(0, min(y, size[1] - height)),
        width,
        height,
    )


def area_at(
    areas: tuple[TouchArea, ...], point: Point, size: Size, finger: int
) -> TouchArea | None:
    """
    Return the area that a pixel belongs to, if there is one.

    It is the one that is drawn last there. Only where none is, a small area counts as
    large as a finger, so it takes nothing away from its neighbor.
    """
    touched = Box(*point, 1, 1)
    from_top = areas[::-1]
    for area in from_top:
        if not overlap(area.box, touched).is_empty:
            return area
    near = [
        area
        for area in from_top
        if not overlap(reach_of(area.box, size, finger), touched).is_empty
    ]
    return min(near, key=lambda area: _distance(area.box, point), default=None)


def _distance(box: Box, point: Point) -> int:
    """Return the square of the way from a pixel to the nearest one of a box."""
    x, y = point
    across = max(box.x - x, 0, x - box.right + 1)
    down = max(box.y - y, 0, y - box.bottom + 1)
    return across**2 + down**2
