"""
Turn a picture into the native colors of a display, and photos into dots of them.

This is the only module that talks to `epaper-dithering`, the library with which
OpenDisplay does the same. Studio does not ask for it in its manifest: Home Assistant
keeps one copy of a package, and its own OpenDisplay integration pins an older one than
the integration from HACS. Without a fitting copy pictures stay in full color, and
OpenDisplay turns them into dots.
"""

from __future__ import annotations

import re
import sys
from functools import lru_cache
from itertools import chain
from types import ModuleType
from typing import Final, NamedTuple

from PIL import Image, ImageChops

from .palette import GRAY_SPREAD, Rgb, has_grays, is_gray, palette_inks

_LIBRARY: Final = "epaper_dithering"
# From 7.1 on, below 8. What is no plain release does not count.
_FITTING_VERSION: Final = re.compile(r"7\.[1-9][0-9]*\.[0-9]+")
_NEEDED_NAMES: Final = ("DitherOptions", "Palette", "dither_image")
# Each pixel gets the nearest color, without dots.
_WITHOUT_DOTS: Final = "none"
# The darkest gray that is nearer to white than to black for the library.
_WHITE_FROM: Final = 100
# As OpenDisplay does it for a dashboard that does not say.
DEFAULT_METHOD: Final = "burkes"


class NativeColors(NamedTuple):
    """The colors that a display can show, and how its photos are made of them."""

    # A palette of `palettes.json`.
    palette: str
    # One of `DITHER_MODES`.
    method: str
    # Whether everything becomes dots, and not only photos and some fills.
    dithers_all: bool = False

    @property
    def makes_dots(self) -> bool:
        """Return whether a photo looks different from everything else."""
        return self.method != _WITHOUT_DOTS


class Dots(NamedTuple):
    """The color that dots imitate, and the palette that they are of."""

    color: Rgb
    palette: str


def is_fitting_version(version: str) -> bool:
    """Return whether Studio can use this version of the library."""
    return _FITTING_VERSION.fullmatch(version) is not None


def color_library() -> ModuleType | None:
    """
    Return the library for colors that OpenDisplay has loaded, or None if none fits.

    Studio never loads it. Home Assistant may still exchange it when it sets up
    OpenDisplay, and whichever copy was loaded first stays in memory for both.
    """
    library = sys.modules.get(_LIBRARY)
    # There is no version yet while another thread loads it.
    if not is_fitting_version(str(getattr(library, "__version__", ""))):
        return None
    has_all = all(callable(getattr(library, name, None)) for name in _NEEDED_NAMES)
    return library if has_all else None


def in_native_colors(
    library: ModuleType,
    picture: Image.Image,
    colors: NativeColors,
    photos: Image.Image | None = None,
    dots: dict[Rgb, Dots] | None = None,
) -> Image.Image:
    """
    Return a copy of the picture that has only colors of the display.

    Each pixel gets the nearest one. Where `photos`, a picture of them alone, is not
    clear, dots are made instead, but what has exactly a color of the display stays
    solid there too. With `dithers_all` that is so everywhere. What has exactly one of
    the colors in `dots` becomes those, unless a photo has it there. This takes a while
    for a large picture, so call it from a thread.
    """
    if colors.dithers_all:
        return _all_in_dots(library, picture, colors)
    native = _with_photos(library, picture, colors, photos)
    for color, imitated in (dots or {}).items():
        where = _where(picture, color)
        if photos is not None:
            where = ImageChops.subtract(where, _where(photos, color))
        if where.getbbox() is None:
            continue
        sheet = _sheet(library, picture.size, imitated, colors.method)
        native.paste(sheet, mask=where)
    return native


# Each takes up to a sixth of a second and 6 MB, and the editor draws after each change.
@lru_cache(maxsize=4)
def _sheet(
    library: ModuleType, size: tuple[int, int], dots: Dots, method: str
) -> Image.Image:
    """
    Return a whole display of dots.

    So they stay where they are when an element moves, and nothing beside it gets any.
    """
    return _in_inks(library, Image.new("RGB", size, dots.color), dots.palette, method)


def _where(picture: Image.Image, color: Rgb) -> Image.Image:
    """Return a mask of the pixels that have exactly this color."""
    plain = Image.new("RGB", picture.size, color)
    red, green, blue = ImageChops.difference(picture.convert("RGB"), plain).split()
    furthest = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    return furthest.point(lambda distance: 0 if distance else 255)


def _with_photos(
    library: ModuleType,
    picture: Image.Image,
    colors: NativeColors,
    photos: Image.Image | None,
) -> Image.Image:
    """Return the nearest colors, with dots in the photos."""
    drawn = picture if has_grays(colors.palette) else _without_grays(picture)
    solid = _in_inks(library, drawn, colors.palette, _WITHOUT_DOTS)
    if photos is None or not colors.makes_dots:
        return solid
    opacity = photos.getchannel("A")
    if opacity.getbbox() is None:
        return solid
    picture = _as_dark(picture, colors.palette)
    # A photo with a soft edge must not be mixed with the solid colors.
    is_photo = opacity.point(lambda value: 255 if value else 0)
    solid.paste(picture, mask=is_photo)
    # Of the whole display, or the dots of a photo would move with another photo.
    return _in_inks(library, solid, colors.palette, colors.method)


def _all_in_dots(
    library: ModuleType, picture: Image.Image, colors: NativeColors
) -> Image.Image:
    """Return the picture made of dots. What has a color of the display stays solid."""
    picture = _as_dark(picture, colors.palette)
    if not colors.makes_dots and not has_grays(colors.palette):
        picture = _without_grays(picture)
    return _in_inks(library, picture, colors.palette, colors.method)


def _as_dark(picture: Image.Image, palette: str) -> Image.Image:
    """Return the picture in gray for a display without any color."""
    # Bright red and orange would count as white.
    has_color = not all(map(is_gray, palette_inks(palette).values()))
    return picture if has_color else picture.convert("L")


def _without_grays(picture: Image.Image) -> Image.Image:
    """
    Return the picture with each gray made black or white.

    Red is the nearest color of a dark gray, so a turned black text had red edges.
    """
    picture = picture.convert("RGB")
    red, green, blue = picture.split()
    most = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    least = ImageChops.darker(ImageChops.darker(red, green), blue)
    spread = ImageChops.subtract(most, least)
    is_gray_there = spread.point(lambda value: 255 if value <= GRAY_SPREAD else 0)
    black_or_white = most.point(lambda value: 255 if value >= _WHITE_FROM else 0)
    picture.paste(black_or_white.convert("RGB"), mask=is_gray_there)
    return picture


def _in_inks(
    library: ModuleType, picture: Image.Image, palette: str, method: str
) -> Image.Image:
    inks = palette_inks(palette)
    known = library.Palette.from_srgb([(rgb, ink, rgb) for ink, rgb in inks.items()])
    options = library.DitherOptions(mode=method)
    indexed: Image.Image = library.dither_image(picture.convert("RGB"), known, options)
    # The library paints how a color looks on paper, and the display needs the pure one.
    indexed.putpalette([*chain.from_iterable(inks.values())])
    return indexed.convert("RGB")
