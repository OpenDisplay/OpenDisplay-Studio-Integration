"""A turned Inklet or container is the upright one, turned as a whole."""

from __future__ import annotations

from base64 import b64encode
from io import BytesIO
from math import inf, nan
from typing import TYPE_CHECKING, Any

import pytest
from odl_renderer import generate_image  # type: ignore[import-untyped]
from PIL import Image, ImageChops

from custom_components.opendisplay_studio import delivery
from custom_components.opendisplay_studio.compiler import CompiledDashboard
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import (
    async_render_dashboard,
    preview_margin,
)
from custom_components.opendisplay_studio.expressions import Resolution
from custom_components.opendisplay_studio.fit_elements import fitted
from custom_components.opendisplay_studio.flatten import translate_elements
from custom_components.opendisplay_studio.margins import Margins, fit_between
from custom_components.opendisplay_studio.odl import Box
from custom_components.opendisplay_studio.outside_access import Access
from custom_components.opendisplay_studio.turned_items import margin_with_room
from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    DEFAULT_REGISTRY,
    WidgetRegistry,
)
from scripts.widget_devkit.scenario import catalog_sizes
from tests.test_automatic_layout import FLEX, automatic
from tests.test_display_margins import BREAKS
from tests.test_items import HEIGHT, WIDTH, container
from tests.test_items import dashboard as dashboard_with
from tests.test_measure import ink_box
from tests.test_primitive_rotation import black_box, black_picture_url
from tests.test_widgets import HELLO_MANIFEST, package, widget_item
from tests.turned_dashboards import turned_by_pillow, with_turns

if TYPE_CHECKING:
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData
    from custom_components.opendisplay_studio.delivery import RenderedDashboard

type Item = dict[str, Any]

pytestmark = pytest.mark.usefixtures("studio")

SMALL = (128, 296)
WIDGETS = sorted(DEFAULT_REGISTRY.widget_types)


def primitive(item_id: str, primitive_type: str, **fields: Any) -> Item:
    element = {"type": primitive_type, **fields}
    return {"id": item_id, "kind": "primitive", "primitive": element}


ROW = automatic(
    "row",
    {**FLEX, "gap": 7},
    [
        primitive("one", "text", value="21", x=0, y=0, size=33),
        primitive("two", "text", value="Hall", x=0, y=0, size=18),
    ],
    x=15,
    y=130,
    width=180,
    height=51,
)
# All of it is in `inner` with its middle at (320, 190). That of `outer` is (350, 210).
NESTED = container(
    "outer",
    [
        container(
            "inner",
            [
                primitive("text", "text", value="Kitchen 21", x=12, y=9, size=31),
                primitive(
                    "image",
                    "dlimg",
                    url=black_picture_url(20, 10),
                    x=190,
                    y=15,
                    xsize=41,
                    ysize=60,
                ),
                primitive(
                    "line",
                    "line",
                    x_start=0,
                    y_start=60,
                    x_end=170,
                    y_end=101,
                    width=9,
                ),
                primitive(
                    "arc",
                    "arc",
                    x=210,
                    y=140,
                    radius=40,
                    start_angle=10,
                    end_angle=130,
                ),
                ROW,
            ],
            x=40,
            y=30,
            width=261,
            height=201,
            background={"fill": "red", "outline": "black", "width": 3, "radius": 20},
        )
    ],
    x=150,
    y=60,
    width=401,
    height=301,
)


def checked(
    items: list[Item],
    registry: WidgetRegistry = DEFAULT_REGISTRY,
    size: tuple[int, int] = (WIDTH, HEIGHT),
) -> dict[str, Any]:
    value = dashboard_with(items)
    value["display"] |= {"width": size[0], "height": size[1], "palette": "bwr"}
    return validate_dashboard(value, registry)


def opened(rendered: RenderedDashboard) -> Image.Image:
    return Image.open(BytesIO(rendered.picture.png)).convert("RGB")


async def in_editor(
    hass: HomeAssistant, value: dict[str, Any], access: Access = Access.FULL
) -> Image.Image:
    """Return the picture with its margin."""
    rendered = await async_render_dashboard(
        hass, value, for_device=False, with_margin=True, access=access
    )
    assert rendered.margin == preview_margin(value["display"])
    return opened(rendered)


async def on_display(hass: HomeAssistant, value: dict[str, Any]) -> Image.Image:
    return opened(await async_render_dashboard(hass, value, for_device=True))


