"""SVG drawings are drawn by a real helper process that has limits and always ends."""

from __future__ import annotations

import asyncio
import gc
import logging
import sys
import threading
from io import BytesIO
from pathlib import Path
from typing import TYPE_CHECKING, Any, cast

import pytest
from homeassistant.runner import _cancel_all_tasks_with_timeout
from homeassistant.setup import async_setup_component
from PIL import Image

from custom_components.opendisplay_studio import svg_drawings
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.rendering import OdlRenderService
from custom_components.opendisplay_studio.svg_drawings import (
    HELPER,
    SvgDrawingError,
    SvgDrawings,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator

    from homeassistant.core import HomeAssistant

    type UseHelper = Callable[[str], None]

RED = (255, 0, 0, 255)
BLUE = (0, 0, 255, 255)
NOTHING = (0, 0, 0, 0)
# A test that goes wrong must not hang, and one that works never gets near this.
OUTER_SECONDS = 20
# Longer than any test: whatever takes this long never ends by itself.
LONG = 60
# Runs out while something waits that never ends by itself.
SHORT = 0.05
SIZE = (40, 20)
NEVER_READY = "import time; time.sleep(60)"


def png_head(width: int, height: int) -> bytes:
    size = width.to_bytes(4) + height.to_bytes(4)
    return b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + size


DRAWN = png_head(4, 2)
# Begins at once. A drawing with this text never ends, any other gives the same picture.
PLAIN_HELPER = f"""
import sys, time
print(flush=True)
if sys.stdin.buffer.read(4) == b"hang":
    time.sleep(60)
sys.stdout.buffer.write({DRAWN!r})
"""


def svg(content: str, attributes: str = 'viewBox="0 0 4 2"') -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" {attributes}>{content}</svg>'


TWO_HALVES = svg(
    '<rect width="2" height="2" fill="red"/>'
    '<rect x="2" width="2" height="2" fill="blue"/>'
)


class Processes:
    """Every helper of a test, and a signal for each start and each drawing."""

    def __init__(self) -> None:
        self.all: list[asyncio.SubprocessTransport] = []
        self.most_at_once = 0
        self.starts: asyncio.Queue[asyncio.SubprocessTransport] = asyncio.Queue()
        # Those that were ready and got their drawing.
        self.draws: asyncio.Queue[asyncio.SubprocessTransport] = asyncio.Queue()

    def add(self, process: asyncio.SubprocessTransport) -> None:
        self.all.append(process)
        running = [one for one in self.all if one.get_returncode() is None]
        self.most_at_once = max(self.most_at_once, len(running))
        self.starts.put_nowait(process)

    def are_gone(self) -> bool:
        """Return whether the system knows none, not even as one that has ended."""
        return not any(Path(f"/proc/{one.get_pid()}").exists() for one in self.all)


async def signalled(
    queue: asyncio.Queue[asyncio.SubprocessTransport],
) -> asyncio.SubprocessTransport:
    async with asyncio.timeout(OUTER_SECONDS):
        return await queue.get()


@pytest.fixture(autouse=True)
def processes(monkeypatch: pytest.MonkeyPatch) -> Iterator[Processes]:
    """Note every process that is started. No test may leave one."""
    noted = Processes()

    class Helper(svg_drawings._Helper):
        def connection_made(self, transport: asyncio.BaseTransport) -> None:
            super().connection_made(transport)
            noted.add(cast("asyncio.SubprocessTransport", transport))

        def write(self, content: bytes) -> None:
            super().write(content)
            noted.draws.put_nowait(self._transport)

    monkeypatch.setattr(svg_drawings, "_Helper", Helper)
    yield noted
    assert noted.are_gone()


@pytest.fixture
def use_helper(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> UseHelper:
    """Exchange the program that draws."""

    def use(code: str) -> None:
        path = tmp_path / "helper.py"
        path.write_text(code)
        monkeypatch.setattr(svg_drawings, "HELPER", path)

    return use


def drawings(*, places: int = 2, start: float = LONG, draw: float = LONG) -> Any:
    renderer = OdlRenderService(None, concurrency=places)  # type: ignore[arg-type]
    return SvgDrawings(renderer, start_seconds=start, draw_seconds=draw)


async def problem(
    studio: SvgDrawings, text: str = TWO_HALVES, size: tuple[int, int] = SIZE
) -> str:
    async with asyncio.timeout(OUTER_SECONDS):
        with pytest.raises(SvgDrawingError) as raised:
            await studio.async_png(text, size)
    return raised.value.problem


@pytest.mark.parametrize(
    ("attributes", "asked", "size"),
    [
        ('viewBox="0 0 4 2"', (40, 20), (40, 20)),
        # The proportions stay.
        ('viewBox="0 0 4 2"', (40, 40), (40, 20)),
        # Inkscape writes millimeters.
        ('viewBox="0 0 4 2" width="80mm" height="40mm"', (40, 20), (40, 20)),
    ],
)
async def test_a_drawing_has_the_right_pixels(
    attributes: str, asked: tuple[int, int], size: tuple[int, int]
) -> None:
    text = TWO_HALVES.replace('viewBox="0 0 4 2"', attributes)

    png = await drawings().async_png(text, asked)

    with Image.open(BytesIO(png)) as image:
        assert image.size == size
        assert image.getpixel((19, 10)) == RED
        assert image.getpixel((20, 10)) == BLUE


async def test_a_drawing_that_takes_too_long_is_ended(
    processes: Processes, use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)

    assert await problem(drawings(draw=SHORT), "hang") == "too_slow"
    assert len(processes.all) == 1
    assert processes.are_gone()


async def test_the_same_hanging_drawing_leaves_a_place_for_others(
    processes: Processes, use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)
    studio = drawings()
    first = asyncio.create_task(studio.async_png("hang", SIZE))
    process = await signalled(processes.draws)
    second = asyncio.create_task(studio.async_png("hang", SIZE))
    # A cancelled request ends neither the drawing nor the wait of the other one.
    first.cancel()

    async with asyncio.timeout(OUTER_SECONDS):
        await asyncio.wait([first])
        assert await studio._renderer.async_run_job(lambda: "job") == "job"
        assert await studio.async_png("other", SIZE) == DRAWN

    assert first.cancelled()
    assert not second.done()
    process.kill()
    with pytest.raises(SvgDrawingError):
        await second
    assert len(processes.all) == 2


async def test_a_drawing_that_nobody_waits_for_is_kept_and_not_complained_about(
    processes: Processes, use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)
    complaints: list[dict[str, Any]] = []
    loop = asyncio.get_running_loop()
    loop.set_exception_handler(lambda _loop, context: complaints.append(context))
    studio = drawings(places=1)
    request = asyncio.create_task(studio.async_png("hang", SIZE))
    process = await signalled(processes.draws)
    request.cancel()
    await asyncio.wait([request])
    process.kill()

    assert await problem(studio, "hang") == "failed"
    assert len(processes.all) == 1
    gc.collect()
    assert complaints == []


@pytest.mark.parametrize("is_ready", [True, False])
def test_a_shutdown_leaves_no_process(
    processes: Processes, use_helper: UseHelper, *, is_ready: bool
) -> None:
    """Home Assistant cancels all tasks at its end, also while a helper starts."""
    use_helper(PLAIN_HELPER if is_ready else NEVER_READY)

    async def begin() -> asyncio.Task[bytes]:
        task = asyncio.create_task(drawings().async_png("hang", SIZE))
        await signalled(processes.draws if is_ready else processes.starts)
        return task

    loop = asyncio.new_event_loop()
    try:
        request = loop.run_until_complete(begin())
        _cancel_all_tasks_with_timeout(loop, OUTER_SECONDS)
        assert request.cancelled()
        assert processes.are_gone()
    finally:
        # A thread that ends later would still call the loop.
        loop.run_until_complete(loop.shutdown_default_executor())
        loop.close()


async def test_no_local_file_can_be_read_even_uncleaned(tmp_path: Path) -> None:
    Image.new("RGB", (4, 2), "red").save(tmp_path / "secret.png")
    text = svg(f'<image href="{tmp_path / "secret.png"}" width="4" height="2"/>')

    png = await drawings().async_png(text, SIZE)

    with Image.open(BytesIO(png)) as image:
        assert image.getpixel((20, 10)) == NOTHING


async def test_the_helper_gets_no_environment(
    monkeypatch: pytest.MonkeyPatch, use_helper: UseHelper
) -> None:
    monkeypatch.setenv("SUPERVISOR_TOKEN", "secret")
    use_helper(
        "import os, sys\nprint(flush=True)\nsys.stdin.read()\n"
        f"sys.stdout.buffer.write({DRAWN!r} + repr(sorted(os.environ)).encode())"
    )

    png = await drawings().async_png("", SIZE)

    # Python sets the second one itself when there is no language.
    assert png.removeprefix(DRAWN) in (b"[]", b"['LC_CTYPE']")


async def test_too_much_memory_is_a_failure_and_no_crash(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    studio = drawings()
    text = svg('<rect id="private" width="4" height="2"/>')

    # The picture alone would take 288 MB.
    assert await problem(studio, text, (12_000, 6000)) == "failed"
    assert await studio.async_png(TWO_HALVES, SIZE)
    assert "private" not in caplog.text


@pytest.mark.parametrize(
    "change",
    [
        "del resource.RLIMIT_AS",
        "def refuse(*_): raise ValueError\nresource.setrlimit = refuse",
    ],
)
async def test_nothing_is_drawn_where_memory_cannot_be_limited(
    use_helper: UseHelper, change: str
) -> None:
    run = f"import runpy; runpy.run_path({str(HELPER)!r}, run_name='__main__')"
    use_helper(f"import resource\n{change}\n{run}")

    assert await problem(drawings()) == "unavailable"


READY = "import sys\nprint(flush=True)\n"
READ = "text = sys.stdin.buffer.read()\n"
WRITE = "sys.stdout.buffer.write"


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        ("", "unavailable"),
        (NEVER_READY, "unavailable"),
        (
            f"print('hello', flush=True)\nimport sys\n{READ}{WRITE}({DRAWN!r})",
            "unavailable",
        ),
        (f"{READY}raise SystemExit(3)", "failed"),
        (f"{READY}{READ}{WRITE}({DRAWN!r})\nraise SystemExit(3)", "failed"),
        (f"{READY}{READ}", "failed"),
        (f"{READY}{READ}{WRITE}(b'rubbish' * 9)", "failed"),
        (f"{READY}{READ}{WRITE}({png_head(41, 20)!r})", "failed"),
        (f"{READY}{READ}{WRITE}({png_head(0, 20)!r})", "failed"),
        # It would go on until the memory of Home Assistant is full.
        (f"{READY}{READ}while True: {WRITE}({DRAWN!r} * 99)", "failed"),
    ],
    ids=[
        "ends at once",
        "never ready",
        "says something else",
        "reads nothing",
        "fails",
        "no picture",
        "rubbish",
        "too wide",
        "empty",
        "endless",
    ],
)
async def test_a_helper_that_does_not_do_its_work(
    use_helper: UseHelper, code: str, expected: str
) -> None:
    use_helper(code)
    studio = drawings(start=SHORT if code == NEVER_READY else LONG)

    # More than fits in the pipe.
    assert await problem(studio, "x" * 1_000_000) == expected


async def test_a_broken_pipe_ends_the_helper(
    processes: Processes, use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)
    request = asyncio.create_task(problem(drawings(), "hang"))
    pipe: Any = (await signalled(processes.draws)).get_pipe_transport(1)
    pipe._fatal_error(OSError("broken"))

    assert await request == "failed"


async def test_a_lookup_that_hangs_gives_its_place_back(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    release = threading.Event()
    monkeypatch.setattr(svg_drawings, "_library_folder", release.wait)
    studio = drawings(places=1, start=SHORT)
    try:
        assert await problem(studio) == "unavailable"
        assert await studio._renderer.async_run_job(lambda: "job") == "job"
    finally:
        release.set()


async def test_another_package_of_that_name_is_not_used(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, processes: Processes
) -> None:
    package = tmp_path / "resvg_py"
    package.mkdir()
    (package / "__init__.py").write_text("")
    monkeypatch.syspath_prepend(tmp_path)

    assert await problem(drawings()) == "unavailable"
    assert processes.all == []


async def test_a_large_picture_comes_while_the_drawing_still_goes_in(
    use_helper: UseHelper,
) -> None:
    use_helper(
        f"{READY}begin = sys.stdin.buffer.read(1)\n"
        f"{WRITE}({DRAWN!r} + b'p' * 3_000_000)\n"
        f"{WRITE}(b'%d' % len(begin + sys.stdin.buffer.read()))"
    )

    async with asyncio.timeout(OUTER_SECONDS):
        png = await drawings().async_png("x" * 1_000_000, (1000, 1000))

    assert png == DRAWN + b"p" * 3_000_000 + b"1000000"


async def test_two_drawings_and_no_third_at_a_time(
    processes: Processes, use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)
    studio = drawings()
    names = ("hang 1", "hang 2", "third", "fourth")
    requests = [asyncio.create_task(studio.async_png(name, SIZE)) for name in names]
    hanging = [await signalled(processes.draws), await signalled(processes.draws)]
    assert studio._renderer._semaphore.locked()
    for process in hanging:
        process.kill()

    async with asyncio.timeout(OUTER_SECONDS):
        results = await asyncio.gather(*requests, return_exceptions=True)
    assert results[2:] == [DRAWN, DRAWN]
    assert processes.most_at_once == 2


async def test_the_same_drawing_is_made_once(
    processes: Processes, use_helper: UseHelper, monkeypatch: pytest.MonkeyPatch
) -> None:
    use_helper(PLAIN_HELPER)
    monkeypatch.setattr(svg_drawings, "MAX_KEPT", 2)
    studio = drawings()

    await asyncio.gather(*(studio.async_png("a", SIZE) for _ in range(3)))
    assert len(processes.all) == 1
    await studio.async_png("a", (41, 20))
    assert len(processes.all) == 2
    # The first size was used last, so a third picture takes the place of the second.
    await studio.async_png("a", SIZE)
    await studio.async_png("b", SIZE)
    await studio.async_png("a", SIZE)
    assert len(processes.all) == 3
    await studio.async_png("a", (41, 20))
    assert len(processes.all) == 4

    monkeypatch.setattr(svg_drawings, "MAX_KEPT_BYTES", len(DRAWN))
    await studio.async_png("c", SIZE)
    assert len(studio._kept) == 1


async def test_a_failure_is_kept_for_some_time(
    processes: Processes, use_helper: UseHelper, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = 0.0
    monkeypatch.setattr(svg_drawings, "monotonic", lambda: now)
    use_helper("")
    studio = drawings()

    await problem(studio)
    now = 599.0
    await problem(studio)
    assert len(processes.all) == 1
    now = 600.0
    use_helper(PLAIN_HELPER)
    assert await studio.async_png(TWO_HALVES, SIZE) == DRAWN


@pytest.mark.usefixtures("enable_custom_integrations")
async def test_a_library_that_is_lost_after_the_start_stops_only_these_drawings(
    hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch, processes: Processes
) -> None:
    monkeypatch.setitem(sys.modules, "resvg_py", None)
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, DOMAIN, {})
    studio = hass.data[DOMAIN]

    assert await problem(studio.svg_drawings) == "unavailable"
    assert processes.all == []
    picture = await studio.renderer.async_render(
        width=8, height=4, elements=[], background="red", accent_color="red"
    )
    with Image.open(BytesIO(picture.png)) as image:
        assert image.convert("RGBA").getpixel((4, 2)) == RED
