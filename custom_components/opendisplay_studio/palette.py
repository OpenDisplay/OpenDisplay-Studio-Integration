"""
The display palettes of OpenDisplay, from `palettes.json`.

That file is the one source of palettes: the backend reads it here and the panel
imports it at build time. Each palette lists the colors of one OpenDisplay color scheme
(`schemes` names the `ColorScheme` members that use it). A color has an `id` to name
it, a `value` to store in a dashboard, which the renderer resolves, and a `hex` to draw.
Gray levels and orange are not names the renderer knows, so their value is their hex.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Final

type Rgb = tuple[int, int, int]

# How much light e-paper reflects, as measured. Its green is dark.
_ON_PAPER: Final = {"red": 0.11, "yellow": 0.83, "blue": 0.14, "green": 0.15}
_BLACK_ON_PAPER: Final = 0.045
# How far the channels of a gray are apart at most.
GRAY_SPREAD: Final = 15

_PALETTES: Final[dict[str, dict[str, Any]]] = json.loads(
    (Path(__file__).parent / "palettes.json").read_text(encoding="utf-8")
)

PALETTE_COLORS: Final[dict[str, tuple[str, ...]]] = {
    palette: tuple(color["value"] for color in definition["colors"])
    for palette, definition in _PALETTES.items()
}

PALETTE_BY_COLOR_SCHEME: Final[dict[str, str]] = {
    scheme: palette
    for palette, definition in _PALETTES.items()
    for scheme in definition["schemes"]
}

SUPPORTED_COLORS: Final[frozenset[str]] = frozenset(
    color for colors in PALETTE_COLORS.values() for color in colors
)

HEX_BY_COLOR: Final[dict[str, str]] = {
    color["value"]: color["hex"]
    for definition in _PALETTES.values()
    for color in definition["colors"]
}

VALUE_BY_HEX: Final[dict[str, str]] = {
    hex_color: value for value, hex_color in HEX_BY_COLOR.items()
}


def accent_color_for_palette(palette: str) -> str:
    """Return the renderer accent used by a display palette."""
    return str(_PALETTES[palette]["accent"])


def _channels(hex_color: str) -> Rgb:
    red, green, blue = bytes.fromhex(hex_color.removeprefix("#"))
    return red, green, blue


def palette_inks(palette: str) -> dict[str, Rgb]:
    """Return the red, green and blue of each color of a palette, by its id."""
    return {
        color["id"]: _channels(color["hex"]) for color in _PALETTES[palette]["colors"]
    }


def is_gray(color: Rgb) -> bool:
    """Return whether this is a gray, black or white."""
    return max(color) - min(color) <= GRAY_SPREAD


def has_grays(palette: str) -> bool:
    """Return whether a palette has more grays than black and white."""
    inks = palette_inks(palette).values()
    return any(is_gray(ink) and 0 < ink[0] < 255 for ink in inks)


def lightness(color: str) -> float:
    """Return how light a supported color looks, from 0 for black to 1 for white."""
    return lightness_of(_channels(HEX_BY_COLOR.get(color, color)))


def lightness_of(color: Rgb) -> float:
    """Return the same for red, green and blue."""
    red, green, blue = (channel / 255 for channel in color)
    return 0.299 * red + 0.587 * green + 0.114 * blue


def light_on_paper(color: Rgb) -> float:
    """Return how much light a color of a display reflects, from 0 to 1."""
    name = VALUE_BY_HEX.get("#{:02x}{:02x}{:02x}".format(*color), "")
    # What looks half as light as white reflects far less than half of the light.
    return _ON_PAPER.get(name, light_of_dots(lightness_of(color) ** 2.2))


def light_of_dots(share: float) -> float:
    """Return the same for black with this share of white dots."""
    return _BLACK_ON_PAPER + (1 - _BLACK_ON_PAPER) * share


def contrast_of(light: float, other: float) -> float:
    """Return the contrast of what reflects this much light, as in WCAG."""
    return (max(light, other) + 0.05) / (min(light, other) + 0.05)
