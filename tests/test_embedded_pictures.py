"""A picture can be kept inside a dashboard, and travels with its file."""

from __future__ import annotations

from base64 import b64decode, b64encode
from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from PIL import Image

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.expressions import evaluate_template
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_images import (
    WEB,
    image_element,
    logged_by_studio,
    photo,
    primitive_item,
)
from .test_items import container
from .test_items import dashboard as dashboard_with
from .test_upright_photos import encoded, taken

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant
    from pytest_homeassistant_custom_component.test_util.aiohttp import (
        AiohttpClientMocker,
    )

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

LIMIT = 400_000
WEBP = "data:image/webp;base64,"


def address_of(length: int) -> str:
    """Return the address of a picture inside a dashboard, with this many characters."""
    return WEBP.ljust(length, "A")


def picture_item(name: str, address: str) -> dict[str, Any]:
    return {**primitive_item(image_element(address)), "id": name, "name": name}


def picture_in(address: str) -> Image.Image:
    kind, _, content = address.partition(",")
    assert f"{kind}," == WEBP
    picture = Image.open(BytesIO(b64decode(content)))
    assert picture.format == "WEBP"
    return picture


def test_the_pictures_of_a_dashboard_have_one_limit_together() -> None:
    first = picture_item("Garden", address_of(LIMIT - 5000))

    def check(length: int) -> None:
        second = container("box", [picture_item("Beach", address_of(length))])
        validate_dashboard(dashboard_with([first, second]), DEFAULT_REGISTRY)

    check(5000)
    with pytest.raises(DashboardValidationError) as refused:
        check(5001)

    assert str(refused.value) == (
        "Beach.primitive.url: the pictures inside a dashboard can have at most 400000 "
        "characters together; this one has 5001, and 5000 are left"
    )


@pytest.mark.parametrize(
    "kind",
    [
        "data:image/PNG;base64,",
        "DATA:image/webp;BASE64,",
        "data:image/bmp;base64,",
        "data:image/svg+xml;base64,",
    ],
)
def test_every_picture_that_studio_reads_counts(kind: str) -> None:
    items = [
        picture_item("Garden", address_of(LIMIT - 100)),
        picture_item("Beach", kind.ljust(101, "A")),
    ]

    with pytest.raises(DashboardValidationError, match="100 are left"):
        validate_dashboard(dashboard_with(items), DEFAULT_REGISTRY)


def test_only_a_picture_that_studio_reads_may_be_longer_than_an_address() -> None:
    for address in ("https://example.org/", "data:image/bmp;base64,"):
        item = picture_item("Garden", address.ljust(2049, "A"))
        with pytest.raises(DashboardValidationError, match="must contain 1-2048"):
            validate_dashboard(dashboard_with([item]), DEFAULT_REGISTRY)


