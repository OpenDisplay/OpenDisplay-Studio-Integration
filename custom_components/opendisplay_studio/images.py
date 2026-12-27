"""
Turn the image sources of `dlimg` elements into image data the renderer can draw.

The renderer loads absolute file paths and web addresses itself. Neither suits Home
Assistant: any file could be read, a failure stops the whole dashboard, and a slow
server keeps one of the few places for rendering busy. The renderer also knows nothing
about camera entities or Home Assistant's `/local` and `/media` paths. So every source
is loaded and checked here, before the render, where one that fails can be left out.
"""

from __future__ import annotations

import asyncio
import re
from base64 import b64decode, b64encode
from dataclasses import dataclass
from fractions import Fraction
from functools import partial
from io import BytesIO
from math import ceil
from pathlib import Path
from traceback import format_tb
from typing import TYPE_CHECKING, Any, Final

from aiohttp import ClientError, ClientResponseError, InvalidURL
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util.hass_dict import HassKey
from PIL import ExifTags, Image, ImageChops, ImageEnhance, ImageStat

from .const import DATA_TIMEOUT_SECONDS, DOMAIN, LOGGER
from .primitives import DEFAULT_PRIMITIVES
from .private_attributes import may_name_a_login
from .render_warnings import RenderWarning, WarningCode
from .validation import is_data_address

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.core import HomeAssistant

ENTITY_PATTERN: Final = re.compile(r"^(camera|image)\.[a-z0-9_]+$")
LOCAL_PREFIX: Final = "/local/"
MEDIA_PREFIX: Final = "/media/"
MEDIA_SOURCE_PREFIX: Final = "media-source://"
# The media sources that never give a picture, each with what a warning says about it.
NO_PICTURE_SOURCES: Final = {
    "tts": "text to speech gives no picture",
    DOMAIN: "a dashboard cannot be used as a picture",
}
# The name of one, up to where it ends. Refusing and listing must agree on that.
NO_PICTURE_NAME: Final = rf"({'|'.join(NO_PICTURE_SOURCES)})(?!\w)"
NO_PICTURE_MEDIA: Final = re.compile(
    MEDIA_SOURCE_PREFIX + NO_PICTURE_NAME, re.IGNORECASE | re.ASCII
)
# Any media source but the files of the home may contact the internet, also one that
# Studio does not know. The camera behind one can be a service on the internet. Those
# that give no picture are never loaded.
OUTSIDE_MEDIA: Final = re.compile(
    rf"{MEDIA_SOURCE_PREFIX}"
    rf"(?!(?:media_source|image_upload|ai_task)/|{NO_PICTURE_NAME})",
    re.IGNORECASE | re.ASCII,
)
MAX_IMAGE_BYTES: Final = 16 * 1024 * 1024
MAX_WEB_IMAGE_BYTES: Final = 32 * 1024 * 1024
CHUNK_BYTES: Final = 64 * 1024

WEB_PREFIXES: Final = ("http://", "https://")
# A web address whose parts are certain: the scheme, a user and password, and the rest.
READABLE_ADDRESS: Final = re.compile(
    r"(https?://)(?:[^/?#]*@)?((?:[\w.-]+|\[[^]/?#@]+\])(?::\d+)?(?:[/?#].*)?)",
    re.DOTALL,
)
BASE64_MARK: Final = re.compile(r";base64,", re.IGNORECASE)
# A picture inside its address can be megabytes of text. A warning shows its type only.
MAX_DATA_TYPE_LENGTH: Final = 40

OUTSIDE: Final = "the file is outside the folders Home Assistant serves"
NOT_A_PICTURE: Final = "this is not a picture Studio can read"
# Said instead of the message of a source that can hold an address with its password.
NO_CAMERA_PICTURE: Final = "the camera gives no picture"
NO_ENTITY_PICTURE: Final = "the image entity gives no picture"
NO_MEDIA_PICTURE: Final = "the media source gives no picture"
# The longest side of the picture in which the panel lets the user choose a part.
SMALL_PICTURE_SIDE: Final = 640
# How well a picture inside a dashboard is kept, from the best to the smallest file.
EMBEDDED_QUALITIES: Final = (80, 70, 60)
MAX_WEBP_SIDE: Final = 16383
# The renderer refuses to enlarge a picture for these, and draws nothing at all then.
FILLING_METHODS: Final = ("cover", "crop")

