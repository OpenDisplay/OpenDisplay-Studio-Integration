"""An Image whose address is an SVG drawing is drawn as sharp as its frame allows."""

from __future__ import annotations

from base64 import b64decode, b64encode
from io import BytesIO
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

import pytest
import yaml
from PIL import Image, ImageChops

from custom_components.opendisplay_studio import svg_pictures
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import (
    RenderedDashboard,
    async_render_dashboard,
)
from custom_components.opendisplay_studio.outside_access import Access
from custom_components.opendisplay_studio.svg_drawings import SvgDrawings
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_images import image_element, logged_by_studio, primitive_item
from .test_items import dashboard as dashboard_with
from .test_items import text
from .test_send_dashboard import Uploads, add_display, media_picture, send

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine, Iterator
    from pathlib import Path

    from homeassistant.core import HomeAssistant
    from pytest_homeassistant_custom_component.test_util.aiohttp import (
        AiohttpClientMocker,
    )

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

RED = (255, 0, 0)
BLUE = (0, 0, 255)
GREEN = (0, 128, 0)
WHITE = (255, 255, 255)
BOX_GRAY = (191, 191, 191)
LIMIT = 400_000
SVG = "data:image/svg+xml;base64,"
PNG = "data:image/png;base64,"
# The parts of a drawing twice as wide as high, each with another color.
QUARTERS = (
    '<rect width="2" height="1" fill="red"/>'
    '<rect x="2" width="2" height="1" fill="blue"/>'
    '<rect y="1" width="2" height="1" fill="green"/>'
)


def svg(content: str = QUARTERS, attributes: str = 'viewBox="0 0 4 2"') -> str:
    text_of_it = f'<svg xmlns="http://www.w3.org/2000/svg" {attributes}>{content}</svg>'
    return SVG + b64encode(text_of_it.encode()).decode()


BROKEN = SVG + b64encode(b'<svg id="private" viewBox="0 0 1 1"><rect').decode()


def drawing(url: str, **changes: Any) -> dict[str, Any]:
    element = {**image_element(url), "x": 0, "y": 0, "xsize": 80, "ysize": 40}
    return primitive_item({**element, **changes})


def dashboard(*items: dict[str, Any], **display: Any) -> dict[str, Any]:
    value = dashboard_with(list(items))
    value["display"] |= display
    return validate_dashboard(value, DEFAULT_REGISTRY)


async def preview(
    hass: HomeAssistant, *items: dict[str, Any], **options: Any
) -> RenderedDashboard:
    return await async_render_dashboard(
        hass, dashboard(*items), for_device=False, **options
    )


def picture(png: bytes) -> Image.Image:
    with Image.open(BytesIO(png)) as image:
        return image.convert("RGB")


async def drawn(hass: HomeAssistant, *items: dict[str, Any]) -> Image.Image:
    return picture((await preview(hass, *items)).picture.png)


def color(image: Image.Image, x: int, y: int) -> tuple[int, ...]:
    pixel = image.getpixel((x, y))
    assert isinstance(pixel, tuple)
    return pixel


@pytest.fixture
def starts(studio: OpenDisplayStudioData) -> Iterator[list[tuple[int, int]]]:
    """Note the size of each picture that is asked for."""
    sizes: list[tuple[int, int]] = []
    ask = SvgDrawings.async_png

    async def noted(self: SvgDrawings, text_of_it: str, size: tuple[int, int]) -> bytes:
        sizes.append(size)
        return await ask(self, text_of_it, size)

    with patch.object(SvgDrawings, "async_png", noted):
        yield sizes


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
async def test_preview_media_source_and_send_show_the_same_drawing(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    action: None,
    rotation: int,
) -> None:
    uploads = Uploads(hass)
    size = (296, 128) if rotation % 180 == 0 else (128, 296)
    hall = add_display(hass, "Hall", (296, 128))
    value = dashboard(
        drawing(svg(), x=8, y=8), width=size[0], height=size[1], rotation=rotation
    )
    saved = await studio.dashboards.async_create({**value, "status": "ready"})

    shown = await async_render_dashboard(hass, saved, for_device=False)
    upright = picture(shown.picture.png)
    assert color(upright, 47, 27) == RED
    assert color(upright, 48, 27) == BLUE
    assert color(upright, 47, 28) == GREEN
    assert color(upright, 48, 28) == WHITE

    await send(hass, saved["id"], hall)
    turned = upright.rotate(-rotation, expand=True)
    for png in (await media_picture(hass, saved["id"]), uploads.pictures[hall]):
        assert ImageChops.difference(picture(png), turned).getbbox() is None


