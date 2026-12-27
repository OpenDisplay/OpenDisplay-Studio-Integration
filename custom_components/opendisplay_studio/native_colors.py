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
from itertools import chain
from types import ModuleType
from typing import Final, NamedTuple

from PIL import Image

from .palette import palette_inks

_LIBRARY: Final = "epaper_dithering"
# From 7.1 on, below 8. What is no plain release does not count.
_FITTING_VERSION: Final = re.compile(r"7\.[1-9][0-9]*\.[0-9]+")
_NEEDED_NAMES: Final = ("DitherOptions", "Palette", "dither_image")
# Each pixel gets the nearest color, without dots.
_WITHOUT_DOTS: Final = "none"
# As OpenDisplay does it for a dashboard that does not say.
DEFAULT_METHOD: Final = "burkes"


class NativeColors(NamedTuple):
    """The colors that a display can show, and how its photos are made of them."""

    # A palette of `palettes.json`.
    palette: str
    # One of `DITHER_MODES`.
    method: str

    @property
    def makes_dots(self) -> bool:
        """Return whether a photo looks different from everything else."""
        return self.method != _WITHOUT_DOTS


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
) -> Image.Image:
    """
    Return a copy of the picture that has only colors of the display.

    Each pixel gets the nearest one. Where the mask `photos` is not black the picture is
    made of dots instead, but what has exactly a color of the display stays solid there
    too. This takes a while for a large picture, so call it from a thread.
    """
    solid = _in_inks(library, picture, colors.palette, _WITHOUT_DOTS)
    if photos is None or photos.getbbox() is None or not colors.makes_dots:
        return solid
    # A photo with a soft edge must not be mixed with the solid colors.
    is_photo = photos.point(lambda opacity: 255 if opacity else 0)
    solid.paste(picture, mask=is_photo)
    # Of the whole display, or the dots of a photo would move with another photo.
    return _in_inks(library, solid, colors.palette, colors.method)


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