# Degrees clockwise that the EXIF mark of a camera asks for, by how it was held.
# The renderer turns a picture by any angle, so these cost nothing more.
TURNS_BY_MARK: Final = {3: 180, 6: 90, 8: 270}
# But it cannot mirror one.
MIRRORINGS_BY_MARK: Final = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    7: Image.Transpose.TRANSVERSE,
}
# What Pillow calls the photos of cameras; many phones put several into one file.
JPEG_FORMATS: Final = ("JPEG", "MPO")

# A decoded picture takes far more memory than its file, so one is decoded at a time.
DECODING: HassKey[asyncio.Semaphore] = HassKey(f"{DOMAIN}.decoding")
# A picture that waits for that is in the memory. So the panel only loads one at a time.
PREVIEWING: HassKey[asyncio.Lock] = HassKey(f"{DOMAIN}.previewing")

# How much of what is cut off goes on the left and at the top, in percent.
type Focus = tuple[float, float]
MIDDLE: Final[Focus] = (50, 50)
# How much brighter, richer in contrast and more colorful, from -100 to 100.
type Adjustments = tuple[float, float, float]


def is_web_address(url: str) -> bool:
    """Return whether an image source is loaded from the network."""
    return url.startswith(WEB_PREFIXES)


def may_use_web(url: str) -> bool:
    """Return whether loading an image source may contact the internet."""
    return is_web_address(url) or OUTSIDE_MEDIA.match(url) is not None


class ImageSourceError(Exception):
    """An image source could not be turned into image data."""


class ImageTooLargeError(ImageSourceError):
    """A picture does not fit into what is left for a dashboard."""


@dataclass(frozen=True, slots=True)
class _Source:
    """A picture that can be decoded, without its pixels."""

    content: bytes
    size: tuple[int, int]
    for_renderer: str | bytes
    # Degrees clockwise until the picture stands upright.
    turn: int = 0


@dataclass(frozen=True, slots=True)
class SmallPicture:
    """An upright picture for the panel, and the size of the one it was made from."""

    jpeg: bytes
    width: int
    height: int


async def async_small_picture(hass: HomeAssistant, url: str) -> SmallPicture:
    """
    Return the picture at an address, small enough for the panel.

    It is loaded and checked as for drawing. Raises `ImageSourceError`.
    """
    return await _async_for_panel(hass, url, _small_picture)


async def async_embedded_picture(
    hass: HomeAssistant, url: str, frame: tuple[int, int], left: int
) -> str:
    """
    Return an address that holds the picture itself, for the size it is shown at.

    It has at most `left` characters. The picture is loaded and checked as for drawing.
    Raises `ImageSourceError`.
    """
    make = partial(_embedded_picture, frame=frame, left=left)
    return await _async_for_panel(hass, url, make)


async def _async_for_panel[Result](
    hass: HomeAssistant, url: str, make: Callable[[_Source], Result]
) -> Result:
    """Return what `make` makes of a picture, one picture at a time."""
    async with hass.data.setdefault(PREVIEWING, asyncio.Lock()):
        source = await _async_source(hass, url)
        if isinstance(source, ImageSourceError):
            raise source
        try:
            return await _async_decode(hass, partial(make, source))
        except ImageSourceError:
            raise
        except Exception as err:  # noqa: BLE001 - Pillow can raise anything
            raise unexpected_error(err) from None


async def async_load_images(
    hass: HomeAssistant, elements: list[dict[str, Any]], warnings: list[RenderWarning]
) -> list[dict[str, Any]]:
    """
    Return `elements` with a source for every `dlimg` that the renderer can draw.

    All pictures are loaded at the same time, each address once. One that cannot be
    loaded is left out and reported, so it never stops the whole dashboard.
    """
    addresses = list(
        dict.fromkeys(_address(element) for element in elements if _is_image(element))
    )
    results = await asyncio.gather(*(_async_source(hass, url) for url in addresses))
    sources = dict(zip(addresses, results, strict=True))
    for url, result in sources.items():
        if isinstance(result, ImageSourceError):
            details = {"url": shown_address(url), "message": str(result)}
            warnings.append(RenderWarning(WarningCode.IMAGE_FAILED, details=details))
    loaded: list[dict[str, Any]] = []
    for element in elements:
        if not _is_image(element):
            loaded.append(element)
            continue
        source = sources[_address(element)]
        if isinstance(source, ImageSourceError):
            continue
        plain = DEFAULT_PRIMITIVES.without_studio_fields(element)
        upright = _upright(plain, source.turn)
        adjustments = _adjustments(element)
        if adjustments or element.get("resize_method") in FILLING_METHODS:
            finish = partial(
                _finished_if_possible, upright, source, _focus(element), adjustments
            )
            loaded.append(await _async_decode(hass, finish))
        else:
            loaded.append({**upright, "url": source.for_renderer})
    return loaded


