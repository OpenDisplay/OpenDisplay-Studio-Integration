"""Every picture of a dashboard has the colors that its display can show."""

from __future__ import annotations

import asyncio
from base64 import b64encode
from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from opendisplay import ColorScheme, DitherMode, prepare_image
from opendisplay.models.capabilities import DeviceCapabilities
from PIL import Image

from custom_components.opendisplay_studio import rendering
from custom_components.opendisplay_studio.cache import RenderCache
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import (
    async_render_dashboard,
    picture_traits,
)
from custom_components.opendisplay_studio.display_change import change_display
from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    WidgetRegistry,
)
from tests.test_change_display import HERE
from tests.test_display_margins import (
    ROTATIONS,
    hide,
    turned_display,
)
from tests.test_items import text
from tests.test_output_matches_preview import (
    received_by_the_display,
    same_picture,
    shown_in_the_editor,
)
from tests.test_preview_sending import as_picture, shown_picture
from tests.test_send_dashboard import (
    LANDSCAPE,
    Uploads,
    add_display,
    design,
    media_picture,
    send,
)
from tests.test_widgets import FRAME, HELLO_MANIFEST, package, widget_item

from .test_native_colors import BLACK, BLUE, GREEN, INKS, RED, WHITE, YELLOW, colors_in

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    from .test_native_colors import Color

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

CHART = (60, 60, 159, 159)
PHOTO = (200, 60, 299, 159)
SIX_COLORS = (BLACK, WHITE, YELLOW, RED, BLUE, GREEN)
# What `add_display` sets up.
BWR = {BLACK, WHITE, RED}


def photo_url(color: Color = (150, 150, 150)) -> str:
    content = BytesIO()
    # One gray, so that black and white in the result can only be dots.
    Image.new("RGB", (10, 10), color).save(content, format="PNG")
    return f"data:image/png;base64,{b64encode(content.getvalue()).decode()}"


def photo(x: int, y: int) -> dict[str, Any]:
    place = {"x": x, "y": y, "xsize": 100, "ysize": 100}
    primitive = {"type": "dlimg", "url": photo_url(), **place}
    return {"id": f"photo{x}", "kind": "primitive", "primitive": primitive}


def chart() -> dict[str, Any]:
    """Return an orange area, which these displays can only show as dots."""
    left, top, right, bottom = CHART
    ends = {"x_start": left, "y_start": top, "x_end": right, "y_end": bottom}
    primitive = {"type": "rectangle", **ends, "fill": "#ff8000", "width": 0}
    return {"id": "chart", "kind": "primitive", "primitive": primitive}


def colorful(**display: Any) -> dict[str, Any]:
    """Return a dashboard whose texts have soft edges, with one photo hanging out."""
    value = design(**display)
    words = text(x=100, y=200, value="Dinner at seven", size=30)
    value["items"] += [chart(), photo(200, 60), photo(-40, 300), words]
    return value


@pytest.fixture
def uploads(hass: HomeAssistant, action: None) -> Uploads:
    return Uploads(hass)


@pytest.mark.parametrize("rotation", ROTATIONS)
@pytest.mark.parametrize("option", [{}, {"nativeColors": False}])
async def test_both_settings_give_the_display_what_the_editor_shows(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    uploads: Uploads,
    call: Call,
    option: dict[str, bool],
    rotation: int,
) -> None:
    hall = add_display(hass, "Hall")
    await hide(studio, hall)
    display = turned_display(rotation, deviceId=hall, **option)
    value = colorful(**display)
    dashboard = await studio.dashboards.async_create(value)

    # Two drawings at a time.
    _, png = await asyncio.gather(
        send(hass, dashboard["id"]), media_picture(hass, dashboard["id"])
    )

    sent = as_picture(uploads.pictures[hall])
    assert colors_in(sent) == BWR
    assert same_picture(sent, as_picture(png))
    seen = sent.rotate(rotation, expand=True)
    [upload] = uploads.calls
    assert upload.data["dither_mode"] == "none"
    # Beside what the frame leaves free, only the editor shows what hangs out there.
    fit = picture_traits(hass, dashboard, hall).fit
    assert fit is not None
    window = fit.window
    free = (window.x, window.y, window.right, window.bottom)
    editor = await shown_in_the_editor(hass, dashboard)
    assert same_picture(editor.crop(free), seen.crop(free))
    as_designed = await studio.dashboards.async_create(
        {**value, "display": {**value["display"], "mediaAsDesigned": True}}
    )
    designed = as_picture(await media_picture(hass, as_designed["id"]))
    assert same_picture(designed, seen)
    result = (await call("preview_sending", dashboard=dashboard))["result"]
    assert same_picture(shown_picture(studio, result), seen)


