"""
The test pictures of a display, as ODL for its size and its colors.

They show what it can do: its colors, how a photo looks in them, which text is large
enough, and how much its frame hides. They are no dashboards.
"""

from __future__ import annotations

from base64 import b64encode
from io import BytesIO
from itertools import product
from typing import TYPE_CHECKING, Any, Final, Literal, get_args

from homeassistant.util import dt as dt_util
from PIL import Image

from .const import DOMAIN
from .debug_grid import grid_line
from .delivery import colors_of_display
from .display_settings import fit_on
from .fonts import DEFAULT_FONT
from .hanging_rotation import upright_display
from .kept_pictures import KeptPicture, kept_picture
from .margins import Margins, hidden_by, visible_box
from .odl import Box
from .palette import (
    PALETTE_COLORS,
    accent_color_for_palette,
    lightness,
    palette_inks,
)
from .send_checks import available_display
from .widgets import common_strings

if TYPE_CHECKING:
    from collections.abc import Iterable

    from homeassistant.core import HomeAssistant

    from .rendering import OdlRenderService

type Element = dict[str, Any]
type Size = tuple[int, int]
type CalibrationKind = Literal["colors", "shades", "text", "edges"]
KINDS: Final = get_args(CalibrationKind.__value__)

# From black to white in steps of ten percent.
STEPS: Final = 11
SMOOTH: Final = 256
# The renderer's own font, and one with thinner lines.
TEXT_FONTS: Final = (DEFAULT_FONT, "Inter-SemiBold.ttf")
TEXT_SIZES: Final = (10, 12, 14, 16, 20, 24, 32, 48, 72, 96)
# In a room of less than `LOW` pixels, so that not all of them are tiny.
FEW_TEXT_SIZES: Final = (10, 14, 20)
LOW: Final = 100
TEXT_EDGE: Final = 4
# The room for a line, as parts of the size of its text.
LINE_WIDTH: Final = 6
LINE_HEIGHT: Final = 1.2
# How far the marks at an edge are apart and how far they go, the best first.
MARKS: Final = ((2, 40), (4, 40), (4, 24), (4, 16), (4, 8))
MARK_TEXT: Final = 12
# The room for a mark along its edge, and for its number behind it.
MARK_ROOM: Final = 18
NUMBER_ROOM: Final = 24