def _is_image(element: dict[str, Any]) -> bool:
    return element.get("type") == "dlimg"


def _address(element: dict[str, Any]) -> str:
    """Return the source of an image; an Inklet may give none, or something else."""
    url = element.get("url")
    return url if isinstance(url, str) else ""


def picture_address(element: dict[str, Any]) -> str | None:
    """Return the source of a picture, or None for another element."""
    return _address(element) if _is_image(element) else None


def image_entities(elements: list[dict[str, Any]]) -> set[str]:
    """Return the camera and image entities whose pictures are among `elements`."""
    addresses = {_address(element) for element in elements if _is_image(element)}
    return {url for url in addresses if ENTITY_PATTERN.fullmatch(url)}


def shown_address(url: str) -> str:
    """Return the address for a warning: short, without a password and a query."""
    if is_data_address(url):
        return url.partition(",")[0].partition(";")[0][:MAX_DATA_TYPE_LENGTH]
    return _without_login(url).partition("?")[0]


def _without_login(url: str) -> str:
    if url.startswith((LOCAL_PREFIX, MEDIA_PREFIX, MEDIA_SOURCE_PREFIX)):
        return url
    if readable := READABLE_ADDRESS.fullmatch(url):
        return "".join(readable.groups())
    # Wrongly written, so a password can be anywhere before the last `@`.
    _, mark, rest = url.rpartition("@")
    return f"…@{rest}" if mark else url


async def _async_source(hass: HomeAssistant, url: str) -> _Source | ImageSourceError:
    """Return the picture at an address, or why there is none."""
    try:
        async with asyncio.timeout(DATA_TIMEOUT_SECONDS):
            content = await _async_load(hass, url)
        # Waiting for the decoding of other pictures does not count as a slow source.
        return await _async_decode(hass, partial(_checked_source, url, content))
    except ImageSourceError as err:
        return err
    except TimeoutError:
        return ImageSourceError(f"no answer within {DATA_TIMEOUT_SECONDS} s")
    except Exception as err:  # noqa: BLE001 - a camera or media source can raise anything
        return unexpected_error(err)


def unexpected_error(error: Exception) -> ImageSourceError:
    """Log an error without its text, which can hold a password, and return another."""
    LOGGER.error(
        "A picture of a dashboard could not be loaded: %s\n%s",
        type(error).__name__,
        "".join(format_tb(error.__traceback__)),
    )
    return ImageSourceError("the picture cannot be loaded; the log says why")


async def _async_decode[Result](
    hass: HomeAssistant, decode: Callable[[], Result]
) -> Result:
    """
    Run something that decodes a picture, one at a time.

    A thread cannot be cancelled. So the next one waits for its end, also when nobody
    waits for its result any more.
    """
    turn = hass.data.setdefault(DECODING, asyncio.Semaphore(1))
    await turn.acquire()

    def ended(future: asyncio.Future[Result]) -> None:
        turn.release()
        if not future.cancelled():
            future.exception()  # Otherwise an error that nobody waits for is logged.

    future = hass.async_add_executor_job(decode)
    future.add_done_callback(ended)
    await asyncio.wait([future])
    return future.result()


async def _async_load(hass: HomeAssistant, url: str) -> bytes:
    """Return the content of the file, web address or entity."""
    if not url:
        raise ImageSourceError("the image has no address")
    if is_web_address(url):
        return await _async_web_image(hass, url)
    if is_data_address(url):
        return await hass.async_add_executor_job(data_in_address, url)
    if ENTITY_PATTERN.fullmatch(url):
        return await _async_entity_image(hass, url)
    if url.startswith(MEDIA_SOURCE_PREFIX):
        path = await _async_media_source_path(hass, url)
        return await hass.async_add_executor_job(_read_allowed, hass, path)
    return await hass.async_add_executor_job(_read_local, hass, url)


