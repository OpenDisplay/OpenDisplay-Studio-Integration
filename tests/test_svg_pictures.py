"""An Image whose address is an SVG drawing is drawn as sharp as its frame allows."""

from __future__ import annotations

import asyncio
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
from custom_components.opendisplay_studio.images import ImageSourceError
from custom_components.opendisplay_studio.outside_access import Access
from custom_components.opendisplay_studio.svg_drawings import SvgDrawings
from custom_components.opendisplay_studio.svg_pictures import _size_in_frame
from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    DEFAULT_REGISTRY,
    WidgetRegistry,
)

from .test_images import WEB, image_element, logged_by_studio, primitive_item
from .test_inklet_text_lines import EXAMPLE, SOURCE, registry_with, validated
from .test_items import dashboard as dashboard_with
from .test_items import text
from .test_send_dashboard import Uploads, add_display, media_picture, send
from .test_upright_photos import taken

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


async def test_preview_media_source_and_send_show_the_same_drawing(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    action: None,
) -> None:
    uploads = Uploads(hass)
    hall = add_display(hass, "Hall", (296, 128))
    value = dashboard(drawing(svg(), x=8, y=8), width=128, height=296, rotation=90)
    saved = await studio.dashboards.async_create({**value, "status": "ready"})

    shown = await async_render_dashboard(hass, saved, for_device=False)
    upright = picture(shown.picture.png)
    assert color(upright, 47, 27) == RED
    assert color(upright, 48, 27) == BLUE
    assert color(upright, 47, 28) == GREEN
    assert color(upright, 48, 28) == WHITE

    await send(hass, saved["id"], hall)
    turned = upright.rotate(-90, expand=True)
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
        ((3, 1), {"xsize": 200, "ysize": 67}, (200, 67)),
        ((1, 1000), {"xsize": 400, "ysize": 400}, (1, 400)),
        # More than a small computer can draw in its time, also not by rounding up.
        ((1, 1), {"xsize": 4096, "ysize": 4096}, (2000, 2000)),
        ((2, 1), {"xsize": 4096, "ysize": 4096}, (2828, 1414)),
        ((1000, 1), {"xsize": 4096, "ysize": 4096}, (4096, 5)),
        # Turned, Pillow makes 44 x 44 of it, so it is cut, and enlarged only for more.
        ((40, 20), {"xsize": 43, "ysize": 43, "rotate": 45}, (40, 20)),
        ((40, 20), {"xsize": 45, "ysize": 45, "rotate": 45}, (43, 22)),
    ],
)
def test_a_drawing_gets_as_many_pixels_as_its_frame_and_no_more(
    size: tuple[int, int], frame: dict[str, Any], asked: tuple[int, int]
) -> None:
    method = "crop" if "rotate" in frame else "contain"

    assert _size_in_frame(size, {**frame, "resize_method": method}) == asked


def test_a_drawing_much_too_long_to_cover_its_frame_is_refused() -> None:
    """The renderer would enlarge all of it first, which takes hundreds of MB."""
    square = {"xsize": 400, "ysize": 400, "resize_method": "cover"}

    with pytest.raises(ImageSourceError, match="too long to cover"):
        _size_in_frame((1000, 1), square)

    assert _size_in_frame((1000, 1), {**square, "rotate": 45}) == (566, 1)
    large = {**square, "xsize": 2560, "ysize": 1440}
    assert _size_in_frame((3, 1), large) == (3464, 1154)


async def shown_message(
    hass: HomeAssistant, studio: OpenDisplayStudioData, root: Path, url: str
) -> RenderedDashboard:
    """Show two Inklets with a picture as their message, and one needs it."""
    element = image_element(url) | {"xsize": 80, "ysize": 40}
    anchor = "'no' if context.box.x else 'lt'"
    example = f"{{'type': 'text', 'value': 'No', 'anchor': {anchor}}}"
    drawn = f"{example} if context.data['readings'] else {element!r}"
    code = f"{{**({drawn}), 'x': context.box.x, 'y': context.box.y}}"
    registry_with(root, code, SOURCE)
    (root / "note" / "states.yml").write_text(EXAMPLE, encoding="utf-8")
    studio.widgets = WidgetRegistry.from_directories(BUILTIN_WIDGET_DIRECTORY, root)
    value = validated(studio.widgets)
    other = {**value["items"][0], "id": "other"}
    other["frame"] = {"x": 400, "y": 240, "width": 200, "height": 120}
    value["items"].append(other)
    result = await async_render_dashboard(hass, value, for_device=False, examples=True)
    # Only the example of the other cannot be drawn, so its own message took its place.
    assert list(result.compiled.example_messages) == ["note"]
    assert result.compiled.warnings == []
    return result


async def test_a_message_behind_an_example_has_no_svg(
    hass: HomeAssistant, studio: OpenDisplayStudioData, tmp_path: Path
) -> None:
    result = await shown_message(hass, studio, tmp_path, svg())

    colors = picture(result.picture.png).getcolors(1000) or []
    assert {RED, BLUE, GREEN} <= {found for _, found in colors}


async def test_the_pictures_of_a_message_are_loaded_like_all_others(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    studio: OpenDisplayStudioData,
    tmp_path: Path,
) -> None:
    upright = Image.new("RGB", (80, 40), "blue")
    upright.paste("red", (0, 0, 40, 40))
    aioclient_mock.get(WEB, content=taken(upright, 6, "PNG"))

    result = await shown_message(hass, studio, tmp_path, WEB)

    # Both have the same picture, so nobody waits twice for it.
    assert aioclient_mock.call_count == 1
    image = picture(result.picture.png)
    assert color(image, 410, 260) == RED
    assert color(image, 470, 260) == BLUE


async def test_drawings_are_made_one_after_the_other(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    """A preview that is cancelled must not leave many of them to be drawn."""
    began: list[str] = []

    async def never(_self: SvgDrawings, text_of_it: str, _size: Any) -> bytes:
        began.append(text_of_it)
        await asyncio.Event().wait()
        raise AssertionError

    items = [image_element(svg(f'<path d="M0 0h{side}v1z"/>')) for side in (1, 2, 3)]
    with patch.object(SvgDrawings, "async_png", never), pytest.raises(TimeoutError):
        async with asyncio.timeout(0.3):
            await svg_pictures.async_without_drawings(hass, items, "en", [])

    assert len(began) == 1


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


def test_the_address_of_a_drawing_may_be_long() -> None:
    dashboard(drawing(SVG.ljust(LIMIT, "A")))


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