def colors_picture(size: Size, palette: str, language: str) -> list[Element]:
    """
    Return each color of a display as a full area with its name.

    This can read the file with the names: call it from a job.
    """
    values = PALETTE_COLORS[palette]
    areas = _cells(size, _columns(size, len(values)), len(values))
    names = common_strings(language)
    elements = []
    for color, value, area in zip(palette_inks(palette), values, areas, strict=True):
        middle = (area.x + area.width // 2, area.y + area.height // 2)
        text_size = _name_size(area.width, area.height)
        readable = "black" if lightness(value) >= 0.5 else "white"
        # A gray has only its number.
        name = names.get(f"color.{color}", color.removeprefix("gray"))
        text = _text(name, middle, text_size, color=readable)
        elements += [_area(area, value), text]
    return elements


def shades_picture(size: Size) -> list[Element]:
    """Return all shades from black to white, and the same in steps with numbers."""
    width, height = size
    # A row of eleven numbers needs that much room.
    text_size = max(12, min(height // 16, width // 26))
    strip = (height - 2 * text_size) // 2
    below = strip + 2 * text_size
    # Not each number fits on a small display.
    every = next((n for n in (1, 2) if width * n >= 26 * text_size), STEPS // 2)
    numbers = [
        _text(
            str(100 - 10 * step),
            # The first number is wider than its step.
            (max(text_size, width * (2 * step + 1) // (2 * STEPS)), strip + text_size),
            text_size,
        )
        for step in range(0, STEPS, every)
    ]
    return [
        # With more shades than columns it would end before white.
        _shades(Box(0, 0, width, strip), min(SMOOTH, width)),
        _shades(Box(0, below, width, height - below), STEPS),
        *numbers,
    ]


def text_picture(size: Size) -> list[Element]:
    """Return a text in several sizes and two fonts, on white and then on black."""
    width, height = size
    columns = len(TEXT_FONTS) if width >= height else 1
    rooms = _cells(size, columns, 2 * len(TEXT_FONTS))
    elements = [_area(Box(0, height // 2, width, height - height // 2), "black")]
    looks = product(("black", "white"), TEXT_FONTS)
    for room, (color, font) in zip(rooms, looks, strict=True):
        elements += _lines(room, color, font)
    return elements


def _lines(room: Box, color: str, font: str) -> list[Element]:
    """Return the sizes that fit into a room, below each other."""
    elements: list[Element] = []
    y = room.y + TEXT_EDGE
    for size in FEW_TEXT_SIZES if room.height < LOW else TEXT_SIZES:
        is_too_high = y + size * LINE_HEIGHT > room.bottom
        if elements and (is_too_high or size * LINE_WIDTH > room.width):
            break
        place = (room.x + TEXT_EDGE, y)
        text = _text(f"{size}  Abc 123", place, size, color=color, anchor="lt")
        elements.append({**text, "font": font})
        y += round(size * LINE_HEIGHT) + 2
    return elements


def edges_picture(size: Size, hidden: Margins) -> list[Element]:
    """
    Return a grid with numbered marks at each edge of what can be seen.

    A mark is as many pixels away from its edge as its number says. So the first one
    that can be seen beside a frame tells how much of that edge is hidden.
    """
    box = visible_box(size, hidden)
    last_x, last_y = box.right - 1, box.bottom - 1
    spacing = 50 if min(box.width, box.height) >= 200 else 25
    grid = [
        *_upright_lines(box, range(box.x + spacing, last_x, spacing)),
        *_flat_lines(box, range(box.y + spacing, last_y, spacing)),
    ]
    border = [
        *_upright_lines(box, (box.x, last_x)),
        *_flat_lines(box, (box.y, last_y)),
    ]
    chosen = _marks_for(box)
    if chosen is None:
        return [*grid, *border]
    step, furthest = chosen
    count = furthest // step + 1
    length, depth = count * MARK_ROOM, furthest + NUMBER_ROOM
    left, top = (last_x + box.x - length) // 2, (last_y + box.y - length) // 2
    # The grid would cross the numbers.
    clear = [
        Box(left, box.y + 1, length, depth),
        Box(left, last_y - depth, length, depth),
        Box(box.x + 1, top, depth, length),
        Box(last_x - depth, top, depth, length),
    ]
    marks: list[Element] = []
    for number in range(count):
        far, along = number * step, number * MARK_ROOM + MARK_ROOM // 2
        x, y = left + along, top + along
        marks += [
            *_mark(far, (x, box.y + far), (0, 1)),
            *_mark(far, (x, last_y - far), (0, -1)),
            *_mark(far, (box.x + far, y), (1, 0)),
            *_mark(far, (last_x - far, y), (-1, 0)),
        ]
    return [*grid, *(_area(area, "white") for area in clear), *border, *marks]


def _upright_lines(box: Box, places: Iterable[int]) -> list[Element]:
    return [_line((x, box.y), (x, box.bottom - 1)) for x in places]


def _flat_lines(box: Box, places: Iterable[int]) -> list[Element]:
    return [_line((box.x, y), (box.right - 1, y)) for y in places]


def _marks_for(box: Box) -> tuple[int, int] | None:
    """Return the best marks that cover no other ones, None if there is no room."""
    shorter, longer = sorted((box.width, box.height))
    for step, furthest in MARKS:
        length = (furthest // step + 1) * MARK_ROOM
        depth = 2 * (furthest + NUMBER_ROOM)
        if max(length, depth) <= shorter and length + depth <= longer:
            return step, furthest
    return None


def _mark(far: int, place: Size, inwards: Size) -> list[Element]:
    """Return a short line along an edge, and its number further inside."""
    (x, y), (right, down) = place, inwards
    half = MARK_ROOM // 2 - 2
    along = (half * abs(down), half * abs(right))
    number = (x + right * MARK_TEXT, y + down * (MARK_TEXT - 2))
    return [
        _line((x - along[0], y - along[1]), (x + along[0], y + along[1])),
        _text(str(far), number, MARK_TEXT),
    ]


def _line(start: Size, end: Size) -> Element:
    return grid_line({"dashed": False}, start, end)


def _columns(size: Size, count: int) -> int:
    """Return in how many columns that many areas have room for the largest names."""
    width, height = size
    even = (columns for columns in range(1, count + 1) if count % columns == 0)
    return max(even, key=lambda n: (_name_size(width // n, height * n // count), n))


def _name_size(width: int, height: int) -> int:
    """Return how large the name of a color is in an area."""
    return min(width // 6, height // 3)


def _cells(size: Size, columns: int, count: int) -> list[Box]:
    """Return equal areas that fill a picture, row by row."""
    width, height = size
    rows = count // columns
    return [
        Box(
            left := column * width // columns,
            top := row * height // rows,
            (column + 1) * width // columns - left,
            (row + 1) * height // rows - top,
        )
        for row, column in product(range(rows), range(columns))
    ]


def _shades(area: Box, count: int) -> Element:
    """Return that many shades side by side as a photo, so that they become dots."""
    row = Image.new("L", (area.width, 1))
    row.putdata(
        [255 * (x * count // area.width) // (count - 1) for x in range(area.width)]
    )
    png = BytesIO()
    row.save(png, format="PNG")
    return {
        "type": "dlimg",
        "url": f"data:image/png;base64,{b64encode(png.getvalue()).decode()}",
        "x": area.x,
        "y": area.y,
        "xsize": area.width,
        "ysize": area.height,
    }


def _area(area: Box, color: str) -> Element:
    return {
        "type": "rectangle",
        "x_start": area.x,
        "y_start": area.y,
        "x_end": area.right - 1,
        "y_end": area.bottom - 1,
        "fill": color,
        "outline": color,
    }


def _text(
    value: str, place: Size, size: int, *, color: str = "black", anchor: str = "mm"
) -> Element:
    x, y = place
    return {
        "type": "text",
        "value": value,
        "x": x,
        "y": y,
        "size": size,
        "color": color,
        "anchor": anchor,
    }


async def async_draw_calibration_picture(
    hass: HomeAssistant,
    device_id: str,
    kind: CalibrationKind,
    language: str,
    *,
    beside_frame: bool = False,
) -> KeptPicture:
    """
    Return a test picture as the display gets it, to look at it or to send it.

    With `beside_frame` the edges are those of what the frame leaves free.
    """
    begun_at = dt_util.utcnow()
    device = available_display(hass, device_id)
    upright = upright_display(hass, device)
    palette = device["palette"]
    renderer: OdlRenderService = hass.data[DOMAIN].renderer
    size = (upright["width"], upright["height"])
    fit = fit_on(hass, {"display": upright}, device_id) if beside_frame else None
    result = await renderer.async_render(
        width=size[0],
        height=size[1],
        elements=await renderer.async_run_job(
            _elements, kind, size, palette, language, hidden_by(fit)
        ),
        background="white",
        accent_color=accent_color_for_palette(palette),
        rotation=upright["rotation"],
        uses_web=False,
        colors=colors_of_display(hass, device_id, palette),
    )
    own_size = (device["width"], device["height"])
    return kept_picture(result, own_size, upright["rotation"], begun_at)


def _elements(
    kind: CalibrationKind, size: Size, palette: str, language: str, hidden: Margins
) -> list[Element]:
    if kind == "colors":
        return colors_picture(size, palette, language)
    if kind == "edges":
        return edges_picture(size, hidden)
    return shades_picture(size) if kind == "shades" else text_picture(size)
