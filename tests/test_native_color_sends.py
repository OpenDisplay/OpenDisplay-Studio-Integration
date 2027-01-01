"""Studio tells OpenDisplay to leave a picture alone only if it has done the colors."""

from __future__ import annotations

import sys
from functools import partial
from typing import TYPE_CHECKING, Any, cast
from unittest.mock import AsyncMock, Mock

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import Context
from PIL import Image

from custom_components.opendisplay_studio import sending
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.message_picture import async_draw_message

from .test_color_library import NAME, library
from .test_preview_sending import as_picture
from .test_send_dashboard import (
    LANDSCAPE,
    PORTRAIT,
    Uploads,
    add_display,
    save,
    send,
)
from .test_upload_settings import HACS_FIELDS, offer

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

CHOSEN = {"ditherMode": "atkinson", "refreshMode": "fast"}


@pytest.fixture(autouse=True)
def color_library_of_opendisplay(monkeypatch: pytest.MonkeyPatch) -> Mock:
    """Load a library that makes each picture black, and return what it calls."""
    dither = Mock(side_effect=lambda picture, *_: Image.new("P", picture.size))
    monkeypatch.setitem(sys.modules, NAME, library(dither))
    return dither


@pytest.fixture
def uploads(hass: HomeAssistant, action: None) -> Uploads:
    uploads = Uploads(hass, "delivered")
    offer(hass, HACS_FIELDS)
    return uploads


def modes(uploads: Uploads) -> dict[str, Any]:
    """Return how OpenDisplay was asked to make the colors of each display."""
    return {
        call.data["device_id"]: call.data.get("dither_mode") for call in uploads.calls
    }


def runtime_of(hass: HomeAssistant, name: str) -> Any:
    """Return what OpenDisplay keeps for a display."""
    entry = hass.config_entries.async_entry_for_domain_unique_id("opendisplay", name)
    assert entry is not None
    return entry.runtime_data


def set_scheme(hass: HomeAssistant, name: str, scheme: Any) -> None:
    [panel] = runtime_of(hass, name).device_config.displays
    panel.color_scheme_enum = scheme


