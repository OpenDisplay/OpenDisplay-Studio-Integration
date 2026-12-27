"""Where the touch areas of a picture are, and which one a point belongs to."""

from __future__ import annotations

from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from PIL import Image, ImageChops

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.odl import Box
from custom_components.opendisplay_studio.touch_areas import (
    TouchArea,
    area_at,
    reach_of,
)
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_automatic_layout import FLEX, automatic
from .test_display_margins import hide
from .test_failing_inklets import DEEP_PICTURE
from .test_items import container, text
from .test_items import dashboard as dashboard_with
from .test_primitive_rotation import black_box, black_picture_url
from .test_send_dashboard import add_display, entry_of
from .test_turned_items import primitive
from .test_widgets import widget_item

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData
    from custom_components.opendisplay_studio.delivery import RenderedDashboard

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]
    type Item = dict[str, Any]

SIZE = (800, 480)
FINGERTIP = 80


def touchable(item: Item, name: str = "Lamp") -> Item:
    return {**item, "touch": {"name": name}}


def black(item_id: str, *box: int, **fields: Any) -> Item:
    return primitive(item_id, "rectangle", **black_box(*box, **fields))


def black_container(**fields: Any) -> Item:
    return touchable(container("area", [], background={"fill": "black"}, **fields))


def in_two_turned(child: Item) -> Item:
    """Return a turned container in another one, each with a middle of its own."""
    inner = container("inner", [child], x=60, y=20, width=161, height=90, rotation=90)
    return container("outer", [inner], x=150, y=60, width=401, height=301, rotation=270)


async def drawn(
    hass: HomeAssistant, items: list[Item], rotation: int = 0
) -> RenderedDashboard:
    """Return what a display gets of a dashboard that is turned for it."""
    value = dashboard_with(items)
    value["display"]["rotation"] = rotation
    checked = validate_dashboard(value, DEFAULT_REGISTRY)
    return await async_render_dashboard(hass, checked, for_device=True)


def boxes(rendered: RenderedDashboard) -> dict[str, Box]:
    return {area.item_id: area.box for area in rendered.touch_areas}


def seen_black(rendered: RenderedDashboard, rotation: int = 0) -> Box:
    """Return where the picture of a display is black, on the upright dashboard."""
    picture = Image.open(BytesIO(rendered.picture.png)).convert("L")
    upright = picture.rotate(rotation, expand=True)
    found = ImageChops.invert(upright).getbbox()
    assert found is not None
    left, top, right, bottom = found
    return Box(left, top, right - left, bottom - top)


@pytest.mark.usefixtures("studio")
class TestWhereAnAreaIs:
    @pytest.mark.parametrize("rotation", [0, 90, 180, 270])
    async def test_it_is_where_it_is_seen_at_each_rotation_of_the_display(
        self, hass: HomeAssistant, rotation: int
    ) -> None:
        """The area is turned itself, in two turned containers."""
        area = touchable(black("area", 7, 9, 70, 31, rotation=90))

        rendered = await drawn(hass, [in_two_turned(area)], rotation)

        assert boxes(rendered) == {"area": seen_black(rendered, rotation)}

    @pytest.mark.parametrize(
        "item",
        [
            in_two_turned(black_container(x=30, y=9, width=50, height=20)),
            automatic(
                "row",
                {**FLEX, "gap": 7},
                [
                    container("space", [], width=30, background=None),
                    black_container(width=90, height=40),
                ],
                width=300,
                height=151,
                rotation=90,
            ),
            # Nothing measures the ink of an image.
            touchable(
                primitive(
                    "area",
                    "dlimg",
                    url=black_picture_url(20, 10),
                    x=190,
                    y=95,
                    xsize=60,
                    ysize=30,
                    rotation=90,
                )
            ),
            touchable(black("area", 700, 300, 200, 60, rotation=90)),
        ],
        ids=["a container", "in a layout", "an image", "cut by the display"],
    )
    async def test_what_is_turned_in_another_way(
        self, hass: HomeAssistant, item: Item
    ) -> None:
        rendered = await drawn(hass, [item])

        assert boxes(rendered) == {"area": seen_black(rendered)}

    async def test_at_any_angle_it_is_the_upright_box_around_it(
        self, hass: HomeAssistant
    ) -> None:
        area = touchable(black("area", 300, 200, 101, 101, rotation=45))

        rendered = await drawn(hass, [area])

        # The diagonal of 101 pixels has 142.8, about the middle at 350.5 and 250.5.
        assert boxes(rendered) == {"area": Box(279, 179, 143, 143)}

    async def test_a_template_moves_or_hides_it(self, hass: HomeAssistant) -> None:
        moved = touchable(black("moved", 0, 0, 20, 10))
        moved["expressions"] = {"x_start": "{{ 40 + 2 }}", "x_end": "{{ 40 + 21 }}"}
        gone = touchable(black("gone", 0, 0, 20, 10))
        gone["expressions"] = {"visible": "{{ 1 == 2 }}"}

        rendered = await drawn(hass, [moved, gone])

        assert boxes(rendered) == {"moved": Box(42, 0, 20, 10)}

    async def test_only_what_is_shown_has_one(self, hass: HomeAssistant) -> None:
        inside = container("inside", [touchable(text("in_hidden"))])
        unread = {"url": "/config/www/gone.png", "x": 0, "y": 0}
        items = [
            container("hidden", [inside], hidden=True),
            touchable(black("outside", 800, 0, 50, 50)),
            touchable(widget_item("not_installed", item_id="missing")),
            touchable(primitive("unread", "dlimg", **unread, xsize=9, ysize=9)),
            # The renderer cannot draw it.
            touchable(
                primitive(
                    "refused",
                    "dlimg",
                    **unread | {"url": DEEP_PICTURE},
                    xsize=9,
                    ysize=30,
                    resize_method="contain",
                )
            ),
            # It asks for a sensor.
            touchable(widget_item("battery", item_id="prompt")),
        ]

        assert list(boxes(await drawn(hass, items))) == ["prompt"]

    async def test_it_changes_neither_the_picture_nor_the_code(
        self, hass: HomeAssistant
    ) -> None:
        plain = in_two_turned(black("area", 7, 9, 70, 31, rotation=90))
        marked = in_two_turned(touchable(black("area", 7, 9, 70, 31, rotation=90)))

        one, other = [
            await async_render_dashboard(
                hass,
                validate_dashboard(dashboard_with([item]), DEFAULT_REGISTRY),
                for_device=False,
                with_margin=True,
            )
            for item in (plain, marked)
        ]

        assert one.picture.png == other.picture.png
        assert one.compiled.yaml == other.compiled.yaml
        assert (len(one.touch_areas), len(other.touch_areas)) == (0, 1)