def same(left: Image.Image, right: Image.Image) -> bool:
    assert left.size == right.size
    return ImageChops.difference(left, right).getbbox() is None


def install(studio: OpenDisplayStudioData, folder: Path, renderer: str) -> None:
    """Install an Inklet `told` of others."""
    package(folder, "told", HELLO_MANIFEST.format(widget_id="told"), renderer)
    studio.widgets = WidgetRegistry.from_directories(BUILTIN_WIDGET_DIRECTORY, folder)
    assert studio.widgets.errors == []


# One angle for each. All angles are compared below, for one dashboard.
@pytest.mark.parametrize(
    ("widget", "degrees"),
    [(widget, (90, 180, 270)[index % 3]) for index, widget in enumerate(WIDGETS)],
)
async def test_each_built_in_inklet(
    hass: HomeAssistant, widget: str, degrees: int
) -> None:
    width, height = catalog_sizes(DEFAULT_REGISTRY, widget)["default"]
    x, y = (WIDTH - width) // 2 + 3, (HEIGHT - height) // 2 + 2
    frame = {"x": x, "y": y, "width": width, "height": height}
    value = checked([widget_item(widget, frame=frame)])
    margin = preview_margin(value["display"])
    # Without the home it shows the data of its example.
    upright = await in_editor(hass, value, Access.NOTHING)
    assert len(upright.getcolors() or [0, 0]) > 1

    turned = await in_editor(hass, with_turns(value, {"w": degrees}), Access.NOTHING)

    point = (x + width // 2 + margin, y + height // 2 + margin)
    assert same(turned, turned_by_pillow(upright, point, degrees))


@pytest.mark.parametrize(
    ("item", "turns"),
    [
        (NESTED, [((350, 210), "outer", 90)]),
        (NESTED, [((350, 210), "outer", 180)]),
        (NESTED, [((350, 210), "outer", 270)]),
        (NESTED, [((320, 190), "inner", 90), ((350, 210), "outer", 90)]),
        (NESTED, [((320, 190), "inner", 90), ((350, 210), "outer", 270)]),
        (ROW, [((105, 155), "row", 90)]),
    ],
    ids=["90", "180", "270", "90 in 90", "upright elsewhere", "an automatic one"],
)
async def test_a_container_with_all_in_it(
    hass: HomeAssistant, item: Item, turns: list[tuple[tuple[int, int], str, int]]
) -> None:
    value = checked([item])
    margin = preview_margin(value["display"])
    expected = await in_editor(hass, value)
    for (x, y), _, degrees in turns:
        expected = turned_by_pillow(expected, (x + margin, y + margin), degrees)

    turned = with_turns(value, {item_id: degrees for _, item_id, degrees in turns})

    assert same(await in_editor(hass, turned), expected)


async def test_a_thick_line_that_hangs_out_keeps_its_width(hass: HomeAssistant) -> None:
    """Its places are in its middle, so it is wider than its box."""
    line = primitive(
        "line", "line", x_start=100, y_start=0, x_end=100, y_end=399, width=31
    )
    value = checked([container("c", [line], x=684, y=40, width=200, height=400)])
    margin = preview_margin(value["display"])
    point = (784 + margin, 240 + margin)
    expected = turned_by_pillow(await in_editor(hass, value), point, 90)

    assert same(await in_editor(hass, with_turns(value, {"c": 90})), expected)


@pytest.mark.parametrize(
    ("bounds", "element", "expected"),
    [
        ((256, 60), {"type": "rectangle"}, 67),
        # Such a pattern can be stored, and an Inklet can ask for any width.
        ((51_201, 50_881), {"type": "rectangle_pattern"}, 151),
        ((256, 592), {"type": "line", "width": 10**9}, 151),
        ((256, 592), {"type": "text", "stroke_width": 10**9}, 151),
    ],
    ids=["a strip", "a pattern", "a line", "a text"],
)
def test_the_margin_has_room_for_the_largest_frame_and_no_more(
    bounds: tuple[int, int], element: dict[str, Any], expected: int
) -> None:
    box = Box(0, 0, *bounds)
    compiled = CompiledDashboard(
        elements=[element],
        element_items=["w"],
        item_bounds={"w": box.as_dict()},
        turns={"w": ((box, 90),)},
        warnings=[],
        dependencies=Resolution(items=[]),
        yaml="",
        data_ms=0,
        compile_ms=0,
    )

    # The limit is two pixels of ink and one more beside half of the longer side.
    assert margin_with_room(compiled, SMALL, 51) == expected


async def test_the_edge_of_a_text_is_outside_of_its_box(hass: HomeAssistant) -> None:
    fields = {"value": "Kitchen 21", "size": 30, "anchor": "lt", "stroke_width": 12}
    edged = primitive("text", "text", x=-128, y=148, stroke_fill="black", **fields)
    value = checked(
        [container("c", [edged], x=-32, y=0, width=192, height=296)], size=SMALL
    )
    # This place is far to the left of the display, so the upright picture is of a
    # display that shows it.
    wide = checked([container("c", [edged], x=368, y=100, width=192, height=296)])
    whole = turned_by_pillow(await on_display(hass, wide), (464, 248), 90)

    turned = await on_display(hass, with_turns(value, {"c": 90}))

    assert same(turned, whole.crop((400, 100, 528, 396)))


async def test_a_code_that_does_not_get_as_small_as_its_place(
    hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    fit = fit_between(SMALL, Margins(15, 15, 15, 15))
    assert fit is not None
    monkeypatch.setattr(delivery, "fit_on", lambda *_: fit)
    code: Item = {
        "type": "qrcode",
        "data": "ODX",
        "x": 0,
        "y": 60,
        "boxsize": 6,
        "border": 0,
    }
    frame = {"x": 0, "y": 0, "width": 128, "height": 296}
    value = checked(
        [container("c", [primitive("code", "qrcode", **code)], **frame)], size=SMALL
    )
    # Upright it is wider than the window too, so this picture has room around it.
    small = translate_elements(fitted([code], fit), 100, 100)
    upright = await generate_image(328, 496, small)
    point = (fit.across(64) + 100, fit.down(148) + 100)
    expected = turned_by_pillow(upright.convert("RGB"), point, 90)

    turned = await on_display(hass, with_turns(value, {"c": 90}))

    x, y, right, bottom = (
        fit.window.x,
        fit.window.y,
        fit.window.right,
        fit.window.bottom,
    )
    window = turned.crop((x, y, right, bottom))
    assert same(window, expected.crop((x + 100, y + 100, right + 100, bottom + 100)))


async def test_a_strip_that_is_longer_than_the_display_is_wide(
    hass: HomeAssistant,
) -> None:
    strip = primitive("strip", "rectangle", **black_box(0, 0, 256, 60))
    value = checked(
        [container("c", [strip], x=-64, y=118, width=256, height=60)], size=SMALL
    )
    expected = Image.new("RGB", SMALL, "white")
    expected.paste("black", (34, 20, 94, 276))

    turned = with_turns(value, {"c": 90})

    assert same(await on_display(hass, turned), expected)


async def test_it_stays_together_beside_the_frame_of_a_display(
    hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    fit = fit_between((WIDTH, HEIGHT), Margins(30, 21, 47, 80))
    assert fit is not None
    monkeypatch.setattr(delivery, "fit_on", lambda *_: fit)
    value = checked([NESTED])
    point = (fit.across(350), fit.down(210))
    expected = turned_by_pillow(await on_display(hass, value), point, 90)

    turned = await on_display(hass, with_turns(value, {"outer": 90}))

    assert same(turned, expected)


async def test_the_message_for_an_inklet_that_cannot_be_drawn(
    hass: HomeAssistant, studio: OpenDisplayStudioData, tmp_path: Path
) -> None:
    install(studio, tmp_path, BREAKS)
    frame = {"x": 40, "y": 60, "width": 201, "height": 90}
    failed = container("c", [widget_item("told", frame=frame)], width=400, height=300)
    value = checked([failed], studio.widgets)
    expected = turned_by_pillow(await on_display(hass, value), (300, 200), 90)

    assert same(await on_display(hass, with_turns(value, {"c": 90})), expected)


async def test_a_debug_grid_keeps_showing_the_places_of_the_display(
    hass: HomeAssistant,
) -> None:
    value = checked([container("c", [primitive("grid", "debug_grid", spacing=50)])])
    upright = await on_display(hass, value)

    assert same(await on_display(hass, with_turns(value, {"c": 90})), upright)


def left_half_url() -> str:
    """Return a picture whose right half is clear, so it turns about another point."""
    picture = Image.new("RGBA", (40, 60))
    picture.paste("black", (0, 0, 20, 60))
    buffer = BytesIO()
    picture.save(buffer, format="PNG")
    return "data:image/png;base64," + b64encode(buffer.getvalue()).decode()


def angled(x: int, y: int) -> list[Item]:
    """Return elements with a quarter turn of their own, 280 x 120 from this place."""
    text = {"value": "Hall", "y": y + 50, "rotation": 90}
    image = {"url": left_half_url(), "xsize": 40, "ysize": 60}
    return [
        # Alone the first is blurred at 90 degrees and the second is sharp.
        primitive("blurred", "text", x=x + 10, size=20, **text),
        primitive("sharp", "text", x=x + 60, size=26, **text),
        primitive(
            "icon", "icon", value="home", x=x + 120, y=y + 40, size=41, rotation=180
        ),
        primitive("image", "dlimg", x=x + 180, y=y + 30, rotation=90, **image),
        primitive(
            "back", "text", **{**text, "x": x + 230, "size": 23, "rotation": -90}
        ),
    ]


@pytest.mark.parametrize("degrees", [90, 180, 270])
async def test_elements_with_a_quarter_turn_of_their_own(
    hass: HomeAssistant, degrees: int
) -> None:
    group = container("c", angled(0, 0), x=250, y=170, width=281, height=120)
    value = checked([group])
    margin = preview_margin(value["display"])
    expected = turned_by_pillow(
        await in_editor(hass, value), (390 + margin, 230 + margin), degrees
    )

    assert same(await in_editor(hass, with_turns(value, {"c": degrees})), expected)


async def test_a_quarter_turn_beside_the_frame_of_a_display(
    hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    fit = fit_between((WIDTH, HEIGHT), Margins(30, 21, 47, 80))
    assert fit is not None
    monkeypatch.setattr(delivery, "fit_on", lambda *_: fit)
    group = container("c", angled(0, 0), x=250, y=170, width=281, height=120)
    value = checked([group])
    point = (fit.across(390), fit.down(230))
    expected = turned_by_pillow(await on_display(hass, value), point, 90)

    assert same(await on_display(hass, with_turns(value, {"c": 90})), expected)


async def test_a_quarter_turn_whose_upright_place_is_not_in_the_picture(
    hass: HomeAssistant,
) -> None:
    frame = {"y": 210, "width": 701, "height": 120}
    seen = checked([container("c", angled(0, 0), x=0, **frame)])
    beside = checked([container("c", angled(0, 0), x=-330, **frame)])
    margin = preview_margin(seen["display"])
    point = (350 + margin, 270 + margin)
    expected = turned_by_pillow(await in_editor(hass, seen), point, 90)

    turned = await in_editor(hass, with_turns(beside, {"c": 90}))

    size = (600, turned.height)
    assert same(turned.crop((0, 0, *size)), expected.crop((330, 0, 930, size[1])))


@pytest.mark.parametrize(
    "changes",
    [
        {"rotation": 90, "pivot": [330, 200]},
        {"rotation": 37},
        {"rotation": 37, "pivot": [330, 200]},
        {"mirror": "h"},
        {"mirror": "v", "rotation": 90},
        {"mirror": "h", "pivot": [330, 200]},
    ],
    ids=[
        "a quarter turn about a point",
        "another angle",
        "another angle about a point",
        "mirrored",
        "mirrored and turned",
        "mirrored about a point",
    ],
)
async def test_everything_else_is_at_most_a_pixel_beside_its_place(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    tmp_path: Path,
    changes: dict[str, Any],
) -> None:
    element = {"type": "text", "value": "Hall", "x": 330, "y": 200, "size": 40}
    install(studio, tmp_path, f"RENDERER = lambda _: {[element | changes]!r}\n")
    frame = {"x": 250, "y": 120, "width": 301, "height": 200}
    value = checked([widget_item("told", frame=frame)], studio.widgets)
    expected = turned_by_pillow(await on_display(hass, value), (400, 220), 90)

    turned = await on_display(hass, with_turns(value, {"w": 90}))

    # Other angles have gray edges, and so has a mirrored text.
    found, wanted = (
        ink_box(picture.point(lambda value: 255 if value > 127 else 0))
        for picture in (turned, expected)
    )
    assert found == pytest.approx(wanted, abs=1)
    if "mirror" not in changes and changes["rotation"] == 90:
        assert same(turned, expected)


async def test_a_primitive_that_hangs_out_turns_about_the_same_point_everywhere(
    hass: HomeAssistant,
) -> None:
    strip = {"x_start": -220, "y_start": 100, "x_end": -181, "y_end": 119}
    seen = primitive("strip", "rectangle", **strip, fill="black", rotation=90)
    value = checked([container("c", [seen], x=0, y=0, width=300, height=200)])

    async def point(value: dict[str, Any]) -> dict[str, float]:
        rendered = await async_render_dashboard(
            hass, value, for_device=False, with_margin=True
        )
        return rendered.item_pivots["strip"]

    # The picture of the editor cuts the strip off as long as nothing is turned.
    assert preview_margin(value["display"]) < 220
    assert (await point(value))["x"] > -200
    assert await point(with_turns(value, {"c": 90})) == {"x": -200, "y": 110}


def drawn_by_told(
    studio: OpenDisplayStudioData,
    folder: Path,
    elements: list[dict[str, Any]],
) -> dict[str, Any]:
    """Return a dashboard with an Inklet in `c` that draws these elements."""
    renderer = f"from math import inf, nan\nRENDERER = lambda _: {elements!r}\n"
    install(studio, folder, renderer)
    told = widget_item("told", frame={"x": 0, "y": 0, "width": 200, "height": 100})
    group = container("c", [told], x=100, y=50, width=200, height=120)
    return checked([group], studio.widgets)


@pytest.mark.parametrize(
    "changes",
    [
        {"rotation": "90"},
        {"rotation": 90, "x": 130.5},
        {"x": 130.5},
    ],
    ids=["an angle as a text", "an angle and half a pixel", "half a pixel"],
)
async def test_an_element_with_unusual_numbers_is_at_its_place(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    tmp_path: Path,
    changes: dict[str, Any],
) -> None:
    text = {"type": "text", "value": "Hall", "x": 130, "y": 80, "size": 20}
    value = drawn_by_told(studio, tmp_path, [text | changes])
    upright = await on_display(hass, value)
    expected = ink_box(turned_by_pillow(upright, (200, 110), 90))

    turned = ink_box(await on_display(hass, with_turns(value, {"c": 90})))

    assert turned == pytest.approx(expected, abs=1)


IMAGE = {
    "type": "dlimg",
    "url": black_picture_url(20, 10),
    "x": 130,
    "y": 80,
    "xsize": 40,
    "ysize": 20,
    "rotation": 90,
}


async def test_an_image_whose_size_is_a_text_is_at_its_place(
    hass: HomeAssistant, studio: OpenDisplayStudioData, tmp_path: Path
) -> None:
    value = drawn_by_told(studio, tmp_path, [{**IMAGE, "xsize": "40"}])
    expected = turned_by_pillow(await on_display(hass, value), (200, 110), 90)

    assert same(await on_display(hass, with_turns(value, {"c": 90})), expected)


@pytest.mark.parametrize("key", ["x", "xsize"])
@pytest.mark.parametrize("wrong", [inf, nan, "wide", None], ids=str)
async def test_an_image_without_a_usable_size_or_place_fails_alone(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    tmp_path: Path,
    key: str,
    wrong: object,
) -> None:
    value = drawn_by_told(studio, tmp_path, [{**IMAGE, key: wrong}])
    upright = await async_render_dashboard(hass, value, for_device=True)

    turned = await async_render_dashboard(
        hass, with_turns(value, {"c": 90}), for_device=True
    )

    assert [warning.code for warning in turned.compiled.warnings] == ["widget_failed"]
    assert turned.compiled.warnings == upright.compiled.warnings


async def test_an_element_without_a_plain_place_or_with_an_angle_does_not_fail(
    hass: HomeAssistant, studio: OpenDisplayStudioData, tmp_path: Path
) -> None:
    plain = {"type": "text", "value": "Hall", "x": 130, "y": 80, "size": 20}
    below = {key: value for key, value in plain.items() if key != "y"}
    changes: list[dict[str, Any]] = [
        {"rotation": 37, "pivot": ["50%", "50%"]},
        {"mirror": "h", "pivot": "tl"},
    ]
    elements = [
        below,
        {**below, "rotation": 90},
        *({**plain, **change} for change in changes),
    ]
    value = drawn_by_told(studio, tmp_path, elements)

    for turns in ({"c": 90}, {"c": 270, "w": 90}):
        rendered = await async_render_dashboard(
            hass, with_turns(value, turns), for_device=True
        )

        assert rendered.compiled.warnings == []
