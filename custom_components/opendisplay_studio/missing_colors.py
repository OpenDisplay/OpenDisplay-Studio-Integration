"""
Replace colors that a display lacks, by what they are used for.

The nearest color of a display is often white, and red text then disappears. Here text,
icons and lines stay solid and readable. A fill becomes dots, or black if it is dark.
Only what is drawn changes, never the dashboard or its code.
"""

from __future__ import annotations

from colorsys import rgb_to_hsv
from copy import deepcopy
from functools import partial
from itertools import pairwise
from typing import Any, Final, NamedTuple, cast

from odl_renderer.colors import ColorResolver  # type: ignore[import-untyped]

from .color_mapping import change_markup, renamed_markup, walk_color_fields
from .native_colors import Dots
from .palette import Rgb, lightness_of, palette_inks
from .primitives import DEFAULT_PRIMITIVES, FILL, PAPER
from .renderer_defaults import RENDERER_DEFAULTS

BLACK: Final = "#000000"
WHITE: Final = "#ffffff"
_LIGHT_INK: Final = 0.9
_LIGHT_AREA: Final = 0.5
# How far the channels of a gray are apart at most.
_GRAY: Final = 15
# In degrees of the color wheel. Dots of two colors further apart look gray.
_CLOSE: Final = 30
_CAN_MIX: Final = 120
# The renderer reads this of an icon before `fill`, and Inklets write it.
_COLOR: Final = {"key": "color", "shape": "color"}
# By type. A photo is made of dots anyway, and can be too large for a copy.
_FIELDS: Final = {
    definition["type"]: [*definition["fields"], _COLOR]
    for definition in DEFAULT_PRIMITIVES.definitions
    if not definition.get("dithering")
}


class Replaced(NamedTuple):
    """What is drawn instead, and the colors in it that become dots afterwards."""

    elements: list[dict[str, Any]]
    background: str
    dots: dict[Rgb, Dots]


def replace_missing(
    elements: list[dict[str, Any]], background: str, accent_color: str, palette: str
) -> Replaced:
    """Return the elements without the colors that a palette lacks."""
    inks = [*palette_inks(palette).values()]
    if any(_is_gray(ink) and 0 < ink[0] < 255 for ink in inks):
        # The nearest gray is a good choice there.
        return Replaced(elements, background, {})
    replacing = _Replacing(palette, inks, ColorResolver(accent_color))
    background = replacing.color(background, {"colorUse": FILL})
    return Replaced([*map(replacing.element, elements)], background, replacing.dots)


def _is_gray(color: Rgb) -> bool:
    return max(color) - min(color) <= _GRAY


def _hue(color: Rgb) -> float:
    red, green, blue = color
    return rgb_to_hsv(red, green, blue)[0] * 360


def _turn(hue: float, other: float) -> int:
    """Return how far apart two hues are, in degrees."""
    return round(abs((other - hue + 180) % 360 - 180))


class _Replacing:
    """Replaces the colors for one palette and collects those that become dots."""

    def __init__(self, palette: str, inks: list[Rgb], resolver: ColorResolver) -> None:
        self.dots: dict[Rgb, Dots] = {}
        self._palette = palette
        self._inks = inks
        self._colored = [ink for ink in inks if not _is_gray(ink)]
        self._resolver = resolver

    def element(self, element: dict[str, Any]) -> dict[str, Any]:
        """Return the element, or a copy with other colors."""
        element_type = str(element.get("type"))
        if element_type not in _FIELDS:
            return element
        # The renderer has colors of its own for a field that is left out.
        whole = {**RENDERER_DEFAULTS.get(element_type, {}), **element}
        changed = deepcopy(whole)
        walk_color_fields(_FIELDS[element_type], changed, self.color)
        # A color written in a text has no definition, so it is ink.
        change_markup(changed, partial(renamed_markup, rename=self.color))
        return element if changed == whole else changed

    def color(self, name: str, field: dict[str, Any] | None = None) -> str:
        """Return the name of what is drawn for a color."""
        *channels, opacity = self._resolver.resolve(name)
        color = cast("Rgb", tuple(channels))
        if opacity < 255 or color in self._inks:
            return name
        use = (field or {}).get("colorUse")
        if use == PAPER:
            # Dots or a color would make a code hard to read.
            return WHITE if lightness_of(color) >= _LIGHT_AREA else BLACK
        return self._fill(name, color) if use == FILL else self._ink(color)

    def _ink(self, color: Rgb) -> str:
        if not _is_gray(color):
            hue = _hue(color)
            # Between two colors that are as close, the first of the palette.
            by_turn = {_turn(hue, _hue(ink)): ink for ink in reversed(self._colored)}
            turn = min(by_turn, default=180)
            if turn <= _CLOSE:
                return "#{:02x}{:02x}{:02x}".format(*by_turn[turn])
        return WHITE if lightness_of(color) > _LIGHT_INK else BLACK

    def _fill(self, name: str, color: Rgb) -> str:
        if not _is_gray(color):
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