async def test_the_preview_tells_how_far_a_finger_reaches(
    hass: HomeAssistant, studio: OpenDisplayStudioData, call: Call
) -> None:
    hall = add_display(hass, "Hall")
    [panel] = entry_of(hass, hall).runtime_data.device_config.displays
    value = dashboard_with([touchable(black("area", 200, 100, 11, 300))])

    async def reach(device_id: str | None) -> dict[str, int]:
        value["display"]["deviceId"] = device_id
        answer = await call("compose_preview", dashboard=value)
        [area] = answer["result"]["touchAreas"]
        box = {"x": 200, "y": 100, "width": 11, "height": 300}
        assert area["box"] == box
        assert (area["itemId"], area["name"]) == ("area", "Lamp")
        return dict(area["reach"])

    # 9 mm at 230 pixels per inch are 81.5 pixels.
    usual = {"x": 165, "y": 100, "width": 81, "height": 300}
    assert await reach(None) == usual
    assert await reach(hall) == usual
    panel.active_width_mm, panel.active_height_mm = 0, 0
    assert await reach(hall) == usual

    # 933 pixels on 190.2 mm: 9 mm are 44.1 pixels.
    panel.active_width_mm, panel.active_height_mm = 163, 98
    assert await reach(hall) == {"x": 184, "y": 100, "width": 44, "height": 300}

    # The dashboard is smaller on the glass now, by 452 / 480.
    await hide(studio, hall)
    assert await reach(hall) == {"x": 182, "y": 100, "width": 47, "height": 300}


@pytest.mark.parametrize(
    ("box", "reach"),
    [
        (Box(5, 200, 20, 100), Box(0, 200, 80, 100)),
        (Box(799, 479, 1, 1), Box(720, 400, 80, 80)),
    ],
    ids=["left", "a corner"],
)
def test_a_reach_stays_on_the_display(box: Box, reach: Box) -> None:
    assert reach_of(box, SIZE, FINGERTIP) == reach


@pytest.mark.parametrize(
    ("point", "name"),
    [
        ((150, 150), "child"),
        ((110, 110), "container"),
        # The enlarged button would hold it too, and is drawn later.
        ((299, 299), "container"),
        ((300, 299), "button"),
        # Between two small ones it is the nearest.
        ((314, 285), "button"),
        ((326, 285), "other"),
        ((600, 285), None),
    ],
)
def test_which_area_a_point_belongs_to(point: tuple[int, int], name: str) -> None:
    areas = tuple(
        TouchArea(item, item, Box(*box))
        for item, box in {
            "container": (100, 100, 200, 200),
            "child": (140, 140, 100, 100),
            "button": (300, 290, 10, 10),
            "other": (330, 290, 10, 10),
        }.items()
    )

    found = area_at(areas, point, SIZE, FINGERTIP)

    assert (found and found.name) == name