async def test_a_kept_photo_is_upright_and_still_covers_its_frame(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    upright = Image.new("RGB", (900, 1800), "white")
    upright.paste("red", (0, 0, 900, 600))
    aioclient_mock.get(WEB, content=taken(upright, 6, "JPEG"))

    answer = await call("embed_image", url=WEB, width=301, height=400, left=LIMIT)

    with picture_in(answer["result"]["url"]) as picture:
        assert picture.size == (301, 602)
        assert not picture.getexif()
        colors = picture.convert("RGB")
        assert colors.getpixel((150, 100)) == pytest.approx((255, 0, 0), abs=12)
        assert colors.getpixel((150, 500)) == pytest.approx((255, 255, 255), abs=12)


async def test_the_best_quality_that_fits_what_is_left_is_kept(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    aioclient_mock.get(WEB, content=photo("PNG"))
    with Image.open(BytesIO(photo("PNG"))) as picture:
        best, second, worst = (
            WEBP + b64encode(encoded(picture, "WEBP", quality=quality)).decode()
            for quality in (80, 70, 60)
        )

    async def kept(left: int) -> dict[str, Any]:
        return await call("embed_image", url=WEB, width=800, height=480, left=left)

    assert (await kept(len(best)))["result"] == {"url": best}
    assert (await kept(len(best) - 1))["result"] == {"url": second}
    assert (await kept(len(worst)))["result"] == {"url": worst}
    assert (await kept(len(worst) - 1))["error"] == {
        "code": "image_too_large",
        "message": "the picture is too large to be kept in this dashboard",
    }
    # No dashboard could be saved with a longer one.
    assert (await kept(LIMIT + 1))["error"]["code"] == "invalid_format"


async def test_a_picture_too_long_for_its_format_is_refused_with_the_reason(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    longest = 16383
    aioclient_mock.get(WEB, content=encoded(Image.new("L", (1, longest))))
    other = "https://example.org/longer.png"
    aioclient_mock.get(other, content=encoded(Image.new("L", (1, longest + 1))))

    fits = await call("embed_image", url=WEB, width=50, height=40, left=LIMIT)
    refused = await call("embed_image", url=other, width=50, height=40, left=LIMIT)

    assert fits["success"]
    assert refused["error"] == {
        "code": "image_failed",
        "message": "the picture is too long or too wide to be kept in a dashboard",
    }


async def test_a_file_with_a_kept_picture_needs_nothing_else(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    call: Call,
    caplog: pytest.LogCaptureFixture,
) -> None:
    noise = Image.effect_noise((300, 240), 60)
    aioclient_mock.get(WEB, content=encoded(noise))
    frame = {"width": 300, "height": 240}
    kept = await call("embed_image", url=WEB, left=LIMIT, **frame)
    url = kept["result"]["url"]
    # Longer than any other address may be.
    assert len(url) > 2048
    designed = dashboard_with([picture_item("Garden", url)])
    created = (await call("create_dashboard", dashboard=designed))["result"]
    before = await async_render_dashboard(hass, created["dashboard"], for_device=False)
    exported = await call("export_dashboard", dashboard=created["dashboard"])
    aioclient_mock.clear_requests()

    file = exported["result"]["file"]
    read = (await call("read_dashboard_file", file=file))["result"]
    imported = {"schemaVersion": 1, **read["design"]}
    shown = await call("compose_preview", dashboard=imported)
    after = await async_render_dashboard(
        hass, validate_dashboard(imported, DEFAULT_REGISTRY), for_device=False
    )

    assert after.compiled.warnings == []
    assert url in shown["result"]["yaml"]
    assert after.picture.png == before.picture.png
    assert url[len(WEBP) :] not in logged_by_studio(caplog)


async def test_a_template_that_fails_does_not_show_the_picture_it_gives(
    hass: HomeAssistant,
) -> None:
    def error(template: str, key: str) -> str:
        answer = evaluate_template(
            hass, template, key, "dlimg", (800, 480), relative=False
        )
        message: str = answer["error"]
        return message

    drawing = "{{ 'data:image/bmp;base64,' ~ 'QUJD' * 1000 }}"
    assert error(drawing, "url").endswith("(got 'data:image/bmp…')")
    assert "QUJD" not in error("{{ '" + WEBP + "QUJD' }}", "visible")
    assert "QUJD" not in error("{{ '" + WEBP + "QUJD' | int }}", "xsize")
    # The loader reads these too.
    for start in ("DATA:image/png;base64,", "data:image/png;a=b c;BASE64,+ ."):
        assert "QUJD" not in error("{{ '" + start + "QUJD' }}", "visible")


@pytest.mark.parametrize(
    "template",
    [
        "{{ gone ~ '" + WEBP + "SECRET' }}",
        "{{ gone ~ 'data:image/svg+xml;base64,SECRET' }}",
        """{{ gone ~ 'data:image/svg+xml,<svg xmlns="http://a/"><g id="SECRET"/>' }}""",
        "{{ gone ~ 'data:image/svg+xml;base64,' ~ ('<!--SECRET' | base64_encode) }}",
        "{{ gone.more ~ 'data:image/svg+xml,<g id=\"SECRET\"/>' }}",
    ],
)
async def test_a_variable_that_does_not_exist_logs_no_picture(
    hass: HomeAssistant, caplog: pytest.LogCaptureFixture, template: str
) -> None:
    answer = evaluate_template(
        hass, template, "url", "dlimg", (800, 480), relative=False
    )

    assert "'gone' is undefined" in caplog.text
    assert "SECRET" not in f"{caplog.text}{answer.get('error')}"
    # Any other template is logged in full by Home Assistant itself.
    evaluate_template(
        hass, "{{ gone ~ 'all' }}", "value", "text", (800, 480), relative=False
    )
    assert "{{ gone ~ 'all' }}" in caplog.text
