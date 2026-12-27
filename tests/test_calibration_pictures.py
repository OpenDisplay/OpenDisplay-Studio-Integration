"""The test pictures of a display, without the library that makes native colors."""

from __future__ import annotations

from base64 import b64decode
from io import BytesIO
from itertools import combinations, cycle
from typing import TYPE_CHECKING, Any, Final

import pytest
from homeassistant.core import Context
from PIL import Image, ImageFont

from custom_components.opendisplay_studio import websocket_calibration
from custom_components.opendisplay_studio.calibration_pictures import (
    KINDS,
    async_draw_calibration_picture,
    colors_picture,
    edges_picture,
    shades_picture,
    text_picture,
)
from custom_components.opendisplay_studio.fonts import (
    DEFAULT_FONT,
    RENDERER_FOLDER,
    STUDIO_FOLDER,
)
from custom_components.opendisplay_studio.margins import NO_MARGINS
from custom_components.opendisplay_studio.odl import Box
from custom_components.opendisplay_studio.sending import (
    SendRequest,
    async_send_dashboard,
)

from .test_display_margins import MARGINS, hide, turned_display
from .test_orientation_card import ink_box
from .test_output_matches_preview import same_picture
from .test_preview_sending import as_picture
from .test_send_dashboard import LANDSCAPE, SMALL, Uploads, add_display, save, send

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData
    from custom_components.opendisplay_studio.kept_pictures import KeptPicture

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

SHOW: Final = "calibration_picture"


def shown(answer: dict[str, Any]) -> Image.Image:
    """Return the picture of an answer."""
    return as_picture(b64decode(answer["result"]["picture"].partition(",")[2]))


def ink(text: dict[str, Any]) -> Box:
    """Return where a text leaves ink, as Pillow draws it."""
    name = text.get("font", DEFAULT_FONT)
    folder = RENDERER_FOLDER if name == DEFAULT_FONT else STUDIO_FOLDER
    font = ImageFont.truetype(str(folder / name), text["size"])
    box = font.getbbox(text["value"], anchor=text["anchor"])
    left, top, right, bottom = map(round, box)
    return Box(text["x"] + left, text["y"] + top, right - left, bottom - top)


@pytest.mark.parametrize(
    "size", [(200, 200), SMALL, (128, 296), (480, 800), (1600, 1200)]
)
def test_no_text_covers_another_one_or_leaves_the_display(
    size: tuple[int, int],
) -> None:
    for elements in (
        colors_picture(size, "grayscale16", "de"),
        colors_picture(size, "seven_color", "de"),
        shades_picture(size),
        text_picture(size),
        edges_picture(size, NO_MARGINS),
    ):
        texts = [element for element in elements if element["type"] == "text"]
        boxes = [ink(text) for text in texts]
        for box in boxes:
            assert min(box.x, box.y) >= 0
            assert (box.right <= size[0], box.bottom <= size[1]) == (True, True)
        for one, other in combinations(boxes, 2):
            is_beside = one.right <= other.x or other.right <= one.x
            assert is_beside or one.bottom <= other.y or other.bottom <= one.y


def test_the_names_of_seven_colors_can_be_read_on_a_small_square_display() -> None:
    elements = colors_picture((200, 200), "seven_color", "de")
    assert min(one["size"] for one in elements if one["type"] == "text") >= 9


def test_the_shades_go_all_the_way_from_black_to_white_on_a_narrow_display() -> None:
    for strip in shades_picture((200, 200))[:2]:
        with Image.open(BytesIO(b64decode(strip["url"].partition(",")[2]))) as row:
            assert (row.getpixel((0, 0)), row.getpixel((199, 0))) == (0, 255)


@pytest.mark.parametrize("size", [LANDSCAPE, SMALL])
async def test_a_mark_is_as_far_from_its_edge_as_its_number_says(
    hass: HomeAssistant, call: Call, size: tuple[int, int]
) -> None:
    hall = add_display(hass, "Hall", size)
    answer = await call(SHOW, device_id=hall, picture="edges")
    drawn = shown(answer).convert("1")
    width, height = size

    texts = [one for one in edges_picture(size, NO_MARGINS) if one["type"] == "text"]
    numbers: dict[str, list[int]] = {"top": [], "bottom": [], "left": [], "right": []}
    # Each number is there four times, once for each edge.
    for text, edge in zip(texts, cycle(numbers), strict=False):
        x, y = text["x"], text["y"]
        way = {
            "top": [(x, far) for far in range(height)],
            "bottom": [(x, height - 1 - far) for far in range(height)],
            "left": [(far, y) for far in range(width)],
            "right": [(width - 1 - far, y) for far in range(width)],
        }[edge]
        lines = [far for far, place in enumerate(way) if not drawn.getpixel(place)]
        number = int(text["value"])
        # At 0 is the line around the whole panel.
        assert lines[1 if number else 0] == number
        numbers[edge].append(number)
    for x in range(width):
        assert not drawn.getpixel((x, 0)) + drawn.getpixel((x, height - 1))
    for y in range(height):
        assert not drawn.getpixel((0, y)) + drawn.getpixel((width - 1, y))
    marks = [*range(0, 41, 2)] if size == LANDSCAPE else [*range(0, 25, 4)]
    assert numbers == dict.fromkeys(numbers, marks)