@pytest.mark.parametrize(
    ("palette", "chart_colors"), [("bwr", {BLACK, WHITE}), ("spectra6", {RED, YELLOW})]
)
async def test_a_photo_has_dots_and_a_chart_beside_it_has_its_own(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    palette: str,
    chart_colors: set[Color],
) -> None:
    # Without a display it is the palette that the dashboard is designed for.
    dashboard = await studio.dashboards.async_create(colorful(palette=palette))

    picture = await received_by_the_display(hass, dashboard)

    assert colors_in(picture) <= INKS[palette]
    assert colors_in(picture.crop(CHART)) == chart_colors
    assert {BLACK, WHITE} <= colors_in(picture.crop(PHOTO))


@pytest.mark.parametrize(
    ("palette", "red"), [("bw", BLACK), ("bwr", RED), ("grayscale4", (85, 85, 85))]
)
async def test_without_the_option_everything_is_dithered(
    hass: HomeAssistant, studio: OpenDisplayStudioData, palette: str, red: Color
) -> None:
    def box(x: int, fill: str) -> dict[str, Any]:
        ends = {"x_start": x, "y_start": 60, "x_end": x + 99, "y_end": 159}
        primitive = {"type": "rectangle", **ends, "fill": fill, "width": 0}
        return {"id": f"box{x}", "kind": "primitive", "primitive": primitive}

    words = text(x=60, y=200, value="Dinner", size=60, color="#ff8000")
    value = design(palette=palette, nativeColors=False)
    value["items"] += [chart(), box(400, "black"), box(550, "red"), words]
    pictures = []
    for method in ("burkes", "none"):
        value["display"]["ditherMode"] = method
        dashboard = await studio.dashboards.async_create(value)
        pictures.append(await received_by_the_display(hass, dashboard))
    dots, nearest = pictures

    assert colors_in(dots) <= INKS[palette]
    assert colors_in(dots.crop((400, 60, 499, 159))) == {BLACK}
    assert len(colors_in(dots.crop(CHART))) > 1
    letters = (60, 200, 300, 260)
    assert not same_picture(dots.crop(letters), nearest.crop(letters))
    assert len(colors_in(nearest.crop(CHART))) == 1
    # Without any color on the display, red is as dark as it looks and never white.
    assert colors_in(nearest.crop((550, 60, 649, 159))) == {red}


