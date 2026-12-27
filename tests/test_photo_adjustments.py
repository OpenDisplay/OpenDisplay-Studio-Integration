"""The user makes a photo brighter, richer in contrast or more colorful."""

from __future__ import annotations

from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from PIL import Image, ImageEnhance

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.images import async_load_images
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_images import WEB, image_element, primitive_item
from .test_items import dashboard as dashboard_with
from .test_media_rotation import media_picture
from .test_rotation import use_services
from .test_upright_photos import drawn, encoded, taken, upright_picture

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant
    from pytest_homeassistant_custom_component.test_util.aiohttp import (
        AiohttpClientMocker,
    )

UNCHANGED = {"brightness": 0, "contrast": 0, "color_strength": 0}


@pytest.mark.parametrize(
    ("method", "frame", "photo_box"),
    [
        ("stretch", (50, 60), (0, 0, 50, 60)),
        # Bars of 6 pixels on the left and the right are no part of the photo.
        ("contain", (60, 64), (6, 0, 54, 64)),
        ("cover", (45, 60), (0, 0, 45, 60)),
    ],
)
async def test_a_photo_is_adjusted_as_it_is_drawn_in_its_frame(
    hass: HomeAssistant,
    method: str,
    frame: tuple[int, int],
    photo_box: tuple[int, int, int, int],
) -> None:
    """The photo is stored on its side and turned back, so its turn counts too."""
    content = taken(upright_picture(), 6)
    look = {
        "resize_method": method,
        "rotate": 90,
        "x": 0,
        "y": 0,
        "xsize": frame[0],
        "ysize": frame[1],
    }

    picture, _ = await drawn(
        hass, content, **look, brightness=-20, contrast=30, color_strength=60
    )

    expected, _ = await drawn(hass, content, **look)
    photo = expected.convert("RGB").crop(photo_box)
    photo = ImageEnhance.Brightness(photo).enhance(0.8)
    photo = ImageEnhance.Contrast(photo).enhance(1.3)
    photo = ImageEnhance.Color(photo).enhance(1.6)
    assert photo.tobytes() != expected.convert("RGB").crop(photo_box).tobytes()
    expected.paste(photo, photo_box)
    assert picture.tobytes() == expected.tobytes()


@pytest.mark.parametrize("method", ["stretch", "cover"])
async def test_a_photo_in_the_middle_of_every_slider_goes_to_the_renderer_as_before(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, method: str
) -> None:
    content = encoded(upright_picture())
    aioclient_mock.get(WEB, content=content)
    element = {**image_element(WEB), "resize_method": method}

    [loaded] = await async_load_images(hass, [{**element, **UNCHANGED}], [])

    assert loaded == {**element, "url": content}


async def test_what_is_transparent_stays_so_and_does_not_count(
    hass: HomeAssistant,
) -> None:
    logo = Image.new("RGBA", (50, 40), (0, 0, 0, 0))
    logo.paste((200, 100, 0, 255), (0, 0, 20, 40))
    logo.paste((0, 0, 0, 51), (20, 0, 40, 40))
    orange = 0.299 * 200 + 0.587 * 100

    gray, _ = await drawn(hass, encoded(logo), color_strength=-100)
    even, _ = await drawn(hass, encoded(logo), contrast=-100)

    # Black that shows a fifth counts a fifth of the orange, an invisible one nothing.
    for picture, wanted in ((gray, orange), (even, orange / 1.2)):
        red, green, blue = picture.convert("RGB").getpixel((25, 35))
        assert red == green == blue == pytest.approx(wanted, abs=1)
        assert picture.convert("RGB").getpixel((65, 35)) == (255, 255, 255)
    logo.putalpha(0)
    _, loaded = await drawn(hass, encoded(logo), contrast=-100)
    assert loaded["url"].getchannel("A").getextrema() == (0, 0)


@pytest.mark.parametrize("method", ["stretch", "contain"])
async def test_a_color_that_stands_for_transparent_leaves_no_fringe(
    hass: HomeAssistant, method: str
) -> None:
    logo = Image.new("RGB", (100, 80), "red")
    logo.paste("black", (0, 0, 51, 80))
    content = encoded(logo, transparency=(255, 0, 0))

    picture, _ = await drawn(hass, content, resize_method=method, brightness=1)

    red, green, blue = picture.convert("RGB").split()
    assert red.tobytes() == green.tobytes() == blue.tobytes()


async def test_adjustments_are_stored_only_if_set_and_are_the_same_on_the_display(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(WEB, content=encoded(Image.new("RGB", (50, 40), "gray")))
    use_services(hass)
    element = {**image_element(WEB), "x": 0, "y": 0}
    item = primitive_item({**element, **UNCHANGED, "brightness": 50})
    stored = {**dashboard_with([item]), "id": "hall", "status": "ready"}

    dashboard = validate_dashboard(stored, DEFAULT_REGISTRY)
    preview = await async_render_dashboard(
        hass, dashboard, for_device=False, with_margin=False
    )

    primitive = dashboard["items"][0]["primitive"]
    assert primitive.keys() & UNCHANGED.keys() == {"brightness"}
    for content in (preview.picture.png, await media_picture(hass, dashboard)):
        with Image.open(BytesIO(content)) as picture:
            assert picture.convert("RGB").getpixel((10, 10)) == (192, 192, 192)


@pytest.mark.parametrize(
    ("changes", "expressions", "field"),
    [
        ({"contrast": 101}, {}, "primitive.contrast"),
        ({}, {"contrast": "{{ 5 }}"}, "expressions.contrast"),
    ],
)
def test_an_adjustment_is_a_number_within_its_limits_and_no_template(
    changes: dict[str, Any], expressions: dict[str, str], field: str
) -> None:
    item = primitive_item({**image_element(WEB), **changes})

    with pytest.raises(DashboardValidationError, match=field):
        validate_dashboard(
            dashboard_with([{**item, "expressions": expressions}]), DEFAULT_REGISTRY
        )
