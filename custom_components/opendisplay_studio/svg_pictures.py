"""
Exchange the SVG drawings among the pictures of a dashboard for PNGs.

Whatever comes afterwards treats them as photos. A drawing has no pixels of its own, so
it is made as large as its frame needs, and its edges stay sharp.
"""

from __future__ import annotations

import re
from base64 import b64encode
from math import ceil, cos, floor, isfinite, radians, sin, sqrt
from typing import TYPE_CHECKING, Any, Final

from .const import DOMAIN
from .images import (
    NOT_A_PICTURE,
    ImageSourceError,
    data_in_address,
    picture_address,
    shown_address,
    unexpected_error,
)
from .picture_gate import box_instead
from .render_warnings import RenderWarning, WarningCode
from .svg_cleaning import SVG, CleanSvg, SvgRefusedError, cleaned_svg
from .svg_drawings import SvgDrawingError

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

SVG_ADDRESS: Final = re.compile(r"\s*data:image/svg\+xml[;,]", re.IGNORECASE)
# What it takes to draw one grows with its pixels. A frame on 2560x1440 is below this.
MAX_PIXELS: Final = 4_000_000
MAX_SIDE: Final = 4096
# To cover a frame the renderer enlarges the whole picture first, 4 bytes for a pixel.
MAX_COVERING_PIXELS: Final = 25_000_000
# A side that is too long only because of the calculation gets no pixel more.
ROUNDING: Final = 1e-6

PROBLEMS: Final = {
    "unavailable": "this Home Assistant cannot draw SVG",
    "too_slow": "it takes too long to draw this",
    "failed": "this cannot be drawn",
}
# The panel shows a drawing no larger than this before it is added.
SHOWN: Final = {"xsize": 640, "ysize": 640, "resize_method": "contain"}


class DrawingError(ImageSourceError):
    """A drawing cannot be used. The panel has a sentence for the code."""

    def __init__(self, code: str, message: str) -> None:
        """Keep the code beside the message."""
        super().__init__(message)
        self.code = code


async def async_without_drawings(
    hass: HomeAssistant,
    elements: list[dict[str, Any]],
    language: str,
    warnings: list[RenderWarning],
) -> list[dict[str, Any]]:
    """
    Return elements with a PNG for each SVG, or a gray box if it cannot be drawn.

    A warning tells why, but never quotes the drawing. They are drawn one by one, so
    that a picture that nobody waits for any more leaves one behind at most.
    """

    async def exchanged(element: dict[str, Any]) -> list[dict[str, Any]]:
        url = picture_address(element)
        if url is None or not is_drawing(url):
            return [element]
        try:
            return [{**element, "url": await async_png_address(hass, url, element)}]
        except ImageSourceError as err:
            details = {"url": shown_address(url), "message": str(err)}
        warning = RenderWarning(WarningCode.IMAGE_FAILED, details=details)
        if warning not in warnings:
            warnings.append(warning)
        boxed: list[dict[str, Any]] = await hass.data[DOMAIN].renderer.async_run_job(
            box_instead, element, language, "drawing_failed"
        )
        return boxed

    return [part for element in elements for part in await exchanged(element)]


def is_drawing(url: str) -> bool:
    """Return whether an address holds an SVG drawing itself."""
    return SVG_ADDRESS.match(url) is not None


async def async_checked_drawing(
    hass: HomeAssistant, text: str, left: int
) -> dict[str, Any]:
    """
    Clean a pasted drawing and draw it once, so that a costly one is refused at once.

    Its address has at most `left` characters. Raises `ImageSourceError`.
    """
    clean = await hass.data[DOMAIN].renderer.async_run_job(_cleaned_text, text)
    url = f"data:image/svg+xml;base64,{b64encode(clean.text.encode()).decode()}"
    if len(url) > left:
        raise DrawingError("image_too_large", "the drawing is too large to be kept")
    picture = await _async_png_address(hass, clean, SHOWN)
    width, height = clean.size
    size = {"width": width, "height": height}
    return {"url": url, "picture": picture, **size, "ignored": clean.ignored}


async def async_png_address(
    hass: HomeAssistant, url: str, element: dict[str, Any]
) -> str:
    """
    Return the address of a PNG of the drawing at `url`, for the frame of `element`.

    Without a frame it has the size of the drawing. Raises `ImageSourceError`.
    """
    # Always, because a file or a template can bring one that was never cleaned.
    clean = await hass.data[DOMAIN].renderer.async_run_job(_cleaned, url)
    return await _async_png_address(hass, clean, element)


