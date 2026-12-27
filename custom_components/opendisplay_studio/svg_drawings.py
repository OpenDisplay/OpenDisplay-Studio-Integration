"""
Turn cleaned SVG drawings into PNGs, each in a short process of its own.

Studio never imports the library that draws them, see `svg_helper.py`. If it is lost
after the start, or if this system cannot limit the helper, only these are missing.
"""

from __future__ import annotations

import asyncio
import sys
from asyncio.subprocess import DEVNULL
from contextlib import suppress
from dataclasses import dataclass, field
from functools import partial
from hashlib import sha256
from importlib.metadata import PackageNotFoundError, distribution
from importlib.util import find_spec
from pathlib import Path
from time import monotonic
from typing import TYPE_CHECKING, Any, Final, Literal

if TYPE_CHECKING:
    from .rendering import OdlRenderService

type Problem = Literal["unavailable", "too_slow", "failed"]
type Size = tuple[int, int]

HELPER: Final = Path(__file__).with_name("svg_helper.py")
LIBRARY: Final = "resvg_py"
PNG_HEAD: Final = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"
# A small computer that has just started needs a while to load the library.
START_SECONDS: Final = 10.0
DRAW_SECONDS: Final = 2.0

MAX_KEPT: Final = 64
MAX_KEPT_BYTES: Final = 8 * 1024 * 1024
# Without this the editor would wait again after each change.
KEEP_PROBLEM_SECONDS: Final = 600


class SvgDrawingError(RuntimeError):
    """
    A drawing gives no picture.

    The problem is `unavailable` if this system cannot draw any, `too_slow` if this one
    takes too long, else `failed`. Nothing here ever quotes the drawing.
    """

    def __init__(self, problem: Problem) -> None:
        """Keep what is wrong."""
        super().__init__(problem)
        self.problem = problem


@dataclass(frozen=True, slots=True)
class _Kept:
    """What a drawing gave: a PNG, or a problem for some time."""

    png: bytes = field(default=b"", repr=False)
    problem: Problem | None = None
    until: float = float("inf")


class SvgDrawings:
    """
    Draws SVGs and keeps the last pictures in memory only.

    A drawing takes one render place, however many ask. It goes on without them.
    """

    def __init__(
        self,
        renderer: OdlRenderService,
        *,
        start_seconds: float = START_SECONDS,
        draw_seconds: float = DRAW_SECONDS,
    ) -> None:
        """Draw in the places of `renderer`."""
        self._renderer = renderer
        self._start_seconds = start_seconds
        self._draw_seconds = draw_seconds
        # The one that was used last is at the end.
        self._kept: dict[bytes, _Kept] = {}
        self._drawing: dict[bytes, asyncio.Task[_Kept]] = {}

    async def async_png(self, text: str, size: Size) -> bytes:
        """
        Return a cleaned drawing as a PNG that fits in `size`, in its own proportions.

        It raises `SvgDrawingError`. Do not call it from a job in a render place.
        """
        content = text.encode()
        key = sha256(b"%d %d " % size + content).digest()
        kept = self._find(key)
        if kept is None:
            if key not in self._drawing:
                drawing = asyncio.create_task(self._async_make(key, content, size))
                self._drawing[key] = drawing
                drawing.add_done_callback(lambda _: self._drawing.pop(key))
            # An error that nobody waits for any more gets into the log.
            kept = await asyncio.shield(self._drawing[key])
        if kept.problem is not None:
            raise SvgDrawingError(kept.problem)
        return kept.png

    async def _async_make(self, key: bytes, content: bytes, size: Size) -> _Kept:
        try:
            run = partial(self._async_draw, content, size)
            kept = _Kept(await self._renderer.async_run_process(run))
        except SvgDrawingError as err:
            until = monotonic() + KEEP_PROBLEM_SECONDS
            kept = _Kept(problem=err.problem, until=until)
        self._keep(key, kept)
        return kept

    def _find(self, key: bytes) -> _Kept | None:
        kept = self._kept.pop(key, None)
        if kept is None or kept.until <= monotonic():
            return None
        self._kept[key] = kept
        return kept

    def _keep(self, key: bytes, new: _Kept) -> None:
        self._kept[key] = new
        size = sum(len(kept.png) for kept in self._kept.values())
        while len(self._kept) > MAX_KEPT or size > MAX_KEPT_BYTES:
            oldest = self._kept.pop(next(iter(self._kept)))
            size -= len(oldest.png)

    async def _async_draw(self, content: bytes, size: Size) -> bytes:
        helper = _Helper(size)
        try:
            await self._async_start(helper, size)
            async with asyncio.timeout(self._draw_seconds):
                helper.write(content)
                await helper.ended.wait()
        except TimeoutError:
            raise SvgDrawingError("too_slow") from None
        finally:
            await helper.async_end()
        return helper.picture()

    async def _async_start(self, helper: _Helper, size: Size) -> None:
        """
        Start the program and wait until it is ready, which an empty line says.

        It gets no environment, because that of Home Assistant can hold secrets. Of the
        folders with packages it knows only the one of the library.
        """
        with suppress(OSError):  # Also the end of the time.
            async with asyncio.timeout(self._start_seconds):
                folder = await asyncio.to_thread(_library_folder)
                if folder is not None and sys.executable:
                    await asyncio.get_running_loop().subprocess_exec(
                        lambda: helper,
                        *(sys.executable, "-I", "-S", "-B", str(HELPER)),
                        *(*map(str, size), str(folder)),
                        stderr=DEVNULL,
                        env={},
                        cwd="/",
                    )
                    await helper.began.wait()
        if helper.output != b"\n":
            raise SvgDrawingError("unavailable")


