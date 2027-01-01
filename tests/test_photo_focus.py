"""The user chooses which part of a photo stays when it is cut to fill its frame."""

from __future__ import annotations

import asyncio
import json
from base64 import b64decode
from io import BytesIO
from pathlib import Path
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

import pytest
from homeassistant.exceptions import HomeAssistantError
from PIL import Image, ImageChops

from custom_components.opendisplay_studio import images
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.images import (
    async_load_images,
    async_small_picture,
)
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


def numbered(size: tuple[int, int] = (200, 100)) -> Image.Image:
    """Return a picture whose red and green say where a pixel was, in equal steps."""
    gain = 255 // max(size)
    picture = Image.new("RGB", size)
    for x in range(size[0]):
        for y in range(size[1]):
            picture.putpixel((x, y), (x * gain, y * gain, 0))
    return picture


# `frontend-src/src/photo-part.test.ts` keeps these the parts that the dialog shows.
PARTS = json.loads(
    (Path(__file__).parent / "fixtures" / "photo_parts.json").read_text("utf-8")
)


def part_in_frame(photo: Image.Image, wanted: dict[str, Any]) -> Image.Image:
    """Return the part that a case names, as it has to look in its frame."""
    left, top, width, height = wanted["part"].values()
    frame = tuple(wanted["frame"])
    is_scaled = wanted["method"] == "cover" or (width < frame[0] and height < frame[1])
    if is_scaled:
        box = (left, top, left + width, top + height)
        return photo.resize(frame, Image.Resampling.LANCZOS, box=box)
    expected = Image.new("RGB", frame)
    beside = ((frame[0] - width) // 2, (frame[1] - height) // 2)
    expected.paste(photo.crop((left, top, left + width, top + height)), beside)
    return expected


@pytest.mark.parametrize("wanted", PARTS, ids=lambda wanted: wanted["case"])
async def test_the_chosen_part_is_drawn(
    hass: HomeAssistant, wanted: dict[str, Any]
) -> None:
    photo = numbered(tuple(wanted["photo"]))
    width, height = wanted["frame"]
    changes = {
        "focus_x": wanted["focus"][0],
        "focus_y": wanted["focus"][1],
        "resize_method": wanted["method"],
        "rotate": wanted["rotate"],
        "x": 0,
        "y": 0,
        "xsize": width,
        "ysize": height,
    }

    picture, loaded = await drawn(hass, encoded(photo), **changes)

    turned = photo.rotate(-wanted["rotate"], expand=True)
    expected = part_in_frame(turned, wanted)
    difference = ImageChops.difference(
        picture.convert("RGB").crop((0, 0, width, height)), expected
    )
    assert max(most for _, most in difference.getextrema()) <= 1
    # A display whose frame hides some pixels makes the element smaller after loading.
    smaller = (width - 5, height - 5)
    shrunk = await render([{**loaded, "xsize": smaller[0], "ysize": smaller[1]}])
    for place, shown in (
        ((0, 0), (0, 0)),
        ((width // 2, height // 2), (smaller[0] // 2, smaller[1] // 2)),
        ((width - 1, height - 1), (smaller[0] - 1, smaller[1] - 1)),
    ):
        color = shrunk.convert("RGB").getpixel(shown)
        assert color == pytest.approx(expected.getpixel(place), abs=2)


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
    aioclient_mock.get(WEB, content=encoded(numbered()))
    use_services(hass)
    element = {**image_element(WEB), "resize_method": "crop", "x": 0, "y": 0}
    items = [
        primitive_item({**element, "focus_x": 12.5}),
        {
            **primitive_item({**element, "x": 100, "focus_y": None}),
            "id": "driven",
            "expressions": {"focus_x": "{{ 60 }}"},
        },
        {**primitive_item({**element, "y": 50, "contrast": 1}), "id": "adjusted"},
    ]

    dashboard = validate_dashboard(dashboard_with(items), DEFAULT_REGISTRY)
    rendered = await async_render_dashboard(
        hass, dashboard, for_device=False, with_margin=True
    )

    chosen, driven, _ = (item["primitive"] for item in dashboard["items"])
    assert chosen["focus_x"] == 12.5
    assert "focus_y" not in chosen
    assert "focus_y" not in driven
    assert "resize_method: crop" in rendered.compiled.yaml
    assert "focus" not in rendered.compiled.yaml
    assert "contrast" not in rendered.compiled.yaml
    # 150 pixels too many across, and the middle of the 60 too many down.
    picture = await render(rendered.compiled.elements)
    assert picture.getpixel((0, 0))[:2] == (19, 30)
    assert picture.getpixel((100, 0))[:2] == (90, 30)
    assert not any("focus_x" in drawn for drawn in rendered.compiled.elements)


async def test_a_picture_that_is_stretched_ignores_a_choice(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    content = encoded(numbered())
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


async def test_a_color_that_stands_for_transparent_leaves_no_fringe(
    aioclient_mock: AiohttpClientMocker, hass: HomeAssistant, call: Call
) -> None:
    # Red is transparent in one file by its name, in the other one by its alpha.
    named = Image.new("RGB", (1300, 1300), "red")
    named.paste("black", (0, 0, 651, 1300))
    named.info["transparency"] = (255, 0, 0)
    contents = [encoded(named), encoded(named.convert("RGBA"))]
    changes = {"resize_method": "cover", "focus_x": 40}

    pictures = [(await drawn(hass, content, **changes))[0] for content in contents]
    small = []
    for number, content in enumerate(contents):
        address = f"https://example.org/{number}.png"
        aioclient_mock.get(address, content=content)
        small.append((await call("image_preview", url=address))["result"]["picture"])

    assert pictures[0].tobytes() == pictures[1].tobytes()
    assert small[0] == small[1]


@pytest.mark.parametrize(
    "url",
    ["https://user:secret@example.org/" + "a" * 2048, " "],
    ids=["too long", "empty"],
)
async def test_an_address_that_cannot_be_stored_is_refused_without_repeating_it(
    call: Call, caplog: pytest.LogCaptureFixture, url: str
) -> None:
    answer = await call("image_preview", url=url)

    assert answer["error"] == {
        "code": "invalid_address",
        "message": "An address needs 1 to 2048 characters",
    }
    assert "secret" not in caplog.text


async def test_the_dialog_reads_an_address_as_the_dashboard_does(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    aioclient_mock.get(WEB, content=encoded(numbered()))

    assert (await call("image_preview", url=f" {WEB} "))["success"]


NO_CAMERA = "the camera gives no picture"
IN_THE_LOG = "the picture cannot be loaded; the log says why"


@pytest.mark.parametrize(
    ("error", "message"),
    [
        (HomeAssistantError("rtsp://user:Open Sesame@door/live is gone"), NO_CAMERA),
        (HomeAssistantError("refused token=Sesame"), NO_CAMERA),
        (HomeAssistantError("user:Open Sesame@door"), NO_CAMERA),
        (HomeAssistantError("Camera is off"), "Camera is off"),
        (RuntimeError("password Sesame"), IN_THE_LOG),
    ],
)
async def test_a_camera_that_fails_reveals_no_password(
    call: Call,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
    message: str,
) -> None:
    with patch("homeassistant.components.camera.async_get_image", side_effect=error):
        answer = await call("image_preview", url="camera.door")

    assert answer["error"] == {"code": "image_failed", "message": message}
    assert "Sesame" not in caplog.text


async def test_a_photo_that_cannot_be_made_small_is_reported(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    aioclient_mock.get(WEB, content=encoded(numbered()))

    with patch.object(Image.Image, "thumbnail", side_effect=OSError("broken")):
        answer = await call("image_preview", url=WEB)

    assert answer["error"] == {"code": "image_failed", "message": IN_THE_LOG}


async def test_only_one_photo_is_loaded_for_a_dialog_at_a_time(
    hass: HomeAssistant,
) -> None:
    active, most = 0, 0

    async def load(*_args: Any) -> bytes:
        nonlocal active, most
        active += 1
        most = max(most, active)
        await asyncio.sleep(0)
        active -= 1
        return encoded(numbered())

    with patch.object(images, "_async_load", load):
        await asyncio.gather(*(async_small_picture(hass, WEB) for _ in range(3)))

    assert most == 1


@pytest.mark.parametrize(
    ("command", "frame"),
    [("image_preview", {}), ("embed_image", {"width": 50, "height": 40, "left": 400})],
)
async def test_only_an_administrator_gets_a_photo(
    call: Call, hass_admin_user: User, command: str, frame: dict[str, int]
) -> None:
    hass_admin_user.groups = []

    answer = await call(command, url="camera.door", **frame)

    assert answer["error"]["code"] == "unauthorized"
