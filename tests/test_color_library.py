"""Studio uses a color library only if it fits, and draws without it if it fails."""

from __future__ import annotations

import asyncio
import sys
from logging import WARNING
from threading import Event
from types import ModuleType
from typing import TYPE_CHECKING, Any, cast
from unittest.mock import MagicMock, Mock

import pytest
from PIL import Image

from custom_components.opendisplay_studio.native_colors import (
    NativeColors,
    color_library,
    in_native_colors,
)
from custom_components.opendisplay_studio.rendering import OdlRenderService

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

    from custom_components.opendisplay_studio.rendering import OdlRenderResult

NAME = "epaper_dithering"
BW = NativeColors("bw", "burkes")


class RustPanicError(BaseException):
    """What a panic of a library in Rust is: no `Exception`."""


def library(dither: Callable[..., Any], version: str = "7.1.0") -> ModuleType:
    """Return a library that fits by its version and does `dither`."""
    made = ModuleType(NAME)
    made.__version__ = version  # type: ignore[attr-defined]
    made.Palette = made.DitherOptions = MagicMock()  # type: ignore[attr-defined]
    made.dither_image = dither  # type: ignore[attr-defined]
    return made


def fails(error: BaseException) -> Callable[..., Any]:
    return Mock(side_effect=error)


async def render(
    renderer: OdlRenderService, colors: NativeColors | None
) -> OdlRenderResult:
    return await renderer.async_render(
        width=20,
        height=10,
        elements=[],
        background="white",
        accent_color="red",
        colors=colors,
    )


@pytest.mark.parametrize(
    ("version", "fits"),
    [
        # The one of Home Assistant's own OpenDisplay, and the edges of what fits.
        ("6.1.1", False),
        ("7.0.1", False),
        ("7.1.0", True),
        ("7.12.3", True),
        ("8.0.0", False),
        # Another thread is still importing it, or it is no release.
        (None, False),
        ("unknown", False),
    ],
)
def test_only_a_fitting_version_is_used(
    monkeypatch: pytest.MonkeyPatch, version: str | None, *, fits: bool
) -> None:
    loaded = ModuleType(NAME)
    if version is not None:
        loaded.__version__ = version  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, NAME, loaded)
    assert color_library() is (loaded if fits else None)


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
    ("loaded", "lines"),
    [
        (library(fails(ValueError("no palette"))), 1),
        (library(fails(RustPanicError("overflow"))), 1),
        # Nothing went wrong here, so the log has no line.
        (library(fails(ValueError()), version="6.1.1"), 0),
    ],
)
async def test_without_a_working_library_the_picture_is_that_of_today(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    loaded: ModuleType,
    lines: int,
) -> None:
    monkeypatch.setitem(sys.modules, NAME, loaded)
    renderer = OdlRenderService(cast("Any", None))
    today = await render(renderer, None)
    for _ in range(2):
        result = await render(renderer, BW)
        assert result.png == today.png
        assert not result.has_native_colors
    # A picture is drawn with every change in the editor, and one line says it all.
    warnings = [log for log in caplog.records if log.levelno >= WARNING]
    assert len(warnings) == lines


@pytest.mark.parametrize("stop", [KeyboardInterrupt, SystemExit])
def test_a_stop_of_home_assistant_is_no_failure_of_the_library(
    stop: type[BaseException],
) -> None:
    with pytest.raises(stop):
        in_native_colors(library(fails(stop())), Image.new("RGB", (2, 2)), BW)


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
    await has_begun.wait()
    # With one place, nothing else is drawn meanwhile.
    is_place_taken = renderer._semaphore.locked()
    may_end.set()
    assert (await drawing).has_native_colors
    assert is_place_taken