def _checked_source(url: str, content: bytes) -> _Source:
    """Return the picture as the renderer gets it, or raise `ImageSourceError`."""
    size, mark = _checked_size_and_mark(content)
    mirroring = MIRRORINGS_BY_MARK.get(mark)
    if mirroring is not None:
        size, content = _mirrored(content, mirroring)
        return _Source(content, size, content)
    # The renderer reads an address with its picture inside, but only in small letters.
    is_readable = url.startswith("data:") and ";base64," in url
    for_renderer = url if is_readable else content
    return _Source(content, size, for_renderer, TURNS_BY_MARK.get(mark, 0))


def _checked_size_and_mark(content: bytes) -> tuple[tuple[int, int], int]:
    """
    Decode the whole picture, so that a broken one shows here.

    Return its size and its EXIF mark, which says how the camera was held.

    The pixels are dropped again: those of a few photos together would fill the memory
    of a small computer. The renderer decodes one picture after another.
    """
    try:
        picture = Image.open(BytesIO(content))
        size = picture.size
        # A JPEG is still read to its end, but only every eighth pixel is worked out.
        picture.draft(picture.mode, (1, 1))
        picture.load()
    except Image.DecompressionBombError as err:
        raise ImageSourceError("the picture has too many pixels") from err
    except (OSError, SyntaxError, ValueError) as err:
        raise ImageSourceError(NOT_A_PICTURE) from err
    # Only now: a PNG can have its mark after the pixels, and Pillow itself turns a TIFF
    # and takes its mark away.
    return size, _mark(picture)


def _mark(picture: Image.Image) -> int:
    """Return the EXIF mark of a picture, or 0 if it has none that can be read."""
    try:
        mark = picture.getexif().get(ExifTags.Base.Orientation)
    except Exception:  # noqa: BLE001 - Pillow raises anything for broken EXIF
        return 0
    return mark if isinstance(mark, int) else 0


def _mirrored(
    content: bytes, mirroring: Image.Transpose
) -> tuple[tuple[int, int], bytes]:
    """
    Return the size and the file of a picture that is mirrored as its mark asks.

    A file and not the pixels, so that several such photos do not fill the memory.
    """
    picture = Image.open(BytesIO(content))
    mirrored = picture.transpose(mirroring)
    if mirrored.mode == "CMYK":  # A PNG cannot hold the colors of a printer.
        mirrored = mirrored.convert("RGB")
    output = BytesIO()
    if picture.format in JPEG_FORMATS:
        # A PNG of a photo takes seconds to write, and this happens for every drawing.
        mirrored.save(output, format="JPEG", quality=95, subsampling=0)
    else:
        mirrored.save(output, format="PNG", compress_level=1, icc_profile=None)
    return mirrored.size, output.getvalue()


def _upright(element: dict[str, Any], turn: int) -> dict[str, Any]:
    """Return the element with the turn that its photo needs on top of its own."""
    own_turn = element.get("rotate") or 0
    if not turn or not isinstance(own_turn, (int, float)):
        return element  # Only an Inklet can have a turn that the renderer refuses.
    return {**element, "rotate": own_turn + turn}


def _small_picture(source: _Source) -> SmallPicture:
    stored = Image.open(BytesIO(source.content))
    sides = (SMALL_PICTURE_SIDE, SMALL_PICTURE_SIDE)
    # A large JPEG is decoded smaller at once.
    stored.draft(stored.mode, sides)
    picture = _with_alpha(stored)
    picture.thumbnail(sides)
    # A JPEG has no transparency.
    colors = picture.convert("RGBA").rotate(-source.turn, expand=True)
    paper = Image.new("RGBA", colors.size, "white")
    paper.alpha_composite(colors)
    output = BytesIO()
    paper.convert("RGB").save(output, format="JPEG", quality=85)
    return SmallPicture(output.getvalue(), *_upright_size(source))


def _upright_size(source: _Source) -> tuple[int, int]:
    width, height = source.size
    return (height, width) if source.turn % 180 else (width, height)


def _embedded_picture(source: _Source, frame: tuple[int, int], left: int) -> str:
    """Return the whole picture, upright and just large enough to cover a frame."""
    size = _covering_size(_upright_size(source), frame)
    if max(size) > MAX_WEBP_SIDE:
        raise ImageSourceError(
            "the picture is too long or too wide to be kept in a dashboard"
        )
    stored = Image.open(BytesIO(source.content))
    # A large JPEG is decoded smaller at once. It can still lie on its side here.
    stored.draft(stored.mode, (max(size), max(size)))
    picture = stored.convert("RGBA" if stored.has_transparency_data else "RGB")
    if source.turn:
        picture = picture.rotate(-source.turn, expand=True)
    picture = picture.resize(size, Image.Resampling.LANCZOS)
    for quality in EMBEDDED_QUALITIES:
        output = BytesIO()
        picture.save(output, format="WEBP", quality=quality)
        address = f"data:image/webp;base64,{b64encode(output.getvalue()).decode()}"
        if len(address) <= left:
            return address
    raise ImageTooLargeError("the picture is too large to be kept in this dashboard")


