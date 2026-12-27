"""
Tells taps and swipes from what a display reports of a finger.

A display only says where a finger comes down, moves and goes up, and any of that can
get lost on the way. Nothing is guessed then: without its begin or its end it is no
gesture. This knows nothing of Home Assistant or of dashboards.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from math import dist
from typing import TYPE_CHECKING, Final

if TYPE_CHECKING:
    from datetime import datetime

    from .quarter_turn import Point

# The words of OpenDisplay. The third one is `touch_move`.
DOWN: Final = "touch_down"
UP: Final = "touch_up"
# The types of event for a swipe, by the direction in which the finger moves.
SWIPES: Final = ("swipe_left", "swipe_right", "swipe_up", "swipe_down")
# How far the finger may move in a tap, and how far it has to move in a swipe.
MOST_OF_TAP_MM: Final = 6
LEAST_OF_SWIPE_MM: Final = 20
# How much further a swipe goes along one side of the display than along the other.
STRAIGHT: Final = 2
# How long a tap takes at most, and how long a finger may be silent before its end
# counts as lost.
LONGEST: Final = timedelta(seconds=5)


@dataclass(slots=True)
class Stroke:
    """The way of a finger from where it came down to where it is."""

    start: Point
    end: Point
    began_at: datetime
    last_at: datetime
    # The largest distance from the start, in pixels.
    farthest: float = 0

    def follow(self, point: Point, at: datetime) -> None:
        """Go on to another point."""
        self.end = point
        self.last_at = at
        self.farthest = max(self.farthest, dist(self.start, point))

    def is_tap(self, pixels_per_mm: float) -> bool:
        """Return whether the finger stayed where it was, and not for long."""
        is_short = self.last_at - self.began_at <= LONGEST
        return is_short and self.farthest <= MOST_OF_TAP_MM * pixels_per_mm


class Finger:
    """Follows the finger on one display."""

    def __init__(self) -> None:
        """Begin without a finger on the display."""
        self._stroke: Stroke | None = None

    def note(self, kind: str, point: Point, at: datetime) -> Stroke | None:
        """Take in what the display told, and return the whole way at its end."""
        if kind == DOWN:
            self._stroke = Stroke(point, point, at, at)
            return None
        stroke = self._stroke
        if stroke is None or at - stroke.last_at > LONGEST:
            self._stroke = None
            return None
        stroke.follow(point, at)
        if kind != UP:
            return None
        self._stroke = None
        return stroke


def swipe_between(start: Point, end: Point, pixels_per_mm: float) -> str | None:
    """Return the swipe from one point to another as it is seen, if it is one."""
    across, down = end[0] - start[0], end[1] - start[1]
    short, long = sorted((abs(across), abs(down)))
    if long < LEAST_OF_SWIPE_MM * pixels_per_mm or long < STRAIGHT * short:
        return None
    left, right, up, below = SWIPES
    if abs(across) == long:
        return left if across < 0 else right
    return up if down < 0 else below