async def test_a_dashboard_from_before_the_option_stays_as_it_is(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    before = await studio.dashboards.async_create(colorful())
    chosen = await studio.dashboards.async_create(colorful(nativeColors=True))
    assert "nativeColors" not in before["display"]
    assert chosen["display"]["nativeColors"] is True
    pictures = [
        (await async_render_dashboard(hass, one, for_device=True)).picture.png
        for one in (before, chosen)
    ]
    assert pictures[0] == pictures[1]


async def test_two_displays_get_the_colors_of_each(
    hass: HomeAssistant, studio: OpenDisplayStudioData, uploads: Uploads
) -> None:
    hall, door = add_display(hass, "Hall"), add_display(hass, "Door")
    entry = hass.config_entries.async_entry_for_domain_unique_id("opendisplay", "Door")
    assert entry is not None
    entry.runtime_data.device_config.displays[0].color_scheme_enum = ColorScheme.MONO
    dashboard = await studio.dashboards.async_create(colorful(palette="spectra6"))

    await send(hass, dashboard["id"], hall, door)

    assert colors_in(as_picture(uploads.pictures[hall])) == BWR
    assert colors_in(as_picture(uploads.pictures[door])) == {BLACK, WHITE}


SHOWS_A_PHOTO = """
def render(context):
    place = {{"x": context.box.x, "y": context.box.y, "xsize": 100, "ysize": 100}}
    return [{{"type": "dlimg", "url": "{url}", **place}}]


RENDERER = render
"""


async def test_the_photo_of_an_inklet_has_dots_too(
    hass: HomeAssistant, studio: OpenDisplayStudioData, tmp_path: Path
) -> None:
    manifest = HELLO_MANIFEST.format(widget_id="frame")
    package(tmp_path, "frame", manifest, SHOWS_A_PHOTO.format(url=photo_url()))
    studio.widgets = WidgetRegistry.from_directories(BUILTIN_WIDGET_DIRECTORY, tmp_path)
    value = {**design(palette="bw"), "items": [widget_item("frame")]}
    dashboard = validate_dashboard(value, studio.widgets)

    rendered = await async_render_dashboard(hass, dashboard, for_device=True)

    x, y = FRAME["x"], FRAME["y"]
    inside = as_picture(rendered.picture.png).crop((x, y, x + 100, y + 100))
    assert colors_in(inside) == {BLACK, WHITE}
    # Neither the solid background nor a message in place of the photo.
    assert all(count > 1000 for count, _ in inside.getcolors() or [])


@pytest.mark.parametrize("mode", [DitherMode.NONE, DitherMode.BURKES])
@pytest.mark.parametrize(
    ("palette", "scheme"),
    [("bwr", ColorScheme.BWR), ("spectra6", ColorScheme.BWGBRY)],
)
async def test_opendisplay_changes_no_pixel(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    palette: str,
    scheme: ColorScheme,
    mode: DitherMode,
) -> None:
    dashboard = await studio.dashboards.async_create(colorful(palette=palette))
    picture = await received_by_the_display(hass, dashboard)

    capabilities = DeviceCapabilities(*LANDSCAPE, scheme)
    options = {"capabilities": capabilities, "dither_mode": mode, "compress": False}
    prepared = prepare_image(picture, **options)[2]

    # The library counts yellow before red, and Studio the other way round.
    colors = (BLACK, WHITE, RED) if palette == "bwr" else SIX_COLORS
    expected = [colors.index(color) for color in picture.get_flattened_data()]
    assert list(prepared.get_flattened_data()) == expected


async def test_a_free_color_survives_the_option(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    value = design(palette="bwr", background="#203060", nativeColors=False)
    value["items"] += [text(x=60, y=200, value="Dinner", size=60, color="#c01060")]
    free = await studio.dashboards.async_create(value)
    value["display"]["nativeColors"] = True
    native = await studio.dashboards.async_create(value)

    assert native["items"] == free["items"]
    assert native["display"] == {**free["display"], "nativeColors": True}
    assert free["display"]["background"] == "#203060"
    dots = await received_by_the_display(hass, free)
    solid = await received_by_the_display(hass, native)
    corner = (700, 400, 799, 479)
    assert len(colors_in(dots.crop(corner))) > 1
    assert colors_in(solid.crop(corner)) == {BLACK}
    assert colors_in(solid.crop((60, 200, 300, 260))) == {BLACK, RED}


@pytest.mark.parametrize("option", [{}, {"nativeColors": False}])
async def test_there_and_back_is_the_same_dashboard(
    hass: HomeAssistant, studio: OpenDisplayStudioData, option: dict[str, Any]
) -> None:
    value = design(palette="spectra6", background="yellow", **option)
    markup = "[gray]Warm[/gray] [#12AB34]Hot[/#12AB34]"
    value["items"] += [
        text(x=60, y=200, value="Dinner", size=60, color="blue"),
        text("tones", x=60, y=300, value=markup, size=40, parse_colors=True),
    ]
    first = await studio.dashboards.async_create(value)

    before = first
    tones = ["#7f7f7f", "#12ab34"]
    for palette, asked in (("bw", ["blue", *tones, "yellow"]), ("spectra6", tones)):
        display = {**before["display"], "palette": palette}
        change = change_display(before, display, {}, HERE)
        # With the option off everything is made of dots, so nobody is asked.
        lacking = [row["source"] for row in change["colorsToMap"]]
        assert lacking == ([] if option else asked)
        before = await studio.dashboards.async_create(
            {**before, "display": display, **change["content"]}
        )

    assert before["items"] == first["items"]
    assert before["display"] == first["display"]
    pictures = [await received_by_the_display(hass, one) for one in (first, before)]
    assert same_picture(*pictures)


async def test_the_editor_can_compare_with_the_picture_before_its_colors_change(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dashboard = await studio.dashboards.async_create(colorful(palette="spectra6"))
    studio.cache = RenderCache(ttl_seconds=60, max_items=9)

    async def preview(**fields: Any) -> tuple[Any, Any]:
        result = (await call("compose_preview", dashboard=dashboard, **fields))[
            "result"
        ]
        original = result.get("originalUrl")
        return shown_picture(studio, result), original and shown_picture(
            studio, {"imageUrl": original}
        )

    usual, nothing = await preview()
    sent, original = await preview(original_colors=True)
    refused = await call("preview_sending", dashboard=dashboard, original_colors=True)
    # A failure of the colors costs no picture, and then there is nothing to compare.
    monkeypatch.setattr(rendering, "in_native_colors", None)
    failed, nothing_either = await preview(original_colors=True)

    assert nothing is None
    assert nothing_either is None
    assert same_picture(sent, usual)
    assert (255, 128, 0) not in colors_in(sent)
    assert same_picture(original, failed)
    assert (255, 128, 0) in colors_in(original)
    assert refused["error"]["code"] == "invalid_format"
