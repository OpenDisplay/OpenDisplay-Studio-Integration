"""The user chooses which part of a photo stays when it is cut to fill its frame."""

from __future__ import annotations

from base64 import b64decode
from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.exceptions import HomeAssistantError
from PIL import Image

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.images import async_load_images
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_images import WEB, image_element, primitive_item
from .test_items import dashboard as dashboard_with
from .test_measure import render
from .test_rotation import use_services
from .test_upright_photos import drawn, encoded, taken, upright_picture

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant, User
    from pytest_homeassistant_custom_component.test_util.aiohttp import (
        AiohttpClientMocker,
    )

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

FRAMES = [(100, 100), (60, 100), (150, 90)]


def striped() -> bytes:
    """Return a photo: red on the left, blue right, lime at the top, black below."""
    picture = Image.new("RGB", (800, 400), "white")
    picture.paste("lime", (0, 0, 800, 20))
    picture.paste("black", (0, 380, 800, 400))
    picture.paste("red", (0, 0, 20, 400))
    picture.paste("blue", (780, 0, 800, 400))
    return encoded(picture)


def edges(picture: Image.Image, frame: tuple[int, int]) -> dict[str, Any]:
    """Return the color of the outermost pixels in the middle of each side."""
    width, height = frame
    places = {
        "left": (0, height // 2),
        "right": (width - 1, height // 2),
        "top": (width // 2, 0),
        "bottom": (width // 2, height - 1),
    }
    colors = picture.convert("RGB")
    return {side: colors.getpixel(place) for side, place in places.items()}


@pytest.mark.parametrize("frame", FRAMES)
@pytest.mark.parametrize("method", ["cover", "crop"])
async def test_the_chosen_part_reaches_the_edges_in_each_shape_of_frame(
    hass: HomeAssistant, frame: tuple[int, int], method: str
) -> None:
    changes = {
        "x": 0,
        "y": 0,
        "xsize": frame[0],
        "ysize": frame[1],
        "resize_method": method,
    }

    start, _ = await drawn(hass, striped(), focus_x=0, focus_y=0, **changes)
    end, loaded = await drawn(hass, striped(), focus_x=100, focus_y=100, **changes)

    assert edges(start, frame)["left"] == (255, 0, 0)
    assert edges(start, frame)["top"] == (0, 255, 0)
    assert edges(end, frame)["right"] == (0, 0, 255)
    assert edges(end, frame)["bottom"] == (0, 0, 0)
    # A display whose frame hides some pixels makes the element smaller after loading.
    smaller = (frame[0] - 9, frame[1] - 9)
    shrunk = await render([{**loaded, "xsize": smaller[0], "ysize": smaller[1]}])
    assert edges(shrunk, smaller)["right"] == (0, 0, 255)
    assert edges(shrunk, smaller)["bottom"] == (0, 0, 0)


@pytest.mark.parametrize("method", ["cover", "crop"])
async def test_the_middle_is_drawn_as_without_a_choice(
    hass: HomeAssistant, method: str
) -> None:
    content = encoded(upright_picture((123, 91)))

    chosen, _ = await drawn(hass, content, resize_method=method, focus_x=50, focus_y=50)

    today = await render(
        [{**image_element(""), "url": content, "resize_method": method}]
    )
    assert chosen.tobytes() == today.tobytes()


async def test_the_part_is_chosen_in_the_upright_photo(hass: HomeAssistant) -> None:
    upright = upright_picture()
    changes = {"resize_method": "cover", "rotate": 90, "focus_x": 0, "focus_y": 20}

    picture, _ = await drawn(hass, taken(upright, 6), **changes)

    expected, _ = await drawn(hass, encoded(upright), **changes)
    middle, _ = await drawn(hass, encoded(upright), **{**changes, "focus_y": 50})
    assert expected.tobytes() != middle.tobytes()
    assert picture.tobytes() == expected.tobytes()


async def test_the_part_is_stored_but_neither_in_the_code_nor_for_the_renderer(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(WEB, content=striped())
    use_services(hass)
    element = {**image_element(WEB), "resize_method": "cover"}
    items = [
        primitive_item({**element, "focus_x": 12.5}),
        {
            **primitive_item({**element, "focus_y": None}),
            "id": "driven",
            "expressions": {"focus_x": "{{ 30 }}"},
        },
    ]

    dashboard = validate_dashboard(dashboard_with(items), DEFAULT_REGISTRY)
    rendered = await async_render_dashboard(
        hass, dashboard, for_device=False, with_margin=True
    )

    chosen, driven = (item["primitive"] for item in dashboard["items"])
    assert chosen["focus_x"] == 12.5
    assert "focus_y" not in chosen
    assert "focus_y" not in driven
    assert "resize_method: cover" in rendered.compiled.yaml
    assert "focus" not in rendered.compiled.yaml
    assert len(rendered.compiled.elements) == 2
    assert not any("focus_x" in drawn for drawn in rendered.compiled.elements)


async def test_a_picture_that_is_stretched_ignores_a_choice(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    content = striped()
    aioclient_mock.get(WEB, content=content)
    element = image_element(WEB)

    [loaded] = await async_load_images(hass, [{**element, "focus_x": 0}], [])

    assert loaded == {**element, "url": content}


async def test_the_dialog_gets_the_whole_photo_small_and_upright(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    upright = Image.new("RGB", (900, 1800), "white")
    upright.paste("red", (0, 0, 900, 600))
    aioclient_mock.get(WEB, content=taken(upright, 6, "JPEG"))

    result = (await call("image_preview", url=WEB))["result"]

    assert (result["width"], result["height"]) == (900, 1800)
    kind, _, content = result["picture"].partition(",")
    assert kind == "data:image/jpeg;base64"
    with Image.open(BytesIO(b64decode(content))) as picture:
        assert picture.size == (320, 640)
        assert picture.getpixel((160, 100)) == pytest.approx((255, 0, 0), abs=12)
        assert picture.getpixel((160, 500)) == pytest.approx((255, 255, 255), abs=12)


async def test_a_photo_that_cannot_be_shown_reveals_no_password(
    call: Call, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def fail(*_args: Any) -> None:
        raise HomeAssistantError("Cannot reach rtsp://user:secret@door/live now")

    monkeypatch.setattr("homeassistant.components.camera.async_get_image", fail)

    answer = await call("image_preview", url="camera.door")

    assert answer["error"]["code"] == "image_failed"
    assert answer["error"]["message"] == "Cannot reach … now"


async def test_only_an_administrator_gets_a_photo(
    call: Call, hass_admin_user: User
) -> None:
    hass_admin_user.groups = []

    answer = await call("image_preview", url="camera.door")

    assert answer["error"]["code"] == "unauthorized"
