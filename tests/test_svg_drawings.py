"""SVG drawings are drawn by a real helper process that has limits and always ends."""

from __future__ import annotations

import asyncio
import logging
import os
import sys
from io import BytesIO
from typing import TYPE_CHECKING, Any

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
    from asyncio.subprocess import Process
    from collections.abc import Callable
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    type UseHelper = Callable[[str], None]

RED = (255, 0, 0, 255)
BLUE = (0, 0, 255, 255)
NOTHING = (0, 0, 0, 0)
# A test that goes wrong must not hang, and one that works never gets near this.
OUTER_SECONDS = 20
# Longer than any test: whatever takes this long never ends by itself.
LONG = 60
SIZE = (40, 20)

# Begins at once and draws nothing. What it does with a drawing depends on its text.
PLAIN_HELPER = """
import sys, time
print(flush=True)
if sys.stdin.buffer.read(4) == b"hang":
    time.sleep(60)
sys.stdout.buffer.write(b"drawn")
"""


def svg(content: str, attributes: str = 'viewBox="0 0 4 2"') -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" {attributes}>{content}</svg>'


TWO_HALVES = svg(
    '<rect width="2" height="2" fill="red"/>'
    '<rect x="2" width="2" height="2" fill="blue"/>'
)
# The dashes are so short that it takes many seconds, with little memory.
SLOW = svg(
    '<path d="M0 0C400 0 0 400 400 400" stroke="#000" stroke-width="80" fill="none" '
    'stroke-dasharray=".01"/>' * 60,
    'viewBox="0 0 400 400"',
)


@pytest.fixture
def processes(monkeypatch: pytest.MonkeyPatch) -> list[Process]:
    """Note every process that is started."""
    started: list[Process] = []
    start = asyncio.create_subprocess_exec

    async def noted(*args: Any, **kwargs: Any) -> Process:
        process = await start(*args, **kwargs)
        started.append(process)
        return process

    monkeypatch.setattr(asyncio, "create_subprocess_exec", noted)
    return started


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


async def started(processes: list[Process], count: int = 1) -> None:
    async with asyncio.timeout(OUTER_SECONDS):
        while len(processes) < count:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def is_gone(process: Process) -> bool:
    """Return whether the system knows it no more, not even as one that has ended."""
    try:
        os.kill(process.pid, 0)
    except ProcessLookupError:
        return True
    return False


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


async def test_a_slow_drawing_is_ended_and_leaves_no_process(
    processes: list[Process],
) -> None:
    assert await problem(drawings(draw=0.2), SLOW, (400, 400)) == "too_slow"

    [process] = processes
    assert is_gone(process)


async def test_home_assistant_answers_while_a_drawing_hangs(
    processes: list[Process], use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)
    studio = drawings()
    hanging = asyncio.create_task(studio.async_png("hang", SIZE))
    await started(processes)

    async with asyncio.timeout(OUTER_SECONDS):
        assert await studio.async_png("other", SIZE) == b"drawn"
        assert await studio._renderer.async_run_job(lambda: "job") == "job"

    assert not hanging.done()
    processes[0].kill()
    with pytest.raises(SvgDrawingError):
        await hanging


async def test_a_cancelled_request_leaves_no_process_and_keeps_its_result(
    processes: list[Process],
) -> None:
    studio = drawings(places=1, draw=0.2)
    request = asyncio.create_task(studio.async_png(SLOW, (400, 400)))
    await started(processes)
    request.cancel()
    # The only place is free as soon as the drawing has ended.
    async with asyncio.timeout(OUTER_SECONDS):
        await studio._renderer.async_run_job(lambda: None)

    assert request.cancelled()
    assert is_gone(processes[0])
    assert await problem(studio, SLOW, (400, 400)) == "too_slow"
    assert len(processes) == 1