@pytest.mark.usefixtures("unpaced")
async def test_the_edges_beside_the_frame_fill_what_a_turned_display_shows(
    hass: HomeAssistant, studio: OpenDisplayStudioData, call: Call, uploads: Uploads
) -> None:
    hall = add_display(hass, "Hall")
    await hide(studio, hall)
    await save(studio, **turned_display(90, deviceId=hall))
    wanted = {"device_id": hall, "picture": "edges", "beside_frame": True}

    seen = shown(await call(SHOW, **wanted))
    assert (await call(SHOW, **wanted, send=True))["success"]

    sent = as_picture(uploads.pictures[hall])
    assert same_picture(seen, sent)
    left, top, right, bottom = ink_box(sent)
    free = {"left": left, "top": top, "right": 800 - right, "bottom": 480 - bottom}
    assert free == MARGINS
    # The whole panel is there without the option, whatever the frame hides.
    seen = shown(await call(SHOW, **{**wanted, "beside_frame": False}))
    assert ink_box(seen) == (0, 0, *LANDSCAPE)


async def test_a_display_too_small_for_marks_gets_only_the_grid(
    hass: HomeAssistant, studio: OpenDisplayStudioData, call: Call
) -> None:
    hall = add_display(hass, "Hall", (64, 64))
    await hide(studio, hall, (64, 64), top=16, right=16, bottom=16, left=16)

    answer = await call(SHOW, device_id=hall, picture="edges", beside_frame=True)

    assert ink_box(shown(answer)) == (16, 16, 48, 48)


@pytest.mark.usefixtures("unpaced")
async def test_it_is_only_sent_when_asked_and_changes_nothing_of_studio(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    uploads: Uploads,
) -> None:
    hall = add_display(hass, "Hall")

    def kept() -> str:
        """Return what a user has made or set. That there was a send is in the log."""
        settings = studio.display_settings.get(hall)
        return repr((studio.dashboards.list(), studio.schedules.get(hall), settings))

    dashboard = await save(studio, deviceId=hall)
    await send(hass, dashboard["id"])
    before = kept()

    for kind in KINDS:
        assert (await call(SHOW, device_id=hall, picture=kind))["success"]
    assert uploads.displays == [hall]
    assert (await call(SHOW, device_id=hall, picture="text", send=True))["success"]

    assert uploads.displays == [hall] * 2
    assert kept() == before
    latest = studio.send_log.sends(hall)[0]
    assert (latest.cause.kind, latest.is_of_studio) == (SHOW, False)
    # So that it is not taken for the card with the numbers.
    assert (latest.dashboard_id, latest.dashboard_name) == ("", SHOW)
    # The display shows something else now, so the unchanged dashboard goes out again.
    await send(hass, dashboard["id"])
    assert uploads.displays == [hall] * 3


async def test_it_is_told_that_a_newer_picture_took_its_place(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    uploads: Uploads,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    hall = add_display(hass, "Hall")
    dashboard = await save(studio, deviceId=hall)

    async def draw_slowly(*args: Any, **options: Any) -> KeptPicture:
        other = SendRequest("person", force=True, context=Context())
        await async_send_dashboard(hass, dashboard, [hall], other)
        return await async_draw_calibration_picture(*args, **options)

    name = "async_draw_calibration_picture"
    monkeypatch.setattr(websocket_calibration, name, draw_slowly)
    answer = await call(SHOW, device_id=hall, picture="colors", send=True)

    assert answer["result"] == {"isReplaced": True}
    assert uploads.displays == [hall]


async def test_only_an_administrator_gets_it_and_only_for_a_loaded_display(
    hass: HomeAssistant,
    call: Call,
    uploads: Uploads,
    hass_ws_client: Callable[..., Coroutine[Any, Any, Any]],
    hass_read_only_access_token: str,
) -> None:
    asleep = add_display(hass, "Asleep", loaded=False)
    message = {"device_id": asleep, "picture": "colors", "send": True}

    assert (await call(SHOW, **message))["error"]["code"] == "no_device"
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": f"opendisplay_studio/{SHOW}", **message})

    assert (await client.receive_json())["error"]["code"] == "unauthorized"
    assert uploads.calls == []
