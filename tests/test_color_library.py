"""Studio uses a color library only if it fits, and draws without it if it fails."""

from __future__ import annotations

import asyncio
import sys
from io import BytesIO
from logging import WARNING
from threading import Event
from types import ModuleType
from typing import TYPE_CHECKING, Any, Final, cast
from unittest.mock import MagicMock, Mock

import pytest
from PIL import Image

from custom_components.opendisplay_studio import rendering
from custom_components.opendisplay_studio.native_colors import (
    NativeColors,
    color_library,
)
from custom_components.opendisplay_studio.rendering import OdlRenderService

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

    from custom_components.opendisplay_studio.rendering import OdlRenderResult

NAME = "epaper_dithering"
BW = NativeColors("bw", "burkes")
PRIVATE = "https://user:secret@camera.local"


@pytest.fixture(autouse=True)
def color_library_of_opendisplay() -> None:
    """Each test here says itself which library is loaded."""


class RustPanicError(BaseException):
    """What a panic of a library in Rust is: no `Exception`."""


def library(dither: Callable[..., Any], version: str = "7.1.0") -> ModuleType:
    """Return a library that fits by its version and does `dither`."""
    made = ModuleType(NAME)
    made.__version__ = version  # type: ignore[attr-defined]
    made.Palette = made.DitherOptions = MagicMock()  # type: ignore[attr-defined]
    made.dither_image = dither  # type: ignore[attr-defined]
    return made


# Black and white show another color for it.
RED_AREA: Final = {
    "type": "rectangle",
    "x_start": 2,
    "y_start": 2,
    "x_end": 8,
    "y_end": 8,
    "fill": "red",
}


def fails(error: BaseException) -> Callable[..., Any]:
    return Mock(side_effect=error)


def photo() -> dict[str, Any]:
    content = BytesIO()
    Image.new("RGB", (5, 5), "gray").save(content, format="PNG")
    place = {"x": 2, "y": 2, "xsize": 5, "ysize": 5}
    return {"type": "dlimg", "url": content.getvalue(), **place}


async def render(
    renderer: OdlRenderService, colors: NativeColors | None, *more: dict[str, Any]
) -> OdlRenderResult:
    return await renderer.async_render(
        width=20,
        height=10,
        # The renderer accepts that a hidden element has no type.
        elements=[{"visible": False}, *more],
        background="white",
        accent_color="red",
        colors=colors,
    )


@pytest.mark.parametrize(
    ("version", "fits"),
    [
        # The one of Home Assistant's own OpenDisplay, and the edges of what fits.
        ("6.1.1", False),
        ("8", False),
        ("7.0.1", False),
        ("7.1.0", True),
        ("7.12.3", True),
        ("8.0.0", False),
        # Another thread is still importing it, or it is no release.
        (None, False),
        ("7.1.bad", False),
    ],
)
def test_only_a_fitting_version_is_used(
    monkeypatch: pytest.MonkeyPatch, version: str | None, *, fits: bool
) -> None:
    loaded = library(Mock())
    loaded.__version__ = version  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, NAME, loaded)
    assert color_library() is (loaded if fits else None)
    del loaded.dither_image
    assert color_library() is None


def test_studio_never_loads_the_library_itself(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # OpenDisplay may install another version later, and would then get this one.
    monkeypatch.delitem(sys.modules, NAME, raising=False)
    monkeypatch.syspath_prepend(tmp_path)
    (tmp_path / f"{NAME}.py").write_text('__version__ = "7.1.0"\n')
    assert color_library() is None
    assert NAME not in sys.modules


@pytest.mark.parametrize(
    ("loaded", "elements", "lines"),
    [
        (library(fails(ValueError(PRIVATE))), [RED_AREA], 1),
        (library(fails(RustPanicError(PRIVATE))), [], 1),
        # Drawing the photo alone fails before the library is asked.
        (library(Mock()), [photo()], 1),
        # Nothing went wrong here, so the log has no line.
        (library(fails(ValueError()), version="6.1.1"), [], 0),
    ],
)
async def test_without_a_working_library_the_picture_is_that_of_today(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    loaded: ModuleType,
    elements: list[dict[str, Any]],
    lines: int,
) -> None:
    generate = rendering.generate_image

    async def draw(**arguments: Any) -> Any:
        if arguments["background"] == rendering.SEE_THROUGH:
            raise RustPanicError(PRIVATE)
        return await generate(**arguments)

    monkeypatch.setattr(rendering, "generate_image", draw)
    monkeypatch.setitem(sys.modules, NAME, loaded)
    renderer = OdlRenderService(cast("Any", None))
    today = await render(renderer, None, *elements)
    for _ in range(2):
        result = await render(renderer, BW, *elements)
        assert result.png == today.png
        assert not result.has_native_colors
        assert result.timings["colors"] == 0
    # A picture is drawn with every change in the editor, and one line says it all.
    warnings = [log for log in caplog.records if log.levelno >= WARNING]
    assert len(warnings) == lines
    assert PRIVATE not in "".join(log.getMessage() for log in warnings)


async def test_a_cancelled_drawing_is_no_failure_of_the_library(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(sys.modules, NAME, library(fails(asyncio.CancelledError())))
    with pytest.raises(asyncio.CancelledError):
        await render(OdlRenderService(cast("Any", None)), BW)


async def test_colors_are_made_in_the_thread_and_the_place_of_the_drawing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    loop = asyncio.get_running_loop()
    has_begun = asyncio.Event()
    may_end = Event()

    def dither(picture: Image.Image, *_: object) -> Image.Image:
        loop.call_soon_threadsafe(has_begun.set)
        assert may_end.wait(timeout=10)
        return picture.convert("P")

    monkeypatch.setitem(sys.modules, NAME, library(dither))
    renderer = OdlRenderService(cast("Any", None), concurrency=1)
    drawing = asyncio.create_task(render(renderer, BW))
    # The loop only gets here if it is free while the library works.
    async with asyncio.timeout(10):
        await has_begun.wait()
    # With one place, nothing else is drawn meanwhile.
    is_place_taken = renderer._semaphore.locked()
    may_end.set()
    assert (await drawing).has_native_colors
    assert is_place_taken
