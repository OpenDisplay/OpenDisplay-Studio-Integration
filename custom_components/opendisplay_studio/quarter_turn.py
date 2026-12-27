"""
Turn what is in a turned frame by quarter turns, on exact pixels.

Everything in a turned Inklet or container is worked out upright. Its elements are
turned at the end, with the arithmetic in here.

`y` goes down and degrees are clockwise. Places lie on the edges between the pixels, so
a quarter turn about a whole place brings each pixel onto exactly one other.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import floor, isfinite
from typing import TYPE_CHECKING, Any, Final, TypeGuard

from .flatten import translate_elements
from .odl import Box

if TYPE_CHECKING:
    from collections.abc import Iterable

type Point = tuple[int, int]
type Size = tuple[int, int]
# A frame at its upright place on the display, and by how much it is turned.
type FrameTurn = tuple[Box, int]
# The place that something is turned about, and by how much.
type PointTurn = tuple[Point, int]

QUARTER: Final = 90
HALF: Final = 180
# Where an element says that it begins. A polygon has only points.
CORNER_KEYS: Final = (("x", "y"), ("x_start", "y_start"))


def _about_origin(point: Point, degrees: int) -> Point:
    x, y = point
    for _ in range(degrees // QUARTER):
        x, y = -y, x
    return x, y


@dataclass(frozen=True, slots=True)
class Turn:
    """
    Some quarter turns about (0, 0), and then a move.

    That can say every turn about any place, and several of them one after the other.
    With 0 degrees it can still be a move.
    """

    degrees: int
    move_x: int
    move_y: int

    @classmethod
    def about(cls, point: Point, degrees: int) -> Turn:
        """Return the turn that leaves `point` where it is."""
        degrees %= 360
        x, y = _about_origin(point, degrees)
        return cls(degrees, point[0] - x, point[1] - y)

    def after(self, inner: Turn) -> Turn:
        """Return `inner` and then this one, as one turn."""
        moved_x, moved_y = self.point((inner.move_x, inner.move_y))
        return Turn((self.degrees + inner.degrees) % 360, moved_x, moved_y)

    def point(self, point: Point) -> Point:
        """Return where a place lands."""
        x, y = _about_origin(point, self.degrees)
        return x + self.move_x, y + self.move_y

    def box(self, box: Box) -> Box:
        """Return the box that the turned box fills."""
        one_x, one_y = self.point((box.x, box.y))
        other_x, other_y = self.point((box.right, box.bottom))
        return Box(
            min(one_x, other_x),
            min(one_y, other_y),
            abs(one_x - other_x),
            abs(one_y - other_y),
        )


def frame_point(frame: Box) -> Point:
    """
    Return the place that a frame is turned about.

    It is whole for odd sides too, so four quarter turns lead back to the first picture.
    """
    return frame.x + frame.width // 2, frame.y + frame.height // 2


def combined_turn(turns: Iterable[PointTurn]) -> Turn:
    """Return turns inside of each other as one. The outermost comes first."""
    combined = Turn(0, 0, 0)
    for point, degrees in turns:
        combined = combined.after(Turn.about(point, degrees))
    return combined


def turn_of_frames(frames: Iterable[FrameTurn]) -> Turn:
    """Return the turns of frames inside of each other as one, the outermost first."""
    return combined_turn((frame_point(frame), degrees) for frame, degrees in frames)


def turned_element(
    element: dict[str, Any], turn: Turn, bounds: Box, picture_size: Size
) -> dict[str, Any]:
    """
    Return an upright element so that the renderer draws it turned.

    `bounds` holds all that the element draws. All places are those of the picture. The
    element has no `rotation`, `mirror` or `pivot` of its own.

    The pixels are exact if the element lies on whole pixels and its bounds are at least
    one pixel smaller than the picture on each axis. Without a plain place, as a text
    below the one before it, the element is not moved. A turn may then put it one pixel
    beside its place, and a turn that is only a move leaves it where it is.
    """
    corner = _corner(element)
    move = (0, 0)
    moved = element
    if corner is not None:
        move = _move_before(turn, corner, bounds, picture_size)
        (moved,) = translate_elements([element], *move)
    if turn.degrees == 0:
        return dict(moved)
    return {**moved, "rotation": turn.degrees, "pivot": _pivot(turn, move)}


def _corner(element: dict[str, Any]) -> Point | None:
    """Return the whole pixel at which an element begins, if it says that plainly."""
    places = [(element.get(x_key), element.get(y_key)) for x_key, y_key in CORNER_KEYS]
    places += element.get("points", [])[:1]
    for x, y in places:
        if _is_plain_number(x) and _is_plain_number(y):
            return floor(x), floor(y)
    return None


def _is_plain_number(value: object) -> TypeGuard[float]:
    return type(value) is int or (type(value) is float and isfinite(value))


def _move_before(turn: Turn, corner: Point, bounds: Box, picture_size: Size) -> Point:
    """
    Return how far to move an element before the renderer turns it, if it does.

    The renderer draws it upright first, and what is outside of the picture then is
    lost. So the element goes near the place where it lands, but into the picture.
    """
    if turn.degrees == 0:
        return turn.move_x, turn.move_y
    width, height = picture_size
    landed_x, landed_y = turn.point(corner)
    move_x, move_y = landed_x - corner[0], landed_y - corner[1]
    moved = bounds.moved(move_x, move_y)
    move_x += _way_inside(moved.x, moved.right, width)
    move_y += _way_inside(moved.y, moved.bottom, height)

    # One pixel more where the pivot would lie between two, to the side with room.
    moved = bounds.moved(move_x, move_y)
    is_x_odd, is_y_odd = _odd_axes(
        turn, (move_x, move_y), has_room_across=moved.width < width
    )
    if is_x_odd:
        move_x += 1 if moved.right < width else -1
    if is_y_odd:
        move_y += 1 if moved.bottom < height else -1
    return move_x, move_y


def _odd_axes(turn: Turn, move: Point, *, has_room_across: bool) -> tuple[bool, bool]:
    """Return whether to move by one more pixel across and down for a whole pivot."""
    x, y = _rest(turn, move)
    if turn.degrees == HALF:
        return x % 2 == 1, y % 2 == 1
    is_odd = (x + y) % 2 == 1
    return is_odd and has_room_across, is_odd and not has_room_across


def _way_inside(start: int, end: int, size: int) -> int:
    """Return the shortest move into the picture, or to the middle of a small one."""
    if end - start > size:
        return (size - start - end) // 2
    return max(0, -start) - max(0, end - size)


def _rest(turn: Turn, move: Point) -> Point:
    """Return what the pivot has to add for an element that was moved before."""
    x, y = _about_origin(move, turn.degrees)
    return turn.move_x - x, turn.move_y - y


def _pivot(turn: Turn, move: Point) -> list[int]:
    """Return the place that the turn leaves alone, after the move, rounded down."""
    x, y = _rest(turn, move)
    if turn.degrees == QUARTER:
        return [(x - y) // 2, (x + y) // 2]
    if turn.degrees == HALF:
        return [x // 2, y // 2]
    return [(x + y) // 2, (y - x) // 2]
