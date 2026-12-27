"""
Turn a picture into the native colors of a display, and photos into dots of them.

This is the only module that talks to `epaper-dithering`, the library with which
OpenDisplay does the same. Studio does not ask for it in its manifest: Home Assistant
keeps one copy of a package, and its own OpenDisplay integration pins an older one than
the integration from HACS. Without a fitting copy pictures stay in full color, and
OpenDisplay turns them into dots.
"""

from __future__ import annotations

import sys
from asyncio import CancelledError
from itertools import chain
from types import ModuleType
from typing import Final, NamedTuple

from PIL import Image

from .palette import palette_inks

_LIBRARY: Final = "epaper_dithering"
_OLDEST_VERSION: Final = (7, 1)
_FIRST_UNKNOWN_VERSION: Final = (8, 0)
# Each pixel gets the nearest color, without dots.
_WITHOUT_DOTS: Final = "none"


class NativeColorsError(RuntimeError):
    """The library could not do its work."""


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


def color_library() -> ModuleType | None:
    """
    Return the library for colors that OpenDisplay has loaded, or None if none fits.

    Studio never loads it. Home Assistant may still exchange it when it sets up
    OpenDisplay, and whichever copy was loaded first stays in memory for both.
    """
    library = sys.modules.get(_LIBRARY)
    # There is no version yet while another thread loads it.
    version = str(getattr(library, "__version__", "")).split(".")
    try:
        major_and_minor = tuple(map(int, version[:2]))
    except ValueError:
        return None
    fits = _OLDEST_VERSION <= major_and_minor < _FIRST_UNKNOWN_VERSION
    return library if fits else None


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
    too. This takes a while for a large picture, so call it from a thread. Whatever goes
    wrong in the library raises `NativeColorsError`.
    """
    try:
        return _converted(library, picture, colors, photos)
    except KeyboardInterrupt, SystemExit, CancelledError:
        raise
    # A Rust panic is not even an `Exception`.
    except BaseException as err:
        reason = f"{type(err).__name__}: {err}"
        raise NativeColorsError(reason) from err


def _converted(
    library: ModuleType,
    picture: Image.Image,
    colors: NativeColors,
    photos: Image.Image | None,
) -> Image.Image:
    solid = _in_inks(library, picture, colors.palette, _WITHOUT_DOTS)
    box = None if photos is None else photos.getbbox()
    if photos is None or box is None or not colors.makes_dots:
        return solid
    # A photo with a soft edge must not be mixed with the solid colors.
    is_photo = photos.crop(box).point(lambda opacity: 255 if opacity else 0)
    # Dots never go beyond pixels in colors of the display, so the box is enough.
    dotted = solid.crop(box)
    dotted.paste(picture.crop(box), mask=is_photo)
    solid.paste(_in_inks(library, dotted, colors.palette, colors.method), box)
    return solid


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
