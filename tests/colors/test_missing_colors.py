"""A fill that a display cannot show is made of dots, and nothing else is."""

from __future__ import annotations

from typing import Any

import pytest

from custom_components.opendisplay_studio.native_colors import NativeColors

from .test_color_step import chart, opened, photo, render
from .test_native_colors import BLACK, RED, WHITE, YELLOW, colors_in

AREA = (0, 0, 30, 30)
SIX = NativeColors("spectra6", "burkes")


@pytest.mark.parametrize(
    ("fill", "dots"), [("#888888", {BLACK, WHITE}), ("#ff8000", {RED, YELLOW})]
)
async def test_the_dots_of_a_fill_stay_beside_a_photo(
    fill: str, dots: set[tuple[int, int, int]]
) -> None:
    alone = opened(await render([chart(0, 0, fill)], SIX)).crop(AREA)
    beside = opened(await render([chart(0, 0, fill), photo(20, 5)], SIX))
    assert colors_in(alone) == dots
    left = (0, 0, 20, 30)
    assert beside.crop(left).tobytes() == alone.crop(left).tobytes()


async def test_a_photo_keeps_its_dots_beside_a_fill_of_its_color() -> None:
    colors = NativeColors("bwr", "burkes")
    orange = photo(50, 10, (255, 128, 0))
    area = (50, 10, 110, 60)
    alone, beside = [
        opened(await render([*fills, orange], colors)).crop(area)
        for fills in ([], [chart(0, 0, "#ff8000")])
    ]
    assert RED in colors_in(alone)
    assert beside.tobytes() == alone.tobytes()


async def test_a_text_on_dots_is_solid() -> None:
    text = {"type": "text", "value": "I", "x": 25, "y": 22, "size": 28}
    area = chart(0, 0, "#888888")
    # As black as on white, where nothing makes dots.
    [white, gray] = [
        opened(await render([box, {**text, "color": "#aaaaaa"}], SIX)).crop(AREA)
        for box in (chart(0, 0, "white"), area)
    ]
    ink = white.convert("1").point(lambda value: 255 - value)
    assert ink.getbbox() is not None
    black = white.copy()
    black.paste(gray, mask=ink)
    assert black.tobytes() == white.tobytes()


@pytest.mark.parametrize(
    ("fill", "solid"), [("#cccccc", WHITE), ("red", BLACK), ("yellow", WHITE)]
)
async def test_without_dots_a_fill_is_black_or_white(
    fill: str, solid: tuple[int, int, int]
) -> None:
    options: dict[str, Any] = {"colors": NativeColors("bw", "none")}
    picture = opened(await render([chart(0, 0, fill)], **options))
    assert colors_in(picture.crop(AREA)) == {solid}
