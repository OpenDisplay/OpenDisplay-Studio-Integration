"""
Find texts and icons that are hard to tell from what is behind them on the display.

They are drawn once more, all together and each in a color that is its number, which
gives their pixels. The finished picture gives the colors, so dots count as they look.
"""

from __future__ import annotations

from copy import deepcopy
from functools import cache, partial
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
# Where that element is among them, the left, top, right and bottom (exclusive) of its
# surroundings, and masks in there of its ink and of what can be seen of that.
type SeenText = tuple[int, tuple[int, int, int, int], Image.Image, Image.Image]


def number_texts(elements: list[dict[str, Any]], accent_color: str) -> list[Numbered]:
    """Return the copies that show which pixels belong to which text or icon."""
    resolver = ColorResolver(accent_color)
    numbered: list[Numbered] = []
    for position, element in enumerate(elements):
        if element.get("type") not in _CHECKED or len(numbered) == _MOST_NUMBERS:
            continue
        copy = {**RENDERER_DEFAULTS[element["type"]], **deepcopy(element)}
        # An outline can make any text readable. A text with marks would break somewhere
        # else, because a number is longer than a name and can have the delimiter in it.
        can_break = copy.get("max_width") or copy.get("delimiter")
        is_unclear = copy["stroke_width"] or (copy.get("parse_colors") and can_break)
        if is_unclear or not _keeps_numbers(copy):
            continue
        # What is not drawn must not count as a color of the element.
        copy["fill"] = copy["stroke_fill"] = copy.get("color") or copy["fill"]
        colors: set[Rgb] = set()
        rename = partial(_numbered, resolver, f"#{len(numbered) + 1:02x}0000", colors)
        walk_color_fields(COLOR_FIELDS[element["type"]], copy, rename)
        change_markup(copy, partial(renamed_markup, rename=rename))
        numbered.append((copy, position, colors))
    return numbered


def _keeps_numbers(element: dict[str, Any]) -> bool:
    """Return whether no pixels are mixed by a turn, and nothing before moves it."""
    turn, pivot = float(element.get("rotation") or 0), element.get("pivot") or ()
    is_whole = not element.get("mirror") and all(isinstance(one, int) for one in pivot)
    return "y" in element and (not turn or (turn % 90 == 0 and is_whole))


def _numbered(
    resolver: ColorResolver, number: str, colors: set[Rgb], name: str, *_: object
) -> str:
    """Return the number instead of a color, and note the color if it is opaque."""
    red, green, blue, opacity = resolver.resolve(name)
    if opacity == 255:
        colors.add((red, green, blue))
    return number


def find_texts(
    numbered: list[Numbered], alone: Image.Image, drawn: Image.Image
) -> list[SeenText]:
    """
    Return where the texts and icons can be seen in the picture, as it was `drawn`.

    `alone` has the copies on nothing. Not yet changed colors tell what is covered.
    """
    numbers, drawn = alone.convert("RGBA").getchannel("R"), drawn.convert("RGB")
    boxes = _boxes(numbers, len(numbered))
    icons = {n: boxes[n] for n in boxes if numbered[n - 1][0]["type"] == "icon"}
    texts = []
    for number, box in boxes.items():
        _, position, colors = numbered[number - 1]
        above = [other for later, other in icons.items() if later > number]
        if number in icons and any(union([box, other]) == box for other in above):
            # Only the backdrop of another icon, such as a disc.
            continue
        area = (
            max(0, box.x - _AROUND),
            max(0, box.y - _AROUND),
            min(numbers.width, box.right + _AROUND),
            min(numbers.height, box.bottom + _AROUND),
        )
        ink = numbers.crop(area).point(_only(number))
        # Something in another color can cover a part.
        before, uncovered = drawn.crop(area), Image.new("L", ink.size)
        for color in colors:
            uncovered = ImageChops.lighter(uncovered, pixels_of(before, color))
        texts.append((position, area, ink, ImageChops.darker(ink, uncovered)))
    return texts


def find_low_contrast(
    texts: list[SeenText], shown: Image.Image
) -> dict[int, WarningCode]:
    """Return what is wrong with which element of the finished picture, by position."""
    shown, found = shown.convert("RGB"), {}
    for position, area, ink, seen in texts:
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
    # Whole squares, because a smaller one would count as much as they do.
    whole = (0, 0, light.width + _SQUARE - 1, light.height + _SQUARE - 1)
    parts = []
    for mask in (seen, ImageChops.subtract(around, ink)):
        both = (mask, ImageChops.darker(mask, light))
        parts += [part.crop(whole).convert("F").reduce(_SQUARE) for part in both]
    squares = [
        (amount, contrast_of(own / amount, behind / beside))
        for amount, own, beside, behind in zip(
            *(memoryview(part.tobytes()).cast("f") for part in parts), strict=True
        )
        if amount and beside
    ]
    total = sum(amount for amount, _ in squares)
    for limit, share, code in _LIMITS:
        if sum(amount for amount, found in squares if found < limit) > share * total:
            return code
    return None