def _covering_size(size: tuple[int, int], frame: tuple[int, int]) -> tuple[int, int]:
    """Return the smallest size of a picture that covers a frame; never a larger one."""
    # A fraction, so that no side is a pixel too long.
    scale = max(Fraction(frame[0], size[0]), Fraction(frame[1], size[1]))
    if scale >= 1:
        return size
    return ceil(size[0] * scale), ceil(size[1] * scale)


def _with_alpha(picture: Image.Image) -> Image.Image:
    """
    Return a picture that can be scaled without a fringe.

    In some files one color stands for transparent. Scaling mixes it into its neighbors.
    """
    is_named = "transparency" in picture.info and picture.mode in {"1", "L", "P", "RGB"}
    return picture.convert("RGBA") if is_named else picture


def _focus(element: dict[str, Any]) -> Focus | None:
    """Return which part of a picture the user chose, or None for the middle."""
    across, down = MIDDLE
    focus = (element.get("focus_x", across), element.get("focus_y", down))
    return None if focus == MIDDLE else focus


def _adjustments(element: dict[str, Any]) -> Adjustments | None:
    """Return how the user changed the look of a picture, or None if not at all."""
    brightness, contrast, color_strength = (
        element.get(key) or 0 for key in ("brightness", "contrast", "color_strength")
    )
    if not (brightness or contrast or color_strength):
        return None
    return brightness, contrast, color_strength


def _finished_if_possible(
    element: dict[str, Any],
    source: _Source,
    focus: Focus | None,
    adjustments: Adjustments | None,
) -> dict[str, Any]:
    """
    Return the element with its picture cut and adjusted, if such a one can be made.

    An Inklet can ask for an endless size or turn. The renderer refuses such an element,
    and only there is it known which item has to be left out.
    """
    try:
        if adjustments is None:
            return _filling(element, source, focus)
        # In the size of the frame, so that a large photo does not take long.
        if element["resize_method"] in FILLING_METHODS:
            framed = _filling(element, source, focus or MIDDLE)
        else:
            framed = _in_frame(element, source)
        return {**framed, "url": _adjusted(framed["url"], adjustments)}
    except Exception:  # noqa: BLE001 - the renderer reports what is wrong
        return {**element, "url": source.for_renderer}


def _filling(
    element: dict[str, Any], source: _Source, focus: Focus | None
) -> dict[str, Any]:
    """
    Return the element with a picture that is large enough to fill its frame.

    One that is smaller on both axes is turned as the element says, and its middle is
    enlarged to the frame. The renderer draws any other one itself, but only the middle.
    So with a chosen part each picture is turned and cut to the frame here.
    """
    unchanged = {**element, "url": source.for_renderer}
    width, height, turn = (element.get(key, 0) for key in ("xsize", "ysize", "rotate"))
    if not all(isinstance(value, (int, float)) for value in (width, height, turn)):
        return unchanged  # Only an Inklet can have such values.
    # No turn makes a side shorter than the shorter one, so this needs no decoding.
    if focus is None and min(source.size) >= min(width, height):
        return unchanged
    picture = Image.open(BytesIO(source.content))
    turned = picture.rotate(-turn, expand=True) if turn else picture
    is_smaller = turned.width < width and turned.height < height
    if focus is None and not is_smaller:
        return unchanged
    is_cut_only = element["resize_method"] == "crop" and not is_smaller
    if focus is not None:
        # A display can make the frame smaller afterwards. Then the renderer makes this
        # picture smaller as a whole, and does not cut it once more.
        element = {**element, "resize_method": "stretch"}
    if is_cut_only:
        cut = _with_alpha(_cut(turned, (int(width), int(height)), focus or MIDDLE))
    elif focus is not None:
        cut = _scaled_cut(_with_alpha(turned), (width, height), focus)
    else:
        cut = _scaled_cut(turned, (width, height), MIDDLE)
    return {**element, "url": cut, "rotate": 0}


