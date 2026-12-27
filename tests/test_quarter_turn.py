"""What is in a turned frame lands on exact pixels, and loses nothing at an edge."""

from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
from odl_renderer import generate_image  # type: ignore[import-untyped]
from PIL import Image, ImageChops

from custom_components.opendisplay_studio.measure import primitive_box
from custom_components.opendisplay_studio.odl import Box, rectangle
from custom_components.opendisplay_studio.quarter_turn import (
    Turn,
    frame_point,
    turn_of_frames,
    turned_element,
)

if TYPE_CHECKING:
    from custom_components.opendisplay_studio.quarter_turn import FrameTurn, Point, Size

# Frames in frames, the outermost first, all in upright coordinates of the display, and
# where the corners of a box in them land: clockwise, from the one at the top left. The
# places were worked out by hand. The panel reads the same file.
SHARED = json.loads(
    (Path(__file__).parent / "fixtures" / "quarter_turns.json").read_text("utf-8")
)

PICTURE: Size = (800, 480)
OUTER = Box(200, 100, 400, 280)
INNER = Box(300, 150, 203, 181)

CLOCKWISE = {
    90: Image.Transpose.ROTATE_270,
    180: Image.Transpose.ROTATE_180,
    270: Image.Transpose.ROTATE_90,
}

# One of each way to give a place, all near the middle of the picture.
ELEMENTS: list[dict[str, Any]] = [
    {"type": "rectangle", "x_start": 210, "y_start": 45, "x_end": 300, "y_end": 90},
    {"type": "text", "value": "Kitchen 21", "x": 330, "y": 40, "size": 33},
    {"type": "icon", "value": "home", "x": 520, "y": 60, "size": 61},
    {
        "type": "line",
        "x_start": 215,
        "y_start": 130,
        "x_end": 290,
        "y_end": 201,
        "width": 3,
    },
    {"type": "circle", "x": 370, "y": 170, "radius": 40, "fill": "red"},
    {
        "type": "arc",
        "x": 500,
        "y": 200,
        "radius": 45,
        "start_angle": 10,
        "end_angle": 130,
    },
    {"type": "polygon", "points": [[260, 260], [330, 300], [225, 390]], "fill": "red"},
    {
        "type": "progress_bar",
        "x_start": 370,
        "y_start": 300,
        "x_end": 570,
        "y_end": 331,
        "progress": 35,
        "show_percentage": True,
    },
]


async def drawn(elements: list[dict[str, Any]], size: Size) -> Image.Image:
    picture: Image.Image = await generate_image(
        *size, elements, background="white", accent_color="red"
    )
    return picture.convert("RGB")


def turned_by_pillow(picture: Image.Image, frame: Box, degrees: int) -> Image.Image:
    """Turn the largest square around the middle of the frame that is in the picture."""
    x, y = frame.x + frame.width // 2, frame.y + frame.height // 2
    reach = min(x, y, picture.width - x, picture.height - y)
    square = picture.crop((x - reach, y - reach, x + reach, y + reach))
    turned = Image.new("RGB", picture.size, "white")
    turned.paste(square.transpose(CLOCKWISE[degrees]), (x - reach, y - reach))
    return turned


@pytest.mark.parametrize("case", SHARED, ids=lambda case: case["case"])
def test_the_corners_of_a_turned_frame_land_where_the_panel_expects_them(
    case: dict[str, Any],
) -> None:
    turn = turn_of_frames(
        (
            Box(frame["x"], frame["y"], frame["width"], frame["height"]),
            frame["rotation"],
        )
        for frame in case["frames"]
    )
    box = Box(**case["box"])
    corners = [
        (box.x, box.y),
        (box.right, box.y),
        (box.right, box.bottom),
        (box.x, box.bottom),
    ]

    assert [list(turn.point(corner)) for corner in corners] == case["corners"]
    assert turn.box(box).as_dict() == case["turnedBox"]


