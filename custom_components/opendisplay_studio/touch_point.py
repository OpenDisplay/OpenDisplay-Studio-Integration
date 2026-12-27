"""
From a point on the glass of a display to a touch area of the picture on it.

This is the way of a picture backwards: a dashboard is made smaller for the frame of the
display, turned as it says itself, and turned again as OpenDisplay has the display set
up. It knows nothing of Home Assistant, so it can be tested as a table.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, NamedTuple

from .odl import Box
from .quarter_turn import Turn
from .touch_areas import area_at

if TYPE_CHECKING:
    from .quarter_turn import Point, Size
    from .touch_areas import TouchArea


class PanelSetup(NamedTuple):
    """How OpenDisplay has the panel of a display set up."""

    # Before any turn. The display tells where it is touched in these pixels.
    width: int
    height: int
    # How far each picture is turned for it, clockwise.
    rotation: int


@dataclass(frozen=True, slots=True)
class SentAreas:
    """The touch areas of a picture, and how it was made of its dashboard."""

    areas: tuple[TouchArea, ...]
    # Those of the dashboard.
    size: Size
    rotation: int
    # Where the dashboard is in the picture before that is turned.
    window: Box
    # How many pixels of the dashboard a finger covers.
    finger: int

    def touched(self, point: Point, panel: PanelSetup) -> TouchArea | None:
        """Return the area at a point of the panel, if there is one."""
        size = (panel.width, panel.height)
        for rotation in (panel.rotation, self.rotation):
            point, size = turned_back(point, size, rotation)
        # A picture of another size gets borders that nobody knows here.
        if size != self.size:
            return None
        # What is beside the window becomes a place beside the dashboard, without areas.
        window = self.window
        place = (
            _enlarged(point[0] - window.x, window.width, size[0]),
            _enlarged(point[1] - window.y, window.height, size[1]),
        )
        return area_at(self.areas, place, size, self.finger)


def turned_back(point: Point, size: Size, degrees: int) -> tuple[Point, Size]:
    """
    Return a pixel and the size of a picture as they were before it was turned.

    `degrees` is how far it was turned clockwise.
    """
    turn = Turn(-degrees % 360, 0, 0)
    pixel, picture = turn.box(Box(*point, 1, 1)), turn.box(Box(0, 0, *size))
    return (pixel.x - picture.x, pixel.y - picture.y), (picture.width, picture.height)


def _enlarged(position: int, small: int, large: int) -> int:
    """
    Return the last pixel of a side that a `Fit` draws at one of its smaller picture.

    That is the opposite of `Fit.across`, which rounds down. So of two things that
    touch, it is the one that is drawn there.
    """
    return ((position + 1) * large - 1) // small
