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
TEXT = SHARED[1]["before"]
QUARTER = {"width": 300, "height": 200, "rotation": 90}


def nested(name: str, frames: list[dict[str, int]], items: list[Item]) -> list[Item]:
    """Return the items in containers inside of each other, the outermost first."""
    for index, frame in reversed([*enumerate(frames)]):
        items = [container(f"{name}-{index}", items, x=0, y=0, **frame)]
    return items


async def rendered(hass: HomeAssistant, *items: Item) -> RenderedDashboard:
    value = validate_dashboard(dashboard_with([*items]), DEFAULT_REGISTRY)
    return await async_render_dashboard(hass, value, for_device=False, with_margin=True)


def picture(drawn: RenderedDashboard) -> Image.Image:
    return Image.open(BytesIO(drawn.picture.png)).convert("RGB")


@pytest.mark.parametrize("case", SHARED, ids=lambda case: case["case"])
async def test_an_item_in_another_container_is_drawn_with_the_same_pixels(
    hass: HomeAssistant, case: dict[str, Any]
) -> None:
    left, right = case["from"], case["to"]
    there = case["before"] | case["after"]

    before = await rendered(
        hass, *nested("left", left, [case["before"]]), *nested("right", right, [])
    )
    after = await rendered(
        hass, *nested("left", left, []), *nested("right", right, [there])
    )

    assert before.item_pivots.get("item") == case.get("middle")
    assert after.item_pivots.get("item") == case.get("middleAfter")
    assert picture(before).convert("L").getextrema() == (0, 255)
    difference = ImageChops.difference(picture(before), picture(after))
    assert difference.getbbox() is None


async def test_the_middle_of_upright_primitives_is_only_told_beside_a_turned_container(
    hass: HomeAssistant,
) -> None:
    upright = container("c", [TEXT], x=0, y=0, width=300, height=200)
    turned_inklet = {**SHARED[0]["before"], "id": "other", "rotation": 90}

    assert (await rendered(hass, upright, turned_inklet)).item_pivots == {}
    turned = container("t", x=0, y=0, **QUARTER)
    told = await rendered(hass, upright, turned)
    assert told.item_pivots == {"item": SHARED[1]["middle"]}


async def test_a_debug_grid_in_something_turned_has_no_middle(
    hass: HomeAssistant,
) -> None:
    grid = {"id": "g", "kind": "primitive", "primitive": {"type": "debug_grid"}}

    drawn = await rendered(hass, *nested("around", [QUARTER], [grid]))

    assert drawn.item_pivots == {}
