"""Something that goes to another container of another angle looks the same there."""

from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
from PIL import Image, ImageChops

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY
from tests.test_items import container
from tests.test_items import dashboard as dashboard_with

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio.delivery import RenderedDashboard

type Item = dict[str, Any]

pytestmark = pytest.mark.usefixtures("studio")

# Items in containers that all begin at (0, 0), so a place in one of them is one on the
# upright display. The panel calculates `after`, and its tests read the same file.
SHARED = json.loads(
    (Path(__file__).parent / "fixtures" / "rehung_items.json").read_text("utf-8")
)


async def rendered(
    hass: HomeAssistant, item: Item, around: list[dict[str, int]]
) -> RenderedDashboard:
    for index, frame in reversed([*enumerate(around)]):
        item = container(f"around-{index}", [item], x=0, y=0, **frame)
    value = validate_dashboard(dashboard_with([item]), DEFAULT_REGISTRY)
    return await async_render_dashboard(hass, value, for_device=False, with_margin=True)


def picture(drawn: RenderedDashboard) -> Image.Image:
    return Image.open(BytesIO(drawn.picture.png)).convert("RGB")


@pytest.mark.parametrize("way", SHARED["ways"])
@pytest.mark.parametrize("name", SHARED["items"])
async def test_an_item_in_another_container_is_drawn_with_the_same_pixels(
    hass: HomeAssistant, name: str, way: str
) -> None:
    item, move = SHARED["items"][name], SHARED["ways"][way]

    before = await rendered(hass, item["before"], move["from"])
    after = await rendered(hass, item["before"] | item["after"][way], move["to"])

    assert before.item_pivots.get("item") == item.get("middle")
    assert picture(before).convert("L").getextrema() == (0, 255)
    difference = ImageChops.difference(picture(before), picture(after))
    assert difference.getbbox() is None


async def test_the_middle_of_an_upright_primitive_is_only_told_in_something_turned(
    hass: HomeAssistant,
) -> None:
    text = SHARED["items"]["a text"]
    frame = {"width": 300, "height": 200}

    assert (await rendered(hass, text["before"], [])).item_pivots == {}
    assert (await rendered(hass, text["before"], [frame])).item_pivots == {}
    turned = await rendered(hass, text["before"], [{**frame, "rotation": 180}])
    assert turned.item_pivots == {"item": text["middle"]}


async def test_a_debug_grid_in_something_turned_has_no_middle(
    hass: HomeAssistant,
) -> None:
    grid = {"id": "g", "kind": "primitive", "primitive": {"type": "debug_grid"}}

    drawn = await rendered(hass, grid, [{"width": 300, "height": 200, "rotation": 90}])

    assert drawn.item_pivots == {}