async def _async_png_address(
    hass: HomeAssistant, clean: CleanSvg, element: dict[str, Any]
) -> str:
    drawings = hass.data[DOMAIN].svg_drawings
    try:
        size = _size_in_frame(clean.size, element)
        png: bytes = await drawings.async_png(_resized(clean, size), size)
    except SvgDrawingError as err:
        raise DrawingError("drawing_" + err.problem, PROBLEMS[err.problem]) from None
    except ImageSourceError:
        raise
    except Exception as err:  # noqa: BLE001 - one drawing never stops a dashboard
        raise unexpected_error(err) from None
    return f"data:image/png;base64,{b64encode(png).decode()}"


def _cleaned(url: str) -> CleanSvg:
    try:
        return _cleaned_text(data_in_address(url).decode())
    except UnicodeDecodeError:
        raise ImageSourceError(NOT_A_PICTURE) from None


def _cleaned_text(text: str) -> CleanSvg:
    try:
        return cleaned_svg(text)
    except SvgRefusedError as err:
        message = f"this drawing cannot be used: {err.reason.replace('_', ' ')}"
        raise DrawingError("drawing_" + err.reason, message) from None
    except Exception as err:  # noqa: BLE001 - its text could quote the drawing
        raise unexpected_error(err) from None


def _resized(clean: CleanSvg, size: tuple[int, int]) -> str:
    """
    Return a drawing of exactly this size in pixels, which it fills up to the edges.

    `resvg_py` rounds the size of a drawing before it scales it. A small one would get
    an empty margin, and others a pixel more than asked.
    """
    width, height = size
    box = f"0 0 {clean.size[0]!r} {clean.size[1]!r}"
    return (
        f'<svg xmlns="{SVG}" width="{width}" height="{height}" viewBox="{box}"'
        f' preserveAspectRatio="none">{clean.text}</svg>'
    )


def _size_in_frame(
    size: tuple[float, float], element: dict[str, Any]
) -> tuple[int, int]:
    """
    Return how large a drawing has to be for its frame, in whole pixels.

    Raises `ImageSourceError` if it is much too long to cover the frame.
    """
    width, height = size
    turn = element.get("rotate") or 0
    frame: list[Any] = [element.get("xsize"), element.get("ysize"), turn]
    # An Inklet can give anything, and the Code view has templates.
    if not all(isinstance(value, int | float) and isfinite(value) for value in frame):
        return _limited(width, height)
    # The drawing is turned before it is fitted.
    turned = _turned(width, height, turn)
    wide, high = frame[0] / turned[0], frame[1] / turned[1]
    scale = max(wide, high)
    method = element.get("resize_method")
    if method == "contain":
        scale = min(wide, high)
    elif method == "cover" and turned[0] * turned[1] * scale**2 > MAX_COVERING_PIXELS:
        raise ImageSourceError("this drawing is too long to cover its frame")
    elif method == "crop":
        own = _limited(width, height)
        # Pillow makes room for each pixel that a turned picture touches.
        across, down = (
            ceil((side + long) / 2 - ROUNDING) - floor((side - long) / 2 + ROUNDING)
            for side, long in zip(own, _turned(*own, turn), strict=True)
        )
        # A picture that is smaller on both sides is enlarged for this, any other not.
        if across >= frame[0] or down >= frame[1]:
            return own
    return _limited(width, height, scale)


def _turned(width: float, height: float, turn: float) -> tuple[float, float]:
    """Return the size of the box around a turned picture."""
    across, down = abs(cos(radians(turn))), abs(sin(radians(turn)))
    return width * across + height * down, width * down + height * across


def _limited(width: float, height: float, scale: float = 1) -> tuple[int, int]:
    """Return a scaled size in whole pixels that does not take too long to draw."""
    scale = min(
        scale, MAX_SIDE / max(width, height), sqrt(MAX_PIXELS / (width * height))
    )
    sides = width * scale, height * scale
    whole = [max(1, ceil(side - ROUNDING)) for side in sides]
    if whole[0] * whole[1] > MAX_PIXELS:
        whole = [max(1, floor(side)) for side in sides]
    return whole[0], whole[1]
