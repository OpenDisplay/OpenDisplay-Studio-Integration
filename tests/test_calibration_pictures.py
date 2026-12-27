"""The test pictures of a display, without the library that makes native colors."""

from __future__ import annotations

from itertools import combinations
from typing import TYPE_CHECKING, Any, Final

import pytest
from PIL import ImageFont

from custom_components.opendisplay_studio.calibration_pictures import (
    KINDS,
    colors_picture,
    shades_picture,
    text_picture,
)
from custom_components.opendisplay_studio.fonts import (
    DEFAULT_FONT,
    RENDERER_FOLDER,
    STUDIO_FOLDER,
)
from custom_components.opendisplay_studio.odl import Box

from .test_send_dashboard import SMALL, Uploads, add_display, save, send

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

SHOW: Final = "calibration_picture"


@pytest.fixture
def uploads(hass: HomeAssistant, action: None) -> Uploads:
    return Uploads(hass)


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
    ):
        texts = [element for element in elements if element["type"] == "text"]
        boxes = [ink(text) for text in texts]
        for box in boxes:
            assert min(box.x, box.y) >= 0
            assert (box.right <= size[0], box.bottom <= size[1]) == (True, True)
        for one, other in combinations(boxes, 2):
            is_beside = one.right <= other.x or other.right <= one.x
            assert is_beside or one.bottom <= other.y or other.bottom <= one.y


@pytest.mark.usefixtures("unpaced")
async def test_it_is_only_sent_when_asked_and_changes_nothing_of_studio(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    uploads: Uploads,
    hass_storage: dict[str, Any],
) -> None:
    hall = add_display(hass, "Hall")
    dashboard = await save(studio, deviceId=hall)
    await send(hass, dashboard["id"])
    stored = repr(hass_storage)

    for kind in KINDS:
        assert (await call(SHOW, device_id=hall, picture=kind))["success"]
    assert uploads.displays == [hall]
    assert (await call(SHOW, device_id=hall, picture="text", send=True))["success"]

    assert uploads.displays == [hall] * 2
    assert repr(hass_storage) == stored
    # The display shows something else now, so the unchanged dashboard goes out again.
    await send(hass, dashboard["id"])
    assert uploads.displays == [hall] * 3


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