async def test_edges_stay_sharp_in_a_large_frame(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    image = await drawn(hass, drawing(svg(), xsize=200, ysize=100))

    colors = {found for _, found in image.crop((0, 0, 200, 100)).getcolors() or []}
    assert colors == {RED, BLUE, GREEN, WHITE}


@pytest.mark.parametrize("size", [(2.5, 1.5), (24, 9)])
async def test_a_drawing_fills_its_frame_whatever_its_own_size(
    hass: HomeAssistant, studio: OpenDisplayStudioData, size: tuple[float, float]
) -> None:
    """The library rounds the size, which gave a margin or a pixel too many."""
    area = f'width="{size[0]}" height="{size[1]}"'
    address = svg(f'<rect {area} fill="red"/>', f'viewBox="0 0 {size[0]} {size[1]}"')
    item = drawing(address, xsize=152, ysize=101, resize_method="cover")

    image = await drawn(hass, item)

    assert image.crop((0, 0, 152, 101)).getcolors() == [(152 * 101, RED)]


@pytest.mark.parametrize(
    ("changes", "seen"),
    [
        # The place of a color on both sides of the edges, in a frame of 60 x 60.
        ({"resize_method": "stretch"}, {(29, 29): RED, (30, 29): BLUE, (0, 59): GREEN}),
        (
            {"resize_method": "contain"},
            {(0, 14): WHITE, (0, 15): RED, (59, 29): BLUE, (0, 44): GREEN},
        ),
        (
            {"resize_method": "cover"},
            {(0, 0): RED, (29, 29): RED, (30, 29): BLUE, (0, 59): GREEN},
        ),
        # Larger than its frame it keeps its size, and the middle is seen.
        ({"resize_method": "crop"}, {(29, 29): RED, (30, 29): BLUE, (0, 59): GREEN}),
        # Turned, the green quarter is at the upper left.
        (
            {"resize_method": "contain", "rotate": 90},
            {(14, 0): WHITE, (15, 0): GREEN, (30, 0): RED, (44, 59): BLUE},
        ),
    ],
    ids=["stretch", "contain", "cover", "crop", "contain turned"],
)
async def test_each_resize_method_has_the_right_shape(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    changes: dict[str, Any],
    seen: dict[tuple[int, int], tuple[int, ...]],
) -> None:
    # In its own size this is 400 x 200.
    address = svg(attributes='viewBox="0 0 4 2" width="400" height="200"')

    image = await drawn(hass, drawing(address, xsize=60, ysize=60, **changes))

    # A stretched drawing is drawn in its proportions first, so its edges are softer.
    for place, expected in seen.items():
        assert color(image, *place) == pytest.approx(expected, abs=20)


async def test_a_small_drawing_fills_a_frame_that_cuts_it(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    """A photo that is smaller on both sides is enlarged, so a drawing is too."""
    item = drawing(svg(), xsize=60, ysize=60, resize_method="crop")

    image = await drawn(hass, item)

    assert color(image, 0, 0) == color(image, 29, 29) == RED
    assert color(image, 59, 29) == BLUE


@pytest.mark.parametrize(
    ("size", "frame", "asked"),
    [
        # No pixel more than the frame, though a third has no exact number.
        ((3, 1), (200, 67), (200, 67)),
        ((1, 1000), (400, 400), (1, 400)),
        # More than a small computer can draw in its time.
        ((1, 1), (4096, 4096), (2000, 2000)),
        ((1000, 1), (4096, 4096), (4096, 5)),
        # The Code view has a template there.
        ((30, 20), ("{{ 9 }}", 67), (30, 20)),
    ],
)
async def test_a_drawing_gets_as_many_pixels_as_its_frame_and_no_more(
    hass: HomeAssistant,
    starts: list[tuple[int, int]],
    size: tuple[int, int],
    frame: tuple[Any, Any],
    asked: tuple[int, int],
) -> None:
    address = svg('<path d="M0 0h1v1z"/>', f'viewBox="0 0 {size[0]} {size[1]}"')
    element = {**image_element(address), "xsize": frame[0], "ysize": frame[1]}

    await svg_pictures.async_without_drawings(
        hass, [{**element, "resize_method": "contain"}], "en", []
    )

    assert starts == [asked]


@pytest.mark.parametrize(
    ("url", "message"),
    [
        (BROKEN, "this drawing cannot be used: broken"),
        (
            svg("<text>private</text>"),
            "this drawing cannot be used: nothing to draw",
        ),
        (f"{SVG}/////w==", "this is not a picture Studio can read"),
        ("data:image/svg+xml,private", "only a data address in base64 can be read"),
        (svg(), "it takes too long to draw this"),
    ],
    ids=["broken", "refused", "no text", "not base64", "slow"],
)
async def test_a_failed_drawing_is_a_box_and_the_rest_is_drawn(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    caplog: pytest.LogCaptureFixture,
    url: str,
    message: str,
) -> None:
    caplog.set_level("DEBUG")
    # No time at all, which only the good one runs into.
    studio.svg_drawings = SvgDrawings(studio.renderer, draw_seconds=0)
    below = text("below", x=0, y=60)

    # A second one of the same is not worth another warning.
    twice = [drawing(url, x=1), {**drawing(url, x=100), "id": "second"}]
    rendered = await preview(hass, *twice, below, with_margin=False)

    image = picture(rendered.picture.png)
    for left in (1, 100):
        assert color(image, left + 3, 3) == BOX_GRAY
        assert color(image, left, 0) == (0, 0, 0)
    assert image.crop((0, 60, 200, 90)).convert("L").getextrema()[0] == 0
    [warning] = rendered.compiled.warnings
    assert warning.code == "image_failed"
    assert warning.details == {"url": "data:image/svg+xml", "message": message}
    assert "private" not in logged_by_studio(caplog)


async def test_an_unexpected_error_costs_only_its_drawing(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    caplog: pytest.LogCaptureFixture,
) -> None:
    with patch.object(svg_pictures, "cleaned_svg", side_effect=RuntimeError("private")):
        rendered = await preview(hass, drawing(svg()))

    assert color(picture(rendered.picture.png), 3, 3) == BOX_GRAY
    [warning] = rendered.compiled.warnings
    assert "private" not in f"{warning} {caplog.text}"


async def test_the_code_view_has_a_png_and_no_svg(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    sized = {**drawing(svg()), "id": "sized", "expressions": {"xsize": "{{ 60 }}"}}
    turned = {**drawing(svg(), rotation=90, x=100), "id": "turned"}
    failed = {**drawing(BROKEN), "id": "failed"}

    rendered = await preview(
        hass, drawing(svg()), sized, turned, failed, with_margin=True
    )

    code = rendered.compiled.yaml
    assert "svg" not in code
    images = [one for one in yaml.safe_load(code) if one["type"] == "dlimg"]
    sizes = []
    for one in images:
        assert one["url"].startswith(PNG)
        sizes.append(picture(b64decode(one["url"].removeprefix(PNG))).size)
    # The second one has its own size, because a template decides that of its frame.
    assert sizes == [(80, 40), (4, 2), (80, 40)]
    assert len(rendered.compiled.warnings) == 1


async def test_a_drawing_of_a_file_is_cleaned_before_it_is_drawn(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    aioclient_mock: AiohttpClientMocker,
    tmp_path: Path,
) -> None:
    Image.new("RGB", (4, 2), "red").save(tmp_path / "secret.png")
    links = (tmp_path / "secret.png", "https://example.org/a.png")
    content = "".join(f'<image href="{link}" width="4" height="2"/>' for link in links)
    address = svg(f'{content}<rect width="1" height="1"/>')

    with patch.object(
        SvgDrawings, "async_png", autospec=True, side_effect=SvgDrawings.async_png
    ) as ask:
        image = await drawn(hass, drawing(address))

    assert color(image, 70, 30) == WHITE
    assert color(image, 5, 5) == (0, 0, 0)
    assert "image" not in ask.await_args.args[1]
    assert aioclient_mock.call_count == 0


def test_drawings_count_in_the_limit_of_the_dashboard() -> None:
    first = drawing(SVG.ljust(LIMIT - 100, "A"))
    second = {**drawing(SVG.ljust(101, "A")), "id": "second", "name": "Second"}

    dashboard(first)
    with pytest.raises(DashboardValidationError, match="100 are left"):
        dashboard(first, second)


async def test_a_file_keeps_the_drawing(
    hass: HomeAssistant, studio: OpenDisplayStudioData, call: Call
) -> None:
    value = dashboard(drawing(svg()))
    before = await async_render_dashboard(hass, value, for_device=False)

    file = (await call("export_dashboard", dashboard=value))["result"]["file"]
    imported = await call(
        "prepare_import", file=file, mode="advanced", display=value["display"]
    )

    assert imported["result"]["report"]["webAddresses"] == []
    copy = {**value, "items": imported["result"]["content"]["items"]}
    after = await async_render_dashboard(hass, copy, for_device=False)
    assert after.picture.png == before.picture.png


async def test_only_a_check_without_access_draws_nothing(
    hass: HomeAssistant, starts: list[tuple[int, int]]
) -> None:
    checked = await preview(
        hass, drawing(svg()), with_margin=True, access=Access.NOTHING
    )
    assert starts == []
    assert len(checked.compiled.unchecked.pictures) == 1

    review = await preview(hass, drawing(svg()), access=Access.WITHOUT_WEB)
    assert starts == [(80, 40)]
    assert review.compiled.unchecked.pictures == ()


async def test_the_part_and_the_sliders_work(
    hass: HomeAssistant, studio: OpenDisplayStudioData, call: Call
) -> None:
    item = drawing(svg(), xsize=40, resize_method="cover", focus_x=100)
    dark = {**item, "id": "dark"}
    dark["primitive"] = {**item["primitive"], "x": 100, "brightness": -100}

    image = await drawn(hass, item, dark)
    large = svg(attributes='viewBox="0 0 4 2" width="400" height="200"')
    small = (await call("image_preview", url=large))["result"]

    assert color(image, 0, 5) == color(image, 39, 5) == BLUE
    assert color(image, 100, 5) == (0, 0, 0)
    assert (small["width"], small["height"]) == (400, 200)
    shown = picture(b64decode(small["picture"].partition(",")[2]))
    assert color(shown, 50, 50) == pytest.approx(RED, abs=12)


async def test_the_dialog_is_told_why_there_is_no_drawing(
    studio: OpenDisplayStudioData, call: Call
) -> None:
    answer = await call("image_preview", url=BROKEN)

    assert answer["error"] == {
        "code": "image_failed",
        "message": "this drawing cannot be used: broken",
    }
