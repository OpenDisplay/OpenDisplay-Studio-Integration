"""
Turn what is in a turned frame by quarter turns, on exact pixels.

Everything in a turned Inklet or container is worked out upright. Its elements are
turned at the end, with the arithmetic in here.

`y` goes down and degrees are clockwise. Places lie on the edges between the pixels, so
a quarter turn about a whole place brings each pixel onto exactly one other.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import chain, product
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


def _about_origin[Number: (int, float)](
    point: tuple[Number, Number], degrees: int
) -> tuple[Number, Number]:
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
    def about(cls, point: tuple[float, float], degrees: int) -> Turn:
        """
        Return the turn that leaves `point` where it is.

        That is exact for a whole point, and for the middle of a pixel. Another one is
        rounded down.
        """
        degrees %= 360
        x, y = _about_origin(point, degrees)
        return cls(degrees, floor(point[0] - x), floor(point[1] - y))

    def after(self, inner: Turn) -> Turn:
        """Return `inner` and then this one, as one turn."""
        moved_x, moved_y = self.point((inner.move_x, inner.move_y))
        return Turn((self.degrees + inner.degrees) % 360, moved_x, moved_y)

    def point[Number: (int, float)](
        self, point: tuple[Number, Number]
    ) -> tuple[Number, Number]:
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
    corner = corner_of(element)
    move = (0, 0)
    moved = element
    if corner is not None:
        move = _move_before(turn, corner, bounds, picture_size)
        (moved,) = translate_elements([element], *move)
    if turn.degrees == 0:
        return dict(moved)
    return {**moved, "rotation": turn.degrees, "pivot": _pivot(turn, move)}


def corner_of(element: dict[str, Any]) -> Point | None:
    """Return the whole pixel at which an element begins, if it says that plainly."""
    places = [(element.get(x_key), element.get(y_key)) for x_key, y_key in CORNER_KEYS]
    for x, y in chain(places, element.get("points", ())):
        if is_plain_number(x) and is_plain_number(y):
            return floor(x), floor(y)
    return None


def is_plain_number(value: object) -> TypeGuard[float]:
    """Whether a value of an element is a finite number and nothing else."""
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
    into_x, into_y = way_inside(moved, picture_size)
    move_x, move_y = move_x + into_x, move_y + into_y

    # The pivot has to be whole, so it may take one pixel more, where the least is lost.
    picture = Box(0, 0, width, height)
    moves = [(move_x + x, move_y + y) for x, y in product((0, 1, -1), repeat=2)]
    return max(
        (move for move in moves if _has_whole_pivot(turn, move)),
        key=lambda move: _visible_pixels(turn, move, bounds, picture),
    )


def _has_whole_pivot(turn: Turn, move: Point) -> bool:
    x, y = _rest(turn, move)
    if turn.degrees == HALF:
        return x % 2 == 0 and y % 2 == 0
    return (x + y) % 2 == 0


def _visible_pixels(turn: Turn, move: Point, bounds: Box, picture: Box) -> int:
    """Return how much is in the picture, both upright after the move and turned."""
    move_x, move_y = move
    upright = overlap(bounds, picture.moved(-move_x, -move_y))
    turned = overlap(turn.box(upright), picture)
    return turned.width * turned.height


def overlap(one: Box, other: Box) -> Box:
    """Return what two boxes have in common, which can be empty."""
    x, y = max(one.x, other.x), max(one.y, other.y)
    right, bottom = min(one.right, other.right), min(one.bottom, other.bottom)
    return Box(x, y, max(0, right - x), max(0, bottom - y))


def way_inside(box: Box, picture_size: Size) -> Point:
    """Return the shortest move into the picture, or to the middle of a small one."""
    width, height = picture_size
    return _way_along(box.x, box.right, width), _way_along(box.y, box.bottom, height)


def _way_along(start: int, end: int, size: int) -> int:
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