@pytest.mark.parametrize("code", [PLAIN_HELPER, "import time; time.sleep(60)"])
def test_a_shutdown_leaves_no_process(
    processes: list[Process], use_helper: UseHelper, code: str
) -> None:
    """Home Assistant cancels all tasks at its end, also while a helper starts."""
    use_helper(code)

    async def begin() -> None:
        begun.append(asyncio.create_task(drawings().async_png("hang", SIZE)))
        await started(processes)

    begun: list[asyncio.Task[bytes]] = []
    loop = asyncio.new_event_loop()
    try:
        loop.run_until_complete(begin())
        _cancel_all_tasks_with_timeout(loop, OUTER_SECONDS)
        assert begun[0].cancelled()
        assert is_gone(processes[0])
    finally:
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
    use_helper("import os; print(); print(sorted(os.environ), end='')")

    seen = await drawings().async_png("", SIZE)

    # Python sets the second one itself when there is no language.
    assert seen in (b"[]", b"['LC_CTYPE']")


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


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        ("", "unavailable"),
        ("import time; time.sleep(60)", "unavailable"),
        ("print(flush=True)", None),
        ("print(flush=True); raise SystemExit(3)", "failed"),
    ],
    ids=["ends at once", "never begins", "reads nothing", "fails"],
)
async def test_a_helper_that_does_not_do_its_work(
    processes: list[Process], use_helper: UseHelper, code: str, expected: str | None
) -> None:
    use_helper(code)
    # Only the one that never begins runs into this.
    studio = drawings(start=1 if "sleep" in code else LONG)
    # More than fits in the pipe.
    text = "x" * 1_000_000

    if expected is None:
        assert await studio.async_png(text, SIZE) == b""
    else:
        assert await problem(studio, text) == expected
    assert is_gone(processes[0])


async def test_a_large_picture_comes_while_the_drawing_still_goes_in(
    use_helper: UseHelper,
) -> None:
    use_helper(
        "import sys\nprint(flush=True)\n"
        "sys.stdout.buffer.write(b'p' * 3_000_000)\n"
        "sys.stdout.buffer.write(b'%d' % len(sys.stdin.buffer.read()))"
    )

    async with asyncio.timeout(OUTER_SECONDS):
        png = await drawings().async_png("x" * 1_000_000, SIZE)

    assert png == b"p" * 3_000_000 + b"1000000"


async def test_two_drawings_and_no_third_at_a_time(
    processes: list[Process], use_helper: UseHelper
) -> None:
    use_helper(PLAIN_HELPER)
    studio = drawings()
    hanging = [
        asyncio.create_task(studio.async_png(f"hang {index}", SIZE)) for index in (1, 2)
    ]
    await started(processes, 2)
    third = asyncio.create_task(studio.async_png("third", SIZE))
    job = asyncio.create_task(studio._renderer.async_run_job(lambda: "job"))
    # Long enough for a start, if there were a place.
    done, _ = await asyncio.wait([third, job], timeout=0.2)
    assert not done
    assert len(processes) == 2

    for process in list(processes):
        process.kill()

    async with asyncio.timeout(OUTER_SECONDS):
        assert await third == b"drawn"
        assert await job == "job"
        await asyncio.gather(*hanging, return_exceptions=True)


async def test_the_same_drawing_is_made_once(
    processes: list[Process], use_helper: UseHelper, monkeypatch: pytest.MonkeyPatch
) -> None:
    use_helper(PLAIN_HELPER)
    monkeypatch.setattr(svg_drawings, "MAX_KEPT", 2)
    studio = drawings()

    await asyncio.gather(*(studio.async_png("a", SIZE) for _ in range(3)))
    assert len(processes) == 1
    await studio.async_png("a", (41, 20))
    assert len(processes) == 2
    # The first size was used last, so a third picture takes the place of the second.
    await studio.async_png("a", SIZE)
    await studio.async_png("b", SIZE)
    await studio.async_png("a", SIZE)
    assert len(processes) == 3
    await studio.async_png("a", (41, 20))
    assert len(processes) == 4

    monkeypatch.setattr(svg_drawings, "MAX_KEPT_BYTES", len(b"drawn"))
    await studio.async_png("c", SIZE)
    assert len(studio._kept) == 1


async def test_a_failure_is_kept_for_some_time(
    processes: list[Process], use_helper: UseHelper, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = 0.0
    monkeypatch.setattr(svg_drawings, "monotonic", lambda: now)
    use_helper("")
    studio = drawings()

    await problem(studio)
    now = 599.0
    await problem(studio)
    assert len(processes) == 1
    now = 600.0
    use_helper(PLAIN_HELPER)
    assert await studio.async_png(TWO_HALVES, SIZE) == b"drawn"


@pytest.mark.usefixtures("enable_custom_integrations")
async def test_without_the_library_everything_else_works(
    hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch, processes: list[Process]
) -> None:
    monkeypatch.setitem(sys.modules, "resvg_py", None)
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, DOMAIN, {})
    studio = hass.data[DOMAIN]

    assert await problem(studio.svg_drawings) == "unavailable"
    assert processes == []
    picture = await studio.renderer.async_render(
        width=8, height=4, elements=[], background="red", accent_color="red"
    )
    with Image.open(BytesIO(picture.png)) as image:
        assert image.convert("RGBA").getpixel((4, 2)) == RED
