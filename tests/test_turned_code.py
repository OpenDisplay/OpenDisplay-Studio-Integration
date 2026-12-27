"""The Code view of turned Inklets and containers draws what Studio draws."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest
import yaml  # type: ignore[import-untyped]
from odl_renderer import generate_image  # type: ignore[import-untyped]

from custom_components.opendisplay_studio import images
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from tests.test_items import HEIGHT, WIDTH, container
from tests.test_turned_items import (
    NESTED,
    ROW,
    angled,
    checked,
    left_half_url,
    on_display,
    primitive,
    same,
)
from tests.test_widgets import widget_item
from tests.turned_dashboards import with_turns

if TYPE_CHECKING:
    from freezegun.api import FrozenDateTimeFactory
    from homeassistant.core import HomeAssistant
    from PIL import Image

pytestmark = pytest.mark.usefixtures("studio")

LINES = {"value": "Kitchen\nHall", "size": 20, "anchor": "mb"}


async def code_of(hass: HomeAssistant, value: dict[str, Any]) -> str:
    rendered = await async_render_dashboard(
        hass, value, for_device=False, with_margin=True
    )
    return rendered.compiled.yaml


async def elements_of(
    hass: HomeAssistant, value: dict[str, Any]
) -> list[dict[str, Any]]:
    elements: list[dict[str, Any]] = yaml.safe_load(await code_of(hass, value))
    return elements


async def by_the_renderer(elements: list[dict[str, Any]]) -> Image.Image:
    """Draw as `drawcustom` does, without a margin."""
    picture = await generate_image(WIDTH, HEIGHT, elements, accent_color="red")
    return picture.convert("RGB")


@pytest.mark.parametrize("degrees", [90, 180, 270])
async def test_it_draws_the_picture_of_the_display(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, degrees: int
) -> None:
    # The clock must show the same minute in both pictures.
    freezer.move_to("2026-03-04 09:41:00+00:00")
    lines = primitive("lines", "text", x=60, y=80, **LINES)
    clock = widget_item("clock", frame={"x": 290, "y": 5, "width": 150, "height": 110})
    inside = [*angled(0, 0), lines, clock]
    group = container("c", inside, x=180, y=180, width=441, height=120)
    cases = [
        (NESTED, {"outer": degrees, "inner": 90}),
        (group, {"c": degrees, "w": 90}),
    ]

    for item, turns in cases:
        value = with_turns(checked([item]), turns)
        drawn = await by_the_renderer(await elements_of(hass, value))

        assert same(drawn, await on_display(hass, value))


async def test_templates_stay_except_for_place_and_angle(hass: HomeAssistant) -> None:
    text = primitive("text", "text", value="Hall", x=10, y=20, size=20)
    text["expressions"] = {
        "value": "{{ 'Kit' ~ 'chen' }}",
        "x": "{{ 10 + 20 }}",
        "rotation": "{{ 45 * 2 }}",
        "visible": "{{ 1 < 2 }}",
    }
    points = [[10, 10], [60, 10], [60, 50]]
    shape = primitive("shape", "polygon", points=points, fill="red")
    shape["expressions"] = {"fill": "{{ 'black' }}"}
    group = container("c", [text, shape], x=100, y=50, width=201, height=121)
    group["expressions"] = {"visible": "{{ 2 < 3 }}"}
    value = checked([group])
    text_alone, shape_alone = await elements_of(hass, value)
    assert text_alone["x"] == "{{ (10 + 20) | float(0) + 100 }}"

    in_code, shape_in_code = await elements_of(hass, with_turns(value, {"c": 180}))

    assert in_code["value"] == text_alone["value"] == "{{ 'Kit' ~ 'chen' }}"
    assert in_code["visible"] == text_alone["visible"] == "{{ (2 < 3) and (1 < 2) }}"
    assert isinstance(in_code["x"], int | float)
    assert in_code["rotation"] == 270
    assert shape_in_code["fill"] == "{{ 'black' }}"
    assert shape_in_code["rotation"] == 180
    assert shape_alone["points"] == [[110, 60], [160, 60], [160, 100]]


async def test_an_automatic_layout_keeps_its_templates(hass: HomeAssistant) -> None:
    one, two = ROW["children"]
    children = [one | {"expressions": {"value": "{{ 20 + 1 }}"}}, two]
    value = checked([ROW | {"children": children}])

    upright = await elements_of(hass, value)
    turned = await elements_of(hass, with_turns(value, {"row": 90}))

    assert [element["value"] for element in turned] == ["{{ 20 + 1 }}", "Hall"]
    assert [element["rotation"] for element in turned] == [90, 90]
    assert turned[0]["size"] == upright[0]["size"]


async def test_a_loaded_picture_turns_about_what_can_be_seen_of_it(
    hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    half = left_half_url()
    loads = []

    async def load(_: HomeAssistant, url: str) -> bytes:
        loads.append(url)
        return images._data_in_address(half)

    monkeypatch.setattr(images, "_async_load", load)
    fields = {"x": 20, "y": 30, "xsize": 40, "ysize": 60, "rotation": 90}
    address = "https://example.com/half.png"
    codes = []
    for url in (half, address):
        image = primitive("image", "dlimg", url=url, **fields)
        value = checked([container("c", [image], width=201, height=121)])
        [element] = await elements_of(hass, with_turns(value, {"c": 90}))
        assert element.pop("url") == url
        codes.append(element)

    assert codes[0] == codes[1]
    assert codes[0]["rotation"] == 180
    assert loads == [half, address]


UPRIGHT = """\
- type: rectangle
  x_start: 100
  y_start: 50
  x_end: 300
  y_end: 170
  fill: red
  outline: black
  width: 2
- type: text
  value: 'Kitchen

    Hall'
  x: '{{ (20) | float(0) + 100 }}'
  y: 110
  size: 20
  color: '{{ ''red'' }}'
  anchor: mb
  truncate: false
  font: ppb.ttf
  align: left
  spacing: 5
  stroke_width: 0
  stroke_fill: white
  parse_colors: false
  exact_layout: true
- type: debug_grid
  spacing: 50
  line_color: black
  dashed: true
  dash_length: 2
  space_length: 4
  show_labels: true
  label_color: black
  label_font_size: 12
  font: ppb.ttf
- type: text
  value: '21'
  x: 15
  y: 130
  size: 33
  color: black
  truncate: false
  font: ppb.ttf
  align: left
  spacing: 5
  stroke_width: 0
  stroke_fill: white
  parse_colors: false
  anchor: la
  exact_layout: true
  max_width: 31
- type: text
  value: Hall
  x: 53
  y: 130
  size: 18
  color: black
  truncate: false
  font: ppb.ttf
  align: left
  spacing: 5
  stroke_width: 0
  stroke_fill: white
  parse_colors: false
  anchor: la
  exact_layout: true
  max_width: 36
"""


async def test_the_text_without_turns_is_the_same(hass: HomeAssistant) -> None:
    text = primitive("text", "text", x=20, y=60, **LINES)
    text["expressions"] = {"x": "{{ 20 }}", "color": "{{ 'red' }}"}
    grid = primitive("grid", "debug_grid", spacing=50)
    look = {"fill": "red", "outline": "black", "width": 2, "radius": 0}
    group = container("c", [text, grid], width=201, height=121, background=look)

    code = await code_of(hass, checked([group, ROW]))

    assert code == UPRIGHT
