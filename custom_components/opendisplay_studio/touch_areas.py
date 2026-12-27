"""
Where the touch areas of a picture are, and which one a point belongs to.

All places are pixels of the dashboard: before the picture is made smaller for the frame
of a display, and before it is turned for the display.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Final

from .items import DEBUG_GRID, TOUCH
from .odl import Box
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
# A finger never counts as more than this part, one quarter, of the shorter side.
MOST_OF_SIDE: Final = 4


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
    own_turned: Mapping[str, Box],
    size: Size,
) -> tuple[TouchArea, ...]:
    """
    Return the touch areas of a picture in the order in which they are drawn.

    `failed` are the items that the renderer could not draw. `own_turned` says
    where primitives with a turn of their own are seen, see `TurnedItems`.
    """
    display = Box(0, 0, *size)
    areas = (
        TouchArea(
            placed.item["id"],
            placed.item[TOUCH]["name"],
            overlap(_seen_box(placed, compiled, own_turned), display),
        )
        for placed in compiled.touchable
        if placed.item["id"] not in failed
    )
    return tuple(area for area in areas if not area.box.is_empty)


def _seen_box(
    placed: Placed, compiled: CompiledDashboard, own_turned: Mapping[str, Box]
) -> Box:
    """Return the upright box around an item where it is seen."""
    item_id = placed.item["id"]
    if item_id in own_turned:
        return own_turned[item_id]
    box = Box(**compiled.item_bounds[item_id])
    if placed.item.get("primitive", {}).get("type") == DEBUG_GRID:
        # It shows places of the display, so it is not turned with what it is in.
        return box
    return turn_of_frames(placed.turns).box(box)


def fingertip(pixels_per_mm: float | None, fit: Fit | None, size: Size) -> int:
    """Return how many pixels of a dashboard a fingertip covers on a display."""
    pixels = FINGERTIP_MM * (pixels_per_mm or USUAL_PIXELS_PER_MM)
    if fit is not None:
        pixels /= fit.scale
    return round(min(pixels, min(size) // MOST_OF_SIDE))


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
