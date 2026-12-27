"""
Replace colors that a display lacks, by what they are used for.

The nearest color of a display is often white, and red text then disappears. Here text,
icons and lines stay solid and readable. A fill becomes dots, or black if it is dark.
On a display with grays, each color becomes the gray that is as dark as it looks.
Only what is drawn changes, never the dashboard or its code.
"""

from __future__ import annotations

from colorsys import rgb_to_hsv
from copy import deepcopy
from functools import partial
from itertools import pairwise
from typing import Any, Final, NamedTuple, cast

from odl_renderer.colors import NAMED_COLORS, ColorResolver  # type: ignore[import-untyped]

from .color_mapping import change_markup, renamed_markup, walk_color_fields
from .native_colors import Dots
from .palette import (
    Rgb,
    contrast_of,
    has_grays,
    is_gray,
    light_of_dots,
    light_on_paper,
    lightness_of,
    palette_inks,
)
from .primitives import DEFAULT_PRIMITIVES, FILL, INK, PAPER
from .renderer_defaults import RENDERER_DEFAULTS

# The shortest name of each color. The renderer breaks and cuts a text before it reads
# the colors written in it, so a longer name could cost some of the words.
_NAMES: Final[dict[Rgb, str]] = {
    color[:3]: name
    for name, color in sorted(NAMED_COLORS.items(), key=lambda named: -len(named[0]))
}
BLACK: Final = _NAMES[0, 0, 0]
WHITE: Final = _NAMES[255, 255, 255]
_LIGHT_INK: Final = 0.9
_LIGHT_AREA: Final = 0.5
# Contrast as in WCAG. Red on black has 1.7 and can be read, yellow on white has 1.2.
READABLE: Final = 1.5
_READABLE_ON_DOTS: Final = 2
# In degrees of the color wheel. Dots of two colors further apart look gray.
_CLOSE: Final = 30
_CAN_MIX: Final = 120
# In pixels.
_LINE: Final = 2
# The renderer reads this of an icon before `fill`, and Inklets write it.
_COLOR: Final = {"key": "color", "shape": "color"}
# By type. A photo is made of dots anyway, and can be too large for a copy.
COLOR_FIELDS: Final = {
    definition["type"]: [
        *{field["key"]: field for field in (_COLOR, *definition["fields"])}.values()
    ]
    for definition in DEFAULT_PRIMITIVES.definitions
    if not definition.get("dithering")
}


class Replaced(NamedTuple):
    """What is drawn instead, and the colors in it that become dots afterwards."""

    elements: list[dict[str, Any]]
    background: str
    dots: dict[Rgb, Dots]


def replace_missing(
    elements: list[dict[str, Any]],
    background: str,
    accent_color: str,
    palette: str,
    dithering: list[bool],
) -> Replaced:
    """
    Return the elements without the colors that a palette lacks.

    One that has `dithering` keeps its colors, because it is made of dots of them.
    """
    inks = [*palette_inks(palette).values()]
    replacing = _Replacing(palette, inks, ColorResolver(accent_color))
    background = replacing.color(background, FILL)
    replaced = [
        element if is_dithered else replacing.element(element)
        for element, is_dithered in zip(elements, dithering, strict=True)
    ]
    return Replaced(replaced, background, replacing.dots)


def is_readable(ink: str, fill: str, accent_color: str, palette: str) -> bool:
    """Return whether a display shows enough of a difference, as far as is known."""
    resolver = ColorResolver(accent_color)
    *plain_text, opacity = resolver.resolve(ink)
    *plain_area, area_opacity = resolver.resolve(fill)
    if area_opacity < 255:
        return True
    replacing = _Replacing(palette, [*palette_inks(palette).values()], resolver)
    text, area = replacing.solid(ink, INK), replacing.solid(fill, FILL)
    dots = [made.palette for made in replacing.dots.values()]
    # Mixed colors can be as dark as on paper or as light as they should be.
    lights = [] if dots == ["bw"] else [light_on_paper(area)]
    if dots:
        lights.append(light_of_dots(lightness_of(area)))
    contrast = min(contrast_of(light_on_paper(text), light) for light in lights)
    # Without a library for the colors, both stay as they were picked.
    plain = contrast_of(light_on_paper(plain_text), light_on_paper(plain_area))
    needed = _READABLE_ON_DOTS if dots else READABLE
    return opacity == 255 and contrast >= needed and plain >= READABLE


def _hue(color: Rgb) -> float:
    red, green, blue = color
    return rgb_to_hsv(red, green, blue)[0] * 360


def _turn(hue: float, other: float) -> int:
    """Return how far apart two hues are, in degrees."""
    return round(abs((other - hue + 180) % 360 - 180))


def _use(field: dict[str, Any], element: dict[str, Any]) -> str:
    """Return what a color field of an element is for."""
    for switch, use in field.get("colorUseWith", {}).items():
        if element.get(switch):
            return str(use)
    use = field.get("colorUse", INK)
    return INK if use == FILL and _is_line(element) else str(use)