def _in_frame(element: dict[str, Any], source: _Source) -> dict[str, Any]:
    """Return the element with its whole picture, scaled as the renderer does it."""
    frame = (int(element["xsize"]), int(element["ysize"]))
    turn = element.get("rotate", 0)
    picture: Image.Image = Image.open(BytesIO(source.content))
    # Before it is scaled, or Pillow decodes a JPEG in another size than the renderer.
    picture.load()
    if turn:
        picture = picture.rotate(-turn, expand=True)
    picture = _with_alpha(picture)
    if element["resize_method"] == "contain":
        picture = _between_bars(picture, frame)
    elif picture.size != frame:
        picture = picture.resize(frame)
    return {**element, "url": picture, "rotate": 0, "resize_method": "stretch"}


def _between_bars(picture: Image.Image, frame: tuple[int, int]) -> Image.Image:
    """Return a whole picture in the middle of its frame, with nothing beside it."""
    picture.thumbnail(frame, Image.Resampling.LANCZOS)
    framed = Image.new("RGBA", frame, (255, 255, 255, 0))
    left = ceil((frame[0] - picture.width) / 2)
    top = ceil((frame[1] - picture.height) / 2)
    framed.paste(picture, (left, top))
    return framed


def _adjusted(picture: Image.Image, adjustments: Adjustments) -> Image.Image:
    """Return a picture with another look. What is transparent in it stays so."""
    brightness, contrast, color_strength = (1 + value / 100 for value in adjustments)
    whole = picture.convert("RGBA")
    transparency = whole.getchannel("A")
    colors = ImageEnhance.Brightness(whole.convert("RGB")).enhance(brightness)
    if contrast != 1:
        colors = _with_contrast(colors, transparency, contrast)
    colors = ImageEnhance.Color(colors).enhance(color_strength)
    colors.putalpha(transparency)
    return colors


def _with_contrast(
    colors: Image.Image, transparency: Image.Image, factor: float
) -> Image.Image:
    """
    Do what `ImageEnhance.Contrast` does, but count a pixel only as far as it is seen.

    Pillow takes the average of all pixels, also of the transparent bars beside a photo.
    """
    seen = ImageStat.Stat(transparency).sum[0]
    if not seen:
        return colors
    light = ImageStat.Stat(ImageChops.multiply(colors.convert("L"), transparency)).sum[
        0
    ]
    average = int(light * 255 / seen + 0.5)
    gray = Image.new("RGB", colors.size, (average, average, average))
    return Image.blend(gray, colors, factor)


def _scaled_cut(
    picture: Image.Image, frame: tuple[float, float], focus: Focus
) -> Image.Image:
    """Return a picture that just covers a frame, without what is beside the frame."""
    width, height = frame
    scale = max(width / picture.width, height / picture.height)
    beside = picture.width - width / scale
    below = picture.height - height / scale
    across, down = focus[0] / 100, focus[1] / 100
    left, top = beside * across, below * down
    right = picture.width - beside * (1 - across)
    bottom = picture.height - below * (1 - down)
    return picture.resize(
        (int(width), int(height)),
        Image.Resampling.LANCZOS,
        box=(max(left, 0), max(top, 0), right, bottom),
    )


def _cut(picture: Image.Image, frame: tuple[int, int], focus: Focus) -> Image.Image:
    """Return the part of a picture in a frame, in its own size as the renderer does."""
    left = _cut_off(picture.width - frame[0], focus[0])
    top = _cut_off(picture.height - frame[1], focus[1])
    return picture.crop((left, top, left + frame[0], top + frame[1]))


def _cut_off(too_many: int, percent: float) -> int:
    """Return how many pixels before the frame are cut off, rounded as the renderer."""
    if too_many < 0:  # The picture is shorter than its frame, and stays in the middle.
        return ceil(too_many / 2)
    # 28 % of 25 are 7, but a little more with floating point numbers, and so 8.
    return ceil(too_many * Fraction(str(percent)) / 100)


async def _async_web_image(hass: HomeAssistant, url: str) -> bytes:
    """Read a picture from the web, but never more of it than the limit."""
    try:
        async with async_get_clientsession(hass).get(url) as response:
            response.raise_for_status()
            content = bytearray()
            async for chunk in response.content.iter_chunked(CHUNK_BYTES):
                content += chunk
                if len(content) > MAX_WEB_IMAGE_BYTES:
                    raise ImageSourceError("the picture is larger than 32 MB")
            return bytes(content)
    except ClientResponseError as err:
        message = f"the server answered {err.status}"
        raise ImageSourceError(message) from err
    except InvalidURL as err:
        raise ImageSourceError("this is not a web address") from err
    except TimeoutError:
        raise
    except ClientError as err:
        raise ImageSourceError("the server cannot be reached") from err