async def test_each_display_is_told_what_was_done_for_it(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    uploads: Uploads,
    color_library_of_opendisplay: Mock,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    hall, new = add_display(hass, "Hall"), add_display(hass, "New")
    # A color scheme that came after this version of Studio.
    set_scheme(hass, "New", 250)
    dashboard = await save(studio, **CHOSEN)
    # Black and white stay what they are, so that both displays get the same picture.
    color_library_of_opendisplay.side_effect = lambda picture, *_: Image.frombytes(
        "P", picture.size, picture.convert("L").point(lambda gray: gray > 127).tobytes()
    )

    upload = AsyncMock(side_effect=sending.async_upload)
    monkeypatch.setattr(sending, "async_upload", upload)

    await send(hass, dashboard["id"], hall, new)

    # The step for the colors leaves the touch areas of the picture alone.
    assert all(call.args[2].areas is not None for call in upload.await_args_list)
    assert modes(uploads) == {hall: "none", new: "atkinson"}
    assert {call.data["refresh_mode"] for call in uploads.calls} == {"fast"}
    assert uploads.pictures[hall] == uploads.pictures[new]


@pytest.mark.parametrize("command", ["message", "card"])
@pytest.mark.parametrize("dither_mode", ["none", None])
async def test_a_message_and_the_card_have_the_colors_of_the_display(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    uploads: Uploads,
    color_library_of_opendisplay: Mock,
    command: str,
    dither_mode: str | None,
) -> None:
    hall = add_display(hass, "Hall")
    if dither_mode is None:
        color_library_of_opendisplay.side_effect = ValueError

    if command == "card":
        await call("send_orientation_card", device_id=hall)
    else:
        draw = partial(async_draw_message, hass, hall, "Dinner")
        request = sending.SendRequest("person", force=True, context=Context())
        await sending.async_send_picture(hass, hall, draw, request)

    assert modes(uploads) == {hall: dither_mode}
    # This library makes everything black.
    is_black = as_picture(uploads.pictures[hall]).getbbox() is None
    assert is_black == (dither_mode == "none")


@pytest.mark.parametrize("command", ["message", "card", "test picture"])
@pytest.mark.parametrize("change", ["mode", "scheme", "size"])
async def test_a_display_that_changes_during_the_drawing_is_drawn_for_again(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    uploads: Uploads,
    monkeypatch: pytest.MonkeyPatch,
    command: str,
    change: str,
) -> None:
    hall = add_display(hass, "Hall")
    draw = studio.renderer.async_render
    sizes = []

    async def draw_and_change(**options: Any) -> Any:
        sizes.append((options["width"], options["height"]))
        drawn = await draw(**options)
        if len(sizes) == 1:
            [panel] = runtime_of(hass, "Hall").device_config.displays
            if change == "mode":
                runtime_of(hass, "Hall").drive_mode = "colour16"
            elif change == "scheme":
                panel.color_scheme_enum = 250
            else:
                panel.pixel_width, panel.pixel_height = 400, 300
        return drawn

    monkeypatch.setattr(studio.renderer, "async_render", draw_and_change)
    if command == "card":
        assert (await call("send_orientation_card", device_id=hall))["success"]
    elif command == "test picture":
        wanted = {"device_id": hall, "picture": "colors", "send": True}
        assert (await call("calibration_picture", **wanted))["success"]
    else:
        message = partial(async_draw_message, hass, hall, "Dinner")
        request = sending.SendRequest("person", force=True, context=Context())
        await sending.async_send_picture(hass, hall, message, request)

    is_smaller = change == "size"
    assert sizes == [LANDSCAPE, (400, 300) if is_smaller else LANDSCAPE]
    assert modes(uploads) == {hall: "none" if is_smaller else None}


@pytest.mark.parametrize("trouble", ["old", "fails"])
async def test_without_native_colors_opendisplay_makes_the_dots(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    uploads: Uploads,
    color_library_of_opendisplay: Mock,
    trouble: str,
) -> None:
    hall, door = add_display(hass, "Hall"), add_display(hass, "Door")
    if trouble == "old":
        sys.modules[NAME].__version__ = "6.1.1"  # type: ignore[attr-defined]
    else:
        color_library_of_opendisplay.side_effect = ValueError
    # Not a color of these displays.
    background = {"background": "#ff8000"}
    chosen = await save(studio, nativeColors=False, **background, **CHOSEN)
    plain = await save(studio, "Plain", **background)

    await send(hass, chosen["id"], hall)
    await send(hass, plain["id"], door)

    assert modes(uploads) == {hall: "atkinson", door: None}
    # The option changes nothing then.
    assert uploads.pictures[hall] == uploads.pictures[door]
    picture = as_picture(uploads.pictures[hall])
    assert picture.getpixel((100, 100)) == (255, 128, 0)


@pytest.mark.parametrize(
    "reason", ["no_library", "display_mode", "unknown_colors", None]
)
async def test_a_test_picture_says_why_opendisplay_makes_the_colors(
    hass: HomeAssistant, call: Call, reason: str | None
) -> None:
    hall = add_display(hass, "Hall")
    if reason == "no_library":
        sys.modules[NAME].__version__ = "6.1.1"  # type: ignore[attr-defined]
    if reason == "display_mode":
        runtime_of(hass, "Hall").drive_mode = "colour16"
    if reason == "unknown_colors":
        set_scheme(hass, "Hall", 250)

    answer = await call("calibration_picture", device_id=hall, picture="shades")

    assert answer["result"]["fullColor"] == reason


async def test_a_display_that_is_not_loaded_keeps_its_last_colors(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    async def palette_for(device_id: str) -> str | None:
        dashboard = await save(studio, palette="bwy", deviceId=device_id)
        rendered = await async_render_dashboard(hass, dashboard, for_device=True)
        return rendered.traits.colors and rendered.traits.colors.palette

    hall, new = add_display(hass, "Hall"), add_display(hass, "New")
    set_scheme(hass, "New", 250)
    never_seen = add_display(hass, "Bad", loaded=False)
    assert await palette_for(hall) == "bwr"
    assert await palette_for(new) is None
    assert await palette_for(never_seen) == "bwy"

    for entry in hass.config_entries.async_loaded_entries("opendisplay"):
        cast("Any", entry).mock_state(hass, ConfigEntryState.NOT_LOADED)

    assert await palette_for(hall) == "bwr"
    assert await palette_for(new) is None


async def test_a_small_picture_from_before_opendisplay_was_loaded_is_drawn_again(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dashboard = await save(studio, deviceId=add_display(hass, "Hall"))
    fields = {"dashboard_id": dashboard["id"]}
    with monkeypatch.context() as start:
        start.delitem(sys.modules, NAME)
        before = (await call("dashboard_picture", **fields, draw=True))["result"]
        assert before["isCurrent"]

    assert not (await call("dashboard_picture", **fields))["result"]["isCurrent"]
    after = (await call("dashboard_picture", **fields, draw=True))["result"]
    assert after["isCurrent"]
    assert after["picture"] != before["picture"]


async def test_opendisplay_makes_the_colors_of_a_drive_mode(
    hass: HomeAssistant, studio: OpenDisplayStudioData, uploads: Uploads
) -> None:
    hall, door = add_display(hass, "Hall"), add_display(hass, "Door")
    runtime_of(hass, "Hall").drive_mode = "colour16"
    # What the menu of OpenDisplay sets for the ordinary way.
    runtime_of(hass, "Door").drive_mode = None
    dashboard = await save(studio, **CHOSEN)

    await send(hass, dashboard["id"], hall, door)

    assert modes(uploads) == {hall: "atkinson", door: "none"}


async def test_the_panel_learns_why_a_display_gets_full_color(
    hass: HomeAssistant, studio: OpenDisplayStudioData, call: Call
) -> None:
    for name in ("Hall", "Door", "Attic"):
        add_display(hass, name)
    runtime_of(hass, "Hall").drive_mode = "colour16"
    set_scheme(hass, "Door", 250)

    listed = (await call("list_devices"))["result"]
    sys.modules[NAME].__version__ = "6.1.1"  # type: ignore[attr-defined]
    without = (await call("list_devices"))["result"]

    assert {one["name"]: one["fullColorReason"] for one in listed["devices"]} == {
        "Attic": None,
        "Door": "unknown_colors",
        "Hall": "display_mode",
    }
    assert listed["hasColorLibrary"] is True
    assert without["hasColorLibrary"] is False
    assert without["devices"] == listed["devices"]


@pytest.mark.usefixtures("action", "unpaced")
async def test_another_drive_mode_needs_the_picture_again(
    hass: HomeAssistant, studio: OpenDisplayStudioData, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Without native colors the pixels and the settings stay the same.
    monkeypatch.delitem(sys.modules, NAME)
    uploads = Uploads(hass)
    hall = add_display(hass, "Hall")
    dashboard = await save(studio)
    for mode in (None, None, "colour16", "colour16"):
        runtime_of(hass, "Hall").drive_mode = mode
        await send(hass, dashboard["id"], hall)

    assert uploads.displays == [hall] * 2


@pytest.mark.parametrize(
    ("size", "turned_by", "rotation", "is_resized"),
    [
        (LANDSCAPE, 0, 0, False),
        (LANDSCAPE, 90, 90, False),
        (PORTRAIT, 0, 90, False),
        (LANDSCAPE, 0, 90, True),
        ((400, 240), 0, 0, True),
    ],
)
async def test_what_opendisplay_resizes_keeps_its_full_color(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    uploads: Uploads,
    size: tuple[int, int],
    turned_by: int,
    rotation: int,
    *,
    is_resized: bool,
) -> None:
    hall = add_display(hass, "Hall", size, turned_by=turned_by)
    dashboard = await save(studio, deviceId=hall, rotation=rotation, **CHOSEN)

    await send(hass, dashboard["id"])

    assert modes(uploads) == {hall: "atkinson" if is_resized else "none"}
    editor = await async_render_dashboard(
        hass, dashboard, for_device=False, with_margin=True
    )
    assert (editor.picture.timings["colors"] == 0) is is_resized


async def test_a_library_that_comes_during_the_drawing_is_told_too(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    uploads: Uploads,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    loaded = sys.modules[NAME]
    monkeypatch.delitem(sys.modules, NAME)
    draw = sending.async_render_for_displays

    async def draw_later(*arguments: Any, **options: Any) -> Any:
        monkeypatch.setitem(sys.modules, NAME, loaded)
        return await draw(*arguments, **options)

    monkeypatch.setattr(sending, "async_render_for_displays", draw_later)
    hall = add_display(hass, "Hall")
    dashboard = await save(studio, **CHOSEN)

    await send(hass, dashboard["id"], hall)

    assert modes(uploads) == {hall: "none"}


@pytest.mark.usefixtures("action")
@pytest.mark.parametrize("change", ["mode", "scheme", "rotation"])
async def test_a_display_that_changes_during_another_upload_is_drawn_for_again(
    hass: HomeAssistant, studio: OpenDisplayStudioData, renders: list[str], change: str
) -> None:
    class ChangesTheDoor(Uploads):
        async def _upload(self, call: ServiceCall) -> ServiceResponse:
            door = runtime_of(hass, "Door")
            [panel] = door.device_config.displays
            if change == "mode":
                door.drive_mode = "colour16"
            elif change == "scheme":
                panel.color_scheme_enum = 250
            else:
                panel.rotation_enum = 90
            return await super()._upload(call)

    uploads = ChangesTheDoor(hass, "delivered")
    offer(hass, HACS_FIELDS)
    hall, door = add_display(hass, "Hall"), add_display(hass, "Door")
    dashboard = await save(studio, **CHOSEN)

    await send(hass, dashboard["id"], hall, door)

    assert modes(uploads) == {hall: "none", door: "atkinson"}
    assert len(renders) == 2