def _is_line(element: dict[str, Any]) -> bool:
    """Return whether this is a rectangle of one or two pixels, such as a divider."""
    ends = [element.get(f"{axis}_{end}") for axis in "xy" for end in ("start", "end")]
    if element["type"] != "rectangle" or not all(isinstance(end, int) for end in ends):
        return False
    left, right, top, bottom = cast("list[int]", ends)
    # Both ends are drawn.
    return min(abs(right - left), abs(bottom - top)) < _LINE


class _Replacing:
    """Replaces the colors for one palette and collects those that become dots."""

    def __init__(self, palette: str, inks: list[Rgb], resolver: ColorResolver) -> None:
        self.dots: dict[Rgb, Dots] = {}
        self._palette = palette
        self._inks = inks
        self._colored = [ink for ink in inks if not is_gray(ink)]
        self._has_grays = has_grays(palette)
        self._resolver = resolver

    def element(self, element: dict[str, Any]) -> dict[str, Any]:
        """Return the element, or a copy with other colors."""
        element_type = str(element.get("type"))
        if element_type not in COLOR_FIELDS:
            return element
        # The renderer has colors of its own for a field that is left out.
        whole = {**RENDERER_DEFAULTS.get(element_type, {}), **element}
        changed = deepcopy(whole)
        marks = whole.get("color") or whole.get("fill") or BLACK

        def replaced(name: str, field: dict[str, Any]) -> str:
            return self.color(name, _use(field, whole), marks)

        walk_color_fields(COLOR_FIELDS[element_type], changed, replaced)
        change_markup(changed, partial(renamed_markup, rename=self.color))
        return element if changed == whole else changed

    def color(self, name: str, use: str = INK, marks: str = BLACK) -> str:
        """Return the name of what is drawn for a color, or for paper under `marks`."""
        *color, opacity = self._resolver.resolve(name)
        color = cast("Rgb", tuple(color))
        if opacity < 255:
            return name
        is_hidden = use == PAPER and self._hides(color, marks)
        if color in self._inks and not is_hidden:
            return name
        if self._has_grays and not is_hidden:
            return name if is_gray(color) else self._as_dark(color)
        if use == PAPER:
            ink = self._resolver.resolve(self.color(marks))[:3]
            return WHITE if lightness_of(ink) < _LIGHT_AREA else BLACK
        return self._fill(name, color) if use == FILL else self._ink(color)

    def solid(self, name: str, use: str) -> Rgb:
        """Return the same as numbers, and the gray of the display for any other."""
        color = self._resolver.resolve(self.color(name, use))
        if self._has_grays:
            color = self._resolver.resolve(self._as_dark(color[:3]))
        return cast("Rgb", color[:3])

    def _hides(self, paper: Rgb, marks: str) -> bool:
        """Return whether marks that differ from their paper become the same gray."""
        ink = cast("Rgb", self._resolver.resolve(marks)[:3])
        is_same = self._has_grays and self._as_dark(ink) == self._as_dark(paper)
        return is_same and ink != paper

    def _as_dark(self, color: Rgb) -> str:
        """Return the gray that is as dark as a color looks, not the nearest one."""
        level = lightness_of(color) * 255
        gray = min((ink[0] for ink in self._inks), key=lambda ink: abs(ink - level))
        # Both digits of a gray of a display are the same, and a short name is better.
        return "#" + f"{gray % 16:x}" * 3

    def _ink(self, color: Rgb) -> str:
        if not is_gray(color):
            hue = _hue(color)
            # Between two colors that are as close, the first of the palette.
            by_turn = {_turn(hue, _hue(ink)): ink for ink in reversed(self._colored)}
            turn = min(by_turn, default=180)
            if turn <= _CLOSE:
                ink = by_turn[turn]
                return _NAMES.get(ink) or "#{:02x}{:02x}{:02x}".format(*ink)
        return WHITE if lightness_of(color) > _LIGHT_INK else BLACK

    def _fill(self, name: str, color: Rgb) -> str:
        if not is_gray(color):
            if self._can_mix(_hue(color)):
                self.dots[color] = Dots(color, self._palette)
                return name
            if lightness_of(color) < _LIGHT_AREA:
                return BLACK
        # A gray of colored dots would have a tint.
        gray = round(lightness_of(color) * 255)
        self.dots[color] = Dots((gray, gray, gray), "bw")
        return name

    def _can_mix(self, hue: float) -> bool:
        """Return whether a hue is one of the display or between two close ones."""
        hues = sorted(map(_hue, self._colored))
        return any(
            (after - before) % 360 <= _CAN_MIX
            and (hue - before) % 360 <= (after - before) % 360
            for before, after in pairwise([*hues, *hues[:1]])
        )
