"""
Turn cleaned SVG drawings into PNGs, each in a short process of its own.

Studio never imports the library that draws them, see `svg_helper.py`. Without it, or on
a system where the limits of the helper cannot be set, only these drawings are missing.
"""

from __future__ import annotations

import asyncio
import sys
from asyncio.subprocess import DEVNULL, PIPE
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from hashlib import sha256
from importlib.util import find_spec
from pathlib import Path
from time import monotonic
from typing import TYPE_CHECKING, Final, Literal, cast
from weakref import WeakValueDictionary

if TYPE_CHECKING:
    from asyncio.subprocess import Process
    from collections.abc import AsyncIterator

    from .rendering import OdlRenderService

type Problem = Literal["unavailable", "too_slow", "failed"]
type Size = tuple[int, int]

HELPER: Final = Path(__file__).with_name("svg_helper.py")
LIBRARY: Final = "resvg_py"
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

    A drawing takes one of the render places. When whoever asked stops waiting, it goes
    on for the seconds it has left, and its picture is kept for the next one.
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
        self._drawing: WeakValueDictionary[bytes, asyncio.Lock] = WeakValueDictionary()

    async def async_png(self, text: str, size: Size) -> bytes:
        """
        Return a cleaned drawing as a PNG that fits in `size`, in its own proportions.

        It raises `SvgDrawingError`. Do not call it from a job in a render place.
        """
        content = text.encode()
        key = sha256(b"%d %d " % size + content).digest()
        kept = self._find(key)
        if kept is None:
            kept = await self._renderer.async_run_process(
                lambda: self._async_draw_once(key, content, size)
            )
        if kept.problem is not None:
            raise SvgDrawingError(kept.problem)
        return kept.png

    async def _async_draw_once(self, key: bytes, content: bytes, size: Size) -> _Kept:
        """Draw it, unless somebody else did while this waited."""
        lock = self._drawing.setdefault(key, asyncio.Lock())
        async with lock:
            kept = self._find(key)
            if kept is None:
                try:
                    kept = _Kept(await self._async_draw(content, size))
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
        folder = await asyncio.to_thread(_library_folder)
        if folder is None or not sys.executable:
            raise SvgDrawingError("unavailable")
        async with _helper(folder, size) as process:
            await self._async_wait_until_ready(process)
            try:
                async with asyncio.timeout(self._draw_seconds):
                    png, _ = await process.communicate(content)
            except TimeoutError:
                raise SvgDrawingError("too_slow") from None
        if process.returncode != 0:
            raise SvgDrawingError("failed")
        return png

    async def _async_wait_until_ready(self, process: Process) -> None:
        """Wait for the line of the helper, which has none if it ended before."""
        output = cast("asyncio.StreamReader", process.stdout)
        try:
            async with asyncio.timeout(self._start_seconds):
                is_ready = await output.readline()
        except TimeoutError:
            is_ready = b""
        if not is_ready:
            raise SvgDrawingError("unavailable")


def _library_folder() -> Path | None:
    """Return where the library is installed, without importing it."""
    library = find_spec(LIBRARY)
    if library is None or library.origin is None:
        return None
    return Path(library.origin).parent.parent


@asynccontextmanager
async def _helper(folder: Path, size: Size) -> AsyncIterator[Process]:
    """
    Start the helper, and leave no process behind however this ends.

    It gets no environment, because that of Home Assistant can hold secrets. Of the
    folders with packages it knows only the one it gets here.
    """
    width, height = size
    try:
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            *("-I", "-S", "-B", str(HELPER), str(width), str(height), str(folder)),
            stdin=PIPE,
            stdout=PIPE,
            stderr=DEVNULL,
            env={},
            cwd="/",
        )
    except OSError:
        raise SvgDrawingError("unavailable") from None
    try:
        yield process
    finally:
        if process.returncode is None:
            process.kill()
        # Waits for its end, and closes the pipes with whatever is still in them.
        await process.communicate()
