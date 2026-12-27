"""Bounded ODL rendering shared by every output surface."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable, Coroutine, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from hashlib import sha256
from io import BytesIO
from itertools import compress
from time import monotonic
from types import ModuleType
from typing import Any, Final, NamedTuple

from aiohttp import ClientSession
from odl_renderer import generate_image  # type: ignore[import-untyped]
from odl_renderer.colors import ColorResolver  # type: ignore[import-untyped]
from odl_renderer.types import DataProvider  # type: ignore[import-untyped]
from PIL import Image, ImageChops, ImageDraw

from .const import LOGGER
from .fonts import DEFAULT_FONT
from .hanging_runs import HangingRunError, HangingRuns, RunLimit, hanging_error
from .item_failures import FailureKind, kind_of
from .late_notice import with_late_notice
from .low_contrast import SeenText, find_low_contrast, find_texts, number_texts
from .measure import font_version
from .missing_colors import replace_missing
from .native_colors import Dots, NativeColors, color_library, in_native_colors
from .odl import Box
from .palette import Rgb
from .primitives import is_photo
from .render_warnings import WarningCode

# Left, top, right and bottom (exclusive) of what an element draws.
type InkBox = tuple[int, int, int, int]

# Each one takes a few hundred bytes.
INK_BOX_CACHE_LIMIT = 4096
SEE_THROUGH: Final = "#00000000"
OPAQUE_WHITE: Final = (255, 255, 255, 255)

# How the renderer names the element it cannot draw, counted from 1.
FAILED_ELEMENT: Final = re.compile(r"Element (\d+)(?=:| \(type )")


class OdlRenderError(RuntimeError):
    """ODL could not be converted into an exact-size PNG."""


class OdlElementError(OdlRenderError):
    """The renderer cannot draw one of the elements."""

    def __init__(self, index: int, error: Exception) -> None:
        """Keep the position of the element, from 0, and what is wrong with it."""
        super().__init__(str(error))
        self.index = index
        self.reason: BaseException = (
            error if error.__cause__ is None else error.__cause__
        )


class _NoWeb:
    """Stands in for the session of a picture that may not load anything."""

    def __getattr__(self, name: str) -> Any:
        """Refuse every request."""
        message = "This picture may not load anything from the web"
        raise PermissionError(message)


NO_WEB: Final = _NoWeb()


def _holds(value: object, wanted: object) -> bool:
    """Return whether `wanted` is somewhere in the value of an element."""
    if isinstance(value, dict):
        return any(_holds(inner, wanted) for inner in value.values())
    if isinstance(value, list | tuple):
        return any(_holds(inner, wanted) for inner in value)
    return value == wanted


@dataclass(frozen=True, slots=True)
class OdlRenderResult:
    """PNG bytes and timings measured by the local renderer."""

    png: bytes
    timings: dict[str, float]
    # Whether all of the picture has colors of the display, also a margin around it.
    has_native_colors: bool = False
    # Which elements are hard to see, by their position. Only if it was asked for.
    low_contrast: dict[int, WarningCode] = field(default_factory=dict)


def _with_clear_margin(image: Image.Image, margin: int) -> Image.Image:
    """
    Return the picture with the margin around the display see-through where it is empty.

    The renderer paints the background everywhere. In the margin that would hide the
    editor's own backdrop and make the display look larger than it is, so the pixels
    there that still have the background color become transparent; the display itself
    stays opaque.
    """
    rgb = image.convert("RGB")
    background = Image.new("RGB", rgb.size, rgb.getpixel((0, 0)))
    alpha = (
        ImageChops.difference(rgb, background)
        .convert("L")
        .point(lambda value: 255 if value else 0)
    )
    ImageDraw.Draw(alpha).rectangle(
        (margin, margin, rgb.width - margin - 1, rgb.height - margin - 1), fill=255
    )
    rgb.putalpha(alpha)
    return rgb


def _without_margin(image: Image.Image, margin: int) -> Image.Image:
    """Return the display itself: the picture with the margin around it cut off."""
    return image.crop((margin, margin, image.width - margin, image.height - margin))


def _within(
    image: Image.Image, window: Box, background: tuple[int, ...]
) -> Image.Image:
    """
    Return the display with only its window drawn, and the background around it.

    What hangs out of a dashboard that was made smaller must not show beside it.
    """
    shown = Image.new("RGBA", image.size, background)
    corner = (window.x, window.y)
    shown.paste(image.crop((*corner, window.right, window.bottom)), corner)
    return shown


class _Cut(NamedTuple):
    """What the display gets of a picture that is drawn with a margin around it."""

    margin: int = 0
    window: Box | None = None
    background: tuple[int, ...] = OPAQUE_WHITE

    @classmethod
    def within(cls, picture: dict[str, Any], margin: int, window: Box | None) -> _Cut:
        """Return the cut for a picture, by what the renderer needs to know of it."""
        resolver = ColorResolver(picture["accent_color"])
        return cls(margin, window, resolver.resolve(picture["background"]))

    def of(self, image: Image.Image) -> Image.Image:
        """Return what the display gets."""
        if self.margin:
            image = _without_margin(image, self.margin)
        if self.window is not None:
            image = _within(image, self.window, self.background)
        return image

    def put_back(self, image: Image.Image, shown: Image.Image) -> None:
        """Draw what the display shows over the same place of the whole picture."""
        area = self.window or Box(0, 0, *shown.size)
        part = shown.crop((area.x, area.y, area.right, area.bottom))
        image.paste(part, (self.margin + area.x, self.margin + area.y))


def _paint(  # noqa: PLR0913
    library: ModuleType,
    image: Image.Image,
    photos: Image.Image | None,
    colors: NativeColors,
    cut: _Cut,
    *,
    dots: dict[Rgb, Dots],
    solid: Image.Image | None,
    plain_photos: Image.Image | None,
    show_margin: bool,
) -> Image.Image:
    """
    Return the picture with what the display gets in its colors.

    Only that part is converted, because dots depend on what is beside them, and the
    editor has to show those of the display. Without `show_margin` the rest is cut off.
    """
    # Around the window there is no photo.
    clear = cut._replace(background=(0, 0, 0, 0))
    photos, solid, plain_photos = (
        part and clear.of(part) for part in (photos, solid, plain_photos)
    )
    shown = in_native_colors(
        library,
        cut.of(image),
        colors,
        photos,
        dots,
        solid=solid,
        plain_photos=plain_photos,
    )
    if not show_margin:
        return shown
    cut.put_back(image, shown)
    return image


async def _async_alone(
    elements: list[dict[str, Any]], picture: dict[str, Any], chosen: list[bool]
) -> Image.Image:
    """Return a picture of the chosen elements alone, see-through elsewhere."""
    # Pictures are loaded already, and must not be loaded again.
    alone = {**picture, "background": SEE_THROUGH, "session": NO_WEB}
    shown = [*compress(elements, chosen)]
    image: Image.Image = await generate_image(elements=shown, **alone)
    return image


def _encode_png(
    image: Image.Image, rotation: int, cut: _Cut, *, show_margin: bool = False
) -> bytes:
    if not show_margin:
        image = cut.of(image)
    if rotation:
        # PIL turns counter-clockwise; the dashboard setting is clockwise.
        image = image.rotate(-rotation, expand=True)
    output = BytesIO()
    if cut.margin and show_margin:
        _with_clear_margin(image, cut.margin).save(output, format="PNG", optimize=False)
    else:
        image.convert("RGB").save(output, format="PNG", optimize=False)
    return output.getvalue()


class _Place:
    """One taken render place, which can be given back only once."""

    def __init__(self, places: asyncio.Semaphore) -> None:
        self._places = places
        self._is_taken = True

    def give_back(self, _reason: asyncio.Future[Any]) -> None:
        """Let other work have the place, unless it already does."""
        if self._is_taken:
            self._is_taken = False
            self._places.release()


class OdlRenderService:
    """Keep local rendering bounded, and with it the process for an SVG drawing."""

    def __init__(
        self,
        session: ClientSession,
        *,
        concurrency: int = 2,
        font_dirs: list[str] | None = None,
    ) -> None:
        self._session = session
        self._font_dirs = font_dirs or []
        self._semaphore = asyncio.Semaphore(concurrency)
        self._hanging = HangingRuns()
        self._ink_boxes: dict[bytes, InkBox | None] = {}
        # The last failure of each kind of work that the log has.
        self._told_failures: dict[str, FailureKind] = {}

    async def _async_in_slot[Result](
        self,
        start: Callable[[], Coroutine[Any, Any, Result]],
        given_up: asyncio.Future[HangingRunError] | None = None,
    ) -> Result:
        """
        Hold a place until the work ends, even if its caller is cancelled.

        Once `given_up` has a reason, the place is free and the caller gets that reason,
        while the work goes on.
        """
        await self._semaphore.acquire()
        place = _Place(self._semaphore)

        def finished(task: asyncio.Task[Result]) -> None:
            place.give_back(task)
            if not task.cancelled():
                task.exception()  # The caller may have stopped waiting.

        work = asyncio.create_task(start())
        work.add_done_callback(finished)
        ends: list[asyncio.Future[Any]] = [work]
        if given_up is not None:
            given_up.add_done_callback(place.give_back)
            ends.append(given_up)
        await asyncio.wait(ends, return_when=asyncio.FIRST_COMPLETED)
        if given_up is not None and not work.done():
            raise given_up.result()
        return work.result()

    async def async_run_job[Result, **Arguments](
        self,
        job: Callable[Arguments, Result],
        *args: Arguments.args,
        **kwargs: Arguments.kwargs,
    ) -> Result:
        """
        Run other heavy work for a picture in a thread, in one of the render places.

        Do not call it from a job, and do not wait for a render inside of one.
        """
        return await self._async_in_slot(
            lambda: asyncio.to_thread(job, *args, **kwargs)
        )

    async def async_run_process[Result](
        self, run: Callable[[], Coroutine[Any, Any, Result]]
    ) -> Result:
        """
        Wait in one of the render places for a process that `run` starts and ends.

        If the caller is cancelled, `run` goes on, so it must have a limit of its own.
        """
        return await self._async_in_slot(run)

    async def async_run_limited[Result, *Arguments](
        self,
        limit: RunLimit,
        job: Callable[[*Arguments], Result],
        *args: *Arguments,
    ) -> Result:
        """
        Run a job that may never return, such as an Inklet, in one of the render places.

        After its limit it loses its place, and `HangingRunError` is raised here. Its
        thread cannot be stopped, so the same code does not run again before it ends.
        """
        self._hanging.check(limit)
        given_up: asyncio.Future[HangingRunError] = (
            asyncio.get_running_loop().create_future()
        )

        def give_up() -> None:
            self._hanging.add(limit)
            given_up.set_result(hanging_error(limit))

        watched = with_late_notice(job, limit.seconds, give_up)

        async def run() -> Result:
            # Another run may have hung while this one waited for its place.
            self._hanging.check(limit)
            try:
                return await asyncio.to_thread(watched, *args)
            finally:
                if given_up.done():
                    self._hanging.remove(limit)

        return await self._async_in_slot(run, given_up)

    async def async_render(  # noqa: PLR0913
        self,
        *,
        width: int,
        height: int,
        elements: list[dict[str, Any]],
        background: str,
        accent_color: str,
        history: DataProvider | None = None,
        rotation: int = 0,
        margin: int = 0,
        show_margin: bool = False,
        window: Box | None = None,
        uses_web: bool = True,
        colors: NativeColors | None = None,
        dithering: list[bool | None] | None = None,
        checks_contrast: bool = False,
    ) -> OdlRenderResult:
        """
        Render ODL, check the size, then turn the picture clockwise by `rotation`.

        `width` and `height` include a `margin` drawn around the display. It is cut
        off the PNG, unless `show_margin` keeps it for the editor to look at. Without it
        only the `window` of the display is drawn, if one is given. Pictures are loaded
        before; without `uses_web` the renderer cannot do it by itself either.

        With `colors` the display gets only those, with dots in its photos. `dithering`
        can say for each element whether it has dots; for None, `colors` do. Without a
        library for that, or if it fails, the picture has full color. The result says
        which one it is. With `checks_contrast` it also says which texts and icons are
        hard to see, after another drawing of them that does not change the picture.
        """
        requested_at = monotonic()

        async def render() -> OdlRenderResult:
            started_at = monotonic()
            picture = {
                "width": width,
                "height": height,
                "background": background,
                "accent_color": accent_color,
                "session": self._session if uses_web else NO_WEB,
                "data_provider": history,
                "font_dirs": self._font_dirs,
            }
            painted = None
            texts: list[SeenText] = []
            if colors is not None:
                painted = await self._async_painted(
                    elements,
                    picture,
                    colors,
                    margin,
                    window,
                    dithering=dithering,
                    show_margin=show_margin,
                    checks_contrast=checks_contrast,
                )
            if painted is None:
                image = await self._async_drawn(elements, picture)
                colors_ms = 0.0
                cut = _Cut.within(picture, margin, window)
                if checks_contrast:
                    texts = await self._async_texts(elements, picture, cut, image)
            else:
                image, colors_ms, texts = painted
                cut = _Cut(margin, window) if show_margin else _Cut()
            low_contrast = {}
            if texts:
                with self._checking():
                    low_contrast = await asyncio.to_thread(
                        lambda: find_low_contrast(texts, cut.of(image))
                    )
            encoded_from = monotonic()
            png = await asyncio.to_thread(
                _encode_png, image, rotation, cut, show_margin=show_margin
            )
            completed_at = monotonic()
            return OdlRenderResult(
                png=png,
                timings={
                    "queue": round((started_at - requested_at) * 1000, 2),
                    "render": round((encoded_from - started_at) * 1000 - colors_ms, 2),
                    "colors": round(colors_ms, 2),
                    "encode": round((completed_at - encoded_from) * 1000, 2),
                    "total": round((completed_at - requested_at) * 1000, 2),
                },
                has_native_colors=painted is not None
                and not cut.margin
                and cut.window is None,
                low_contrast=low_contrast,
            )

        return await self._async_in_slot(render)

    async def _async_drawn(
        self, elements: list[dict[str, Any]], picture: dict[str, Any]
    ) -> Image.Image:
        """Return what the renderer draws, and say what is wrong if it cannot."""
        try:
            image: Image.Image = await generate_image(elements=elements, **picture)
        except (TypeError, ValueError, OSError) as err:
            raise await self._async_render_error(err, elements, **picture) from err
        if image.size != (picture["width"], picture["height"]):
            message = (
                f"ODL renderer returned {image.width}x{image.height}; "
                f"expected {picture['width']}x{picture['height']}"
            )
            raise OdlRenderError(message)
        return image

    async def _async_painted(  # noqa: PLR0913
        self,
        elements: list[dict[str, Any]],
        picture: dict[str, Any],
        colors: NativeColors,
        margin: int,
        window: Box | None,
        *,
        dithering: list[bool | None] | None,
        show_margin: bool,
        checks_contrast: bool,
    ) -> tuple[Image.Image, float, list[SeenText]] | None:
        """
        Return the picture in the colors of the display, and how long the colors took.

        If it `checks_contrast`, the texts and icons to look at follow.
        Return None if that fails. The picture must then be drawn as it was designed.
        """
        try:
            library = color_library()
            if library is None:
                return None
            chosen = dithering or [is_photo(element) or None for element in elements]
            has_dots = [
                colors.dithers_all if choice is None else choice for choice in chosen
            ]
            dots: dict[Rgb, Dots] = {}
            if not colors.dithers_all or not all(has_dots):
                elements, background, dots = await asyncio.to_thread(
                    replace_missing,
                    elements,
                    picture["background"],
                    picture["accent_color"],
                    colors.palette,
                    has_dots,
                )
                if not colors.dithers_all:
                    picture = {**picture, "background": background}
            image = await self._async_drawn(elements, picture)
            cut = _Cut.within(picture, margin, window)
            texts: list[SeenText] = []
            if checks_contrast:
                texts = await self._async_texts(elements, picture, cut, image)
            drawn_at = monotonic()
            photos = solid = plain_photos = None
            # What just has the look of the dashboard needs no picture of its own.
            is_solid = [
                not is_dithered and (choice is False or is_photo(element))
                for element, is_dithered, choice in zip(
                    elements, has_dots, chosen, strict=True
                )
            ]
            if any(is_solid):
                solid = await _async_alone(elements, picture, is_solid)
            is_plain = [
                is_photo(element) and not is_dithered
                for element, is_dithered in zip(elements, has_dots, strict=True)
            ]
            if dots and any(is_plain):
                # Mostly nothing but photos is off, and then this is the same picture.
                plain_photos = (
                    solid
                    if is_plain == is_solid
                    else await _async_alone(elements, picture, is_plain)
                )
            if (
                not colors.dithers_all
                and any(has_dots)
                and colors.needs_photo_mask(dots)
            ):
                photos = await _async_alone(elements, picture, has_dots)
            painted = await asyncio.to_thread(
                _paint,
                library,
                image,
                photos,
                colors,
                cut,
                dots=dots,
                solid=solid,
                plain_photos=plain_photos,
                show_margin=show_margin,
            )
            return painted, (monotonic() - drawn_at) * 1000, texts
        except asyncio.CancelledError, GeneratorExit, KeyboardInterrupt, SystemExit:
            raise
        # What cannot be drawn has nothing to do with its colors.
        except OdlRenderError:
            raise
        # Colors never cost the picture. A Rust panic is not even an `Exception`.
        except BaseException as err:  # noqa: BLE001
            self._tell_once("Pictures stay in full color", kind_of(err))
            return None

    async def _async_texts(
        self,
        elements: list[dict[str, Any]],
        picture: dict[str, Any],
        cut: _Cut,
        drawn: Image.Image,
    ) -> list[SeenText]:
        """Return the texts and icons to look at in the finished picture."""
        clear, accent = cut._replace(background=(0, 0, 0, 0)), picture["accent_color"]
        with self._checking():
            numbered = await asyncio.to_thread(number_texts, elements, accent)
            copies = [copy for copy, *_ in numbered]
            alone = await _async_alone(copies, picture, [True] * len(copies))
            return await asyncio.to_thread(
                lambda: find_texts(numbered, clear.of(alone), clear.of(drawn))
            )
        return []

    @contextmanager
    def _checking(self) -> Iterator[None]:
        """Go on without a warning if the check fails, which never costs the picture."""
        try:
            yield
        except Exception as err:  # noqa: BLE001
            self._tell_once("Could not check for low contrast", kind_of(err))

    def _tell_once(self, message: str, failure: FailureKind) -> None:
        """
        Write a line in the log, but not again for each change in the editor.

        The message of the error can quote the address of a photo with a password.
        """
        if failure != self._told_failures.get(message):
            self._told_failures[message] = failure
            LOGGER.warning("%s: %s in %s, line %d", message, *failure)

    async def _async_render_error(
        self, error: Exception, elements: list[dict[str, Any]], **picture: Any
    ) -> OdlRenderError:
        """
        Say which element the renderer could not draw, if it can be known.

        The renderer names a refused font but not the element that uses it. Hidden
        elements and fields that are not read can hold the same name, so each element
        that has it is drawn alone until one fails.
        """
        if match := FAILED_ELEMENT.match(str(error)):
            return OdlElementError(int(match[1]) - 1, error)
        source = getattr(error, "source", None)
        if source is None:
            return OdlRenderError(str(error))
        for index, element in enumerate(elements):
            if not _holds(element, source):
                continue
            try:
                await generate_image(elements=[element], **picture)
            except TypeError, ValueError, OSError:
                return OdlElementError(index, error)
        return OdlRenderError(str(error))

    async def async_ink_box(
        self,
        *,
        width: int,
        height: int,
        element: dict[str, Any],
        accent_color: str,
        history: DataProvider | None = None,
    ) -> InkBox | None:
        """
        Return where one element leaves ink, or None when it draws nothing.

        The renderer turns an element about the middle of what it drew, so a sharp
        quarter turn and the editor need that very box. Like the renderer, this draws on
        nothing, where only what can be seen counts. Results are kept, because turning
        an element changes neither its ink nor this box. Only that of a plot with its
        `history` is measured each time.
        """
        picture = {"width": width, "height": height, "accent_color": accent_color}
        key = await asyncio.to_thread(self._ink_key, element, picture)
        if history is None and key in self._ink_boxes:
            return self._ink_boxes[key]

        async def measure() -> InkBox | None:
            try:
                image = await generate_image(
                    elements=[element],
                    background=SEE_THROUGH,
                    session=self._session,
                    font_dirs=self._font_dirs,
                    data_provider=history,
                    **picture,
                )
            except TypeError, ValueError, OSError:
                return None
            box: InkBox | None = image.getbbox()
            return box

        ink = await self._async_in_slot(measure)
        if history is not None:
            return ink
        if len(self._ink_boxes) >= INK_BOX_CACHE_LIMIT:
            self._ink_boxes.clear()
        self._ink_boxes[key] = ink
        return ink

    def _ink_key(self, element: dict[str, Any], picture: dict[str, Any]) -> bytes:
        """
        Return what tells apart the ink of elements, also after a font was replaced.

        An Inklet can put values of any size into an element, so only a digest is kept.
        This looks at the font file: call it from a thread.
        """
        try:
            name = element.get("font", DEFAULT_FONT)
            font = font_version(name, self._font_dirs)
        except TypeError, ValueError, OSError:
            font = None  # The renderer cannot draw a text in it either.
        return sha256(repr((picture, element, font)).encode()).digest()
