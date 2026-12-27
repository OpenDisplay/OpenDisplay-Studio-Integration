"""The renderer turns a drawn picture into the colors of a display."""

from __future__ import annotations

from io import BytesIO
from typing import TYPE_CHECKING, Any, cast

import epaper_dithering  # noqa: F401 - as if OpenDisplay had loaded it
import pytest
from PIL import Image, ImageChops

from custom_components.opendisplay_studio import rendering
from custom_components.opendisplay_studio.native_colors import NativeColors
from custom_components.opendisplay_studio.odl import Box
from custom_components.opendisplay_studio.rendering import OdlRenderService

from .test_native_colors import BLACK, RED, WHITE, colors_in

if TYPE_CHECKING:
    from custom_components.opendisplay_studio.rendering import OdlRenderResult

MARGIN = 20
WIDTH, HEIGHT = 120, 80
WINDOW = Box(13, 7, 86, 52)
BURKES = NativeColors("bwr", "burkes")


def chart(x: int, y: int) -> dict[str, Any]:
    """Return a soft red area, which becomes solid red."""
    return {
        "type": "rectangle",
        "x_start": MARGIN + x,
        "y_start": MARGIN + y,
        "x_end": MARGIN + x + 29,
        "y_end": MARGIN + y + 29,
        "fill": "#e62828",
        "width": 0,
    }


def photo(x: int, y: int) -> dict[str, Any]:
    content = BytesIO()
    gradient = Image.linear_gradient("L").rotate(30, expand=True)
    gradient.save(content, format="PNG")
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


async def test_a_photo_has_dots_and_a_chart_beside_it_is_solid() -> None:
    result = await render([chart(0, 0), photo(50, 10)], BURKES)
    picture = opened(result)
    assert result.has_native_colors
    assert colors_in(picture.crop((0, 0, 30, 30))) == {RED}
    assert {BLACK, WHITE} <= colors_in(picture.crop((50, 10, 110, 60)))
    assert colors_in(picture) <= {BLACK, WHITE, RED}


@pytest.mark.parametrize("window", [None, WINDOW])
async def test_the_editor_shows_the_dots_of_the_display(window: Box | None) -> None:
    # Both hang out of the window and of the display.
    elements = [chart(-10, 30), photo(-15, -12), photo(80, 40)]
    editor, plain = [
        opened(await render(elements, colors, show_margin=True, window=window))
        for colors in (BURKES, None)
    ]
    sent = opened(await render(elements, BURKES, window=window, rotation=90))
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


@pytest.mark.parametrize(
    ("elements", "method", "drawn"),
    [
        ([chart(0, 0), photo(50, 10)], "burkes", [2, 1]),
        ([chart(0, 0), photo(50, 10)], "none", [2]),
        ([chart(0, 0)], "burkes", [1]),
    ],
)
async def test_only_photos_that_get_dots_are_drawn_again(
    monkeypatch: pytest.MonkeyPatch,
    elements: list[dict[str, Any]],
    method: str,
    drawn: list[int],
) -> None:
    counts: list[int] = []
    generate = rendering.generate_image

    async def count(**arguments: Any) -> Image.Image:
        counts.append(len(arguments["elements"]))
        picture: Image.Image = await generate(**arguments)
        return picture

    monkeypatch.setattr(rendering, "generate_image", count)
    await render(elements, NativeColors("bwr", method))
    assert counts == drawn