def data_in_address(url: str) -> bytes:
    """Return the picture that a `data:` address holds itself."""
    _, *content = BASE64_MARK.split(url, maxsplit=1)
    if not content:
        raise ImageSourceError("only a data address in base64 can be read")
    try:
        return b64decode(content[0])
    except ValueError as err:
        raise ImageSourceError(NOT_A_PICTURE) from err


def _message(error: Exception, instead: str) -> str:
    """Return the text of an error, or `instead` if it may hold a password."""
    text = str(error)
    return instead if may_name_a_login(text) else text


async def _async_media_source_path(hass: HomeAssistant, uri: str) -> Path:
    """
    Resolve a media source of any kind (local media, Image upload, …) to its file.

    Only a source that is a file on this machine can be drawn: a stream or a
    service on the internet has nothing the renderer can read.
    """
    # Resolving one already hands its text, perhaps a state, to a speech service, or
    # draws a dashboard, which could be the one that is drawn now.
    if no_picture := NO_PICTURE_MEDIA.match(uri):
        raise ImageSourceError(NO_PICTURE_SOURCES[no_picture.group(1).lower()])
    # Imported here: a dashboard without images never needs the media source component.
    from homeassistant.components import media_source  # noqa: PLC0415

    try:
        playable = await media_source.async_resolve_media(hass, uri, None)
    except media_source.Unresolvable as err:
        raise ImageSourceError(_message(err, NO_MEDIA_PICTURE)) from err
    if playable.path is None:
        message = "this media source gives no file Home Assistant can read"
        raise ImageSourceError(message)
    return playable.path


async def _async_entity_image(hass: HomeAssistant, entity_id: str) -> bytes:
    # Imported here: the camera component pulls in image libraries that a
    # dashboard without a camera picture never needs.
    from homeassistant.components import camera, image  # noqa: PLC0415

    is_camera = entity_id.startswith("camera.")
    fetch = camera.async_get_image if is_camera else image.async_get_image
    try:
        return bytes((await fetch(hass, entity_id)).content)
    except HomeAssistantError as err:
        instead = NO_CAMERA_PICTURE if is_camera else NO_ENTITY_PICTURE
        raise ImageSourceError(_message(err, instead)) from err


def local_path(hass: HomeAssistant, url: str) -> Path:
    """Return the file of `/local/…` or `/media/<source>/…`, if it may be served."""
    if url.startswith(LOCAL_PREFIX):
        root = Path(hass.config.path("www"))
        relative = url.removeprefix(LOCAL_PREFIX)
    elif url.startswith(MEDIA_PREFIX):
        source, _, relative = url.removeprefix(MEDIA_PREFIX).partition("/")
        directory = hass.config.media_dirs.get(source)
        if directory is None:
            message = f"unknown media source {source!r}"
            raise ImageSourceError(message)
        root = Path(directory)
    else:
        raise ImageSourceError(
            "use a web address, a camera or image entity, a media source, "
            "/local/… or /media/…"
        )
    try:
        path = (root / relative).resolve()
    except ValueError as err:  # A null byte.
        raise ImageSourceError("this cannot be a file name") from err
    if not path.is_relative_to(root.resolve()):
        raise ImageSourceError(OUTSIDE)
    _check_allowed(hass, path)
    return path


def _check_allowed(hass: HomeAssistant, path: Path) -> None:
    if not hass.config.is_allowed_path(str(path)):
        raise ImageSourceError(OUTSIDE)


def _read_local(hass: HomeAssistant, url: str) -> bytes:
    return _read_file(local_path(hass, url))


def _read_allowed(hass: HomeAssistant, path: Path) -> bytes:
    _check_allowed(hass, path)
    return _read_file(path)


def _read_file(path: Path) -> bytes:
    try:
        if path.stat().st_size > MAX_IMAGE_BYTES:
            raise ImageSourceError("the file is larger than 16 MB")
        return path.read_bytes()
    except OSError as err:
        message = f"the file cannot be read ({err.strerror})"
        raise ImageSourceError(message) from err
