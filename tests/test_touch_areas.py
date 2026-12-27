"""Where the touch areas of a picture are, and which one a point belongs to."""

from __future__ import annotations

from base64 import b64encode
from io import BytesIO
from math import nan
from typing import TYPE_CHECKING, Any

import pytest
from PIL import Image, ImageChops

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.odl import Box
from custom_components.opendisplay_studio.outside_access import Access
from custom_components.opendisplay_studio.touch_areas import (
    area_at,
    fingertip,
    reach_of,
)
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_automatic_layout import FLEX, automatic
from .test_display_margins import hide
from .test_failing_inklets import DEEP_PICTURE
from .test_items import container, text
from .test_items import dashboard as dashboard_with
from .test_primitive_rotation import black_box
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
    type Place = Callable[[Item], Item]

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


def in_an_upright_one(child: Item) -> Item:
    return container("outer", [child], x=200, y=150, width=300, height=200)


def picture_with_a_corner(width: int, height: int) -> str:
    """Return the address of a picture that only has 10 black pixels each way."""
    picture = Image.new("RGBA", (width, height))
    picture.paste("black", (0, 0, 10, 10))
    buffer = BytesIO()
    picture.save(buffer, format="PNG")
    return "data:image/png;base64," + b64encode(buffer.getvalue()).decode()


async def drawn(
    hass: HomeAssistant,
    items: list[Item],
    rotation: int = 0,
    access: Access = Access.FULL,
) -> RenderedDashboard:
    """Return what a display gets of a dashboard that is turned for it."""
    value = dashboard_with(items)
    value["display"]["rotation"] = rotation
    checked = validate_dashboard(value, DEFAULT_REGISTRY)
    return await async_render_dashboard(hass, checked, for_device=True, access=access)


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
            touchable(black("area", 700, 300, 200, 60, rotation=90)),
        ],
        ids=["a container", "in a layout", "cut by the display"],
    )
    async def test_what_is_turned_in_another_way(
        self, hass: HomeAssistant, item: Item
    ) -> None:
        rendered = await drawn(hass, [item])

        assert boxes(rendered) == {"area": seen_black(rendered)}

    @pytest.mark.parametrize(
        ("content", "access"),
        [
            ({"type": "dlimg", "xsize": 60, "ysize": 30}, Access.FULL),
            # Without the home it shows the data of its example.
            (
                {
                    "type": "plot",
                    "x_end": 189,
                    "y_end": 134,
                    "data": [{"entity": "a.b"}],
                },
                Access.NOTHING,
            ),
        ],
        ids=["an image", "a plot"],
    )
    @pytest.mark.parametrize("place", [in_an_upright_one, in_two_turned])
    async def test_what_is_drawn_in_a_part_of_it(
        self, hass: HomeAssistant, place: Place, content: Item, access: Access
    ) -> None:
        """It turns about the middle of what is drawn, not about that of its box."""
        start = (
            {"x_start": 30, "y_start": 15} if "x_end" in content else {"x": 30, "y": 15}
        )
        fields = {**start, **content}
        if content["type"] == "dlimg":
            fields["url"] = picture_with_a_corner(60, 30)
        area = {"id": "area", "kind": "primitive", "primitive": fields}
        upright = await drawn(hass, [touchable(area)], access=access)
        [box] = boxes(upright).values()
        ink = seen_black(upright)
        area["primitive"] = {**fields, "rotation": 90}

        turned = await drawn(hass, [place(touchable(area))], access=access)

        [seen] = boxes(turned).values()
        turned_ink = seen_black(turned)
        assert (seen.width, seen.height) == (box.height, box.width)
        # Its left side is at the top now, and its top at the right.
        assert turned_ink.y - seen.y == ink.x - box.x
        assert seen.right - turned_ink.right == ink.y - box.y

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
            # It has no room for a letter, so it draws nothing.
            touchable(
                widget_item(
                    "section_title",
                    item_id="tiny",
                    frame={"x": 20, "y": 40, "width": 5, "height": 20},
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
    for broken in (0, nan, "9"):
        panel.active_width_mm, panel.active_height_mm = broken, 98
        assert await reach(hall) == usual

    # 933 pixels on 190.2 mm: 9 mm are 44.1 pixels.
    panel.active_width_mm, panel.active_height_mm = 163, 98
    assert await reach(hall) == {"x": 184, "y": 100, "width": 44, "height": 300}

    panel.pixel_width = 0
    assert await reach(hall) == usual
    panel.pixel_width = 800

    # The dashboard is smaller on the glass now, by 452 / 480.
    await hide(studio, hall)
    assert await reach(hall) == {"x": 182, "y": 100, "width": 47, "height": 300}


@pytest.mark.parametrize(
    ("box", "reach"),
    [
        (Box(5, 50, 8, 40), Box(0, 50, 32, 40)),
        (Box(295, 127, 1, 1), Box(264, 96, 32, 32)),
    ],
    ids=["left", "a corner"],
)
def test_a_reach_is_a_quarter_of_a_small_display_and_stays_on_it(
    box: Box, reach: Box
) -> None:
    size = (296, 128)

    assert reach_of(box, size, fingertip(None, None, size)) == reach


@pytest.mark.parametrize(
    ("point", "name"),
    [
        ((150, 150), "child"),
        ((230, 230), "later"),
        ((110, 110), "outer"),
        # The enlarged button would hold it too, and is drawn later.
        ((299, 299), "outer"),
        ((300, 299), "button"),
        # Between two small ones it is the nearest.
        ((314, 285), "button"),
        ((326, 285), "other"),
        ((600, 285), None),
    ],
)
@pytest.mark.usefixtures("studio")
async def test_which_area_a_point_belongs_to(
    hass: HomeAssistant, point: tuple[int, int], name: str | None
) -> None:
    children = [black("child", 40, 40, 100, 100), black("later", 120, 120, 60, 60)]
    outer = container(
        "outer", list(map(touchable, children)), x=100, y=100, width=200, height=200
    )
    buttons = [black("button", 300, 290, 10, 10), black("other", 330, 290, 10, 10)]
    rendered = await drawn(hass, list(map(touchable, [outer, *buttons])))

    found = area_at(rendered.touch_areas, point, SIZE, FINGERTIP)

    assert (found and found.item_id) == name
