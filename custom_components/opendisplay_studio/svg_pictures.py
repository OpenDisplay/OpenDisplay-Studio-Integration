"""
Exchange the SVG drawings among the pictures of a dashboard for PNGs.

Whatever comes afterwards treats them as photos. A drawing has no pixels of its own, so
it is made as large as its frame needs, and its edges stay sharp.
"""

from __future__ import annotations

import asyncio
import re
from base64 import b64encode
from math import ceil, cos, isfinite, radians, sin, sqrt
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
# A side that is too long only because of the calculation gets no pixel more.
ROUNDING: Final = 1e-6

PROBLEMS: Final = {
    "unavailable": "this Home Assistant cannot draw SVG",
    "too_slow": "it takes too long to draw this",
    "failed": "this cannot be drawn",
}


async def async_without_drawings(
    hass: HomeAssistant,
    elements: list[dict[str, Any]],
    language: str,
    warnings: list[RenderWarning],
) -> list[dict[str, Any]]:
    """
    Return elements with a PNG for each SVG, or a gray box if it cannot be drawn.

    A warning tells why, but never quotes the drawing.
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

    parts = await asyncio.gather(*map(exchanged, elements))
    return [element for part in parts for element in part]


def is_drawing(url: str) -> bool:
    """Return whether an address holds an SVG drawing itself."""
    return SVG_ADDRESS.match(url) is not None


async def async_png_address(
    hass: HomeAssistant, url: str, element: dict[str, Any]
) -> str:
    """
    Return the address of a PNG of the drawing at `url`, for the frame of `element`.

    Without a frame it has the size of the drawing. Raises `ImageSourceError`.
    """
    studio = hass.data[DOMAIN]
    try:
        # Again, because a file or a template can bring one that was never cleaned.
        clean = await studio.renderer.async_run_job(_cleaned, url)
        size = _size_in_frame(clean.size, element)
        png: bytes = await studio.svg_drawings.async_png(_resized(clean, size), size)
    except SvgDrawingError as err:
        raise ImageSourceError(PROBLEMS[err.problem]) from None
    except ImageSourceError:
        raise
    except Exception as err:  # noqa: BLE001 - one drawing never stops a dashboard
        raise unexpected_error(err) from None
    return f"data:image/png;base64,{b64encode(png).decode()}"


def _cleaned(url: str) -> CleanSvg:
    try:
        return cleaned_svg(data_in_address(url).decode())
    except UnicodeDecodeError:
        raise ImageSourceError(NOT_A_PICTURE) from None
    except SvgRefusedError as err:
        message = f"this drawing cannot be used: {err.reason.replace('_', ' ')}"
        raise ImageSourceError(message) from None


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
    """Return how large a drawing has to be for its frame, in whole pixels."""
    width, height = size
    scale = 1.0
    turn = element.get("rotate") or 0
    frame: list[Any] = [element.get("xsize"), element.get("ysize"), turn]
    # An Inklet can give anything, and the Code view has templates.
    if all(isinstance(value, int | float) and isfinite(value) for value in frame):
        angle = radians(frame[2])
        across, down = abs(cos(angle)), abs(sin(angle))
        # The drawing is turned before it is fitted.
        wide = frame[0] / (width * across + height * down)
        high = frame[1] / (width * down + height * across)
        method = element.get("resize_method")
        if method == "contain":
            scale = min(wide, high)
        # A picture that is smaller on both sides is enlarged for this, any other not.
        elif method != "crop" or min(wide, high) > 1:
            scale = max(wide, high)
    longest = MAX_SIDE / max(size)
    scale = min(scale, longest, sqrt(MAX_PIXELS / (width * height)))
    return (
        max(1, ceil(width * scale - ROUNDING)),
        max(1, ceil(height * scale - ROUNDING)),
    )