class _Helper(asyncio.SubprocessProtocol):
    """The process that draws, and what it has written so far."""

    def __init__(self, size: Size) -> None:
        self._width, self._height = width, height = size
        # A PNG is hardly larger than its pixels, even if nothing in it repeats.
        self._most = (width * 4 + 1) * height * 101 // 100 + 1024
        # The process, once it has started.
        self._transport: Any = None
        self._is_broken = False
        self.output = bytearray()
        self.began = asyncio.Event()
        self.ended = asyncio.Event()

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self._transport = transport

    def pipe_data_received(self, _fd: int, data: bytes) -> None:
        if len(self.output) + len(data) > self._most:
            self._break()
        else:
            self.output += data
        self.began.set()

    def pipe_connection_lost(self, _fd: int, exc: Exception | None) -> None:
        if exc is not None:
            self._break()

    def connection_lost(self, _exc: Exception | None) -> None:
        """Note that the process has ended and that all it wrote is here."""
        self.began.set()
        self.ended.set()

    def write(self, content: bytes) -> None:
        """Give it the drawing."""
        pipe = self._transport.get_pipe_transport(0)
        pipe.write(content)
        pipe.close()

    def _break(self) -> None:
        self._is_broken = True
        if self._transport.get_returncode() is None:
            self._transport.kill()

    async def async_end(self) -> None:
        """Leave no process behind, however the drawing went."""
        if self._transport is not None:
            if not self.ended.is_set():
                self._break()
            await self.ended.wait()
            self._transport.close()

    def picture(self) -> bytes:
        """Return the PNG after the empty line, if it is one that fits."""
        png = bytes(self.output[1:])
        width, height = int.from_bytes(png[16:20]), int.from_bytes(png[20:24])
        if (
            self._is_broken
            or self._transport.get_returncode() != 0
            or not png.startswith(PNG_HEAD)
            or not (0 < width <= self._width and 0 < height <= self._height)
        ):
            raise SvgDrawingError("failed")
        return png


def _library_folder() -> Path | None:
    """
    Return where the library is installed, without importing it.

    A package of the same name in another folder is not the one that was installed.
    """
    try:
        folder = Path(str(distribution("resvg-py").locate_file("")))
    except PackageNotFoundError:
        return None
    library = find_spec(LIBRARY)
    expected = str(folder / LIBRARY / "__init__.py")
    return folder if library is not None and library.origin == expected else None