# Each angle has a formula of its own. Two turns show their order, a half turn about the
# middle of a pixel, and a move without a turn.
@pytest.mark.parametrize(
    "frames",
    [
        [(INNER, 90)],
        [(INNER, 180)],
        [(INNER, 270)],
        [(OUTER, 90), (INNER, 90)],
        [(OUTER, 180), (INNER, 270)],
        [(OUTER, 270), (INNER, 90)],
    ],
    ids=lambda frames: " around ".join(str(degrees) for _, degrees in frames),
)
async def test_turned_elements_are_the_turned_picture(frames: list[FrameTurn]) -> None:
    expected = await drawn(ELEMENTS, PICTURE)
    for frame, degrees in reversed(frames):
        expected = turned_by_pillow(expected, frame, degrees)
    turn = turn_of_frames(frames)

    def bounds(element: dict[str, Any]) -> Box:
        """Return the box with room for the width of the line."""
        box = primitive_box(element, PICTURE).moved(-3, -3)
        return Box(box.x, box.y, box.width + 6, box.height + 6)

    picture = await drawn(
        [
            turned_element(element, turn, bounds(element), PICTURE)
            for element in ELEMENTS
        ],
        PICTURE,
    )

    assert ImageChops.difference(picture, expected).getbbox() is None


@pytest.mark.parametrize(
    ("size", "box", "point", "degrees", "visible"),
    [
        pytest.param(
            (800, 480),
            Box(320, 210, 480, 60),
            (560, 240),
            90,
            Box(530, 0, 60, 480),
            id="a strip at the right edge",
        ),
        pytest.param(
            (100, 200),
            Box(0, 51, 100, 20),
            (50, 50),
            90,
            Box(29, 0, 20, 100),
            id="room for the odd pixel only below",
        ),
        pytest.param(
            (258, 426),
            Box(1, 182, 256, 60),
            (129, 212),
            180,
            Box(1, 182, 256, 60),
            id="room for the odd pixel only to the left",
        ),
        pytest.param(
            (256, 424),
            Box(1, 182, 256, 60),
            (129, 212),
            180,
            Box(1, 182, 255, 60),
            id="no room, and a column hangs out to the right",
        ),
        pytest.param(
            (256, 424),
            Box(-1, 182, 256, 60),
            (127, 212),
            180,
            Box(0, 182, 255, 60),
            id="no room, and a column hangs out to the left",
        ),
        pytest.param(
            (200, 300),
            Box(-28, 120, 256, 60),
            (100, 150),
            90,
            Box(70, 50, 60, 200),
            id="wider than the picture loses the same at both ends",
        ),
    ],
)
async def test_an_element_near_the_edge_stays_whole_as_far_as_it_fits(
    size: Size, box: Box, point: Point, degrees: int, visible: Box
) -> None:
    expected = Image.new("RGB", size, "white")
    expected.paste("black", (visible.x, visible.y, visible.right, visible.bottom))

    turned = turned_element(
        rectangle(box, fill="black"), Turn.about(point, degrees), box, size
    )

    picture = await drawn([turned], size)
    assert ImageChops.difference(picture, expected).getbbox() is None


@pytest.mark.parametrize(
    "place",
    [
        {"x": 10},
        {"x": True, "y": 5},
        {"x": 10, "y": float("inf")},
    ],
    ids=["no y", "a yes", "endless"],
)
def test_an_element_without_a_plain_place_is_turned_where_it_is(
    place: dict[str, Any],
) -> None:
    element = {"type": "text", "value": "Hall", **place}
    half = Turn.about((1, 0), 90).after(Turn.about((0, 0), 90))
    moved = Turn.about((10, 0), 270).after(Turn.about((0, 0), 90))

    # Half a turn about (0.5, -0.5), rounded down.
    assert turned_element(element, half, Box(0, 0, 50, 20), PICTURE) == {
        **element,
        "rotation": 180,
        "pivot": [0, -1],
    }
    assert turned_element(element, moved, Box(0, 0, 50, 20), PICTURE) == element


def test_points_do_not_matter_beside_a_plain_place() -> None:
    element = {"type": "text", "value": "Hall", "x": 10, "y": 5}
    turn = Turn.about((10, 5), 90)
    bounds = Box(10, 5, 50, 20)

    # An Inklet may return this, and nothing refuses it.
    turned = turned_element({**element, "points": {}}, turn, bounds, PICTURE)

    assert turned == {**turned_element(element, turn, bounds, PICTURE), "points": []}


def test_a_fraction_of_a_pixel_stays_in_the_place_and_out_of_the_pivot() -> None:
    element = {"type": "circle", "x": 100.5, "y": 60.25, "radius": 10}
    turn = Turn.about(frame_point(Box(80, 40, 41, 41)), 90)

    turned = turned_element(element, turn, Box(90, 50, 22, 22), PICTURE)

    # The whole part (100, 60) is the point of the turn, so nothing moves.
    assert turned == {**element, "rotation": 90, "pivot": [100, 60]}
