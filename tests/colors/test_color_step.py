"""The renderer turns a drawn picture into the colors of a display."""

from __future__ import annotations

from io import BytesIO
from typing import TYPE_CHECKING, Any, cast

import pytest
from PIL import Image, ImageChops, ImageStat

from custom_components.opendisplay_studio.native_colors import NativeColors
from custom_components.opendisplay_studio.odl import Box
from custom_components.opendisplay_studio.rendering import OdlRenderService

from .test_native_colors import BLACK, RED, WHITE, colors_in

if TYPE_CHECKING:
    from custom_components.opendisplay_studio.rendering import OdlRenderResult

    from .test_native_colors import Color

MARGIN = 20
WIDTH, HEIGHT = 120, 80
WINDOW = Box(13, 7, 86, 52)
BURKES = NativeColors("bwr", "burkes")


def chart(x: int, y: int, fill: str = "#e62828") -> dict[str, Any]:
    """Return an area, which is of a soft red that the display makes of dots."""
    return {
        "type": "rectangle",
        "x_start": MARGIN + x,
        "y_start": MARGIN + y,
        "x_end": MARGIN + x + 29,
        "y_end": MARGIN + y + 29,
        "fill": fill,
        "width": 0,
    }


def photo(
    x: int, y: int, color: tuple[int, int, int] = (150, 150, 150)
) -> dict[str, Any]:
    content = BytesIO()
    # One gray, so that black and white in the result can only be dots.
    Image.new("RGB", (60, 50), color).save(content, format="PNG")
    return {
        "type": "dlimg",
        "url": content.getvalue(),
        "x": MARGIN + x,
        "y": MARGIN + y,
        "xsize": 60,
        "ysize": 50,
    }


async def render(
    elements: list[dict[str, Any]], colors: NativeColors | None, **options: Any
) -> OdlRenderResult:
    return await OdlRenderService(cast("Any", None)).async_render(
        width=WIDTH + 2 * MARGIN,
        height=HEIGHT + 2 * MARGIN,
        elements=elements,
        background="white",
        accent_color="red",
        margin=MARGIN,
        colors=colors,
        **options,
    )


def opened(result: OdlRenderResult) -> Image.Image:
    return Image.open(BytesIO(result.png)).convert("RGB")


@pytest.mark.parametrize(
    ("method", "photo_colors"), [("burkes", {BLACK, WHITE, RED}), ("none", {WHITE})]
)
async def test_a_photo_has_dots_and_a_chart_beside_it_is_solid(
    method: str, photo_colors: set[Color]
) -> None:
    colors = NativeColors("bwr", method)
    result = await render([chart(0, 0, "red"), photo(50, 10)], colors)
    picture = opened(result)
    assert result.has_native_colors
    assert colors_in(picture.crop((0, 0, 30, 30))) == {RED}
    assert colors_in(picture.crop((50, 10, 110, 60))) == photo_colors
    assert colors_in(picture) == photo_colors | {WHITE, RED}


@pytest.mark.parametrize("palette", ["bw", "grayscale4"])
async def test_a_red_photo_does_not_vanish_without_colors(palette: str) -> None:
    colors = NativeColors(palette, "burkes")
    red = opened(await render([photo(50, 10, RED)], colors))
    # The gray that is as light as red.
    gray = opened(await render([photo(50, 10, (76, 76, 76))], colors))
    assert red.tobytes() == gray.tobytes()
    lightness = ImageStat.Stat(red.crop((50, 10, 110, 60)).convert("L")).mean[0]
    assert 60 < lightness < 90


async def test_a_turned_black_text_has_no_red_edges() -> None:
    text = {"type": "text", "value": "Bins", "x": 60, "y": 50, "size": 30}
    turned = opened(await render([{**text, "rotation": 30}], BURKES))
    assert colors_in(turned) == {BLACK, WHITE}


@pytest.mark.parametrize("window", [None, WINDOW])
async def test_the_editor_shows_the_dots_of_the_display(window: Box | None) -> None:
    # Both hang out of the window and of the display.
    elements = [chart(-10, 30), photo(-15, -12), photo(80, 40)]
    preview, today = [
        await render(elements, colors, show_margin=True, window=window)
        for colors in (BURKES, None)
    ]
    for_display = await render(elements, BURKES, window=window, rotation=90)
    # The preview still has other colors in its margin and beside the window.
    assert for_display.has_native_colors
    assert not preview.has_native_colors
    editor, plain, sent = map(opened, (preview, today, for_display))
    upright = sent.transpose(Image.Transpose.ROTATE_90)

    seen = window or Box(0, 0, WIDTH, HEIGHT)
    display = editor.crop((MARGIN, MARGIN, MARGIN + WIDTH, MARGIN + HEIGHT))
    area = (seen.x, seen.y, seen.right, seen.bottom)
    assert display.crop(area).tobytes() == upright.crop(area).tobytes()
    assert colors_in(upright) <= {BLACK, WHITE, RED}
    upright.paste(WHITE, area)
    assert colors_in(upright) == {WHITE}

    # The margin shows what hangs out in full color, as before.
    changed = ImageChops.difference(editor, plain).getbbox()
    assert changed == (
        MARGIN + seen.x,
        MARGIN + seen.y,
        MARGIN + seen.right,
        MARGIN + seen.bottom,
    )
