"""
Find texts and icons that are hard to tell from what is behind them on the display.

They are drawn once more, all together and each in a color that is its number, which
gives their pixels. The finished picture gives the colors, so dots count as they look.
"""

from __future__ import annotations

from copy import deepcopy
from functools import cache, partial, reduce
from typing import Any, Final

from odl_renderer.colors import ColorResolver  # type: ignore[import-untyped]
from PIL import Image, ImageChops, ImageColor, ImageFilter

from .color_mapping import change_markup, renamed_markup, walk_color_fields
from .measure import union
from .missing_colors import COLOR_FIELDS, READABLE
from .native_colors import pixels_of
from .odl import Box
from .palette import HEX_BY_COLOR, ON_PAPER, Rgb, contrast_of, light_on_paper
from .render_warnings import WarningCode
from .renderer_defaults import RENDERER_DEFAULTS

_CHECKED: Final = frozenset({"text", "multiline", "icon", "icon_sequence"})
# The numbers from 1 that one channel of a picture can hold.
_MOST_NUMBERS: Final = 255
# In pixels: how far around the ink its background is looked at.
_AROUND: Final = 2
# Averages are taken in squares of this side, so that dots count as what they look like.
_SQUARE: Final = 8
# Less ink, such as that of a dot, says nothing.
_LEAST_INK: Final = 12
# Below the contrast, for more than this share of the ink, the first one that fits.
_LIMITS: Final = (
    (1.02, 0.9, WarningCode.TEXT_INVISIBLE),
    (READABLE, 1 / 3, WarningCode.LOW_CONTRAST),
)
# From 0 to 255: how light a gray and each color with a name of its own are on paper.
_LIGHT_OF_GRAYS: Final = [round(light_on_paper((v, v, v)) * 255) for v in range(256)]
_LIGHT_OF_COLORS: Final = {
    ImageColor.getrgb(HEX_BY_COLOR[name])[:3]: round(light * 255)
    for name, light in ON_PAPER.items()
}

# A copy of a text or icon in a color that is its number, from 1. Then where it is among
# the elements of the picture, and the colors that it has there.
type Numbered = tuple[dict[str, Any], int, set[Rgb]]


def number_texts(elements: list[dict[str, Any]], accent_color: str) -> list[Numbered]:
    """Return the copies that show which pixels belong to which text or icon."""
    resolver = ColorResolver(accent_color)
    numbered: list[Numbered] = []
    for position, element in enumerate(elements):
        if element.get("type") not in _CHECKED or len(numbered) == _MOST_NUMBERS:
            continue
        copy = {**RENDERER_DEFAULTS[element["type"]], **deepcopy(element)}
        # What is not drawn must not count as a color of the element.
        copy["fill"] = ink = copy.get("color") or copy["fill"]
        if not copy["stroke_width"]:
            copy["stroke_fill"] = ink
        # An outline in another color makes a text readable everywhere. The renderer
        # breaks a text with its marks, and a number is longer than a name.
        has_outline = resolver.resolve(ink) != resolver.resolve(copy["stroke_fill"])
        if has_outline or (copy.get("parse_colors") and copy.get("max_width")):
            continue
        colors: set[Rgb] = set()
        rename = partial(_numbered, resolver, f"#{len(numbered) + 1:02x}0000", colors)
        walk_color_fields(COLOR_FIELDS[element["type"]], copy, rename)
        change_markup(copy, partial(renamed_markup, rename=rename))
        numbered.append((copy, position, colors))
    return numbered


def _numbered(
    resolver: ColorResolver, number: str, colors: set[Rgb], name: str, *_: object
) -> str:
    """Return the number instead of a color, and note the color."""
    red, green, blue, opacity = resolver.resolve(name)
    if opacity < 255:
        return name
    colors.add((red, green, blue))
    return number


def find_low_contrast(
    numbered: list[Numbered], alone: Image.Image, drawn: Image.Image, shown: Image.Image
) -> dict[int, WarningCode]:
    """
    Return what is wrong with which element, by its position.

    `alone` has the copies on nothing. `drawn` is the picture before its colors were
    changed for the display, which tells what is covered, and `shown` the one after it.
    """
    red, *_, opacity = alone.convert("RGBA").split()
    # A soft edge has another number.
    numbers = ImageChops.multiply(red, opacity.point(_only(255)))
    boxes = _boxes(numbers, len(numbered))
    drawn, shown = drawn.convert("RGB"), shown.convert("RGB")
    found = {}
    for number, box in boxes.items():
        above = (other for later, other in boxes.items() if later > number)
        if any(union([box, other]) == box for other in above):
            # Only the backdrop of another one, such as a disc behind an icon.
            continue
        area = (
            max(0, box.x - _AROUND),
            max(0, box.y - _AROUND),
            min(numbers.width, box.right + _AROUND),
            min(numbers.height, box.bottom + _AROUND),
        )
        _, position, colors = numbered[number - 1]
        ink = numbers.crop(area).point(_only(number))
        # Something in another color can cover a part.
        before = drawn.crop(area)
        uncovered = reduce(ImageChops.lighter, (pixels_of(before, c) for c in colors))
        seen = ImageChops.darker(ink, uncovered)
        if code := _judged(ink, seen, _light(shown.crop(area))):
            found[position] = code
    return found


@cache
def _only(value: int) -> list[int]:
    """Return a table that keeps one value of a channel, as 255."""
    return [255 if other == value else 0 for other in range(256)]


def _boxes(numbers: Image.Image, count: int) -> dict[int, Box]:
    """Return where each number is, without those that are nowhere."""
    data, width = numbers.tobytes(), numbers.width
    boxes = {}
    for number in range(1, count + 1):
        if number in data:
            top, bottom = data.find(number) // width, data.rfind(number) // width + 1
            rows = numbers.crop((0, top, width, bottom)).point(_only(number))
            left, _, right, _ = rows.getbbox() or (0, 0, width, 0)
            boxes[number] = Box(left, top, right - left, bottom - top)
    return boxes


def _light(shown: Image.Image) -> Image.Image:
    """Return how light each pixel is on paper, from 0 to 255."""
    light = shown.convert("L").point(_LIGHT_OF_GRAYS)
    for color, value in _LIGHT_OF_COLORS.items():
        light.paste(value, mask=pixels_of(shown, color))
    return light


def _judged(
    ink: Image.Image, seen: Image.Image, light: Image.Image
) -> WarningCode | None:
    if seen.histogram()[255] < _LEAST_INK:
        return None
    around = seen.filter(ImageFilter.MaxFilter(2 * _AROUND + 1))
    parts = []
    for mask in (seen, ImageChops.subtract(around, ink)):
        lit = Image.composite(light, Image.new("L", mask.size), mask)
        parts += [part.convert("F").reduce(_SQUARE) for part in (mask, lit)]
    squares = [
        (amount, contrast_of(own / amount, behind / beside))
        for amount, own, beside, behind in zip(
            *(memoryview(part.tobytes()).cast("f") for part in parts), strict=True
        )
        if amount and beside
    ]
    whole = sum(amount for amount, _ in squares)
    for limit, share, code in _LIMITS:
        if sum(amount for amount, found in squares if found < limit) > share * whole:
            return code
    return None
