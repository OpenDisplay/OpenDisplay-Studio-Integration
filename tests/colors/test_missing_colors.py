"""A fill that a display cannot show is made of dots, and nothing else is."""

from __future__ import annotations

from typing import Any

import pytest

from custom_components.opendisplay_studio.native_colors import NativeColors

from .test_color_step import chart, opened, photo, render
from .test_native_colors import BLACK, BLUE, GREEN, RED, WHITE, YELLOW, colors_in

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


@pytest.mark.parametrize(
    ("colors", "color", "expected"),
    [
        (NativeColors("bwr", "burkes"), (255, 128, 0), RED),
        (NativeColors("bw", "none"), (128, 128, 128), WHITE),
    ],
)
async def test_a_photo_keeps_its_dots_beside_a_fill_of_its_color(
    colors: NativeColors, color: tuple[int, int, int], expected: tuple[int, int, int]
) -> None:
    picture = photo(50, 10, color)
    area = (50, 10, 110, 60)
    alone, beside = [
        opened(await render([*fills, picture], colors)).crop(area)
        for fills in ([], [chart(0, 0, "#" + bytes(color).hex())])
    ]
    assert expected in colors_in(alone)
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


ORANGE = (255, 128, 0)
SHADES = [
    ("bw", "#bfbfbf", {WHITE: 3, BLACK: 1}),
    ("bw", "#808080", {WHITE: 2, BLACK: 2}),
    # The name that the renderer has for the same.
    ("bw", "gray", {WHITE: 2, BLACK: 2}),
    ("bw", "#404040", {WHITE: 1, BLACK: 3}),
    ("bwr", "#ff8080", {RED: 2, WHITE: 2}),
    ("bwr", "#800000", {RED: 2, BLACK: 2}),
    ("bwry", "#ff8000", {RED: 2, YELLOW: 2}),
    ("spectra6", "#808080", {WHITE: 2, BLACK: 2}),
    ("spectra6", "#808000", {YELLOW: 2, BLACK: 2}),
    ("spectra6", "#80ff80", {GREEN: 2, WHITE: 2}),
    ("bwy", "#ffff80", {YELLOW: 2, WHITE: 2}),
    ("spectra6", "#008000", {GREEN: 2, BLACK: 2}),
    ("spectra6", "#8080ff", {BLUE: 2, WHITE: 2}),
    ("seven_color", "#ffc080", {ORANGE: 2, WHITE: 2}),
    ("seven_color", "#804000", {ORANGE: 2, BLACK: 2}),
    ("seven_color", "#000080", {BLUE: 2, BLACK: 2}),
]


@pytest.mark.parametrize(("palette", "shade", "inks"), SHADES)
async def test_a_shade_is_the_same_even_pattern_everywhere(
    palette: str, shade: str, inks: dict[tuple[int, int, int], int]
) -> None:
    colors = NativeColors(palette, "burkes")
    areas = [chart(0, 0, shade), chart(30, 11, shade)]
    alone, moved, both = [
        opened(await render(drawn, colors)) for drawn in (areas[:1], areas[1:], areas)
    ]

    # No four neighbors have another share, wherever they are.
    for left, top in ((4, 4), (5, 4), (4, 5), (17, 9)):
        square = alone.crop((left, top, left + 2, top + 2)).convert("RGB")
        assert {color: count for count, color in square.getcolors() or []} == inks
    # The pattern is that of the display, so two areas fit each other.
    plain = opened(await render(areas, NativeColors(palette, "none")))
    across = (2, 12, 58, 28)
    assert both.crop(across).tobytes() == plain.crop(across).tobytes()
    assert both.crop((28, 12, 32, 28)).tobytes() == alone.crop((4, 12, 8, 28)).tobytes()
    where = (35, 13, 45, 23)
    assert moved.crop(where).tobytes() == alone.crop((5, 5, 15, 15)).tobytes()
    assert both.crop(where).tobytes() == moved.crop(where).tobytes()


async def test_a_color_beside_a_shade_has_dots_of_the_method() -> None:
    pictures = {
        method: opened(
            await render([chart(0, 0, "#828282")], NativeColors("bw", method))
        )
        for method in ("burkes", "ordered", "none")
    }
    areas = {picture.crop(AREA).tobytes() for picture in pictures.values()}
    assert len(areas) == 3
    assert colors_in(pictures["none"].crop(AREA)) == {WHITE}
